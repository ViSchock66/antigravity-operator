const NATIVE_HOST_NAME = 'com.antigravity.operator';
const KEEPALIVE_ALARM = 'antigravity-operator-ff-keepalive';

let port = null;
let nativeConnected = false;
let pipeConnected = false;
let lastError = null;
let reconnectTimer = null;
let reconnectAttempt = 0;

const ownedTabs = new Map(); // tabId -> clientId
const tabOpQueues = new Map();
const lastElementMap = new Map();

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sendNative(obj) {
  if (!port) return false;
  try {
    port.postMessage(obj);
    return true;
  } catch (err) {
    lastError = err?.message || String(err);
    return false;
  }
}

function scheduleReconnect() {
  if (reconnectTimer) return;
  const delay = Math.min(1000 * Math.pow(1.6, reconnectAttempt), 15000);
  reconnectAttempt += 1;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectNative();
  }, delay);
}

function connectNative(force = false) {
  if (port && !force) return;
  if (port && force) {
    try {
      port.disconnect();
    } catch {}
    port = null;
  }

  try {
    port = browser.runtime.connectNative(NATIVE_HOST_NAME);
    nativeConnected = true;
    reconnectAttempt = 0;
    lastError = null;

    port.onMessage.addListener((msg) => {
      handleNativeMessage(msg);
    });

    port.onDisconnect.addListener((p) => {
      lastError = p?.error?.message || browser.runtime.lastError?.message || 'Native host desconectado';
      port = null;
      nativeConnected = false;
      pipeConnected = false;
      scheduleReconnect();
    });

    sendNative({
      type: 'register',
      extensionId: browser.runtime.id,
      version: browser.runtime.getManifest().version,
      browser: 'firefox',
      ts: Date.now()
    });
  } catch (err) {
    lastError = err?.message || String(err);
    port = null;
    nativeConnected = false;
    pipeConnected = false;
    scheduleReconnect();
  }
}

browser.alarms.create(KEEPALIVE_ALARM, { periodInMinutes: 1 });
browser.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === KEEPALIVE_ALARM) {
    if (!port) {
      connectNative();
    } else {
      sendNative({ type: 'ping', ts: Date.now() });
    }
  }
});

browser.tabs.onRemoved.addListener((tabId) => {
  ownedTabs.delete(tabId);
  lastElementMap.delete(tabId);
});

async function resolveTargetTab(tabId, clientId = null, requireOwned = false) {
  if (typeof tabId === 'number') {
    return await browser.tabs.get(tabId);
  }
  const entries = Array.from(ownedTabs.entries()).reverse();
  for (const [id, owner] of entries) {
    if (clientId && owner !== clientId) continue;
    try {
      const tab = await browser.tabs.get(id);
      if (tab) return tab;
    } catch {
      ownedTabs.delete(id);
    }
  }
  if (requireOwned) {
    throw new Error('No hay pestañas abiertas por esta sesión de agente en Firefox. Pasa tab_id explícito si deseas operar otra pestaña.');
  }
  const activeTabs = await browser.tabs.query({ active: true, lastFocusedWindow: true });
  const unownedActive = activeTabs.find((t) => !ownedTabs.has(t.id) || (clientId && ownedTabs.get(t.id) === clientId));
  if (unownedActive) return unownedActive;
  if (activeTabs.length > 0) return activeTabs[0];
  const anyTabs = await browser.tabs.query({});
  const unownedAny = anyTabs.find((t) => !ownedTabs.has(t.id) || (clientId && ownedTabs.get(t.id) === clientId));
  if (unownedAny) return unownedAny;
  if (anyTabs.length > 0) return anyTabs[0];
  throw new Error('No hay pestañas abiertas en Firefox');
}

async function waitForTabComplete(tabId, timeoutMs = 15000) {
  const tab = await browser.tabs.get(tabId);
  if (tab.status === 'complete') return tab;

  return new Promise((resolve) => {
    let settled = false;
    const done = async () => {
      if (settled) return;
      settled = true;
      browser.tabs.onUpdated.removeListener(listener);
      clearTimeout(timer);
      try {
        resolve(await browser.tabs.get(tabId));
      } catch {
        resolve(tab);
      }
    };
    const listener = (updatedId, info) => {
      if (updatedId === tabId && info.status === 'complete') done();
    };
    browser.tabs.onUpdated.addListener(listener);
    const timer = setTimeout(done, timeoutMs);
  });
}

async function runInTab(tabId, code) {
  const results = await browser.tabs.executeScript(tabId, { code });
  return Array.isArray(results) ? results[0] : results;
}

