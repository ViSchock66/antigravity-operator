#!/usr/bin/env node
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { PlaywrightFallbackEngine } from './playwright-fallback.mjs';
import { resolveFormatOptions, shouldAutoEscalateVisual, UltraStateStore } from './ultra-formatter.mjs';

const ultraStore = new UltraStateStore();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const DRIVER_SOURCE_PATH = path.join(REPO_ROOT, 'native', 'DesktopDriver.cs');
const DRIVER_PATH = path.join(REPO_ROOT, 'native', 'DesktopDriver.exe');
const CHROME_EXT_DIR = path.join(REPO_ROOT, 'extension');
const FIREFOX_MANIFEST_PATH = path.join(REPO_ROOT, 'firefox-extension', 'manifest.json');
const BROKER_PATH = path.resolve(__dirname, 'pipe-broker.mjs');
const CSC_CANDIDATES = [
  'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe',
  'C:\\Windows\\Microsoft.NET\\Framework\\v4.0.30319\\csc.exe'
];
const PIPE_PREFIX = process.env.AG_OPERATOR_PIPE_PREFIX || 'antigravity-operator';
const BROKER_PIPE_PATH = `\\\\.\\pipe\\${PIPE_PREFIX}-broker`;
const EXPECTED_BROKER_VERSION = 1;
const SESSION_ID = `ag_${process.pid}_${Math.random().toString(36).slice(2, 8)}`;

function findCscCompiler() {
  if (process.platform !== 'win32') return null;
  for (const candidate of CSC_CANDIDATES) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function ensureDesktopDriverCompiled() {
  if (process.platform !== 'win32') {
    throw new Error('operator_desktop_* requires Windows 10/11.');
  }
  const hasExe = existsSync(DRIVER_PATH);
  const hasSrc = existsSync(DRIVER_SOURCE_PATH);
  if (hasExe && (!hasSrc || statSync(DRIVER_PATH).mtimeMs >= statSync(DRIVER_SOURCE_PATH).mtimeMs)) {
    return DRIVER_PATH;
  }
  if (!hasSrc) {
    if (hasExe) return DRIVER_PATH;
    throw new Error(`DesktopDriver.exe and DesktopDriver.cs not found under ${path.dirname(DRIVER_PATH)}`);
  }

  const csc = findCscCompiler();
  if (!csc) {
    if (hasExe) return DRIVER_PATH;
    throw new Error(
      `DesktopDriver.exe not found at ${DRIVER_PATH} and csc.exe (.NET Framework 4.x) was not found. Run scripts/setup-windows.ps1 to build it.`
    );
  }

  const frameworkDir = path.dirname(csc);
  const wpfDir = path.join(frameworkDir, 'WPF');
  const args = [
    '/nologo',
    '/optimize+',
    '/target:exe',
    `/out:${DRIVER_PATH}`,
    '/r:System.dll',
    '/r:System.Drawing.dll',
    '/r:System.Windows.Forms.dll',
    '/r:System.Web.Extensions.dll',
    `/r:${path.join(wpfDir, 'UIAutomationClient.dll')}`,
    `/r:${path.join(wpfDir, 'UIAutomationTypes.dll')}`,
    `/r:${path.join(wpfDir, 'WindowsBase.dll')}`,
    DRIVER_SOURCE_PATH
  ];

  try {
    execFileSync(csc, args, { windowsHide: true, encoding: 'utf8' });
    process.stderr.write(`[antigravity-operator] Compiled native DesktopDriver.exe via csc.exe\n`);
  } catch (err) {
    if (hasExe) {
      // Another session may currently hold DesktopDriver.exe open; reuse the existing binary cleanly.
      process.stderr.write(`[antigravity-operator] Reusing existing DesktopDriver.exe (compile skipped: ${err.message})\n`);
      return DRIVER_PATH;
    }
    throw new Error(`Failed to compile DesktopDriver.cs via csc.exe: ${err.stderr || err.message}`);
  }
  return DRIVER_PATH;
}

const pwFallback = new PlaywrightFallbackEngine({ sessionId: SESSION_ID });

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

class SharedBrokerClient {
  constructor(pipePath) {
    this.pipePath = pipePath;
    this.socket = null;
    this.buffer = Buffer.alloc(0);
    this.nextReqId = 1;
    this.pending = new Map();
    this.connectPromise = null;
    this.closing = false;
  }

  async ensureConnected() {
    if (this.closing) throw new Error('MCP server shutting down');
    if (this.socket && !this.socket.destroyed && this.socket.writable) return this.socket;
    if (this.connectPromise) return this.connectPromise;

    this.connectPromise = (async () => {
      let spawned = false;
      for (let attempt = 0; attempt < 25; attempt++) {
        try {
          const sock = await this.#tryConnect();
          this.socket = sock;
          try {
            const ping = await this.sendRaw({ type: 'broker_ping' }, 3000);
            if ((ping?.brokerVersion || 0) < EXPECTED_BROKER_VERSION) {
              await this.sendRaw({ type: 'broker_shutdown' }, 2000).catch(() => {});
              this.disconnect();
              await sleep(100);
              this.#spawnBroker();
              spawned = true;
              continue;
            }
          } catch {}
          return sock;
        } catch {
          if (!spawned) {
            this.#spawnBroker();
            spawned = true;
          }
          await sleep(80);
        }
      }
      throw new Error('No se pudo conectar con antigravity-operator pipe-broker.');
    })();

    try {
      return await this.connectPromise;
    } finally {
      this.connectPromise = null;
    }
  }

  #spawnBroker() {
    const child = spawn(process.execPath, [BROKER_PATH], {
      detached: true,
      windowsHide: true,
      stdio: 'ignore',
      env: { ...process.env }
    });
    child.unref();
  }

  #tryConnect() {
    return new Promise((resolve, reject) => {
      const sock = net.createConnection(this.pipePath);
      let settled = false;
      const onErr = (err) => {
        if (!settled) {
          settled = true;
          try {
            sock.destroy();
          } catch {}
          reject(err);
        }
      };
      sock.once('error', onErr);
      sock.once('connect', () => {
        if (settled) return;
        settled = true;
        sock.removeListener('error', onErr);
        this.buffer = Buffer.alloc(0);

        sock.on('data', (chunk) => {
          this.buffer = Buffer.concat([this.buffer, chunk]);
          let nlIdx;
          while ((nlIdx = this.buffer.indexOf(0x0a)) !== -1) {
            const line = this.buffer.subarray(0, nlIdx).toString('utf8').trim();
            this.buffer = this.buffer.subarray(nlIdx + 1);
            if (!line) continue;
            try {
              const msg = JSON.parse(line);
              const entry = this.pending.get(msg.reqId);
              if (entry) {
                this.pending.delete(msg.reqId);
                clearTimeout(entry.timer);
                if (msg.ok) entry.resolve(msg.result);
                else entry.reject(new Error(msg.error || 'Error desconocido del broker'));
              }
            } catch {}
          }
        });

        const drop = () => {
          if (this.socket === sock) this.socket = null;
          for (const [reqId, entry] of this.pending.entries()) {
            clearTimeout(entry.timer);
            entry.reject(new Error('Conexión con broker cerrada durante la operación.'));
            this.pending.delete(reqId);
          }
        };
        sock.on('close', drop);
        sock.on('error', drop);
        resolve(sock);
      });
    });
  }

  async send(payload, timeoutMs = 25000) {
    await this.ensureConnected();
    return await this.sendRaw(payload, timeoutMs);
  }

  sendRaw(payload, timeoutMs = 25000) {
    if (!this.socket || this.socket.destroyed || !this.socket.writable) {
      return Promise.reject(new Error('Broker socket no conectado'));
    }
    const reqId = `r_${this.nextReqId++}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.has(reqId)) {
          this.pending.delete(reqId);
          reject(new Error(`Timeout (${timeoutMs}ms) esperando al broker (${payload.cmd || payload.type}).`));
        }
      }, timeoutMs);
      this.pending.set(reqId, { resolve, reject, timer });
      try {
        this.socket.write(`${JSON.stringify({ ...payload, reqId, clientId: SESSION_ID })}\n`);
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(reqId);
        reject(err);
      }
    });
  }

  disconnect() {
    for (const [reqId, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      entry.reject(new Error('MCP server shutting down'));
      this.pending.delete(reqId);
    }
    if (this.socket && !this.socket.destroyed) {
      try {
        this.socket.destroy();
      } catch {}
      this.socket = null;
    }
  }
}

const brokerClient = new SharedBrokerClient(BROKER_PIPE_PATH);

class BrowserBridgeAdapter {
  constructor(browser, label, installHint) {
    this.browser = browser;
    this.label = label;
    this.installHint = installHint;
  }

  async getStatus() {
    return await brokerClient.send({ type: 'bridge_status', browser: this.browser }, 10000);
  }

  async request(cmd, params = {}, timeoutMs = 25000) {
    return await brokerClient.send(
      {
        type: 'bridge_request',
        browser: this.browser,
        cmd,
        params,
        timeoutMs
      },
      timeoutMs + 2000
    );
  }
}

const chromeBridge = new BrowserBridgeAdapter(
  'chrome',
  'Chrome',
  `Verifica que cargaste ${CHROME_EXT_DIR} en chrome://extensions.`
);

