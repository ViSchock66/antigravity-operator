#!/usr/bin/env node
import net from 'node:net';

const target = (process.argv[2] || 'chrome').toLowerCase() === 'firefox' ? 'firefox' : 'chrome';
const PIPE_PATH = `\\\\.\\pipe\\antigravity-operator-${target}`;
const RECONNECT_MIN_MS = 400;
const RECONNECT_MAX_MS = 5000;

let pipeSocket = null;
let pipeBuffer = Buffer.alloc(0);
let stdinBuffer = Buffer.alloc(0);
let stdinEnded = false;
let reconnectDelay = RECONNECT_MIN_MS;
let reconnectTimer = null;
let lastRegisterPayload = null;

function writeNativeMessage(obj) {
  const json = Buffer.from(JSON.stringify(obj), 'utf8');
  const header = Buffer.allocUnsafe(4);
  header.writeUInt32LE(json.length, 0);
  try {
    process.stdout.write(Buffer.concat([header, json]));
  } catch {
    shutdown(0);
  }
}

function sendToPipe(obj) {
  if (!pipeSocket || pipeSocket.destroyed || !pipeSocket.writable) {
    return false;
  }
  try {
    pipeSocket.write(`${JSON.stringify(obj)}\n`);
    return true;
  } catch {
    return false;
  }
}

function handleMessageFromExtension(msg) {
  if (!msg || typeof msg !== 'object') return;

  if (msg.type === 'register') {
    lastRegisterPayload = msg;
  }

  if (msg.type === 'ping') {
    writeNativeMessage({
      type: 'pong',
      pipeConnected: Boolean(pipeSocket && !pipeSocket.destroyed),
      ts: Date.now()
    });
    return;
  }

  const sent = sendToPipe(msg);
  if (!sent && msg.id) {
    writeNativeMessage({
      id: msg.id,
      type: 'bridge_error',
      error: 'MCP server named pipe is not connected yet'
    });
  }
}

function consumeStdin() {
  while (stdinBuffer.length >= 4) {
    const len = stdinBuffer.readUInt32LE(0);
    if (len === 0 || len > 16 * 1024 * 1024) {
      stdinBuffer = Buffer.alloc(0);
      return;
    }
    if (stdinBuffer.length < 4 + len) {
      return;
    }
    const payload = stdinBuffer.subarray(4, 4 + len).toString('utf8');
    stdinBuffer = stdinBuffer.subarray(4 + len);
    try {
      const parsed = JSON.parse(payload);
      handleMessageFromExtension(parsed);
    } catch {
      // Ignore malformed native messaging payload
    }
  }
}

function scheduleReconnect() {
  if (stdinEnded || reconnectTimer) return;
  const delay = reconnectDelay;
  reconnectDelay = Math.min(reconnectDelay * 2, RECONNECT_MAX_MS);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectPipe();
  }, delay);
  reconnectTimer.unref();
}

function connectPipe() {
  if (stdinEnded || pipeSocket) return;
  const socket = net.createConnection(PIPE_PATH);
  pipeSocket = socket;
  pipeBuffer = Buffer.alloc(0);

  socket.on('connect', () => {
    reconnectDelay = RECONNECT_MIN_MS;
    writeNativeMessage({ type: 'bridge_status', connected: true, ts: Date.now() });
    if (lastRegisterPayload) {
      sendToPipe(lastRegisterPayload);
    }
  });

  socket.on('data', (chunk) => {
    pipeBuffer = Buffer.concat([pipeBuffer, chunk]);
    let nlIdx;
    while ((nlIdx = pipeBuffer.indexOf(0x0a)) !== -1) {
      const line = pipeBuffer.subarray(0, nlIdx).toString('utf8').trim();
      pipeBuffer = pipeBuffer.subarray(nlIdx + 1);
      if (!line) continue;
      try {
        const msg = JSON.parse(line);
        writeNativeMessage(msg);
      } catch {
        // Ignore malformed pipe frame
      }
    }
  });

  const handleDisconnect = () => {
    if (pipeSocket === socket) {
      pipeSocket = null;
      writeNativeMessage({ type: 'bridge_status', connected: false, ts: Date.now() });
      scheduleReconnect();
    }
  };

  socket.on('error', handleDisconnect);
  socket.on('close', handleDisconnect);
}

function shutdown(code = 0) {
  stdinEnded = true;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (pipeSocket && !pipeSocket.destroyed) {
    try {
      pipeSocket.end();
    } catch {}
    pipeSocket = null;
  }
  process.exit(code);
}

process.stdin.on('data', (chunk) => {
  stdinBuffer = Buffer.concat([stdinBuffer, chunk]);
  consumeStdin();
});

process.stdin.on('end', () => shutdown(0));
process.stdin.on('close', () => shutdown(0));
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

connectPipe();