async function showPageFeedback(tabId, statusText, point = null) {
  const payload = JSON.stringify({ statusText, point });
  const code = `(() => {
    const data = ${payload};
    let root = document.getElementById('__antigravity_op_hud__');
    if (!root) {
      root = document.createElement('div');
      root.id = '__antigravity_op_hud__';
      root.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647;';
      document.documentElement.appendChild(root);
    }
    let pill = document.getElementById('__antigravity_op_pill__');
    if (!pill) {
      pill = document.createElement('div');
      pill.id = '__antigravity_op_pill__';
      pill.style.cssText = 'position:fixed;bottom:14px;right:14px;padding:6px 12px;border-radius:999px;background:rgba(13,17,23,0.9);color:#e6edf3;border:1px solid #388bfd;font:600 12px/1.2 "Segoe UI",system-ui,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,0.35);transition:opacity 0.25s ease;';
      root.appendChild(pill);
    }
    pill.textContent = 'Antigravity · ' + (data.statusText || 'Operando');
    pill.style.opacity = '1';
    clearTimeout(window.__agOpPillTimer);
    window.__agOpPillTimer = setTimeout(() => {
      if (pill) pill.style.opacity = '0';
    }, 3500);

    if (data.point && typeof data.point.x === 'number' && typeof data.point.y === 'number') {
      let cursor = document.getElementById('__antigravity_op_cursor__');
      if (!cursor) {
        cursor = document.createElement('div');
        cursor.id = '__antigravity_op_cursor__';
        cursor.style.cssText = 'position:fixed;width:22px;height:22px;margin-left:-11px;margin-top:-11px;border-radius:50%;border:2px solid #58a6ff;background:rgba(56,139,253,0.22);box-shadow:0 0 12px rgba(88,166,255,0.7);transition:transform 0.14s ease, opacity 0.25s ease;';
        root.appendChild(cursor);
      }
      cursor.style.left = data.point.x + 'px';
      cursor.style.top = data.point.y + 'px';
      cursor.style.opacity = '1';
      cursor.style.transform = 'scale(0.85)';
      setTimeout(() => { if (cursor) cursor.style.transform = 'scale(1.15)'; }, 60);
      clearTimeout(window.__agOpCursorTimer);
      window.__agOpCursorTimer = setTimeout(() => {
        if (cursor) cursor.style.opacity = '0';
      }, 2200);
    }
    return true;
  })()`;
  try {
    await runInTab(tabId, code);
  } catch {}
}

async function extractDomSnapshot(tabId, maxElements = 50, maxTextChars = 4000) {
  const code = `(() => {
    const MAX_EL = ${Number(maxElements) || 50};
    const MAX_TXT = ${Number(maxTextChars) || 4000};
    const vw = window.innerWidth || document.documentElement.clientWidth || 0;
    const vh = window.innerHeight || document.documentElement.clientHeight || 0;
    const selector = 'a[href], button, input, textarea, select, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="checkbox"], [role="textbox"], [contenteditable="true"], [tabindex]:not([tabindex="-1"])';
    const elements = [];
    const textParts = [];

    let nextFrameIndex = 0;
    const collectFromDoc = (doc, offsetX, offsetY, frameIndex) => {
      if (!doc || elements.length >= MAX_EL) return;
      const win = doc.defaultView || window;
      const nodes = Array.from(doc.querySelectorAll(selector));
      for (const el of nodes) {
        if (elements.length >= MAX_EL) break;
        if (el.id && el.id.startsWith('__antigravity_op_')) continue;
        const style = win.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity || '1') === 0) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width < 4 || rect.height < 4) continue;
        const absX = Math.round(rect.left + offsetX);
        const absY = Math.round(rect.top + offsetY);
        if (absY + rect.height < 0 || absX + rect.width < 0 || absY > vh || absX > vw) continue;
        const rawText = (el.innerText || el.textContent || el.value || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('title') || '').replace(/\\s+/g, ' ').trim();
        const label = rawText.slice(0, 120);
        if (!label && !['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) continue;

        elements.push({
          index: elements.length,
          ...(frameIndex > 0 ? { frameIndex } : {}),
          tag: el.tagName.toLowerCase(),
          type: el.getAttribute('type') || undefined,
          role: el.getAttribute('role') || undefined,
          text: label,
          ariaLabel: el.getAttribute('aria-label') || undefined,
          placeholder: el.getAttribute('placeholder') || undefined,
          href: el.tagName === 'A' ? (el.getAttribute('href') || '').slice(0, 200) : undefined,
          cx: Math.round(absX + rect.width / 2),
          cy: Math.round(absY + rect.height / 2),
          rect: { x: absX, y: absY, w: Math.round(rect.width), h: Math.round(rect.height) }
        });
      }

      const txt = (doc.body?.innerText || '').replace(/\\n{3,}/g, '\\n\\n').trim();
      if (txt) textParts.push(frameIndex > 0 ? '[iframe ' + frameIndex + '] ' + txt : txt);

      const iframes = Array.from(doc.querySelectorAll('iframe, frame'));
      for (let i = 0; i < iframes.length; i++) {
        try {
          const fr = iframes[i];
          const childDoc = fr.contentDocument;
          if (!childDoc) continue;
          const r = fr.getBoundingClientRect();
          const cs = win.getComputedStyle(fr);
          const bl = parseFloat(cs.borderLeftWidth) || 0;
          const bt = parseFloat(cs.borderTopWidth) || 0;
          const pl = parseFloat(cs.paddingLeft) || 0;
          const pt = parseFloat(cs.paddingTop) || 0;
          nextFrameIndex += 1;
          collectFromDoc(childDoc, offsetX + r.left + bl + pl, offsetY + r.top + bt + pt, nextFrameIndex);
        } catch {}
      }
    };

    collectFromDoc(document, 0, 0, 0);

    return {
      url: location.href,
      title: document.title,
      viewport: { width: vw, height: vh },
      scrollY: Math.round(window.scrollY || 0),
      elements,
      text: textParts.join('\\n\\n').slice(0, MAX_TXT)
    };
  })()`;

  const value = await runInTab(tabId, code);
  lastElementMap.set(tabId, value?.elements || []);
  return value || {};
}