const firefoxBridge = new BrowserBridgeAdapter(
  'firefox',
  'Firefox',
  `Cárguela en about:debugging#/runtime/this-firefox ("Cargar complemento temporal...") apuntando a ${FIREFOX_MANIFEST_PATH}.`
);

const BROWSER_BRIDGES = {
  chrome: chromeBridge,
  firefox: firefoxBridge
};

const PERSONAL_BROWSER_EXES = {
  chrome: [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
  ],
  firefox: [
    'C:\\Program Files\\Mozilla Firefox\\firefox.exe',
    'C:\\Program Files (x86)\\Mozilla Firefox\\firefox.exe'
  ]
};

function findPersonalBrowserExe(browser) {
  for (const candidate of PERSONAL_BROWSER_EXES[browser] || []) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

async function ensurePersonalBrowserConnected(bridge, { minimized = false } = {}) {
  try {
    const st = await bridge.getStatus();
    if (st?.connected) return true;
  } catch {}

  const exe = findPersonalBrowserExe(bridge.browser);
  if (!exe) return false;

  try {
    if (minimized) {
      const psCmd = `Start-Process -FilePath '${exe.replace(/'/g, "''")}' -WindowStyle Minimized`;
      const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psCmd], {
        detached: true,
        windowsHide: true,
        stdio: 'ignore'
      });
      child.unref();
    } else {
      const child = spawn(exe, [], {
        detached: true,
        windowsHide: false,
        stdio: 'ignore'
      });
      child.unref();
    }
  } catch {
    return false;
  }

  for (let i = 0; i < 35; i++) {
    await sleep(350);
    try {
      const st = await bridge.getStatus();
      if (st?.connected) return true;
    } catch {}
  }
  return false;
}

