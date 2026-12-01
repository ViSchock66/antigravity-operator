const NATIVE_HOST_NAME = 'com.antigravity.operator';
const KEEPALIVE_ALARM = 'antigravity-operator-keepalive';
const DEFAULT_AUTO_DETACH_MS = 60000;

let port = null;
let nativeConnected = false;
let pipeConnected = false;
let lastError = null;
let reconnectTimer = null;
let reconnectAttempt = 0;

const attachedTabs = new Set();
const activeTabOps = new Set();
const tabOpQueues = new Map();
const idleDetachTimers = new Map();
const ownedTabs = new Map(); // tabId -> clientId
const lastElementMap = new Map();
const lastFrameList = new Map();
const tabDialogs = new Map();
const tabDialogPolicy = new Map();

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
    port = chrome.runtime.connectNative(NATIVE_HOST_NAME);
    nativeConnected = true;
    reconnectAttempt = 0;
    lastError = null;

    port.onMessage.addListener((msg) => {
      handleNativeMessage(msg);
    });

    port.onDisconnect.addListener(() => {
      lastError = chrome.runtime.lastError?.message || 'Native host desconectado';
      port = null;
      nativeConnected = false;
      pipeConnected = false;
      scheduleReconnect();
    });

    sendNative({
      type: 'register',
      extensionId: chrome.runtime.id,
      version: chrome.runtime.getManifest().version,
      browser: 'chrome',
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

chrome.alarms.create(KEEPALIVE_ALARM, { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === KEEPALIVE_ALARM) {
    if (!port) {
      connectNative();
    } else {
      sendNative({ type: 'ping', ts: Date.now() });
    }
  }
});

function clearIdleDetach(tabId) {
  const timer = idleDetachTimers.get(tabId);
  if (timer) {
    clearTimeout(timer);
    idleDetachTimers.delete(tabId);
  }
}

function scheduleIdleDetach(tabId, ms = DEFAULT_AUTO_DETACH_MS) {
  clearIdleDetach(tabId);
  if (!ms || ms <= 0 || !attachedTabs.has(tabId)) return;
  const timer = setTimeout(() => {
    idleDetachTimers.delete(tabId);
    if (!activeTabOps.has(tabId)) {
      detachTab(tabId);
    }
  }, ms);
  idleDetachTimers.set(tabId, timer);
}

chrome.debugger.onDetach.addListener((source) => {
  if (source?.tabId != null) {
    attachedTabs.delete(source.tabId);
    clearIdleDetach(source.tabId);
  }
});

chrome.debugger.onEvent.addListener(async (source, method, params) => {
  const tabId = source?.tabId;
  if (tabId == null) return;
  if (method === 'Page.javascriptDialogOpening') {
    const list = tabDialogs.get(tabId) || [];
    list.push({
      type: params.type,
      message: params.message,
      defaultPrompt: params.defaultPrompt,
      ts: Date.now()
    });
    if (list.length > 10) list.shift();
    tabDialogs.set(tabId, list);
    const policy = tabDialogPolicy.get(tabId) || { accept: true, promptText: '' };
    try {
      await chrome.debugger.sendCommand({ tabId }, 'Page.handleJavaScriptDialog', {
        accept: policy.accept !== false,
        promptText: policy.promptText || undefined
      });
    } catch {}
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  attachedTabs.delete(tabId);
  activeTabOps.delete(tabId);
  clearIdleDetach(tabId);
  ownedTabs.delete(tabId);
  lastElementMap.delete(tabId);
  lastFrameList.delete(tabId);
  tabDialogs.delete(tabId);
  tabDialogPolicy.delete(tabId);
});

async function ensureAttached(tabId) {
  if (attachedTabs.has(tabId)) return;
  try {
    await chrome.debugger.attach({ tabId }, '1.3');
    attachedTabs.add(tabId);
    await chrome.debugger.sendCommand({ tabId }, 'Page.enable', {}).catch(() => {});
    await chrome.debugger.sendCommand({ tabId }, 'DOM.enable', {}).catch(() => {});
  } catch (err) {
    const msg = err?.message || String(err);
    if (msg.toLowerCase().includes('already attached')) {
      attachedTabs.add(tabId);
      return;
    }
    throw err;
  }
}

async function detachTab(tabId) {
  clearIdleDetach(tabId);
  if (!attachedTabs.has(tabId)) return false;
  try {
    await chrome.debugger.detach({ tabId });
  } catch {}
  attachedTabs.delete(tabId);
  return true;
}

async function sendCdp(tabId, method, params = {}) {
  await ensureAttached(tabId);
  try {
    return await chrome.debugger.sendCommand({ tabId }, method, params);
  } catch (err) {
    const msg = err?.message || String(err);
    if (msg.includes('not attached') || msg.includes('Detached')) {
      attachedTabs.delete(tabId);
      await ensureAttached(tabId);
      return await chrome.debugger.sendCommand({ tabId }, method, params);
    }
    throw err;
  }
}

async function resolveTargetTab(tabId, clientId = null, requireOwned = false) {
  if (typeof tabId === 'number') {
    return await chrome.tabs.get(tabId);
  }
  const entries = Array.from(ownedTabs.entries()).reverse();
  for (const [id, owner] of entries) {
    if (clientId && owner !== clientId) continue;
    try {
      const tab = await chrome.tabs.get(id);
      if (tab) return tab;
    } catch {
      ownedTabs.delete(id);
    }
  }
  if (requireOwned) {
    throw new Error('No hay pestañas abiertas por esta sesión de agente en Chrome. Pasa tab_id explícito si deseas operar otra pestaña.');
  }
  const activeTabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  const unownedActive = activeTabs.find((t) => !ownedTabs.has(t.id) || (clientId && ownedTabs.get(t.id) === clientId));
  if (unownedActive) return unownedActive;
  if (activeTabs.length > 0) return activeTabs[0];
  const anyTabs = await chrome.tabs.query({});
  const unownedAny = anyTabs.find((t) => !ownedTabs.has(t.id) || (clientId && ownedTabs.get(t.id) === clientId));
  if (unownedAny) return unownedAny;
  if (anyTabs.length > 0) return anyTabs[0];
  throw new Error('No hay pestañas abiertas en Chrome');
}

async function waitForTabComplete(tabId, timeoutMs = 15000) {
  const tab = await chrome.tabs.get(tabId);
  if (tab.status === 'complete') return tab;

  return new Promise((resolve) => {
    let settled = false;
    const done = async () => {
      if (settled) return;
      settled = true;
      chrome.tabs.onUpdated.removeListener(listener);
      clearTimeout(timer);
      try {
        resolve(await chrome.tabs.get(tabId));
      } catch {
        resolve(tab);
      }
    };
    const listener = (updatedId, info) => {
      if (updatedId === tabId && info.status === 'complete') {
        done();
      }
    };
    chrome.tabs.onUpdated.addListener(listener);
    const timer = setTimeout(done, timeoutMs);
  });
}

async function showPageFeedback(tabId, statusText, point = null) {
  const payload = JSON.stringify({ statusText, point });
  const expr = `(() => {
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
    await sendCdp(tabId, 'Runtime.evaluate', { expression: expr, returnByValue: true });
  } catch {}
}

async function resolveOwnerOffset(tabId, frameId) {
  try {
    const owner = await sendCdp(tabId, 'DOM.getFrameOwner', { frameId });
    if (!owner?.backendNodeId) return null;
    try {
      const resolved = await sendCdp(tabId, 'DOM.resolveNode', { backendNodeId: owner.backendNodeId });
      const objectId = resolved?.object?.objectId;
      if (objectId) {
        const res = await sendCdp(tabId, 'Runtime.callFunctionOn', {
          objectId,
          functionDeclaration: `function() {
            const r = this.getBoundingClientRect();
            const cs = getComputedStyle(this);
            const bl = parseFloat(cs.borderLeftWidth) || 0;
            const bt = parseFloat(cs.borderTopWidth) || 0;
            const pl = parseFloat(cs.paddingLeft) || 0;
            const pt = parseFloat(cs.paddingTop) || 0;
            return { x: Math.round(r.left + bl + pl), y: Math.round(r.top + bt + pt) };
          }`,
          returnByValue: true
        });
        if (res?.result?.value) return res.result.value;
      }
    } catch {}
    const box = await sendCdp(tabId, 'DOM.getBoxModel', { backendNodeId: owner.backendNodeId });
    const content = box?.model?.content;
    if (Array.isArray(content) && content.length >= 2) {
      return { x: Math.round(content[0]), y: Math.round(content[1]) };
    }
  } catch {}
  return null;
}

async function listFramesWithContexts(tabId) {
  const frames = [];
  let tree;
  try {
    const res = await sendCdp(tabId, 'Page.getFrameTree', {});
    tree = res?.frameTree;
  } catch {
    return [{ frameId: null, parentId: null, url: '', isTop: true, offsetX: 0, offsetY: 0, contextId: undefined, scriptingFrameId: undefined }];
  }

  const flatten = (node, depth = 0, parentId = null) => {
    if (!node?.frame) return;
    frames.push({
      frameId: node.frame.id,
      parentId,
      url: node.frame.url || '',
      isTop: depth === 0,
      offsetX: 0,
      offsetY: 0,
      contextId: undefined,
      scriptingFrameId: undefined
    });
    for (const child of node.childFrames || []) {
      flatten(child, depth + 1, node.frame.id);
    }
  };
  flatten(tree, 0, null);

  const frameById = new Map(frames.map((f) => [f.frameId, f]));

  for (let i = 1; i < frames.length; i++) {
    const f = frames[i];
    if (f.url && f.url.startsWith('javascript:')) continue;

    // Resolve iframe viewport offset even for cross-origin OOPIFs where createIsolatedWorld fails or url is empty.
    const ownOffset = await resolveOwnerOffset(tabId, f.frameId);
    if (ownOffset) {
      const parent = f.parentId ? frameById.get(f.parentId) : null;
      f.offsetX = (parent?.offsetX || 0) + ownOffset.x;
      f.offsetY = (parent?.offsetY || 0) + ownOffset.y;
    }

    if (!f.url || f.url === 'about:blank') continue;
    try {
      const world = await sendCdp(tabId, 'Page.createIsolatedWorld', {
        frameId: f.frameId,
        worldName: 'antigravity_op',
        grantUniveralAccess: true
      });
      f.contextId = world?.executionContextId;
    } catch {}
  }

  // Also inspect top-level <iframe> elements directly so OOPIFs omitted or anonymized by getFrameTree get exact offsets.
  const domIframes = await evalInFrame(tabId, frames[0], () => {
    return Array.from(document.querySelectorAll('iframe, frame')).map((el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const bl = parseFloat(cs.borderLeftWidth) || 0;
      const bt = parseFloat(cs.borderTopWidth) || 0;
      const br = parseFloat(cs.borderRightWidth) || 0;
      const bb = parseFloat(cs.borderBottomWidth) || 0;
      const pl = parseFloat(cs.paddingLeft) || 0;
      const pt = parseFloat(cs.paddingTop) || 0;
      const pr = parseFloat(cs.paddingRight) || 0;
      const pb = parseFloat(cs.paddingBottom) || 0;
      return {
        src: el.src || el.getAttribute('src') || '',
        x: Math.round(r.left + bl + pl),
        y: Math.round(r.top + bt + pt),
        w: Math.round(r.width - bl - br - pl - pr),
        h: Math.round(r.height - bt - bb - pt - pb)
      };
    }).filter((d) => d.w >= 4 && d.h >= 4);
  }).catch(() => []) || [];

  const needsScripting = frames.some((f) => !f.isTop && !f.contextId) || domIframes.length > frames.filter((f) => !f.isTop && f.contextId).length;
  if (needsScripting && chrome.scripting?.executeScript) {
    try {
      const probed = await chrome.scripting.executeScript({
        target: { tabId, allFrames: true },
        func: () => ({ href: location.href, isTop: window === top, iw: window.innerWidth, ih: window.innerHeight })
      });
      const available = (probed || []).filter((r) => r?.result && !r.result.isTop && r.frameId !== 0 && r.result.href !== 'about:blank');
      const usedScriptingIds = new Set();
      const usedDomIdx = new Set();

      const markResolvedFrame = (f) => {
        const baseUrl = f.url ? f.url.split('#')[0] : '';
        const sMatch = available.find((item) => !usedScriptingIds.has(item.frameId) && (item.result.href === f.url || (baseUrl && item.result.href.split('#')[0] === baseUrl)));
        if (sMatch) usedScriptingIds.add(sMatch.frameId);
        const dIdx = domIframes.findIndex((d, k) => !usedDomIdx.has(k) && ((f.url && (d.src === f.url || (baseUrl && d.src.split('#')[0] === baseUrl))) || (Math.abs(d.x - f.offsetX) <= 4 && Math.abs(d.y - f.offsetY) <= 4)));
        if (dIdx !== -1) usedDomIdx.add(dIdx);
      };

      for (const f of frames) {
        if (!f.isTop && f.contextId) markResolvedFrame(f);
      }

      const pickDomIframe = (href, iw, ih) => {
        const base = href.split('#')[0];
        let idx = domIframes.findIndex((d, k) => !usedDomIdx.has(k) && (d.src === href || d.src.split('#')[0] === base));
        if (idx === -1 && iw && ih) {
          idx = domIframes.findIndex((d, k) => !usedDomIdx.has(k) && Math.abs(d.w - iw) <= 8 && Math.abs(d.h - ih) <= 8);
        }
        if (idx === -1) {
          idx = domIframes.findIndex((_, k) => !usedDomIdx.has(k));
        }
        if (idx !== -1) {
          usedDomIdx.add(idx);
          return domIframes[idx];
        }
        return null;
      };

      const unresolved = frames.filter((f) => !f.isTop && !f.contextId && (!f.url || (f.url !== 'about:blank' && !f.url.startsWith('javascript:'))));
      for (const f of unresolved) {
        let match = f.url ? available.find((item) => !usedScriptingIds.has(item.frameId) && item.result.href === f.url) : null;
        if (!match && f.url) {
          const baseUrl = f.url.split('#')[0];
          match = available.find((item) => !usedScriptingIds.has(item.frameId) && item.result.href.split('#')[0] === baseUrl);
        }
        if (!match && available.length > 0) {
          match = available.find((item) => !usedScriptingIds.has(item.frameId));
        }
        if (match) {
          usedScriptingIds.add(match.frameId);
          f.scriptingFrameId = match.frameId;
          if (!f.url) f.url = match.result.href;
          if (f.offsetX === 0 && f.offsetY === 0) {
            const d = pickDomIframe(match.result.href, match.result.iw, match.result.ih);
            if (d) {
              f.offsetX = d.x;
              f.offsetY = d.y;
            }
          }
        }
      }

      for (const item of available) {
        if (usedScriptingIds.has(item.frameId)) continue;
        usedScriptingIds.add(item.frameId);
        const d = pickDomIframe(item.result.href, item.result.iw, item.result.ih);
        frames.push({
          frameId: `oo-${item.frameId}`,
          parentId: frames[0]?.frameId || null,
          url: item.result.href,
          isTop: false,
          offsetX: d ? d.x : 0,
          offsetY: d ? d.y : 0,
          contextId: undefined,
          scriptingFrameId: item.frameId
        });
      }
    } catch {}
  }

  return frames;
}

async function evalInFrame(tabId, frame, fn, args = []) {
  if (!frame || frame.isTop || frame.contextId) {
    const evalParams = {
      expression: `(${fn.toString()})(...${JSON.stringify(args)})`,
      returnByValue: true,
      awaitPromise: false
    };
    if (frame && !frame.isTop && frame.contextId) {
      evalParams.contextId = frame.contextId;
    }
    const res = await sendCdp(tabId, 'Runtime.evaluate', evalParams);
    if (res?.exceptionDetails) return null;
    return res?.result?.value ?? null;
  }
  if (frame.scriptingFrameId != null && chrome.scripting?.executeScript) {
    const injected = await chrome.scripting.executeScript({
      target: { tabId, frameIds: [frame.scriptingFrameId] },
      func: fn,
      args
    });
    return injected?.[0]?.result ?? null;
  }
  return null;
}

function frameCollectSnapshot(maxEl, maxTxt) {
  const vw = window.innerWidth || document.documentElement.clientWidth || 0;
  const vh = window.innerHeight || document.documentElement.clientHeight || 0;

  const isVisible = (el) => {
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity || '1') === 0) return false;
    const rect = el.getBoundingClientRect();
    const isFile = el.tagName === 'INPUT' && el.getAttribute('type') === 'file';
    if (!isFile && (rect.width < 4 || rect.height < 4)) return false;
    if (!isFile && (rect.bottom < 0 || rect.right < 0 || rect.top > vh || rect.left > vw)) return false;
    return true;
  };

  const selector = 'a[href], button, input, textarea, select, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="checkbox"], [role="textbox"], [contenteditable="true"], [tabindex]:not([tabindex="-1"])';
  const nodes = Array.from(document.querySelectorAll(selector));
  const elements = [];
  for (const el of nodes) {
    if (elements.length >= maxEl) break;
    if (el.id && el.id.startsWith('__antigravity_op_')) continue;
    if (!isVisible(el)) continue;
    const rect = el.getBoundingClientRect();
    const isFile = el.tagName === 'INPUT' && el.getAttribute('type') === 'file';
    const rawText = (el.innerText || el.textContent || el.value || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('title') || (isFile ? 'Subir archivo' : '')).replace(/\s+/g, ' ').trim();
    const label = rawText.slice(0, 120);
    if (!label && !['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) continue;

    elements.push({
      tag: el.tagName.toLowerCase(),
      type: el.getAttribute('type') || undefined,
      role: el.getAttribute('role') || undefined,
      text: label,
      ariaLabel: el.getAttribute('aria-label') || undefined,
      placeholder: el.getAttribute('placeholder') || undefined,
      href: el.tagName === 'A' ? (el.getAttribute('href') || '').slice(0, 200) : undefined,
      cx: Math.round(rect.left + rect.width / 2),
      cy: Math.round(rect.top + rect.height / 2),
      rect: {
        x: Math.round(rect.left),
        y: Math.round(rect.top),
        w: Math.round(rect.width),
        h: Math.round(rect.height)
      }
    });
  }

  const bodyText = (document.body?.innerText || '').replace(/\n{3,}/g, '\n\n').trim().slice(0, maxTxt);
  return {
    url: location.href,
    title: document.title,
    viewport: { width: vw, height: vh },
    scrollY: Math.round(window.scrollY || 0),
    elements,
    text: bodyText
  };
}

async function extractDomSnapshot(tabId, maxElements = 50, maxTextChars = 4000) {
  const frames = await listFramesWithContexts(tabId);
  const allElements = [];
  const textParts = [];
  let topInfo = { url: '', title: '', viewport: null, scrollY: 0 };

  for (let fIdx = 0; fIdx < frames.length; fIdx++) {
    const f = frames[fIdx];
    if (!f.isTop && !f.contextId && f.scriptingFrameId == null) continue;
    const remaining = Math.max(0, (Number(maxElements) || 50) - allElements.length);

    try {
      const val = await evalInFrame(tabId, f, frameCollectSnapshot, [remaining, Number(maxTextChars) || 4000]);
      if (!val) continue;

      if (f.isTop) {
        topInfo = {
          url: val.url || '',
          title: val.title || '',
          viewport: val.viewport || null,
          scrollY: val.scrollY ?? 0
        };
      }

      for (const el of val.elements || []) {
        if (allElements.length >= (Number(maxElements) || 50)) break;
        allElements.push({
          index: allElements.length,
          ...(f.isTop ? {} : { frameIndex: fIdx, frameId: f.frameId, frameUrl: f.url.slice(0, 120) }),
          ...el,
          cx: Math.round(el.cx + f.offsetX),
          cy: Math.round(el.cy + f.offsetY),
          rect: {
            x: Math.round(el.rect.x + f.offsetX),
            y: Math.round(el.rect.y + f.offsetY),
            w: el.rect.w,
            h: el.rect.h
          }
        });
      }

      if (val.text) {
        textParts.push(f.isTop ? val.text : `[iframe ${fIdx}] ${val.text}`);
      }
    } catch {}
  }

  lastElementMap.set(tabId, allElements);
  lastFrameList.set(tabId, frames);
  return {
    ...topInfo,
    elements: allElements,
    text: textParts.join('\n\n').slice(0, Number(maxTextChars) || 4000)
  };
}

async function captureScreenshotWithTimeout(tabId, quality = 70, timeoutMs = 4500) {
  try {
    const capPromise = sendCdp(tabId, 'Page.captureScreenshot', {
      format: 'jpeg',
      quality: Math.max(20, Math.min(95, Number(quality) || 70))
    });
    const result = await Promise.race([
      capPromise,
      sleep(timeoutMs).then(() => ({ __timeout: true }))
    ]);
    if (result?.__timeout) {
      return { data: null, warning: 'Screenshot omitido por throttling en pestaña en segundo plano; mapa DOM/texto disponible.' };
    }
    return { data: result?.data || null, warning: null };
  } catch (err) {
    return { data: null, warning: err?.message || String(err) };
  }
}

async function takeSnapshot(tabId, opts = {}) {
  const tab = await chrome.tabs.get(tabId);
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
    const shot = await captureScreenshotWithTimeout(tabId, quality);
    screenshotBase64 = shot.data;
    screenshotWarning = shot.warning;
  }

  return {
    engine: 'chrome_extension_cdp',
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
    recentDialogs: (tabDialogs.get(tabId) || []).slice(-5),
    domError,
    imageBase64: screenshotBase64,
    mimeType: screenshotBase64 ? 'image/jpeg' : null,
    screenshotWarning
  };
}

const SPECIAL_KEYS = {
  Enter: { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 },
  Tab: { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 },
  Escape: { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 },
  Backspace: { key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8, nativeVirtualKeyCode: 8 },
  Delete: { key: 'Delete', code: 'Delete', windowsVirtualKeyCode: 46, nativeVirtualKeyCode: 46 },
  ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40, nativeVirtualKeyCode: 40 },
  ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38, nativeVirtualKeyCode: 38 },
  ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37, nativeVirtualKeyCode: 37 },
  ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39, nativeVirtualKeyCode: 39 },
  Space: { key: ' ', code: 'Space', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 }
};

function modifierBitmask(mods = []) {
  let mask = 0;
  for (const m of mods) {
    const k = String(m).toLowerCase();
    if (k === 'alt') mask |= 1;
    else if (k === 'ctrl' || k === 'control') mask |= 2;
    else if (k === 'meta' || k === 'cmd') mask |= 4;
    else if (k === 'shift') mask |= 8;
  }
  return mask;
}

async function dispatchKey(tabId, keyName, modifiers = []) {
  const mask = modifierBitmask(modifiers);
  const spec = SPECIAL_KEYS[keyName] || {
    key: keyName,
    code: keyName.length === 1 ? `Key${keyName.toUpperCase()}` : keyName,
    windowsVirtualKeyCode: keyName.length === 1 ? keyName.toUpperCase().charCodeAt(0) : 0
  };
  await sendCdp(tabId, 'Input.dispatchKeyEvent', { type: 'rawKeyDown', modifiers: mask, ...spec });
  await sendCdp(tabId, 'Input.dispatchKeyEvent', { type: 'keyUp', modifiers: mask, ...spec });
}

async function isTabWindowMinimized(tab) {
  try {
    if (tab?.windowId && chrome.windows?.get) {
      const win = await chrome.windows.get(tab.windowId);
      if (win?.state === 'minimized') return true;
    }
  } catch {}
  try {
    const res = await sendCdp(tab.id, 'Runtime.evaluate', {
      expression: '({ ow: window.outerWidth, oh: window.outerHeight })',
      returnByValue: true
    });
    const v = res?.result?.value;
    if (v && (v.ow === 0 || v.oh === 0)) return true;
  } catch {}
  return false;
}

function frameDomClick(opts) {
  const { selector, text, localX, localY, button, clickCount } = opts || {};
  let el = null;
  if (selector) {
    el = document.querySelector(selector);
  }
  if (!el && text) {
    const lower = String(text).toLowerCase();
    const candidates = Array.from(document.querySelectorAll('a, button, input, textarea, select, [role="button"], [role="link"], [role="tab"], [role="menuitem"], span, div'));
    el = candidates.find((n) => {
      if (n.tagName === 'IFRAME' || n.tagName === 'FRAME') return false;
      const s = window.getComputedStyle(n);
      if (s.display === 'none' || s.visibility === 'hidden') return false;
      const r = n.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) return false;
      const label = (n.innerText || n.getAttribute('aria-label') || n.value || '').trim().toLowerCase();
      return label && label.includes(lower);
    }) || null;
  }
  if (!el && typeof localX === 'number' && typeof localY === 'number') {
    const hit = document.elementFromPoint(localX, localY);
    if (hit && hit.tagName !== 'IFRAME' && hit.tagName !== 'FRAME') {
      el = hit.closest('a, button, input, textarea, select, label, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="checkbox"], [tabindex]') || hit;
    }
  }
  if (!el) return { clicked: false };
  el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
  try { el.focus({ preventScroll: true }); } catch {}
  const r = el.getBoundingClientRect();
  const cx = Math.round(r.left + r.width / 2);
  const cy = Math.round(r.top + r.height / 2);
  const btnNum = button === 'right' ? 2 : (button === 'middle' ? 1 : 0);
  const common = { bubbles: true, cancelable: true, composed: true, view: window, clientX: cx, clientY: cy, button: btnNum, buttons: btnNum === 0 ? 1 : 2 };
  try { el.dispatchEvent(new PointerEvent('pointerdown', common)); } catch {}
  try { el.dispatchEvent(new MouseEvent('mousedown', common)); } catch {}
  try { el.dispatchEvent(new PointerEvent('pointerup', { ...common, buttons: 0 })); } catch {}
  try { el.dispatchEvent(new MouseEvent('mouseup', { ...common, buttons: 0 })); } catch {}
  if (btnNum === 0) {
    el.click();
    if ((clickCount || 1) >= 2) {
      try { el.dispatchEvent(new MouseEvent('dblclick', { ...common, buttons: 0, detail: 2 })); } catch {}
    }
  } else if (btnNum === 2) {
    try { el.dispatchEvent(new MouseEvent('contextmenu', common)); } catch {}
  }
  return { clicked: true, tag: el.tagName, id: el.id || null };
}

async function dispatchMouseClick(tabId, x, y, button = 'left', clickCount = 1) {
  await showPageFeedback(tabId, `Click (${Math.round(x)}, ${Math.round(y)})`, { x, y });
  await sendCdp(tabId, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await sendCdp(tabId, 'Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, clickCount });
  await sendCdp(tabId, 'Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, clickCount });
}

function frameResolveElement(selector, text) {
  let el = null;
  if (selector) {
    el = document.querySelector(selector);
  } else if (text) {
    const lower = text.toLowerCase();
    const candidates = Array.from(document.querySelectorAll('a, button, input, textarea, [role="button"], [role="link"], [role="tab"], [role="menuitem"], span, div'));
    el = candidates.find((n) => {
      const s = window.getComputedStyle(n);
      if (s.display === 'none' || s.visibility === 'hidden') return false;
      const r = n.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) return false;
      const label = (n.innerText || n.getAttribute('aria-label') || n.value || '').trim().toLowerCase();
      return label && label.includes(lower);
    });
  }
  if (!el) return null;
  el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
  const r = el.getBoundingClientRect();
  return {
    x: Math.round(r.left + r.width / 2),
    y: Math.round(r.top + r.height / 2),
    label: (el.innerText || el.getAttribute('aria-label') || '').slice(0, 60)
  };
}

function frameVerifyOrFillText(opts) {
  const { selector, localX, localY, text, clear, forceDom } = opts;
  let el = null;
  if (selector) {
    el = document.querySelector(selector);
    if (el && !['INPUT', 'TEXTAREA'].includes(el.tagName) && !el.isContentEditable) {
      el = el.querySelector('input, textarea, [contenteditable="true"], [role="textbox"]') || el;
    }
  }
  if (!el && document.activeElement && document.activeElement !== document.body && document.activeElement !== document.documentElement) {
    el = document.activeElement;
  }
  if (!el && typeof localX === 'number' && typeof localY === 'number') {
    const hit = document.elementFromPoint(localX, localY);
    el = hit?.closest('input, textarea, [contenteditable="true"], [role="textbox"], [role="combobox"]') || hit;
  }
  const hasFocus = document.hasFocus();
  if (!el) return { found: false, method: 'none', hasFocus };

  const isTextInput = el.tagName === 'INPUT' || el.tagName === 'TEXTAREA';
  const cur = isTextInput ? (el.value || '') : (el.textContent || '');
  const cdpWorked = !forceDom && (text === '' ? (clear ? cur === '' : true) : (clear ? cur === text : cur.endsWith(text)));
  if (cdpWorked) {
    return { found: true, method: 'cdp', ok: true, hasFocus, tag: el.tagName, valuePreview: cur.slice(0, 80) };
  }

  el.focus({ preventScroll: true });
  if (isTextInput) {
    const nextVal = clear ? text : ((el.value || '') + text);
    const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement?.prototype : window.HTMLInputElement?.prototype;
    const desc = (proto && Object.getOwnPropertyDescriptor(proto, 'value')) || Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value');
    if (desc?.set) desc.set.call(el, nextVal);
    else el.value = nextVal;
    try { el.setSelectionRange(nextVal.length, nextVal.length); } catch {}
    try { el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: text })); } catch {}
    try { el.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: false, inputType: 'insertText', data: text })); } catch {
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return {
      found: true,
      method: 'dom_fallback',
      ok: (el.value || '').includes(text) && (!clear || el.value === text),
      hasFocus,
      tag: el.tagName,
      valuePreview: (el.value || '').slice(0, 80)
    };
  }

  if (el.isContentEditable) {
    if (clear) {
      try { document.execCommand('selectAll', false, null); } catch {}
    }
    let inserted = false;
    try { inserted = document.execCommand('insertText', false, text); } catch {}
    if (!inserted || !((el.textContent || '').includes(text))) {
      el.textContent = clear ? text : ((el.textContent || '') + text);
      try { el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text })); } catch {
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }
    return {
      found: true,
      method: 'dom_fallback',
      ok: (el.textContent || '').includes(text),
      hasFocus,
      tag: el.tagName,
      valuePreview: (el.textContent || '').slice(0, 80)
    };
  }

  return { found: true, method: 'uneditable', ok: false, hasFocus, tag: el.tagName, valuePreview: cur.slice(0, 80) };
}

function frameSubmitEnter(opts) {
  const { selector, localX, localY } = opts;
  let el = null;
  if (selector) {
    el = document.querySelector(selector);
    if (el && !['INPUT', 'TEXTAREA'].includes(el.tagName) && !el.isContentEditable) {
      el = el.querySelector('input, textarea, [contenteditable="true"], [role="textbox"]') || el;
    }
  }
  if (!el && document.activeElement && document.activeElement !== document.body && document.activeElement !== document.documentElement) {
    el = document.activeElement;
  }
  if (!el && typeof localX === 'number' && typeof localY === 'number') {
    const hit = document.elementFromPoint(localX, localY);
    el = hit?.closest('input, textarea, [contenteditable="true"], [role="textbox"], [role="combobox"]') || hit;
  }
  if (!el) return { submitted: false };
  el.focus({ preventScroll: true });
  const init = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, charCode: 13, bubbles: true, cancelable: true, composed: true };
  const notCancelled = el.dispatchEvent(new KeyboardEvent('keydown', init));
  el.dispatchEvent(new KeyboardEvent('keypress', init));
  el.dispatchEvent(new KeyboardEvent('keyup', init));
  let usedForm = false;
  if (notCancelled && el.form) {
    usedForm = true;
    try {
      if (typeof el.form.requestSubmit === 'function') el.form.requestSubmit();
      else el.form.submit();
    } catch {}
  }
  return { submitted: true, notCancelled, usedForm };
}

async function resolveElementAcrossFrames(tabId, action) {
  if (typeof action.index === 'number') {
    let list = lastElementMap.get(tabId);
    if (!list) {
      const snap = await extractDomSnapshot(tabId, 60, 500);
      list = snap.elements;
    }
    const found = list.find((e) => e.index === action.index);
    if (!found) {
      throw new Error(`Elemento index=${action.index} no encontrado en el último snapshot`);
    }
    const frames = lastFrameList.get(tabId) || [];
    const frame = frames[found.frameIndex ?? 0] || frames[0] || { isTop: true, offsetX: 0, offsetY: 0 };
    return {
      x: found.cx,
      y: found.cy,
      localX: found.cx - (frame.offsetX || 0),
      localY: found.cy - (frame.offsetY || 0),
      label: found.text,
      frame
    };
  }

  const frames = await listFramesWithContexts(tabId);
  for (const f of frames) {
    if (!f.isTop && !f.contextId && f.scriptingFrameId == null) continue;
    try {
      const coords = await evalInFrame(tabId, f, frameResolveElement, [action.selector || null, action.text || null]);
      if (coords) {
        return {
          x: Math.round(coords.x + f.offsetX),
          y: Math.round(coords.y + f.offsetY),
          localX: coords.x,
          localY: coords.y,
          label: coords.label,
          frame: f
        };
      }
    } catch {}
  }

  throw new Error(`No se encontró elemento (${action.selector || action.text})`);
}

async function uploadFilesAcrossFrames(tabId, action) {
  const files = Array.isArray(action.files) ? action.files : [action.files].filter(Boolean);
  if (files.length === 0) throw new Error('upload_file requiere files');
  const selectorJson = JSON.stringify(action.selector || 'input[type="file"]');
  const frames = await listFramesWithContexts(tabId);

  for (const f of frames) {
    if (!f.isTop && !f.contextId) continue;
    const evalParams = {
      expression: `document.querySelector(${selectorJson})`,
      returnByValue: false
    };
    if (!f.isTop && f.contextId) evalParams.contextId = f.contextId;
    try {
      const res = await sendCdp(tabId, 'Runtime.evaluate', evalParams);
      const objectId = res?.result?.objectId;
      if (!objectId) continue;
      await sendCdp(tabId, 'DOM.setFileInputFiles', { objectId, files });
      return { ok: true, files, selector: action.selector || 'input[type="file"]' };
    } catch {}
  }

  // Try direct OOPIF target attach when an unresolved cross-origin frame has an attachable target.
  const oopifFrames = frames.filter((f) => !f.isTop && !f.contextId && f.url);
  if (oopifFrames.length > 0 && chrome.debugger.getTargets) {
    try {
      const targets = await chrome.debugger.getTargets();
      for (const f of oopifFrames) {
        const tgt = targets.find((t) => !t.attached && t.url === f.url && (t.type === 'iframe' || t.type === 'other'));
        if (!tgt) continue;
        try {
          await chrome.debugger.attach({ targetId: tgt.id }, '1.3');
          await chrome.debugger.sendCommand({ targetId: tgt.id }, 'DOM.enable', {}).catch(() => {});
          const res = await chrome.debugger.sendCommand({ targetId: tgt.id }, 'Runtime.evaluate', {
            expression: `document.querySelector(${selectorJson})`,
            returnByValue: false
          });
          const objectId = res?.result?.objectId;
          if (objectId) {
            await chrome.debugger.sendCommand({ targetId: tgt.id }, 'DOM.setFileInputFiles', { objectId, files });
            return { ok: true, files, selector: action.selector || 'input[type="file"]', oopif: true };
          }
        } catch {} finally {
          await chrome.debugger.detach({ targetId: tgt.id }).catch(() => {});
        }
      }
    } catch {}
  }

  throw new Error(`No se encontró input[type="file"] (${action.selector || 'input[type="file"]'})`);
}

async function withTabLock(tabId, autoDetachMs, fn) {
  const prev = tabOpQueues.get(tabId) || Promise.resolve();
  const run = prev.then(
    async () => {
      clearIdleDetach(tabId);
      activeTabOps.add(tabId);
      try {
        return await fn();
      } finally {
        activeTabOps.delete(tabId);
        if (autoDetachMs !== 0 && attachedTabs.has(tabId)) {
          scheduleIdleDetach(tabId, autoDetachMs ?? DEFAULT_AUTO_DETACH_MS);
        }
      }
    },
    async () => {
      clearIdleDetach(tabId);
      activeTabOps.add(tabId);
      try {
        return await fn();
      } finally {
        activeTabOps.delete(tabId);
        if (autoDetachMs !== 0 && attachedTabs.has(tabId)) {
          scheduleIdleDetach(tabId, autoDetachMs ?? DEFAULT_AUTO_DETACH_MS);
        }
      }
    }
  );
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
    const wins = await chrome.windows.getAll({ windowTypes: ['normal'] });
    let target =
      wins.find((w) => w.state !== 'minimized' && w.focused) ||
      wins.find((w) => w.state !== 'minimized') ||
      wins[0] ||
      null;
    if (!target && ensureWindowVisible && chrome.windows?.create) {
      target = await chrome.windows.create({ url: 'about:blank', state: 'normal', focused: false });
    } else if (target && ensureWindowVisible && target.state === 'minimized' && chrome.windows?.update) {
      target = await chrome.windows.update(target.id, { state: 'normal' }).catch(() => target);
    }
    return target?.id ?? null;
  } catch {
    return null;
  }
}

async function ensureTabWindowVisible(tabId, activateTab = false) {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (tab?.windowId && chrome.windows?.get) {
      const win = await chrome.windows.get(tab.windowId);
      if (win?.state === 'minimized') {
        await chrome.windows.update(tab.windowId, { state: 'normal' });
      }
    }
    if (activateTab) {
      await chrome.tabs.update(tabId, { active: true });
    }
  } catch {}
}

const VALID_TAB_GROUP_COLORS = new Set(['grey', 'blue', 'red', 'yellow', 'green', 'pink', 'purple', 'cyan', 'orange']);
const NO_CDP_ACT_TYPES = new Set(['group_tabs', 'ungroup_tabs', 'detach', 'handoff', 'reveal_tab', 'wait']);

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
  if (!chrome.tabGroups?.query) return [];
  try {
    const groups = await chrome.tabGroups.query(filter);
    return (groups || []).map(formatTabGroup);
  } catch {
    return [];
  }
}

async function executeGroupTabs(opts = {}, fallbackTabId = null) {
  if (!chrome.tabs?.group || !chrome.tabGroups?.update) {
    throw new Error('API chrome.tabGroups no disponible. Recarga la extensión Antigravity Operator en chrome://extensions para aplicar el permiso "tabGroups".');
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
    targetGroupId = await chrome.tabs.group(groupOpts);
  }

  const updateProps = {};
  if (typeof opts.title === 'string') updateProps.title = opts.title;
  if (color !== undefined) updateProps.color = color;
  if (typeof opts.collapsed === 'boolean') updateProps.collapsed = opts.collapsed;

  let group = null;
  if (Object.keys(updateProps).length > 0) {
    group = await chrome.tabGroups.update(targetGroupId, updateProps);
  } else if (chrome.tabGroups?.get) {
    group = await chrome.tabGroups.get(targetGroupId);
  }

  const memberTabs = await chrome.tabs.query({ groupId: targetGroupId }).catch(() => []);
  return {
    ok: true,
    groupId: targetGroupId,
    group: formatTabGroup(group),
    tabIds: memberTabs.length > 0 ? memberTabs.map((t) => t.id) : tabIds
  };
}

async function executeUngroupTabs(opts = {}, fallbackTabId = null) {
  if (!chrome.tabs?.ungroup) {
    throw new Error('API chrome.tabs.ungroup no disponible en esta versión de Chrome.');
  }
  const rawTabIds = opts.tab_ids !== undefined ? opts.tab_ids : opts.tabIds;
  let tabIds = normalizeTabIds(rawTabIds);
  const rawGroupId = opts.group_id !== undefined ? opts.group_id : opts.groupId;
  const groupId = rawGroupId != null && Number.isInteger(Number(rawGroupId)) ? Number(rawGroupId) : null;

  if (tabIds.length === 0 && groupId != null) {
    const inGroup = await chrome.tabs.query({ groupId });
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

  await chrome.tabs.ungroup(tabIds);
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
      const tabs = await chrome.tabs.query({});
      const tabGroups = await queryTabGroupsSafe();
      const scopedOwned = clientId
        ? Array.from(ownedTabs.entries()).filter(([, owner]) => owner === clientId).map(([id]) => id)
        : Array.from(ownedTabs.keys());
      return {
        extensionId: chrome.runtime.id,
        version: chrome.runtime.getManifest().version,
        nativeConnected,
        pipeConnected,
        lastError,
        tabGroupsSupported: Boolean(chrome.tabGroups?.update && chrome.tabs?.group),
        tabGroups,
        attachedTabIds: Array.from(attachedTabs),
        ownedTabIds: scopedOwned,
        allOwnedTabIds: Array.from(ownedTabs.keys()),
        tabs: tabs.map((t) => ({
          id: t.id,
          windowId: t.windowId,
          groupId: t.groupId ?? -1,
          active: t.active,
          title: t.title || '',
          url: t.url || '',
          attached: attachedTabs.has(t.id),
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
          tabGroupsSupported: Boolean(chrome.tabGroups?.update && chrome.tabs?.group),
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
      const tab = await chrome.tabs.create({ url, active, ...(windowId != null ? { windowId } : {}) });
      if (ensureVisible) {
        await ensureTabWindowVisible(tab.id, active);
      }
      ownedTabs.set(tab.id, clientId || 'legacy');
      return await withTabLock(tab.id, params.auto_detach_ms, async () => {
        await waitForTabComplete(tab.id, params.load_timeout_ms ?? 15000);
        if ((params.wait_ms ?? 1000) > 0) await sleep(params.wait_ms ?? 1000);
        await showPageFeedback(tab.id, forUser ? 'Pestaña abierta para ti' : 'Pestaña abierta en segundo plano');
        const snap = await takeSnapshot(tab.id, {
          max_elements: params.max_elements ?? 45,
          max_text_chars: params.max_text_chars ?? 4000,
          quality: params.quality ?? 70,
          include_screenshot: params.include_screenshot !== false
        });
        if (params.detach || forUser) await detachTab(tab.id);
        return snap;
      });
    }

    case 'snapshot': {
      const tab = await resolveTargetTab(params.tab_id, clientId);
      return await withTabLock(tab.id, params.auto_detach_ms, async () => {
        await showPageFeedback(tab.id, 'Leyendo página');
        const snap = await takeSnapshot(tab.id, params);
        if (params.detach) await detachTab(tab.id);
        return snap;
      });
    }

    case 'act': {
      const actions = Array.isArray(params.actions) ? params.actions : [];
      const nonEmptyActions = actions.filter((a) => a && a.type);
      const isNoCdpBatch = nonEmptyActions.length > 0 && nonEmptyActions.every((a) => NO_CDP_ACT_TYPES.has(a.type));
      const tab = await resolveTargetTab(params.tab_id, clientId);
      const tabId = tab.id;
      const needsMinimizedCheck = nonEmptyActions.some((a) =>
        ['click', 'click_element', 'click_selector', 'click_text', 'type'].includes(a.type)
      );
      const minimized = needsMinimizedCheck ? await isTabWindowMinimized(tab) : false;
      return await withTabLock(tabId, params.auto_detach_ms, async () => {
        const results = [];
        let detachedByAction = false;

        for (const action of actions) {
          if (!action || !action.type) continue;
          switch (action.type) {
            case 'click': {
              const x = Number(action.x);
              const y = Number(action.y);
              if (minimized) {
                await showPageFeedback(tabId, `Click DOM (${Math.round(x)}, ${Math.round(y)})`, { x, y });
                const frames = await listFramesWithContexts(tabId);
                let clicked = false;
                for (let i = frames.length - 1; i >= 0; i--) {
                  const f = frames[i];
                  if (!f.isTop && !f.contextId && f.scriptingFrameId == null) continue;
                  const lx = Math.round(x - (f.offsetX || 0));
                  const ly = Math.round(y - (f.offsetY || 0));
                  if (lx < 0 || ly < 0) continue;
                  const r = await evalInFrame(tabId, f, frameDomClick, [{ localX: lx, localY: ly, button: action.button || 'left', clickCount: action.click_count || 1 }]).catch(() => null);
                  if (r?.clicked) {
                    clicked = true;
                    break;
                  }
                }
                results.push({ type: 'click', ok: clicked, x: action.x, y: action.y, method: 'dom_minimized' });
              } else {
                await dispatchMouseClick(tabId, x, y, action.button || 'left', action.click_count || 1);
                results.push({ type: 'click', ok: true, x: action.x, y: action.y });
              }
              break;
            }
            case 'click_element':
            case 'click_selector':
            case 'click_text': {
              const target = await resolveElementAcrossFrames(tabId, action);
              if (minimized) {
                await showPageFeedback(tabId, `Click DOM (${Math.round(target.x)}, ${Math.round(target.y)})`, { x: target.x, y: target.y });
                const r = await evalInFrame(tabId, target.frame, frameDomClick, [{
                  selector: action.selector || null,
                  text: typeof action.index === 'number' ? null : (action.text || null),
                  localX: target.localX,
                  localY: target.localY,
                  button: action.button || 'left',
                  clickCount: action.click_count || 1
                }]).catch(() => null);
                results.push({ type: action.type, ok: Boolean(r?.clicked), method: 'dom_minimized', ...target });
              } else {
                await dispatchMouseClick(tabId, target.x, target.y, action.button || 'left', action.click_count || 1);
                results.push({ type: action.type, ok: true, ...target });
              }
              break;
            }
            case 'type': {
              let target = null;
              let targetFrame = null;
              if (typeof action.index === 'number' || action.selector) {
                target = await resolveElementAcrossFrames(tabId, action);
                targetFrame = target.frame;
                if (minimized) {
                  await evalInFrame(tabId, targetFrame, frameDomClick, [{
                    selector: action.selector || null,
                    localX: target.localX,
                    localY: target.localY,
                    button: 'left',
                    clickCount: 1
                  }]).catch(() => null);
                } else {
                  await dispatchMouseClick(tabId, target.x, target.y);
                  await sleep(80);
                }
              } else {
                const frames = await listFramesWithContexts(tabId);
                targetFrame = frames[0] || { isTop: true, offsetX: 0, offsetY: 0 };
                for (let i = frames.length - 1; i >= 1; i--) {
                  const f = frames[i];
                  if (!f.contextId && f.scriptingFrameId == null) continue;
                  const active = await evalInFrame(tabId, f, () => {
                    const a = document.activeElement;
                    return Boolean(a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable));
                  }).catch(() => false);
                  if (active) {
                    targetFrame = f;
                    break;
                  }
                }
              }
              if (!minimized && action.clear) {
                await dispatchKey(tabId, 'a', ['ctrl']);
                await dispatchKey(tabId, 'Backspace');
              }
              const text = String(action.text ?? '');
              await showPageFeedback(tabId, 'Escribiendo texto');
              if (!minimized) {
                await sendCdp(tabId, 'Input.insertText', { text });
                await sleep(40);
              }
              const verified = await evalInFrame(tabId, targetFrame, frameVerifyOrFillText, [{
                selector: action.selector || null,
                localX: target?.localX ?? null,
                localY: target?.localY ?? null,
                text,
                clear: Boolean(action.clear),
                forceDom: minimized
              }]).catch(() => null);
              let enterInfo = null;
              if (action.press_enter) {
                if (!minimized) {
                  await dispatchKey(tabId, 'Enter');
                }
                if (minimized || !verified?.hasFocus || verified?.method === 'dom_fallback') {
                  await sleep(30);
                  enterInfo = await evalInFrame(tabId, targetFrame, frameSubmitEnter, [{
                    selector: action.selector || null,
                    localX: target?.localX ?? null,
                    localY: target?.localY ?? null
                  }]).catch(() => null);
                }
              }
              results.push({
                type: 'type',
                ok: verified ? Boolean(verified.ok) : true,
                length: text.length,
                method: verified?.method || (minimized ? 'dom_fallback' : 'cdp'),
                hasFocus: verified?.hasFocus,
                valuePreview: verified?.valuePreview,
                ...(enterInfo ? { enterInfo } : {})
              });
              break;
            }
            case 'upload_file': {
              const res = await uploadFilesAcrossFrames(tabId, action);
              results.push({ type: 'upload_file', ...res });
              break;
            }
            case 'handle_dialog': {
              tabDialogPolicy.set(tabId, { accept: action.accept !== false, promptText: action.prompt_text || '' });
              results.push({ type: 'handle_dialog', ok: true, policy: tabDialogPolicy.get(tabId) });
              break;
            }
            case 'set_download_dir': {
              try {
                await sendCdp(tabId, 'Browser.setDownloadBehavior', {
                  behavior: action.path ? 'allow' : 'default',
                  downloadPath: action.path || undefined
                });
                results.push({ type: 'set_download_dir', ok: true, downloadPath: action.path });
              } catch (err) {
                results.push({ type: 'set_download_dir', ok: false, error: err?.message || String(err) });
              }
              break;
            }
            case 'key': {
              await showPageFeedback(tabId, `Tecla ${action.key}`);
              await dispatchKey(tabId, String(action.key), action.modifiers || []);
              results.push({ type: 'key', ok: true, key: action.key });
              break;
            }
            case 'scroll': {
              const x = Number(action.x ?? 400);
              const y = Number(action.y ?? 300);
              const dx = Number(action.dx ?? 0);
              const dy = Number(action.dy ?? 500);
              await showPageFeedback(tabId, 'Desplazando vista', { x, y });
              await sendCdp(tabId, 'Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: dx, deltaY: dy });
              results.push({ type: 'scroll', ok: true, dx, dy });
              break;
            }
            case 'navigate': {
              await showPageFeedback(tabId, 'Navegando');
              await chrome.tabs.update(tabId, { url: action.url });
              await waitForTabComplete(tabId, action.load_timeout_ms ?? 15000);
              if ((action.wait_ms ?? 900) > 0) await sleep(action.wait_ms ?? 900);
              results.push({ type: 'navigate', ok: true, url: action.url });
              break;
            }
            case 'wait': {
              await sleep(Number(action.ms ?? 500));
              results.push({ type: 'wait', ok: true, ms: Number(action.ms ?? 500) });
              break;
            }
            case 'eval': {
              const res = await sendCdp(tabId, 'Runtime.evaluate', {
                expression: String(action.script ?? ''),
                returnByValue: true,
                awaitPromise: true
              });
              if (res?.exceptionDetails) throw new Error(res.exceptionDetails.text || 'Error en eval');
              results.push({ type: 'eval', ok: true, value: res?.result?.value ?? null });
              break;
            }
            case 'detach': {
              await detachTab(tabId);
              detachedByAction = true;
              results.push({ type: 'detach', ok: true });
              break;
            }
            case 'handoff':
            case 'reveal_tab': {
              await ensureTabWindowVisible(tabId, Boolean(action.active));
              if (action.type === 'handoff' || action.detach !== false) {
                await detachTab(tabId);
                detachedByAction = true;
              }
              results.push({ type: action.type, ok: true, windowVisible: true, detached: detachedByAction });
              break;
            }
            case 'group_tabs': {
              const res = await executeGroupTabs(action, tabId);
              results.push({ type: 'group_tabs', ...res });
              break;
            }
            case 'ungroup_tabs': {
              const res = await executeUngroupTabs(action, tabId);
              results.push({ type: 'ungroup_tabs', ...res });
              break;
            }
            default:
              results.push({ type: action.type, ok: false, error: `Acción no soportada: ${action.type}` });
          }
        }

        if ((params.wait_after_ms ?? 400) > 0 && !isNoCdpBatch) await sleep(params.wait_after_ms ?? 400);

        const defaultIncludeSnapshot = !isNoCdpBatch;
        const requestedIncludeSnapshot =
          params.include_snapshot === undefined ? defaultIncludeSnapshot : Boolean(params.include_snapshot);
        const includeSnapshot = requestedIncludeSnapshot && !detachedByAction;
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

        if ((params.detach || params.for_user) && !detachedByAction) {
          await detachTab(tabId);
        }

        return {
          tabId,
          actionsExecuted: results,
          ...(snapshot || {})
        };
      });
    }

    case 'detach': {
      if (params.tab_id != null) {
        const detached = await detachTab(params.tab_id);
        return { detached, tabId: params.tab_id };
      }
      const list = Array.from(attachedTabs);
      await Promise.all(list.map((id) => detachTab(id)));
      return { detached: true, tabIds: list };
    }

    case 'reload_extension': {
      const version = chrome.runtime.getManifest().version;
      setTimeout(() => {
        try { chrome.runtime.reload(); } catch {}
      }, 60);
      return { reloading: true, version };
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
      await detachTab(tab.id);
      await chrome.tabs.remove(tab.id);
      ownedTabs.delete(tab.id);
      lastElementMap.delete(tab.id);
      lastFrameList.delete(tab.id);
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
        extensionId: chrome.runtime.id,
        version: chrome.runtime.getManifest().version,
        browser: 'chrome',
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

chrome.runtime.onMessage.addListener((req, _sender, sendResponse) => {
  if (req?.action === 'get_status') {
    sendResponse({
      extensionId: chrome.runtime.id,
      nativeConnected,
      pipeConnected,
      lastError,
      attachedTabIds: Array.from(attachedTabs),
      ownedTabIds: Array.from(ownedTabs)
    });
    return true;
  }
  if (req?.action === 'reconnect') {
    connectNative(true);
    sendResponse({ ok: true });
    return true;
  }
  if (req?.action === 'detach_all') {
    Promise.all(Array.from(attachedTabs).map((id) => detachTab(id))).then(() => {
      sendResponse({ ok: true });
    });
    return true;
  }
  return false;
});

chrome.runtime.onStartup.addListener(() => connectNative());
chrome.runtime.onInstalled.addListener(() => connectNative());
connectNative();