async function captureTabWithTimeout(tabId, quality = 70, timeoutMs = 4500) {
  try {
    const q = Math.max(20, Math.min(95, Number(quality) || 70));
    const capPromise = browser.tabs.captureTab(tabId, { format: 'jpeg', quality: q });
    const dataUrl = await Promise.race([
      capPromise,
      sleep(timeoutMs).then(() => '__TIMEOUT__')
    ]);
    if (dataUrl === '__TIMEOUT__') {
      return { data: null, warning: 'Captura de pestaña Firefox excedió tiempo límite; mapa DOM/texto disponible.' };
    }
    const prefix = 'data:image/jpeg;base64,';
    const base64 = typeof dataUrl === 'string' && dataUrl.startsWith(prefix) ? dataUrl.slice(prefix.length) : null;
    return { data: base64, warning: base64 ? null : 'Formato de captura no esperado' };
  } catch (err) {
    return { data: null, warning: err?.message || String(err) };
  }
}

async function takeSnapshot(tabId, opts = {}) {
  const tab = await browser.tabs.get(tabId);
  const maxElements = opts.max_elements ?? 50;
  const maxTextChars = opts.max_text_chars ?? 4000;
  const quality = opts.quality ?? 70;
  const includeScreenshot = opts.include_screenshot !== false;

  let dom = null;
  let domError = null;
  try {
    dom = await extractDomSnapshot(tabId, maxElements, maxTextChars);
  } catch (err) {
    domError = err?.message || String(err);
  }

  let screenshotBase64 = null;
  let screenshotWarning = null;
  if (includeScreenshot) {
    const shot = await captureTabWithTimeout(tabId, quality);
    screenshotBase64 = shot.data;
    screenshotWarning = shot.warning;
  }

  return {
    engine: 'firefox_webextension',
    tab: {
      id: tab.id,
      windowId: tab.windowId,
      groupId: tab.groupId ?? -1,
      active: tab.active,
      title: dom?.title || tab.title || '',
      url: dom?.url || tab.url || '',
      owned: ownedTabs.has(tab.id),
      ownerClientId: ownedTabs.get(tab.id) || null
    },
    viewport: dom?.viewport || null,
    scrollY: dom?.scrollY ?? 0,
    elements: dom?.elements || [],
    text: dom?.text || '',
    domError,
    imageBase64: screenshotBase64,
    mimeType: screenshotBase64 ? 'image/jpeg' : null,
    screenshotWarning
  };
}