function createBrowserTools(prefix, label) {
  const actEnum = [
    'click',
    'click_element',
    'click_selector',
    'click_text',
    'type',
    'upload_file',
    'handle_dialog',
    'set_download_dir',
    'key',
    'scroll',
    'navigate',
    'wait',
    'eval',
    'detach',
    'handoff',
    'reveal_tab',
    'group_tabs',
    'ungroup_tabs'
  ];
  const groupActionProps = {
    tab_ids: {
      type: 'array',
      items: { type: 'number' },
      description: `For group_tabs/ungroup_tabs: ${label} tab IDs to group or ungroup (defaults to target tab_id when omitted).`
    },
    group_id: {
      type: 'number',
      description: `For group_tabs/ungroup_tabs: existing ${label} tab group ID to add tabs to, update, or ungroup.`
    },
    title: {
      type: 'string',
      description: `For group_tabs: label shown on the native ${label} tab group.`
    },
    color: {
      type: 'string',
      enum: ['grey', 'blue', 'red', 'yellow', 'green', 'pink', 'purple', 'cyan', 'orange'],
      description: `For group_tabs: native ${label} tab group color.`
    },
    collapsed: {
      type: 'boolean',
      description: `For group_tabs: whether the ${label} tab group should be collapsed.`
    },
    window_id: {
      type: 'number',
      description: `For group_tabs: optional target ${label} windowId when creating a new group.`
    }
  };

  return [
    {
      name: `operator_${prefix}_status`,
      description: `Check ${label} extension bridge and private Playwright headless fallback status, listing open tabs and native tab groups without stealing focus.`,
      inputSchema: { type: 'object', properties: {} }
    },
    {
      name: `operator_${prefix}_open`,
      description: `Open a URL in the user's personal ${label} session or private headless Playwright fallback. Set for_user=true (and engine="extension") whenever the user asks to open or leave tabs open to view or interact with.`,
      inputSchema: {
        type: 'object',
        required: ['url'],
        properties: {
          url: { type: 'string', description: 'Target URL to open.' },
          active: { type: 'boolean', default: false, description: 'Keep false during background agent work; set true (with for_user=true) to focus the tab for the user.' },
          for_user: {
            type: 'boolean',
            default: false,
            description: 'Set true when opening or leaving tabs for the user to view/interact with. Forces real browser extension (never headless Playwright), ensures browser window is visible (not minimized), and detaches debugger banner.'
          },
          ensure_window_visible: {
            type: 'boolean',
            default: false,
            description: 'If true, restores the browser window from minimized to normal state.'
          },
          engine: {
            type: 'string',
            enum: ['auto', 'extension', 'playwright'],
            default: 'auto',
            description: 'auto uses real browser extension first and falls back to private Playwright headless if disconnected; extension forces the user personal browser (auto-launches it if closed); playwright forces isolated headless engine (never use playwright when leaving tabs for the user).'
          },
          wait_ms: { type: 'number', default: 1000 },
          format: {
            type: 'string',
            enum: ['auto', 'ultra', 'full'],
            default: 'auto',
            description: 'auto (default): compact Ultra-Token Markdown (~400-900 tok, no screenshot) with automatic visual screenshot escalation on canvas/empty pages; ultra: strict Ultra-Token Markdown; full: complete raw JSON with pixel rects/selectors and screenshot by default.'
          },
          viewport_only: {
            type: 'boolean',
            description: 'Filter DOM elements to viewport (+150px margin). Defaults to true in auto/ultra mode.'
          },
          max_chars: {
            type: 'number',
            default: 3500,
            description: 'Character budget for Ultra-Token Markdown output.'
          },
          include_screenshot: {
            type: 'boolean',
            description: 'Attach inline JPEG screenshot. Defaults to false in auto/ultra (auto-enabled on visual/canvas pages in auto) and true in full.'
          },
          quality: { type: 'number', default: 70 },
          max_elements: { type: 'number', default: 45 },
          max_text_chars: { type: 'number', default: 4000 },
          detach: { type: 'boolean', default: false, description: 'Detach Chrome debugger immediately after reading to clear yellow banner.' },
          auto_detach_ms: { type: 'number', default: 60000, description: 'Auto-detach idle Chrome debugger after ms (0 disables).' }
        }
      }
    },
    {
      name: `operator_${prefix}_snapshot`,
      description: `Capture compact interactive elements (including iframes), page text, and optional inline JPEG screenshot from an existing ${label} or Playwright fallback tab without focusing it.`,
      inputSchema: {
        type: 'object',
        properties: {
          tab_id: { type: 'number', description: `Tab ID (extension tab or >=900000 Playwright fallback tab). Omit to use latest owned or active tab.` },
          engine: { type: 'string', enum: ['auto', 'extension', 'playwright'], default: 'auto' },
          format: {
            type: 'string',
            enum: ['auto', 'ultra', 'full'],
            default: 'auto',
            description: 'auto (default): compact Ultra-Token Markdown with automatic visual escalation; ultra: strict Ultra-Token Markdown; full: complete raw JSON with pixel rects and screenshot.'
          },
          viewport_only: {
            type: 'boolean',
            description: 'Filter DOM elements to viewport (+150px margin). Defaults to true in auto/ultra mode.'
          },
          max_chars: {
            type: 'number',
            default: 3500,
            description: 'Character budget for Ultra-Token Markdown output.'
          },
          include_screenshot: {
            type: 'boolean',
            description: 'Attach inline JPEG screenshot. Defaults to false in auto/ultra and true in full.'
          },
          quality: { type: 'number', default: 70 },
          max_elements: { type: 'number', default: 50 },
          max_text_chars: { type: 'number', default: 4000 },
          detach: { type: 'boolean', default: false }
        }
      }
    },
    {
      name: `operator_${prefix}_act`,
      description: `Execute a batch of actions (click, click_element, click_selector, click_text, type, upload_file, handle_dialog, set_download_dir, key, scroll, navigate, wait, eval, detach, handoff, reveal_tab, group_tabs, ungroup_tabs) in a ${label} or Playwright tab and return an updated DOM/visual snapshot.`,
      inputSchema: {
        type: 'object',
        required: ['actions'],
        properties: {
          tab_id: { type: 'number', description: `Target ${label} or Playwright tab ID.` },
          engine: { type: 'string', enum: ['auto', 'extension', 'playwright'], default: 'auto' },
          actions: {
            type: 'array',
            items: {
              type: 'object',
              required: ['type'],
              properties: {
                type: {
                  type: 'string',
                  enum: actEnum
                },
                active: { type: 'boolean', description: 'For handoff/reveal_tab: whether to focus the tab.' },
                detach: { type: 'boolean', description: 'For reveal_tab: whether to detach Chrome debugger (default true).' },
                x: { type: 'number' },
                y: { type: 'number' },
                index: { type: 'number' },
                ref: { type: 'number', description: 'Element reference ID [N] from Ultra-Token snapshot (alias of index).' },
                selector: { type: 'string' },
                text: { type: 'string' },
                files: {
                  oneOf: [
                    { type: 'string' },
                    { type: 'array', items: { type: 'string' } }
                  ],
                  description: 'Local file path(s) for upload_file.'
                },
                accept: { type: 'boolean', default: true },
                prompt_text: { type: 'string' },
                path: { type: 'string', description: 'Download directory path for set_download_dir.' },
                button: { type: 'string', enum: ['left', 'right', 'middle'], default: 'left' },
                click_count: { type: 'number', default: 1 },
                clear: { type: 'boolean', default: false },
                press_enter: { type: 'boolean', default: false },
                key: { type: 'string' },
                modifiers: { type: 'array', items: { type: 'string' } },
                dx: { type: 'number' },
                dy: { type: 'number' },
                url: { type: 'string' },
                ms: { type: 'number' },
                wait_ms: { type: 'number' },
                script: { type: 'string' },
                ...groupActionProps
              }
            }
          },
          wait_after_ms: { type: 'number', default: 400 },
          format: {
            type: 'string',
            enum: ['auto', 'ultra', 'full'],
            default: 'auto',
            description: 'auto (default): Ultra-Token Markdown / auto-diff; ultra: strict Ultra-Token Markdown; full: complete raw JSON + screenshot.'
          },
          diff: {
            type: 'boolean',
            description: 'In auto/ultra mode, return compact DOM diff when URL and scroll stay on the same view (default true). Set false to force full ultra snapshot.'
          },
          viewport_only: {
            type: 'boolean',
            description: 'Filter DOM elements to viewport (+150px margin). Defaults to true in auto/ultra mode.'
          },
          max_chars: {
            type: 'number',
            default: 3500,
            description: 'Character budget for Ultra-Token Markdown output.'
          },
          include_snapshot: { type: 'boolean', default: true },
          include_screenshot: {
            type: 'boolean',
            description: 'Attach inline JPEG screenshot. Defaults to false in auto/ultra and true in full.'
          },
          quality: { type: 'number', default: 70 },
          max_elements: { type: 'number', default: 50 },
          max_text_chars: { type: 'number', default: 4000 },
          detach: { type: 'boolean', default: false },
          auto_detach_ms: { type: 'number', default: 60000 },
          for_user: {
            type: 'boolean',
            default: false,
            description: 'Set true on the final step when leaving the tab ready for the user: ensures window is not minimized and detaches debugger.'
          },
          ensure_window_visible: {
            type: 'boolean',
            default: false,
            description: 'If true, restores the browser window from minimized to normal state.'
          },
          active: {
            type: 'boolean',
            default: false,
            description: 'When for_user or ensure_window_visible is true, whether to also activate/focus this tab.'
          }
        }
      }
    },
    {
      name: `operator_${prefix}_close_tab`,
      description: `Close a ${label} or Playwright tab opened by Antigravity (requires force=true to close user-opened tabs).`,
      inputSchema: {
        type: 'object',
        properties: {
          tab_id: { type: 'number' },
          engine: { type: 'string', enum: ['auto', 'extension', 'playwright'], default: 'auto' },
          force: { type: 'boolean', default: false }
        }
      }
    },
    {
      name: `operator_${prefix}_group_tabs`,
      description:
        `Create, name, color, collapse/expand, list, or ungroup native ${label} tab groups 100% silently in the background (no focus stealing, no physical mouse, no debugger banner).`,
      inputSchema: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: ['group', 'update', 'ungroup', 'list'],
            default: 'group',
            description: `group creates a new group or adds tab_ids to group_id (and applies title/color/collapsed); update modifies an existing group_id; ungroup removes tab_ids or all tabs in group_id from their group; list returns existing ${label} tab groups.`
          },
          tab_ids: {
            type: 'array',
            items: { type: 'number' },
            description: `${label} tab IDs to group or ungroup.`
          },
          group_id: {
            type: 'number',
            description: `Existing ${label} tab group ID to add tabs to, update, or ungroup.`
          },
          title: {
            type: 'string',
            description: `Name/label displayed on the ${label} tab group.`
          },
          color: {
            type: 'string',
            enum: ['grey', 'blue', 'red', 'yellow', 'green', 'pink', 'purple', 'cyan', 'orange'],
            description: `Native ${label} tab group color.`
          },
          collapsed: {
            type: 'boolean',
            description: 'Whether the tab group is collapsed (true) or expanded (false).'
          },
          window_id: {
            type: 'number',
            description: `Optional ${label} windowId when creating a new group.`
          }
        }
      }
    }
  ];
}

