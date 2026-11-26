#!/usr/bin/env node
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const CHROME_EXT_DIR = path.join(REPO_ROOT, 'extension');
const FIREFOX_MANIFEST_PATH = path.join(REPO_ROOT, 'firefox-extension', 'manifest.json');

const PIPE_PREFIX = process.env.AG_OPERATOR_PIPE_PREFIX || 'antigravity-operator';
export const BROKER_PIPE_PATH = `\\\\.\\pipe\\${PIPE_PREFIX}-broker`;
export const CHROME_PIPE_PATH = `\\\\.\\pipe\\${PIPE_PREFIX}-chrome`;
export const FIREFOX_PIPE_PATH = `\\\\.\\pipe\\${PIPE_PREFIX}-firefox`;
export const BROKER_VERSION = 1;

const IDLE_EXIT_MS = 60000;

class NativeBrowserBridge {
  constructor(browser, pipePath, installHint, onExtensionTabs, onDropCallback) {
    this.browser = browser;
    this.label = browser === 'firefox' ? 'Firefox' : 'Chrome';
    this.pipePath = pipePath;
    this.installHint = installHint;
    this.onExtensionTabs = onExtensionTabs;
    this.onDropCallback = onDropCallback;
    this.server = null;
    this.client = null;
    this.buffer = Buffer.alloc(0);
    this.nextId = 1;
    this.pending = new Map();
    this.extensionInfo = null;
    this.lastSeenAt = null;
  }

  start() {
    if (this.server) return;
    this.server = net.createServer((socket) => {
      if (this.client && !this.client.destroyed) {
        try {
          this.client.destroy();
        } catch {}
      }
      this.client = socket;
      this.buffer = Buffer.alloc(0);
      this.lastSeenAt = new Date().toISOString();

      socket.on('data', (chunk) => {
        this.buffer = Buffer.concat([this.buffer, chunk]);
        let nlIdx;
        while ((nlIdx = this.buffer.indexOf(0x0a)) !== -1) {
          const line = this.buffer.subarray(0, nlIdx).toString('utf8').trim();
          this.buffer = this.buffer.subarray(nlIdx + 1);
          if (!line) continue;
          try {
            const msg = JSON.parse(line);
            this.#handleIncoming(msg);
          } catch {}
        }
      });

      const onDrop = () => {
        if (this.client === socket) {
          this.client = null;
        }
        for (const [id, entry] of this.pending.entries()) {
          clearTimeout(entry.timer);
          entry.reject(new Error(`${this.label} Native Host desconectado durante la operación.`));
          this.pending.delete(id);
        }
        if (this.onDropCallback) this.onDropCallback();
      };

      socket.on('error', onDrop);
      socket.on('close', onDrop);
    });

    this.server.on('error', (err) => {
      process.stderr.write(`[antigravity-operator-broker] ${this.browser} pipe error: ${err.message}\n`);
    });

    this.server.listen(this.pipePath);
  }