async function performDomAction(tabId, action) {
  if (action.type === 'upload_file') {
    throw new Error('upload_file requiere Chrome CDP (operator_chrome_act) o Playwright headless (engine="playwright").');
  }

  const cached = action.type === 'click_element' && typeof action.index === 'number'
    ? (lastElementMap.get(tabId) || []).find((e) => e.index === action.index)
    : null;

  const payload = JSON.stringify({ action, cached });
  const code = `(() => {
    const { action, cached } = ${payload};
    const getAllDocs = (doc, offsetX = 0, offsetY = 0, out = [], frameIndex = 0) => {
      if (!doc) return out;
      const idxRef = { value: frameIndex };
      const walk = (d, ox, oy, fIdx) => {
        out.push({ doc: d, offsetX: ox, offsetY: oy, frameIndex: fIdx });
        const win = d.defaultView || window;
        const iframes = Array.from(d.querySelectorAll('iframe, frame'));
        for (const fr of iframes) {
          try {
            if (fr.contentDocument) {
              const r = fr.getBoundingClientRect();
              const cs = win.getComputedStyle(fr);
              const bl = parseFloat(cs.borderLeftWidth) || 0;
              const bt = parseFloat(cs.borderTopWidth) || 0;
              const pl = parseFloat(cs.paddingLeft) || 0;
              const pt = parseFloat(cs.paddingTop) || 0;
              idxRef.value += 1;
              walk(fr.contentDocument, ox + r.left + bl + pl, oy + r.top + bt + pt, idxRef.value);
            }
          } catch {}
        }
      };
      walk(doc, offsetX, offsetY, 0);
      return out;
    };

    const hitInDocs = (x, y) => {
      const docs = getAllDocs(document);
      // Prefer deepest/matching child doc over outer <iframe> wrappers
      for (let i = docs.length - 1; i >= 0; i--) {
        const entry = docs[i];
        const hit = entry.doc.elementFromPoint(x - entry.offsetX, y - entry.offsetY);
        if (hit && hit.tagName !== 'IFRAME' && hit.tagName !== 'FRAME') {
          return { el: hit, offsetX: entry.offsetX, offsetY: entry.offsetY };
        }
      }
      const fallback = document.elementFromPoint(x, y);
      return fallback ? { el: fallback, offsetX: 0, offsetY: 0 } : null;
    };

    const fireClick = (el, offsetX = 0, offsetY = 0, x = null, y = null) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const cx = typeof x === 'number' ? x : Math.round(r.left + offsetX + r.width / 2);
      const cy = typeof y === 'number' ? y : Math.round(r.top + offsetY + r.height / 2);
      const win = el.ownerDocument?.defaultView || window;
      for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
        const Ev = type.startsWith('pointer') ? win.PointerEvent || PointerEvent : win.MouseEvent || MouseEvent;
        el.dispatchEvent(new Ev(type, { bubbles: true, cancelable: true, view: win, clientX: cx - offsetX, clientY: cy - offsetY, button: 0 }));
      }
      if (typeof el.click === 'function') el.click();
      return { x: cx, y: cy, label: (el.innerText || el.getAttribute('aria-label') || el.value || '').slice(0, 60) };
    };

    const findTargetAcrossDocs = (act) => {
      const docs = getAllDocs(document);
      if (typeof act.index === 'number' && cached) {
        if (typeof cached.frameIndex === 'number') {
          const targetDoc = docs.find((d) => d.frameIndex === cached.frameIndex);
          if (targetDoc) {
            const hit = targetDoc.doc.elementFromPoint(cached.cx - targetDoc.offsetX, cached.cy - targetDoc.offsetY);
            if (hit) return { el: hit, offsetX: targetDoc.offsetX, offsetY: targetDoc.offsetY };
          }
        }
        return hitInDocs(cached.cx, cached.cy);
      }
      for (const entry of docs) {
        const { doc, offsetX, offsetY } = entry;
        let el = null;
        if (act.selector) {
          el = doc.querySelector(act.selector);
        } else if (act.text) {
          const lower = act.text.toLowerCase();
          const win = doc.defaultView || window;
          const nodes = Array.from(doc.querySelectorAll('a, button, input, textarea, [role="button"], [role="link"], [role="tab"], [role="menuitem"], span, div'));
          el = nodes.find((n) => {
            const s = win.getComputedStyle(n);
            if (s.display === 'none' || s.visibility === 'hidden') return false;
            const r = n.getBoundingClientRect();
            if (r.width < 4 || r.height < 4) return false;
            const label = (n.innerText || n.getAttribute('aria-label') || n.value || '').trim().toLowerCase();
            return label && label.includes(lower);
          }) || null;
        }
        if (el) return { el, offsetX, offsetY };
      }
      return null;
    };

    if (action.type === 'click') {
      const hit = hitInDocs(Number(action.x), Number(action.y));
      const res = fireClick(hit?.el || null, hit?.offsetX || 0, hit?.offsetY || 0, Number(action.x), Number(action.y));
      return { ok: true, x: Number(action.x), y: Number(action.y), label: res?.label || '' };
    }

    if (['click_element', 'click_selector', 'click_text'].includes(action.type)) {
      const found = findTargetAcrossDocs(action);
      if (!found) throw new Error('Elemento no encontrado en DOM de Firefox');
      found.el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      const res = fireClick(found.el, found.offsetX, found.offsetY);
      return { ok: true, ...res };
    }

    if (action.type === 'type') {
      let el = null;
      if (action.selector || typeof action.index === 'number') {
        el = findTargetAcrossDocs(action)?.el || null;
      } else {
        el = document.activeElement;
      }
      if (el && !['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) && !el.isContentEditable) {
        el = el.querySelector('input:not([type="hidden"]), textarea, [contenteditable="true"]')
          || el.closest('label, .cdx-text-input, .oo-ui-textInputWidget, form')?.querySelector('input:not([type="hidden"]), textarea')
          || el;
      }
      if (!el || el === document.body) {
        el = document.querySelector('input:not([type="hidden"]), textarea, [contenteditable="true"]');
      }
      if (!el) throw new Error('No hay campo de texto enfocado o coincidente');
      el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      el.focus();
      const text = String(action.text ?? '');
      const win = el.ownerDocument?.defaultView || window;
      if (el.isContentEditable) {
        if (action.clear) el.textContent = '';
        el.textContent = (el.textContent || '') + text;
        el.dispatchEvent(new win.InputEvent('input', { bubbles: true, data: text }));
      } else {
        const proto = el.tagName === 'TEXTAREA' ? win.HTMLTextAreaElement.prototype : win.HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        const nextVal = action.clear ? text : ((el.value || '') + text);
        if (setter) setter.call(el, nextVal);
        else el.value = nextVal;
        el.dispatchEvent(new win.Event('input', { bubbles: true }));
        el.dispatchEvent(new win.Event('change', { bubbles: true }));
      }
      if (action.press_enter) {
        for (const t of ['keydown', 'keypress', 'keyup']) {
          el.dispatchEvent(new win.KeyboardEvent(t, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
        }
        if (el.form && typeof el.form.requestSubmit === 'function') {
          el.form.requestSubmit();
        }
      }
      return { ok: true, length: text.length };
    }

    if (action.type === 'key') {
      const target = document.activeElement || document.body;
      const key = String(action.key || 'Enter');
      const codeVal = key.length === 1 ? 'Key' + key.toUpperCase() : key;
      for (const t of ['keydown', 'keyup']) {
        target.dispatchEvent(new KeyboardEvent(t, { key, code: codeVal, bubbles: true, cancelable: true }));
      }
      return { ok: true, key };
    }

    if (action.type === 'scroll') {
      window.scrollBy(Number(action.dx ?? 0), Number(action.dy ?? 500));
      return { ok: true, dx: Number(action.dx ?? 0), dy: Number(action.dy ?? 500), scrollY: Math.round(window.scrollY || 0) };
    }

    if (action.type === 'eval') {
      const fn = new Function('return (' + String(action.script ?? 'null') + ')');
      return { ok: true, value: fn() };
    }

    throw new Error('Acción DOM no soportada: ' + action.type);
  })()`;

  const result = await runInTab(tabId, code);
  if (result && typeof result.x === 'number' && typeof result.y === 'number') {
    await showPageFeedback(tabId, `${action.type} (${result.x}, ${result.y})`, { x: result.x, y: result.y });
  } else {
    await showPageFeedback(tabId, action.type);
  }
  return result;
}