const TOOLS = [
  {
    name: 'operator_desktop_screenshot',
    description:
      'Capture the screen (DXGI GPU / GDI fallback) or a specific window (PrintWindow / GDI) and return an inline JPEG image plus coordinate metadata. Does not steal focus.',
    inputSchema: {
      type: 'object',
      properties: {
        hwnd: { type: 'number', description: 'Optional window handle (HWND) to capture only that window.' },
        monitor: { type: 'number', default: 0, description: 'Monitor index (0 = primary) when capturing full screen.' },
        mode: { type: 'string', enum: ['auto', 'dxgi', 'window', 'gdi'], default: 'auto', description: 'Capture backend. Use auto (default) or dxgi for DirectX/Vulkan games.' },
        max_width: { type: 'number', default: 1280, description: 'Max image width in pixels for fast inline vision (0 keeps native resolution).' },
        quality: { type: 'number', default: 82, description: 'JPEG quality (30-98).' },
        restore: { type: 'boolean', default: false, description: 'If target HWND is minimized, restore/focus it first.' },
        path: { type: 'string', description: 'Optional path to also save the image file on disk.' }
      }
    }
  },
  {
    name: 'operator_desktop_list_windows',
    description:
      'List all visible non-cloaked desktop windows with HWND, title, process, PID, bounds (x, y, width, height), minimized state, and is_foreground.',
    inputSchema: {
      type: 'object',
      properties: {}
    }
  },
  {
    name: 'operator_desktop_focus_window',
    description: 'Restore (if minimized) and bring a window to the foreground by HWND.',
    inputSchema: {
      type: 'object',
      properties: {
        hwnd: { type: 'number', description: 'Target window HWND from operator_desktop_list_windows.' }
      },
      required: ['hwnd']
    }
  },
  {
    name: 'operator_desktop_act',
    description:
      'Execute one or more desktop/game actions through the persistent daemon with live cursor overlay and optional post-action inline JPEG screenshot ("Act & See"). Supports image-space coordinates matching the last screenshot or raw screen coordinates.',
    inputSchema: {
      type: 'object',
      properties: {
        actions: {
          type: 'array',
          description: 'Ordered list of actions to perform.',
          items: {
            type: 'object',
            properties: {
              type: {
                type: 'string',
                enum: ['focus', 'move', 'move_rel', 'click', 'double_click', 'right_click', 'drag', 'scroll', 'key', 'type', 'wait']
              },
              hwnd: { type: 'number', description: 'For focus: target HWND.' },
              x: { type: 'number', description: 'Target X coordinate.' },
              y: { type: 'number', description: 'Target Y coordinate.' },
              dx: { type: 'number', description: 'For move_rel (3D camera delta) or horizontal scroll.' },
              dy: { type: 'number', description: 'For move_rel (3D camera delta).' },
              steps: { type: 'number', description: 'Interpolation steps for move_rel.' },
              from_x: { type: 'number' },
              from_y: { type: 'number' },
              to_x: { type: 'number' },
              to_y: { type: 'number' },
              button: { type: 'string', enum: ['left', 'right', 'middle'] },
              count: { type: 'number' },
              delta: { type: 'number', description: 'Vertical wheel scroll delta (e.g. 120 up, -120 down).' },
              key: { type: 'string', description: 'Key or chord, e.g. "W", "Space", "Escape", "Ctrl+S", "Alt+Tab". Uses hardware scan codes for games.' },
              hold_ms: { type: 'number', description: 'How long to hold key(s) in ms (default 50). Useful for movement keys in games.' },
              text: { type: 'string', description: 'Unicode text to type.' },
              delay_ms: { type: 'number', description: 'Delay between characters in ms.' },
              ms: { type: 'number', description: 'For wait: pause duration in ms.' },
              coord_space: { type: 'string', enum: ['image', 'screen'] }
            },
            required: ['type']
          }
        },
        coord_space: {
          type: 'string',
          enum: ['image', 'screen'],
          default: 'image',
          description: 'Default coordinate space: "image" scales from last screenshot dimensions; "screen" uses raw physical pixels / UIA bounds.'
        },
        label: { type: 'string', description: 'Short status text shown in the overlay pill.' },
        capture_after: { type: 'boolean', default: true, description: 'Capture and return an inline JPEG frame after actions complete.' },
        settle_ms: { type: 'number', default: 120, description: 'Wait time before post-action capture (ms).' },
        hwnd: { type: 'number', description: 'Optional HWND to capture after actions (omit to capture screen/monitor).' },
        monitor: { type: 'number', default: 0 },
        max_width: { type: 'number', default: 1280 },
        mode: { type: 'string', enum: ['auto', 'dxgi', 'window', 'gdi'], default: 'auto' }
      },
      required: ['actions']
    }
  },
  {
    name: 'operator_desktop_ui_tree',
    description:
      'Inspect native Windows controls (buttons, inputs, menus, tabs, etc.) via UI Automation for accurate, pixel-free interaction in desktop apps.',
    inputSchema: {
      type: 'object',
      properties: {
        hwnd: { type: 'number', description: 'Target window HWND (defaults to current foreground window).' },
        max_depth: { type: 'number', default: 4 },
        max_items: { type: 'number', default: 120 }
      }
    }
  },
  {
    name: 'operator_desktop_ui_action',
    description:
      'Find and interact with a native Windows UI Automation control by index, name, or automation_id, optionally returning a post-action inline screenshot.',
    inputSchema: {
      type: 'object',
      properties: {
        hwnd: { type: 'number', description: 'Target window HWND (defaults to foreground window).' },
        index: { type: 'number', description: 'Element index from operator_desktop_ui_tree.' },
        name: { type: 'string', description: 'Exact or partial control Name.' },
        automation_id: { type: 'string', description: 'Exact AutomationId.' },
        control_type: { type: 'string', description: 'Optional ControlType filter (e.g. Button, Edit, MenuItem).' },
        action: { type: 'string', enum: ['click', 'invoke', 'toggle', 'select', 'set_value', 'type', 'focus'], default: 'click' },
        text: { type: 'string', description: 'Text for set_value or type.' },
        max_depth: { type: 'number', default: 12, description: 'Maximum UIA tree depth to search when matching the control (defaults to 12 or the last ui_tree depth for this window).' },
        max_items: { type: 'number', default: 400, description: 'Maximum UIA controls to scan when matching the control (defaults to 400 or the last ui_tree limit for this window).' },
        allow_mouse_fallback: { type: 'boolean', default: false, description: 'Allow physical mouse click/type fallback if control lacks UIA pattern (keep false to never hijack user cursor).' },
        capture_after: { type: 'boolean', default: true },
        settle_ms: { type: 'number', default: 120 },
        max_width: { type: 'number', default: 1280 }
      }
    }
  },
  {
    name: 'operator_desktop_overlay',
    description: 'Configure or check the live transparent overlay HUD and kill-switch state (Ctrl+Shift+Backspace or Pause aborts active batches).',
    inputSchema: {
      type: 'object',
      properties: {
        enabled: { type: 'boolean', description: 'Enable or disable the floating overlay HUD and cursor.' },
        message: { type: 'string', description: 'Display a temporary status message on the pill.' },
        duration_ms: { type: 'number', default: 3000 },
        clear_abort: { type: 'boolean', default: false, description: 'Reset the abort kill-switch flag so automation can resume.' }
      }
    }
  },
  ...createBrowserTools('chrome', 'Chrome'),
  ...createBrowserTools('firefox', 'Firefox')
];