  #handleIncoming(msg) {
    this.lastSeenAt = new Date().toISOString();
    if (msg.type === 'register') {
      this.extensionInfo = {
        extensionId: msg.extensionId,
        version: msg.version,
        browser: msg.browser || this.browser,
        ts: msg.ts
      };
      return;
    }
    if (msg.id != null && this.pending.has(msg.id)) {
      const entry = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      clearTimeout(entry.timer);
      if (msg.type === 'bridge_error' || msg.ok === false) {
        entry.reject(new Error(msg.error || `Error desconocido en extensión ${this.label}`));
      } else {
        if (Array.isArray(msg.result?.tabs) && this.onExtensionTabs) {
          this.onExtensionTabs(this.browser, msg.result.tabs);
        }
        entry.resolve(msg.result);
      }
    }
  }

  isConnected() {
    return Boolean(this.client && !this.client.destroyed && this.client.writable);
  }

  getSummary() {
    return {
      browser: this.browser,
      pipePath: this.pipePath,
      serverListening: Boolean(this.server && this.server.listening),
      clientConnected: this.isConnected(),
      extensionInfo: this.extensionInfo,
      lastSeenAt: this.lastSeenAt
    };
  }

  request(cmd, params = {}, timeoutMs = 25000) {
    if (!this.isConnected()) {
      throw new Error(`La extensión ${this.label} "Antigravity Operator" no está conectada al puente nativo. ${this.installHint}`);
    }
    const id = `${this.browser[0]}_${this.nextId++}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`Timeout (${timeoutMs}ms) esperando respuesta de ${this.label} para "${cmd}".`));
        }
      }, timeoutMs);

      this.pending.set(id, { resolve, reject, timer });
      try {
        this.client.write(`${JSON.stringify({ id, cmd, params })}\n`);
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err);
      }
    });
  }

  async shutdown() {
    for (const [id, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      entry.reject(new Error('Broker shutting down'));
      this.pending.delete(id);
    }
    if (this.client && !this.client.destroyed) {
      try {
        this.client.destroy();
      } catch {}
      this.client = null;
    }
    if (this.server) {
      await new Promise((resolve) => {
        try {
          this.server.close(() => resolve());
        } catch {
          resolve();
        }
      });
      this.server = null;
    }
  }
}

class BrokerCoordinator {
  constructor() {
    this.clients = new Set();
    this.tabOwners = new Map(); // "<browser>:<tabId>" -> { clientId, createdAt }
    this.tabQueues = new Map(); // "<browser>:<tabId>" -> Promise
    this.idleTimer = null;
    this.brokerServer = null;

    this.bridges = {
      chrome: new NativeBrowserBridge(
        'chrome',
        CHROME_PIPE_PATH,
        `Verifica que cargaste ${CHROME_EXT_DIR} en chrome://extensions.`,
        (browser, tabs) => this.#syncTabs(browser, tabs),
        () => this.#touchIdle()
      ),
      firefox: new NativeBrowserBridge(
        'firefox',
        FIREFOX_PIPE_PATH,
        `Cárguela en about:debugging#/runtime/this-firefox ("Cargar complemento temporal...") apuntando a ${FIREFOX_MANIFEST_PATH}.`,
        (browser, tabs) => this.#syncTabs(browser, tabs),
        () => this.#touchIdle()
      )
    };
  }

  #tabKey(browser, tabId) {
    return `${browser}:${tabId}`;
  }

  #syncTabs(browser, tabs) {
    const alive = new Set(tabs.map((t) => t.id));
    for (const key of Array.from(this.tabOwners.keys())) {
      if (!key.startsWith(`${browser}:`)) continue;
      const tabId = Number(key.slice(browser.length + 1));
      if (!alive.has(tabId)) {
        this.tabOwners.delete(key);
        this.tabQueues.delete(key);
      }
    }
  }

  #getClientOwnedTabIds(browser, clientId) {
    const ids = [];
    for (const [key, meta] of this.tabOwners.entries()) {
      if (key.startsWith(`${browser}:`) && meta.clientId === clientId) {
        ids.push(Number(key.slice(browser.length + 1)));
      }
    }
    return ids;
  }

  #enqueueTabOp(browser, tabId, fn) {
    if (typeof tabId !== 'number') return fn();
    const key = this.#tabKey(browser, tabId);
    const prev = this.tabQueues.get(key) || Promise.resolve();
    const next = prev.then(fn, fn);
    const cleanup = next.catch(() => {}).finally(() => {
      if (this.tabQueues.get(key) === cleanup) {
        this.tabQueues.delete(key);
      }
    });
    this.tabQueues.set(key, cleanup);
    return next;
  }

  #touchIdle() {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    if (this.clients.size > 0 || this.bridges.chrome.isConnected() || this.bridges.firefox.isConnected()) {
      return;
    }
    this.idleTimer = setTimeout(async () => {
      if (this.clients.size === 0 && !this.bridges.chrome.isConnected() && !this.bridges.firefox.isConnected()) {
        await this.shutdown();
        process.exit(0);
      }
    }, IDLE_EXIT_MS);
    this.idleTimer.unref();
  }

  #decorateResult(browser, clientId, res) {
    if (!res || typeof res !== 'object') return res;
    if (Array.isArray(res.tabs)) {
      res.tabs = res.tabs.map((t) => {
        const owner = this.tabOwners.get(this.#tabKey(browser, t.id))?.clientId || t.ownerClientId || null;
        return {
          ...t,
          owned: Boolean(t.owned || owner),
          ownerClientId: owner,
          ownedByMe: owner ? owner === clientId : false
        };
      });
      res.ownedTabIds = this.#getClientOwnedTabIds(browser, clientId);
    }
    if (res.tab && typeof res.tab.id === 'number') {
      const owner = this.tabOwners.get(this.#tabKey(browser, res.tab.id))?.clientId || res.tab.ownerClientId || null;
      res.tab = {
        ...res.tab,
        owned: Boolean(res.tab.owned || owner),
        ownerClientId: owner,
        ownedByMe: owner ? owner === clientId : false
      };
    }
    return res;
  }

  async #resolveImplicitTabId(bridge, browser, clientId, cmd) {
    const ownedIds = this.#getClientOwnedTabIds(browser, clientId);
    if (ownedIds.length > 0) {
      const status = await bridge.request('status', {}, 8000);
      const aliveSet = new Set((status?.tabs || []).map((t) => t.id));
      for (let i = ownedIds.length - 1; i >= 0; i--) {
        if (aliveSet.has(ownedIds[i])) return ownedIds[i];
      }
    }

    if (cmd === 'close_tab') {
      throw new Error(`No hay pestaña abierta por esta sesión de agente en ${bridge.label}. Pasa tab_id explícito si necesitas cerrar otra pestaña.`);
    }

    const status = await bridge.request('status', {}, 8000);
    const tabs = status?.tabs || [];
    const activeNonOther = tabs.find((t) => t.active && !this.tabOwners.has(this.#tabKey(browser, t.id)));
    if (activeNonOther) return activeNonOther.id;
    const anyNonOther = tabs.find((t) => !this.tabOwners.has(this.#tabKey(browser, t.id)));
    if (anyNonOther) return anyNonOther.id;
    if (tabs.length > 0) return tabs[0].id;
    throw new Error(`No hay pestañas abiertas en ${bridge.label}`);
  }

  async handleClientMessage(msg) {
    if (msg.type === 'broker_ping') {
      return {
        ok: true,
        brokerVersion: BROKER_VERSION,
        pid: process.pid,
        clients: this.clients.size,
        chromeConnected: this.bridges.chrome.isConnected(),
        firefoxConnected: this.bridges.firefox.isConnected()
      };
    }

    if (msg.type === 'broker_shutdown') {
      setTimeout(() => {
        this.shutdown().then(() => process.exit(0));
      }, 30);
      return { ok: true, shuttingDown: true };
    }

    const browser = msg.browser === 'firefox' ? 'firefox' : 'chrome';
    const bridge = this.bridges[browser];
    const clientId = msg.clientId || 'default';

    if (msg.type === 'bridge_status') {
      const summary = bridge.getSummary();
      if (!summary.clientConnected) {
        return { connected: false, bridge: summary, installHint: bridge.installHint };
      }
      const res = await bridge.request('status', { client_id: clientId }, 8000);
      return {
        connected: true,
        bridge: summary,
        ...this.#decorateResult(browser, clientId, res)
      };
    }

    if (msg.type === 'bridge_request') {
      const { cmd, params = {}, timeoutMs = 25000 } = msg;
      const forwardParams = { ...params, client_id: clientId };

      if (cmd === 'open') {
        const res = await bridge.request('open', forwardParams, timeoutMs);
        if (res?.tab?.id != null) {
          this.tabOwners.set(this.#tabKey(browser, res.tab.id), { clientId, createdAt: Date.now() });
        }
        return this.#decorateResult(browser, clientId, res);
      }

      if (['snapshot', 'act', 'close_tab', 'detach'].includes(cmd)) {
        if (forwardParams.tab_id == null && cmd !== 'detach') {
          forwardParams.tab_id = await this.#resolveImplicitTabId(bridge, browser, clientId, cmd);
        }

        if (cmd === 'close_tab' && forwardParams.tab_id != null) {
          const owner = this.tabOwners.get(this.#tabKey(browser, forwardParams.tab_id))?.clientId;
          if (owner && owner !== clientId && !forwardParams.force) {
            throw new Error(
              `La pestaña ${forwardParams.tab_id} fue abierta por otra sesión (${owner}). Pasa force=true solo si el usuario pidió cerrarla.`
            );
          }
        }

        return await this.#enqueueTabOp(browser, forwardParams.tab_id, async () => {
          const res = await bridge.request(cmd, forwardParams, timeoutMs);
          if (cmd === 'close_tab' && res?.closed && forwardParams.tab_id != null) {
            this.tabOwners.delete(this.#tabKey(browser, forwardParams.tab_id));
          }
          return this.#decorateResult(browser, clientId, res);
        });
      }

      const res = await bridge.request(cmd, forwardParams, timeoutMs);
      return this.#decorateResult(browser, clientId, res);
    }

    throw new Error(`Acción de broker desconocida: ${msg.type}`);
  }

  start() {
    this.brokerServer = net.createServer((socket) => {
      this.clients.add(socket);
      if (this.idleTimer) {
        clearTimeout(this.idleTimer);
        this.idleTimer = null;
      }

      let buf = Buffer.alloc(0);
      socket.on('data', (chunk) => {
        buf = Buffer.concat([buf, chunk]);
        let nlIdx;
        while ((nlIdx = buf.indexOf(0x0a)) !== -1) {
          const line = buf.subarray(0, nlIdx).toString('utf8').trim();
          buf = buf.subarray(nlIdx + 1);
          if (!line) continue;
          let req;
          try {
            req = JSON.parse(line);
          } catch {
            continue;
          }
          const reqId = req.reqId;
          this.handleClientMessage(req)
            .then((result) => {
              if (!socket.destroyed && socket.writable) {
                socket.write(`${JSON.stringify({ reqId, ok: true, result })}\n`);
              }
            })
            .catch((err) => {
              if (!socket.destroyed && socket.writable) {
                socket.write(`${JSON.stringify({ reqId, ok: false, error: err?.message || String(err) })}\n`);
              }
            });
        }
      });

      const drop = () => {
        this.clients.delete(socket);
        this.#touchIdle();
      };
      socket.on('close', drop);
      socket.on('error', drop);
    });

    this.brokerServer.on('error', (err) => {
      if (err.code === 'EADDRINUSE') {
        // Another broker already owns the pipe
        process.exit(0);
      }
      process.stderr.write(`[antigravity-operator-broker] server error: ${err.message}\n`);
      process.exit(1);
    });

    this.brokerServer.listen(BROKER_PIPE_PATH, () => {
      this.bridges.chrome.start();
      this.bridges.firefox.start();
      this.#touchIdle();
    });
  }

  async shutdown() {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    for (const sock of this.clients) {
      try {
        sock.destroy();
      } catch {}
    }
    this.clients.clear();
    await Promise.allSettled([this.bridges.chrome.shutdown(), this.bridges.firefox.shutdown()]);
    if (this.brokerServer) {
      await new Promise((resolve) => {
        try {
          this.brokerServer.close(() => resolve());
        } catch {
          resolve();
        }
      });
      this.brokerServer = null;
    }
  }
}

const coordinator = new BrokerCoordinator();
coordinator.start();

process.on('SIGINT', async () => {
  await coordinator.shutdown();
  process.exit(0);
});
process.on('SIGTERM', async () => {
  await coordinator.shutdown();
  process.exit(0);
});