async function withTabQueue(tabId, fn) {
  const prev = tabOpQueues.get(tabId) || Promise.resolve();
  const run = prev.then(fn, fn);
  const cleanup = run.catch(() => {}).finally(() => {
    if (tabOpQueues.get(tabId) === cleanup) {
      tabOpQueues.delete(tabId);
    }
  });
  tabOpQueues.set(tabId, cleanup);
  return run;
}

async function pickTargetWindow(ensureWindowVisible = false) {
  try {
    const wins = await browser.windows.getAll({ windowTypes: ['normal'] });
    let target =
      wins.find((w) => w.state !== 'minimized' && w.focused) ||
      wins.find((w) => w.state !== 'minimized') ||
      wins[0] ||
      null;
    if (!target && ensureWindowVisible && browser.windows?.create) {
      target = await browser.windows.create({ url: 'about:blank', state: 'normal', focused: false });
    } else if (target && ensureWindowVisible && target.state === 'minimized' && browser.windows?.update) {
      target = await browser.windows.update(target.id, { state: 'normal' }).catch(() => target);
    }
    return target?.id ?? null;
  } catch {
    return null;
  }
}

async function ensureTabWindowVisible(tabId, activateTab = false) {
  try {
    const tab = await browser.tabs.get(tabId);
    if (tab?.windowId && browser.windows?.get) {
      const win = await browser.windows.get(tab.windowId);
      if (win?.state === 'minimized') {
        await browser.windows.update(tab.windowId, { state: 'normal' });
      }
    }
    if (activateTab) {
      await browser.tabs.update(tabId, { active: true });
    }
  } catch {}
}