class PersistentDaemon {
  #proc = null;
  #rl = null;
  #pending = new Map();
  #queue = Promise.resolve();
  #nextId = 1;
  #closing = false;

  ensureStarted() {
    if (this.#proc && !this.#proc.killed && this.#proc.exitCode === null) {
      return;
    }
    const driverExe = ensureDesktopDriverCompiled();

    this.#proc = spawn(driverExe, ['--daemon'], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true
    });

    this.#rl = readline.createInterface({
      input: this.#proc.stdout,
      crlfDelay: Infinity
    });

    this.#rl.on('line', (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      try {
        const msg = JSON.parse(trimmed);
        const key = msg.id !== undefined ? String(msg.id) : null;
        if (key && this.#pending.has(key)) {
          const { resolve } = this.#pending.get(key);
          this.#pending.delete(key);
          resolve(msg);
        }
      } catch (err) {
        process.stderr.write(`[antigravity-operator] bad daemon line: ${err.message}\n`);
      }
    });

    this.#proc.stderr.on('data', (chunk) => {
      process.stderr.write(`[DesktopDriver] ${chunk.toString()}`);
    });

    this.#proc.on('exit', (code) => {
      for (const [, entry] of this.#pending) {
        entry.reject(new Error(`DesktopDriver exited unexpectedly (code=${code})`));
      }
      this.#pending.clear();
      this.#rl?.close();
      this.#rl = null;
      this.#proc = null;
    });
  }

  request(payload, timeoutMs = 20000) {
    const run = () =>
      new Promise((resolve, reject) => {
        if (this.#closing) {
          reject(new Error('Operator daemon is shutting down'));
          return;
        }
        this.ensureStarted();
        const id = String(this.#nextId++);
        const body = JSON.stringify({ ...payload, id });
        const timer = setTimeout(() => {
          if (this.#pending.has(id)) {
            this.#pending.delete(id);
            reject(new Error(`DesktopDriver timeout on cmd=${payload.cmd}`));
          }
        }, timeoutMs);

        this.#pending.set(id, {
          resolve: (msg) => {
            clearTimeout(timer);
            resolve(msg);
          },
          reject: (err) => {
            clearTimeout(timer);
            reject(err);
          }
        });

        this.#proc.stdin.write(body + '\n', 'utf8');
      });

    const chained = this.#queue.then(run, run);
    this.#queue = chained.catch(() => {});
    return chained;
  }

  async shutdown() {
    this.#closing = true;
    const proc = this.#proc;
    if (!proc || proc.exitCode !== null) return;
    try {
      proc.stdin.write(JSON.stringify({ id: 'shutdown', cmd: 'shutdown' }) + '\n', 'utf8');
    } catch {}
    await new Promise((resolve) => {
      const t = setTimeout(() => {
        try {
          proc.kill();
        } catch {}
        resolve();
      }, 450);
      proc.once('exit', () => {
        clearTimeout(t);
        resolve();
      });
    });
  }
}