const VALID_TAB_GROUP_COLORS = new Set(['grey', 'blue', 'red', 'yellow', 'green', 'pink', 'purple', 'cyan', 'orange']);
const NO_DOM_ACT_TYPES = new Set(['group_tabs', 'ungroup_tabs', 'detach', 'handoff', 'reveal_tab', 'wait']);

function normalizeGroupColor(color) {
  if (color == null || color === '') return undefined;
  let c = String(color).trim().toLowerCase();
  if (c === 'gray') c = 'grey';
  if (!VALID_TAB_GROUP_COLORS.has(c)) {
    throw new Error(`Color de grupo inválido "${color}". Colores válidos: ${Array.from(VALID_TAB_GROUP_COLORS).join(', ')}.`);
  }
  return c;
}

function normalizeTabIds(raw) {
  if (raw == null) return [];
  const arr = Array.isArray(raw) ? raw : [raw];
  const seen = new Set();
  const out = [];
  for (const item of arr) {
    const n = Number(item);
    if (Number.isInteger(n) && n >= 0 && !seen.has(n)) {
      seen.add(n);
      out.push(n);
    }
  }
  return out;
}

function formatTabGroup(group) {
  if (!group) return null;
  return {
    id: group.id,
    title: group.title || '',
    color: group.color || 'grey',
    collapsed: Boolean(group.collapsed),
    windowId: group.windowId
  };
}

async function queryTabGroupsSafe(filter = {}) {
  if (!browser.tabGroups?.query) return [];
  try {
    const groups = await browser.tabGroups.query(filter);
    return (groups || []).map(formatTabGroup);
  } catch {
    return [];
  }
}

async function executeGroupTabs(opts = {}, fallbackTabId = null) {
  if (!browser.tabs?.group || !browser.tabGroups?.update) {
    throw new Error('API browser.tabGroups no disponible. Verifica que Firefox sea 139+ y tenga instalada la versión 1.1.1 de Antigravity Operator.');
  }
  const rawTabIds = opts.tab_ids !== undefined ? opts.tab_ids : opts.tabIds;
  let tabIds = normalizeTabIds(rawTabIds);
  const rawGroupId = opts.group_id !== undefined ? opts.group_id : opts.groupId;
  const existingGroupId = rawGroupId != null && Number.isInteger(Number(rawGroupId)) ? Number(rawGroupId) : null;
  const rawWindowId = opts.window_id !== undefined ? opts.window_id : opts.windowId;
  const windowId = rawWindowId != null && Number.isInteger(Number(rawWindowId)) ? Number(rawWindowId) : null;

  if (tabIds.length === 0 && existingGroupId == null && fallbackTabId != null) {
    tabIds = [fallbackTabId];
  }
  if (tabIds.length === 0 && existingGroupId == null) {
    throw new Error('group_tabs requiere al menos un tab_id en tab_ids o un group_id existente.');
  }

  const color = normalizeGroupColor(opts.color);
  let targetGroupId = existingGroupId;

  if (tabIds.length > 0) {
    const groupOpts = { tabIds };
    if (existingGroupId != null) {
      groupOpts.groupId = existingGroupId;
    } else if (windowId != null) {
      groupOpts.createProperties = { windowId };
    }
    targetGroupId = await browser.tabs.group(groupOpts);
  }

  const updateProps = {};
  if (typeof opts.title === 'string') updateProps.title = opts.title;
  if (color !== undefined) updateProps.color = color;
  if (typeof opts.collapsed === 'boolean') updateProps.collapsed = opts.collapsed;

  let group = null;
  if (Object.keys(updateProps).length > 0) {
    group = await browser.tabGroups.update(targetGroupId, updateProps);
  } else if (browser.tabGroups?.get) {
    group = await browser.tabGroups.get(targetGroupId);
  }

  const memberTabs = await browser.tabs.query({ groupId: targetGroupId }).catch(() => []);
  return {
    ok: true,
    groupId: targetGroupId,
    group: formatTabGroup(group),
    tabIds: memberTabs.length > 0 ? memberTabs.map((t) => t.id) : tabIds
  };
}

async function executeUngroupTabs(opts = {}, fallbackTabId = null) {
  if (!browser.tabs?.ungroup) {
    throw new Error('API browser.tabs.ungroup no disponible en esta versión de Firefox.');
  }
  const rawTabIds = opts.tab_ids !== undefined ? opts.tab_ids : opts.tabIds;
  let tabIds = normalizeTabIds(rawTabIds);
  const rawGroupId = opts.group_id !== undefined ? opts.group_id : opts.groupId;
  const groupId = rawGroupId != null && Number.isInteger(Number(rawGroupId)) ? Number(rawGroupId) : null;

  if (tabIds.length === 0 && groupId != null) {
    const inGroup = await browser.tabs.query({ groupId });
    tabIds = inGroup.map((t) => t.id);
    if (tabIds.length === 0) {
      return { ok: true, groupId, ungroupedTabIds: [] };
    }
  }
  if (tabIds.length === 0 && fallbackTabId != null) {
    tabIds = [fallbackTabId];
  }
  if (tabIds.length === 0) {
    throw new Error('ungroup_tabs requiere tab_ids o group_id.');
  }

  await browser.tabs.ungroup(tabIds);
  return {
    ok: true,
    ...(groupId != null ? { groupId } : {}),
    ungroupedTabIds: tabIds
  };
}

async function handleCommand(msg) {
  const { cmd, params = {} } = msg;
  const clientId = params.client_id || null;

  switch (cmd) {
    case 'status': {
      const tabs = await browser.tabs.query({});
      const tabGroups = await queryTabGroupsSafe();
      const scopedOwned = clientId
        ? Array.from(ownedTabs.entries()).filter(([, owner]) => owner === clientId).map(([id]) => id)
        : Array.from(ownedTabs.keys());
      return {
        extensionId: browser.runtime.id,
        version: browser.runtime.getManifest().version,
        browser: 'firefox',
        nativeConnected,
        pipeConnected,
        lastError,
        tabGroupsSupported: Boolean(browser.tabGroups?.update && browser.tabs?.group),
        tabGroups,
        ownedTabIds: scopedOwned,
        allOwnedTabIds: Array.from(ownedTabs.keys()),
        tabs: tabs.map((t) => ({
          id: t.id,
          windowId: t.windowId,
          groupId: t.groupId ?? -1,
          active: t.active,
          title: t.title || '',
          url: t.url || '',
          owned: ownedTabs.has(t.id),
          ownerClientId: ownedTabs.get(t.id) || null
        }))
      };
    }

    case 'group_tabs': {
      const action = String(params.action || 'group').toLowerCase();
      if (action === 'list') {
        return {
          ok: true,
          tabGroupsSupported: Boolean(browser.tabGroups?.update && browser.tabs?.group),
          tabGroups: await queryTabGroupsSafe()
        };
      }
      if (action === 'ungroup') {
        return await executeUngroupTabs(params, params.tab_id ?? null);
      }
      return await executeGroupTabs(params, params.tab_id ?? null);
    }

    case 'ungroup_tabs': {
      return await executeUngroupTabs(params, params.tab_id ?? null);
    }

    case 'open': {
      const url = params.url || 'about:blank';
      const active = Boolean(params.active);
      const forUser = Boolean(params.for_user);
      const ensureVisible = Boolean(forUser || params.ensure_window_visible || active);
      const windowId = await pickTargetWindow(ensureVisible);
      const tab = await browser.tabs.create({ url, active, ...(windowId != null ? { windowId } : {}) });
      if (ensureVisible) {
        await ensureTabWindowVisible(tab.id, active);
      }
      ownedTabs.set(tab.id, clientId || 'legacy');
      return await withTabQueue(tab.id, async () => {
        await waitForTabComplete(tab.id, params.load_timeout_ms ?? 15000);
        if ((params.wait_ms ?? 1000) > 0) await sleep(params.wait_ms ?? 1000);
        await showPageFeedback(tab.id, forUser ? 'Pestaña Firefox abierta para ti' : 'Pestaña Firefox en segundo plano');
        return await takeSnapshot(tab.id, {
          max_elements: params.max_elements ?? 45,
          max_text_chars: params.max_text_chars ?? 4000,
          quality: params.quality ?? 70,
          include_screenshot: params.include_screenshot !== false
        });
      });
    }

    case 'snapshot': {
      const tab = await resolveTargetTab(params.tab_id, clientId);
      return await withTabQueue(tab.id, async () => {
        await showPageFeedback(tab.id, 'Leyendo página');
        return await takeSnapshot(tab.id, params);
      });
    }

    case 'act': {
      const actions = Array.isArray(params.actions) ? params.actions : [];
      const nonEmptyActions = actions.filter((a) => a && a.type);
      const isNoDomBatch = nonEmptyActions.length > 0 && nonEmptyActions.every((a) => NO_DOM_ACT_TYPES.has(a.type));
      const tab = await resolveTargetTab(params.tab_id, clientId);
      const tabId = tab.id;
      return await withTabQueue(tabId, async () => {
        const results = [];

        for (const action of actions) {
          if (!action || !action.type) continue;
          if (action.type === 'navigate') {
            await showPageFeedback(tabId, 'Navegando');
            await browser.tabs.update(tabId, { url: action.url });
            await waitForTabComplete(tabId, action.load_timeout_ms ?? 15000);
            if ((action.wait_ms ?? 900) > 0) await sleep(action.wait_ms ?? 900);
            results.push({ type: 'navigate', ok: true, url: action.url });
          } else if (action.type === 'wait') {
            await sleep(Number(action.ms ?? 500));
            results.push({ type: 'wait', ok: true, ms: Number(action.ms ?? 500) });
          } else if (action.type === 'detach') {
            results.push({ type: 'detach', ok: true });
          } else if (action.type === 'handoff' || action.type === 'reveal_tab') {
            await ensureTabWindowVisible(tabId, Boolean(action.active));
            results.push({ type: action.type, ok: true, windowVisible: true });
          } else if (action.type === 'group_tabs') {
            const res = await executeGroupTabs(action, tabId);
            results.push({ type: 'group_tabs', ...res });
          } else if (action.type === 'ungroup_tabs') {
            const res = await executeUngroupTabs(action, tabId);
            results.push({ type: 'ungroup_tabs', ...res });
          } else {
            const r = await performDomAction(tabId, action);
            results.push({ type: action.type, ...r });
          }
        }

        if ((params.wait_after_ms ?? 400) > 0 && !isNoDomBatch) await sleep(params.wait_after_ms ?? 400);

        const defaultIncludeSnapshot = !isNoDomBatch;
        const includeSnapshot =
          params.include_snapshot === undefined ? defaultIncludeSnapshot : Boolean(params.include_snapshot);
        const snapshot = includeSnapshot
          ? await takeSnapshot(tabId, {
              max_elements: params.max_elements ?? 50,
              max_text_chars: params.max_text_chars ?? 4000,
              quality: params.quality ?? 70,
              include_screenshot: params.include_screenshot !== false
            })
          : null;

        if (params.for_user || params.ensure_window_visible) {
          await ensureTabWindowVisible(tabId, Boolean(params.active));
        }

        return {
          tabId,
          actionsExecuted: results,
          ...(snapshot || {})
        };
      });
    }

    case 'close_tab': {
      const tab = await resolveTargetTab(params.tab_id, clientId, true);
      const owner = ownedTabs.get(tab.id);
      const allowedByOwner = owner && (!clientId || owner === clientId);
      if (!allowedByOwner && !params.force) {
        const reason = owner
          ? `pertenece a otra sesión (${owner})`
          : 'no fue abierta por Antigravity';
        throw new Error(`La pestaña ${tab.id} (${tab.title}) ${reason}. Pasa force=true si el usuario pidió cerrarla explícitamente.`);
      }
      await browser.tabs.remove(tab.id);
      ownedTabs.delete(tab.id);
      lastElementMap.delete(tab.id);
      return { closed: true, tabId: tab.id, title: tab.title, url: tab.url };
    }

    default:
      throw new Error(`Comando desconocido: ${cmd}`);
  }
}