const daemon = new PersistentDaemon();

function formatDriverResult(res) {
  if (res.error) {
    return {
      isError: true,
      content: [{ type: 'text', text: JSON.stringify(res) }]
    };
  }

  const content = [];
  if (res.image_base64) {
    content.push({
      type: 'image',
      data: res.image_base64,
      mimeType: res.mime_type || 'image/jpeg'
    });
  }

  const meta = { ...res };
  delete meta.image_base64;
  delete meta.id;
  content.push({
    type: 'text',
    text: JSON.stringify(meta)
  });

  return { content };
}

async function handleToolCall(name, args = {}) {
  switch (name) {
    case 'operator_desktop_screenshot': {
      const res = await daemon.request({
        cmd: 'screenshot',
        hwnd: args.hwnd ?? 0,
        monitor: args.monitor ?? 0,
        mode: args.mode ?? 'auto',
        max_width: args.max_width ?? 1280,
        quality: args.quality ?? 82,
        restore: args.restore ?? false,
        path: args.path ?? '',
        inline: true
      });
      return formatDriverResult(res);
    }
    case 'operator_desktop_list_windows': {
      const res = await daemon.request({ cmd: 'list_windows' });
      return formatDriverResult(res);
    }
    case 'operator_desktop_focus_window': {
      const res = await daemon.request({ cmd: 'focus_window', hwnd: args.hwnd });
      return formatDriverResult(res);
    }
    case 'operator_desktop_act': {
      const res = await daemon.request(
        {
          cmd: 'act',
          actions: args.actions ?? [],
          coord_space: args.coord_space ?? 'image',
          label: args.label ?? 'Antigravity operando',
          capture_after: args.capture_after ?? true,
          settle_ms: args.settle_ms ?? 120,
          hwnd: args.hwnd ?? 0,
          monitor: args.monitor ?? 0,
          max_width: args.max_width ?? 1280,
          mode: args.mode ?? 'auto'
        },
        30000
      );
      return formatDriverResult(res);
    }
    case 'operator_desktop_ui_tree': {
      const res = await daemon.request({
        cmd: 'ui_tree',
        hwnd: args.hwnd ?? 0,
        max_depth: args.max_depth ?? 4,
        max_items: args.max_items ?? 120
      });
      return formatDriverResult(res);
    }
    case 'operator_desktop_ui_action': {
      const res = await daemon.request({
        cmd: 'ui_action',
        hwnd: args.hwnd ?? 0,
        index: args.index ?? null,
        name: args.name ?? null,
        automation_id: args.automation_id ?? null,
        control_type: args.control_type ?? null,
        action: args.action ?? 'click',
        text: args.text ?? '',
        ...(args.max_depth != null ? { max_depth: args.max_depth } : {}),
        ...(args.max_items != null ? { max_items: args.max_items } : {}),
        allow_mouse_fallback: args.allow_mouse_fallback ?? false,
        capture_after: args.capture_after ?? true,
        settle_ms: args.settle_ms ?? 120,
        max_width: args.max_width ?? 1280
      });
      return formatDriverResult(res);
    }
    case 'operator_desktop_overlay': {
      const res = await daemon.request({
        cmd: 'overlay',
        enabled: args.enabled ?? null,
        message: args.message ?? null,
        duration_ms: args.duration_ms ?? 3000,
        clear_abort: args.clear_abort ?? false
      });
      return formatDriverResult(res);
    }
    default: {
      const match = /^operator_(chrome|firefox)_(status|open|snapshot|act|close_tab|group_tabs)$/.exec(name);
      if (match) {
        return await handleBrowserTool(BROWSER_BRIDGES[match[1]], match[2], args);
      }
      return {
        isError: true,
        content: [{ type: 'text', text: `Unknown tool: ${name}` }]
      };
    }
  }
}

async function handleBrowserTool(bridge, action, args) {
  const requestedEngine = args.for_user ? 'extension' : (args.engine || 'auto');
  const usePlaywrightByTab = pwFallback.ownsTab(args.tab_id);

  switch (action) {
    case 'status': {
      const pwStatus = pwFallback.getStatus();
      try {
        const res = await bridge.getStatus();
        if (!res.connected) {
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify(
                  {
                    connected: false,
                    sessionId: SESSION_ID,
                    bridge: res.bridge,
                    playwrightFallback: pwStatus,
                    note: `${bridge.installHint} (Mientras tanto, open con engine="auto" o "playwright" usará el motor privado Playwright headless sin tu sesión personal; o usa engine="extension" / for_user=true para auto-lanzar tu navegador real).`
                  },
                  null,
                  2
                )
              }
            ]
          };
        }
        return formatBrowserResult({ sessionId: SESSION_ID, playwrightFallback: pwStatus, ...res });
      } catch (err) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: JSON.stringify({ connected: false, sessionId: SESSION_ID, playwrightFallback: pwStatus, error: err.message }, null, 2)
            }
          ]
        };
      }
    }
    case 'open': {
      const fmt = resolveFormatOptions(args, false);
      const forUser = Boolean(args.for_user);
      const ensureVisible = Boolean(args.ensure_window_visible || forUser);
      const openParams = {
        url: args.url,
        active: args.active ?? false,
        for_user: forUser,
        ensure_window_visible: ensureVisible,
        wait_ms: args.wait_ms ?? 1000,
        include_screenshot: fmt.includeScreenshot,
        viewport_only: fmt.viewportOnly,
        quality: args.quality ?? 70,
        max_elements: args.max_elements ?? 45,
        max_text_chars: args.max_text_chars ?? 4000,
        detach: Boolean(args.detach || forUser),
        auto_detach_ms: args.auto_detach_ms ?? 60000
      };
      const formatCtx = { ...fmt, isAct: false, ultraStore };
      if (requestedEngine === 'playwright') {
        return await runPlaywrightCommand(async () => {
          const res = await pwFallback.open(openParams);
          return await maybeEscalateVisual(res, args, fmt, (tabId) =>
            pwFallback.snapshot({ tab_id: tabId, include_screenshot: true, max_elements: 0, max_text_chars: 0, quality: openParams.quality })
          );
        }, formatCtx);
      }
      if (requestedEngine === 'extension') {
        await ensurePersonalBrowserConnected(bridge, {
          minimized: !ensureVisible && !openParams.active
        });
        return await runBrowserCommand(bridge, 'open', openParams, 25000, async (res) =>
          await maybeEscalateVisual(res, args, fmt, (tabId) =>
            bridge.request('snapshot', { tab_id: tabId, include_screenshot: true, max_elements: 0, max_text_chars: 0, quality: openParams.quality, detach: openParams.detach }, 15000)
          ), formatCtx
        );
      }
      try {
        const res = await bridge.request('open', openParams, 25000);
        const finalRes = await maybeEscalateVisual(res, args, fmt, (tabId) =>
          bridge.request('snapshot', { tab_id: tabId, include_screenshot: true, max_elements: 0, max_text_chars: 0, quality: openParams.quality, detach: openParams.detach }, 15000)
        );
        return formatBrowserResult(finalRes, formatCtx);
      } catch (err) {
        const msg = err?.message || String(err);
        const isBridgeError =
          msg.includes('Native Host') ||
          msg.includes('no está conectada') ||
          msg.includes('desconectado') ||
          msg.includes('broker');
        if (!isBridgeError) {
          return { isError: true, content: [{ type: 'text', text: msg }] };
        }
        return await runPlaywrightCommand(async () => {
          const res = await pwFallback.open(openParams);
          res.fallbackReason = `Extensión ${bridge.label} no disponible (${msg}); usando Playwright headless privado sin sesión personal.`;
          return await maybeEscalateVisual(res, args, fmt, (tabId) =>
            pwFallback.snapshot({ tab_id: tabId, include_screenshot: true, max_elements: 0, max_text_chars: 0, quality: openParams.quality })
          );
        }, formatCtx);
      }
    }
    case 'snapshot': {
      const fmt = resolveFormatOptions(args, false);
      const snapParams = {
        tab_id: args.tab_id ?? null,
        include_screenshot: fmt.includeScreenshot,
        viewport_only: fmt.viewportOnly,
        quality: args.quality ?? 70,
        max_elements: args.max_elements ?? 50,
        max_text_chars: args.max_text_chars ?? 4000,
        detach: args.detach ?? false
      };
      const formatCtx = { ...fmt, isAct: false, ultraStore };
      if (requestedEngine === 'playwright' || usePlaywrightByTab) {
        return await runPlaywrightCommand(async () => {
          const res = await pwFallback.snapshot(snapParams);
          return await maybeEscalateVisual(res, args, fmt, (tabId) =>
            pwFallback.snapshot({ tab_id: tabId, include_screenshot: true, max_elements: 0, max_text_chars: 0, quality: snapParams.quality })
          );
        }, formatCtx);
      }
      return await runBrowserCommand(bridge, 'snapshot', snapParams, 25000, async (res) =>
        await maybeEscalateVisual(res, args, fmt, (tabId) =>
          bridge.request('snapshot', { tab_id: tabId, include_screenshot: true, max_elements: 0, max_text_chars: 0, quality: snapParams.quality, detach: snapParams.detach }, 15000)
        ), formatCtx
      );
    }
    case 'act': {
      const fmt = resolveFormatOptions(args, true);
      const forUser = Boolean(args.for_user);
      const ensureVisible = Boolean(args.ensure_window_visible || forUser);
      const actParams = {
        tab_id: args.tab_id ?? null,
        actions: args.actions ?? [],
        wait_after_ms: args.wait_after_ms ?? 400,
        ...(args.include_snapshot !== undefined ? { include_snapshot: args.include_snapshot } : {}),
        include_screenshot: fmt.includeScreenshot,
        viewport_only: fmt.viewportOnly,
        quality: args.quality ?? 70,
        max_elements: args.max_elements ?? 50,
        max_text_chars: args.max_text_chars ?? 4000,
        detach: Boolean(args.detach || forUser),
        auto_detach_ms: args.auto_detach_ms ?? 60000,
        for_user: forUser,
        ensure_window_visible: ensureVisible,
        active: Boolean(args.active)
      };
      const formatCtx = { ...fmt, isAct: true, ultraStore };
      if (requestedEngine === 'playwright' || usePlaywrightByTab) {
        return await runPlaywrightCommand(async () => {
          const res = await pwFallback.act(actParams);
          return await maybeEscalateVisual(res, args, fmt, (tabId) =>
            pwFallback.snapshot({ tab_id: tabId, include_screenshot: true, max_elements: 0, max_text_chars: 0, quality: actParams.quality })
          );
        }, formatCtx);
      }
      return await runBrowserCommand(bridge, 'act', actParams, 30000, async (res) =>
        await maybeEscalateVisual(res, args, fmt, (tabId) =>
          bridge.request('snapshot', { tab_id: tabId, include_screenshot: true, max_elements: 0, max_text_chars: 0, quality: actParams.quality, detach: actParams.detach }, 15000)
        ), formatCtx
      );
    }
    case 'group_tabs': {
      if (requestedEngine === 'playwright') {
        return {
          isError: true,
          content: [{ type: 'text', text: 'Los grupos nativos de pestañas solo están disponibles en el navegador real (engine="extension").' }]
        };
      }
      const groupParams = {
        action: args.action ?? 'group',
        ...(args.tab_ids !== undefined ? { tab_ids: args.tab_ids } : {}),
        ...(args.group_id !== undefined ? { group_id: args.group_id } : {}),
        ...(args.title !== undefined ? { title: args.title } : {}),
        ...(args.color !== undefined ? { color: args.color } : {}),
        ...(args.collapsed !== undefined ? { collapsed: args.collapsed } : {}),
        ...(args.window_id !== undefined ? { window_id: args.window_id } : {})
      };
      return await runBrowserCommand(bridge, 'group_tabs', groupParams, 15000);
    }
    case 'close_tab': {
      if (args.tab_id != null) {
        ultraStore.deleteByTabId(args.tab_id);
      }
      if (requestedEngine === 'playwright' || usePlaywrightByTab) {
        return await runPlaywrightCommand(() => pwFallback.closeTab(args.tab_id));
      }
      return await runBrowserCommand(bridge, 'close_tab', {
        tab_id: args.tab_id ?? null,
        force: args.force ?? false
      });
    }
    default:
      return { isError: true, content: [{ type: 'text', text: `Unknown browser action: ${action}` }] };
  }
}