async function handleNativeMessage(msg) {
  if (!msg || typeof msg !== 'object') return;

  if (msg.type === 'bridge_status') {
    pipeConnected = Boolean(msg.connected);
    if (pipeConnected) {
      sendNative({
        type: 'register',
        extensionId: browser.runtime.id,
        version: browser.runtime.getManifest().version,
        browser: 'firefox',
        ts: Date.now()
      });
    }
    return;
  }

  if (msg.type === 'pong') {
    pipeConnected = Boolean(msg.pipeConnected);
    return;
  }

  if (!msg.id || !msg.cmd) return;

  try {
    const result = await handleCommand(msg);
    sendNative({ id: msg.id, ok: true, result });
  } catch (err) {
    sendNative({ id: msg.id, ok: false, error: err?.message || String(err) });
  }
}

browser.runtime.onMessage.addListener((req) => {
  if (req?.action === 'get_status') {
    return Promise.resolve({
      extensionId: browser.runtime.id,
      nativeConnected,
      pipeConnected,
      lastError,
      ownedTabIds: Array.from(ownedTabs)
    });
  }
  if (req?.action === 'reconnect') {
    connectNative(true);
    return Promise.resolve({ ok: true });
  }
  return false;
});

browser.runtime.onStartup.addListener(() => connectNative());
browser.runtime.onInstalled.addListener(() => connectNative());
connectNative();