async function maybeEscalateVisual(res, args, fmt, fetchShotFn) {
  if (!res || fmt.format !== 'auto' || !shouldAutoEscalateVisual(res, args)) {
    return res;
  }
  const tabId = res?.tab?.id;
  if (tabId == null || typeof fetchShotFn !== 'function') return res;
  try {
    const shotSnap = await fetchShotFn(tabId);
    if (shotSnap?.imageBase64) {
      return {
        ...res,
        imageBase64: shotSnap.imageBase64,
        mimeType: shotSnap.mimeType || 'image/jpeg',
        screenshotWarning: shotSnap.screenshotWarning || res.screenshotWarning || null,
        autoEscalated: 'visual_page'
      };
    }
  } catch {}
  return res;
}

async function runPlaywrightCommand(fn, formatCtx = null) {
  try {
    const res = await fn();
    return formatBrowserResult(res, formatCtx);
  } catch (err) {
    return {
      isError: true,
      content: [{ type: 'text', text: err?.message || String(err) }]
    };
  }
}

function formatBrowserResult(res, formatCtx = null) {
  if (!res || typeof res !== 'object') {
    return { content: [{ type: 'text', text: String(res ?? '') }] };
  }
  const { imageBase64, mimeType, ...meta } = res;
  let textOut;
  if (formatCtx?.isUltra && res.tab && formatCtx.ultraStore) {
    textOut = formatCtx.ultraStore.formatOrDiff(res, {
      ...formatCtx,
      autoEscalated: res.autoEscalated,
      actions: res.actions ?? res.actionsExecuted
    });
  } else {
    textOut = JSON.stringify(meta, null, 2);
  }
  const content = [{ type: 'text', text: textOut }];
  if (imageBase64) {
    content.push({
      type: 'image',
      data: imageBase64,
      mimeType: mimeType || 'image/jpeg'
    });
  }
  return { content };
}

async function runBrowserCommand(bridge, cmd, params, timeoutMs = 25000, postProcessFn = null, formatCtx = null) {
  try {
    const res = await bridge.request(cmd, params, timeoutMs);
    const finalRes = typeof postProcessFn === 'function' ? await postProcessFn(res) : res;
    return formatBrowserResult(finalRes, formatCtx);
  } catch (err) {
    return {
      isError: true,
      content: [{ type: 'text', text: err?.message || String(err) }]
    };
  }
}

function sendJson(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n');
}

const stdinRl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity
});

stdinRl.on('line', async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;

  let req;
  try {
    req = JSON.parse(trimmed);
  } catch (err) {
    process.stderr.write(`[antigravity-operator] invalid JSON-RPC input: ${err.message}\n`);
    return;
  }

  const { id, method, params } = req;
  const isNotification = id === undefined || id === null;

  try {
    if (method === 'initialize') {
      sendJson({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: params?.protocolVersion || '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'antigravity-operator', version: '1.2.1' },
          instructions: [
            'Antigravity Operator (Windows Desktop + Chrome/Firefox + Playwright fallback):',
            '- Browser Mode 1 (silent background research): use engine="playwright" for public sites without login (close your tabs when done), or engine="extension" with active=false, for_user=false for logged-in personal sessions.',
            '- Browser Mode 2 (user handoff / leaving tabs open for the user): ALWAYS use engine="extension" with for_user=true (NEVER playwright). On multi-step flows, prepare with active=false and finish with for_user=true or action {type:"handoff", active:true} to ensure visible window and detach Chrome debugger banner.',
            '- Native tab groups (Chrome & Firefox): use operator_chrome_group_tabs / operator_firefox_group_tabs (or actions group_tabs / ungroup_tabs inside act) to create, name, color, collapse, list, or ungroup tab groups 100% silently without stealing focus or attaching the debugger.',
            '- Track and pass your own tab_id; never pass force=true to close_tab unless explicitly asked. Do not bypass chrome://* or about:* restrictions via desktop_act.',
            '- Desktop apps: prefer focus-free UI Automation first (operator_desktop_list_windows -> operator_desktop_ui_tree -> operator_desktop_ui_action with allow_mouse_fallback=false). Use operator_desktop_act (coord_space="image") only for visual/canvas/3D UI or when physical input is explicitly needed. Stop immediately if status="aborted".'
          ].join('\n')
        }
      });
      return;
    }

    if (method === 'notifications/initialized') {
      // DesktopDriver starts lazily on the first operator_desktop_* call;
      // connect/ensure the shared browser pipe broker asynchronously so extensions can register immediately.
      brokerClient.ensureConnected().catch((err) => {
        process.stderr.write(`[antigravity-operator] broker warmup error: ${err.message}\n`);
      });
      return;
    }

    if (isNotification) return;

    if (method === 'ping') {
      sendJson({ jsonrpc: '2.0', id, result: {} });
      return;
    }

    if (method === 'tools/list') {
      sendJson({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
      return;
    }

    if (method === 'tools/call') {
      const result = await handleToolCall(params?.name, params?.arguments || {});
      sendJson({ jsonrpc: '2.0', id, result });
      return;
    }

    sendJson({
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` }
    });
  } catch (err) {
    if (!isNotification) {
      sendJson({
        jsonrpc: '2.0',
        id,
        error: { code: -32603, message: err?.message || String(err) }
      });
    }
  }
});

async function cleanExit() {
  brokerClient.closing = true;
  brokerClient.disconnect();
  await Promise.allSettled([
    daemon.shutdown(),
    pwFallback.shutdown()
  ]);
  process.exit(0);
}

stdinRl.on('close', cleanExit);
process.on('SIGINT', cleanExit);
process.on('SIGTERM', cleanExit);
