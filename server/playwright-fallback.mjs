import { existsSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';

const BROWSER_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
];

export const PW_TAB_ID_BASE = 900000;

function findBrowserExecutable() {
  for (const p of BROWSER_CANDIDATES) {
    if (existsSync(p)) return p;
  }
  return null;
}

export class PlaywrightFallbackEngine {
  constructor(opts = {}) {
    this.sessionId = opts.sessionId || `s_${process.pid}_${Math.random().toString(36).slice(2, 8)}`;
    this.browser = null;
    this.context = null;
    this.launchPromise = null;
    this.nextTabId = PW_TAB_ID_BASE + 1;
    this.tabs = new Map(); // tabId -> { id, page, url, owned, lastElements, dialogs, downloads, dialogPolicy }
    this.downloadDir = path.join(os.tmpdir(), 'antigravity-operator-downloads', this.sessionId);
    this.executablePath = findBrowserExecutable();
  }

  getStatus() {
    const openTabs = [];
    for (const [id, entry] of this.tabs.entries()) {
      if (entry.page.isClosed()) {
        this.tabs.delete(id);
        continue;
      }
      openTabs.push({
        id,
        engine: 'playwright_headless',
        active: false,
        url: entry.page.url(),
        owned: true
      });
    }
    return {
      available: Boolean(this.executablePath),
      executablePath: this.executablePath,
      sessionId: this.sessionId,
      running: Boolean(this.browser && this.browser.isConnected()),
      downloadDir: this.downloadDir,
      tabs: openTabs
    };
  }

  async ensureStarted() {
    if (this.context && this.browser?.isConnected()) return this.context;
    if (this.launchPromise) return this.launchPromise;

    this.launchPromise = (async () => {
      if (!this.executablePath) {
        throw new Error('No se encontró chrome.exe ni msedge.exe para el fallback privado de Playwright.');
      }
      mkdirSync(this.downloadDir, { recursive: true });
      this.browser = await chromium.launch({
        executablePath: this.executablePath,
        headless: true,
        args: ['--disable-blink-features=AutomationControlled']
      });
      this.context = await this.browser.newContext({
        viewport: { width: 1280, height: 800 },
        acceptDownloads: true
      });
      this.launchPromise = null;
      return this.context;
    })();

    try {
      return await this.launchPromise;
    } catch (err) {
      this.launchPromise = null;
      throw err;
    }
  }

  ownsTab(tabId) {
    return typeof tabId === 'number' && tabId >= PW_TAB_ID_BASE && this.tabs.has(tabId);
  }

  #getEntry(tabId) {
    if (typeof tabId === 'number' && this.tabs.has(tabId)) {
      const entry = this.tabs.get(tabId);
      if (!entry.page.isClosed()) return entry;
      this.tabs.delete(tabId);
    }
    if (tabId == null) {
      const entries = Array.from(this.tabs.values()).filter((e) => !e.page.isClosed());
      if (entries.length > 0) return entries[entries.length - 1];
    }
    throw new Error(`Pestaña Playwright headless no encontrada (tab_id=${tabId}).`);
  }

  async open(params = {}) {
    const ctx = await this.ensureStarted();
    const page = await ctx.newPage();
    const id = this.nextTabId++;
    const entry = {
      id,
      page,
      lastElements: [],
      dialogs: [],
      downloads: [],
      dialogPolicy: { accept: true, promptText: '' }
    };
    this.tabs.set(id, entry);

    page.on('dialog', async (dialog) => {
      entry.dialogs.push({
        type: dialog.type(),
        message: dialog.message(),
        defaultValue: dialog.defaultValue(),
        ts: Date.now()
      });
      if (entry.dialogs.length > 10) entry.dialogs.shift();
      try {
        if (entry.dialogPolicy.accept) {
          await dialog.accept(entry.dialogPolicy.promptText || undefined);
        } else {
          await dialog.dismiss();
        }
      } catch {}
    });

    page.on('download', async (download) => {
      try {
        mkdirSync(this.downloadDir, { recursive: true });
        const suggested = download.suggestedFilename() || `download-${Date.now()}`;
        const dest = path.join(this.downloadDir, suggested);
        await download.saveAs(dest);
        entry.downloads.push({ filename: suggested, path: dest, url: download.url(), ts: Date.now() });
        if (entry.downloads.length > 10) entry.downloads.shift();
      } catch {}
    });

    page.on('close', () => {
      this.tabs.delete(id);
    });

    const url = params.url || 'about:blank';
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: params.load_timeout_ms ?? 20000 });
    if ((params.wait_ms ?? 800) > 0) {
      await page.waitForTimeout(params.wait_ms ?? 800);
    }
    return await this.#takeSnapshot(entry, params);
  }

  async snapshot(params = {}) {
    const entry = this.#getEntry(params.tab_id);
    return await this.#takeSnapshot(entry, params);
  }

  async act(params = {}) {
    const entry = this.#getEntry(params.tab_id);
    const { page } = entry;
    const actions = Array.isArray(params.actions) ? params.actions : [];
    const results = [];

    for (const action of actions) {
      if (!action || !action.type) continue;
      switch (action.type) {
        case 'click': {
          await page.mouse.click(Number(action.x), Number(action.y), {
            button: action.button || 'left',
            clickCount: action.click_count || 1
          });
          results.push({ type: 'click', ok: true, x: action.x, y: action.y });
          break;
        }
        case 'click_element': {
          const item = entry.lastElements.find((e) => e.index === action.index);
          if (!item) throw new Error(`Elemento index=${action.index} no encontrado en último snapshot Playwright.`);
          await page.mouse.click(item.cx, item.cy, {
            button: action.button || 'left',
            clickCount: action.click_count || 1
          });
          results.push({ type: 'click_element', ok: true, x: item.cx, y: item.cy, label: item.text });
          break;
        }
        case 'click_selector': {
          const found = await this.#findLocatorAcrossFrames(page, action.selector);
          await this.#clickResolvedLocator(page, found, {
            button: action.button || 'left',
            clickCount: action.click_count || 1
          });
          results.push({ type: 'click_selector', ok: true, selector: action.selector });
          break;
        }
        case 'click_text': {
          const found = await this.#findTextLocatorAcrossFrames(page, action.text);
          await this.#clickResolvedLocator(page, found, {
            button: action.button || 'left',
            clickCount: action.click_count || 1
          });
          results.push({ type: 'click_text', ok: true, text: action.text });
          break;
        }
        case 'type': {
          if (action.selector) {
            const found = await this.#findLocatorAcrossFrames(page, action.selector);
            await this.#clickResolvedLocator(page, found, { button: 'left', clickCount: 1 });
            if (action.clear) {
              await page.keyboard.press('Control+a');
              await page.keyboard.press('Backspace');
            }
            await page.keyboard.insertText(String(action.text ?? ''));
          } else {
            if (typeof action.index === 'number') {
              const item = entry.lastElements.find((e) => e.index === action.index);
              if (!item) throw new Error(`Elemento index=${action.index} no encontrado.`);
              await page.mouse.click(item.cx, item.cy);
            }
            if (action.clear) {
              await page.keyboard.press('Control+a');
              await page.keyboard.press('Backspace');
            }
            await page.keyboard.insertText(String(action.text ?? ''));
          }
          if (action.press_enter) {
            await page.keyboard.press('Enter');
          }
          results.push({ type: 'type', ok: true, length: String(action.text ?? '').length });
          break;
        }
        case 'upload_file': {
          const files = Array.isArray(action.files) ? action.files : [action.files].filter(Boolean);
          if (files.length === 0) throw new Error('upload_file requiere files (ruta o arreglo de rutas).');
          const selector = action.selector || 'input[type="file"]';
          const found = await this.#findLocatorAcrossFrames(page, selector, false);
          await found.loc.setInputFiles(files, { timeout: 6000 });
          results.push({ type: 'upload_file', ok: true, files, selector });
          break;
        }
        case 'handle_dialog': {
          entry.dialogPolicy = {
            accept: action.accept !== false,
            promptText: action.prompt_text || ''
          };
          results.push({ type: 'handle_dialog', ok: true, policy: entry.dialogPolicy });
          break;
        }
        case 'set_download_dir': {
          if (action.path) {
            this.downloadDir = action.path;
            mkdirSync(this.downloadDir, { recursive: true });
          }
          results.push({ type: 'set_download_dir', ok: true, downloadDir: this.downloadDir });
          break;
        }
        case 'key': {
          const mods = Array.isArray(action.modifiers) && action.modifiers.length > 0
            ? `${action.modifiers.map((m) => (m === 'ctrl' ? 'Control' : m)).join('+')}+`
            : '';
          await page.keyboard.press(`${mods}${action.key}`);
          results.push({ type: 'key', ok: true, key: action.key });
          break;
        }
        case 'scroll': {
          await page.mouse.move(Number(action.x ?? 400), Number(action.y ?? 300));
          await page.mouse.wheel(Number(action.dx ?? 0), Number(action.dy ?? 500));
          results.push({ type: 'scroll', ok: true, dx: action.dx ?? 0, dy: action.dy ?? 500 });
          break;
        }
        case 'navigate': {
          await page.goto(action.url, { waitUntil: 'domcontentloaded', timeout: action.load_timeout_ms ?? 20000 });
          if ((action.wait_ms ?? 800) > 0) await page.waitForTimeout(action.wait_ms ?? 800);
          results.push({ type: 'navigate', ok: true, url: action.url });
          break;
        }
        case 'wait': {
          await page.waitForTimeout(Number(action.ms ?? 500));
          results.push({ type: 'wait', ok: true, ms: Number(action.ms ?? 500) });
          break;
        }
        case 'eval': {
          const val = await page.evaluate((expr) => (0, eval)(expr), String(action.script ?? 'null'));
          results.push({ type: 'eval', ok: true, value: val ?? null });
          break;
        }
        default:
          results.push({ type: action.type, ok: false, error: `Acción no soportada en Playwright: ${action.type}` });
      }
    }

    if ((params.wait_after_ms ?? 350) > 0) {
      await page.waitForTimeout(params.wait_after_ms ?? 350);
    }

    const snap = params.include_snapshot !== false ? await this.#takeSnapshot(entry, params) : null;
    return {
      engine: 'playwright_headless',
      tabId: entry.id,
      actionsExecuted: results,
      ...(snap || {})
    };
  }

  async closeTab(tabId) {
    const entry = this.#getEntry(tabId);
    const title = await entry.page.title().catch(() => '');
    const url = entry.page.url();
    await entry.page.close();
    this.tabs.delete(entry.id);
    return { engine: 'playwright_headless', closed: true, tabId: entry.id, title, url };
  }

  async #getFrameViewportOffset(frame) {
    let offsetX = 0;
    let offsetY = 0;
    let cur = frame;
    while (cur && cur.parentFrame()) {
      try {
        const el = await cur.frameElement();
        const box = await el.evaluate((node) => {
          const r = node.getBoundingClientRect();
          const cs = getComputedStyle(node);
          const bl = parseFloat(cs.borderLeftWidth) || 0;
          const bt = parseFloat(cs.borderTopWidth) || 0;
          const pl = parseFloat(cs.paddingLeft) || 0;
          const pt = parseFloat(cs.paddingTop) || 0;
          return { x: r.left + bl + pl, y: r.top + bt + pt };
        });
        offsetX += box.x;
        offsetY += box.y;
        cur = cur.parentFrame();
      } catch {
        break;
      }
    }
    return { offsetX, offsetY };
  }

  async #clickResolvedLocator(page, found, clickOpts = {}) {
    const { loc, frame } = found;
    if (frame === page.mainFrame()) {
      await loc.click({ button: clickOpts.button || 'left', clickCount: clickOpts.clickCount || 1, timeout: 6000 });
      return;
    }
    try {
      await loc.click({ button: clickOpts.button || 'left', clickCount: clickOpts.clickCount || 1, timeout: 2000 });
      return;
    } catch (err) {
      // Fallback for Chromium/Playwright OOPIF hit-test offset bug when <iframe> has CSS border/padding
      const localPt = await loc.evaluate((el) => {
        el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
        const r = el.getBoundingClientRect();
        return { cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
      }).catch(() => null);
      if (!localPt) throw err;
      const { offsetX, offsetY } = await this.#getFrameViewportOffset(frame);
      await page.mouse.click(Math.round(offsetX + localPt.cx), Math.round(offsetY + localPt.cy), {
        button: clickOpts.button || 'left',
        clickCount: clickOpts.clickCount || 1
      });
    }
  }

  async #findLocatorAcrossFrames(page, selector, requireVisible = true) {
    for (const frame of page.frames()) {
      const loc = frame.locator(selector).first();
      try {
        const count = await loc.count();
        if (count > 0) {
          if (!requireVisible || (await loc.isVisible())) return { loc, frame };
        }
      } catch {}
    }
    return { loc: page.locator(selector).first(), frame: page.mainFrame() };
  }

  async #findTextLocatorAcrossFrames(page, text) {
    for (const frame of page.frames()) {
      const loc = frame.getByText(text, { exact: false }).first();
      try {
        if ((await loc.count()) > 0 && (await loc.isVisible())) return { loc, frame };
      } catch {}
    }
    return { loc: page.getByText(text, { exact: false }).first(), frame: page.mainFrame() };
  }

  async #takeSnapshot(entry, opts = {}) {
    const { page } = entry;
    const maxElements = opts.max_elements ?? 50;
    const maxTextChars = opts.max_text_chars ?? 4000;
    const includeScreenshot = opts.include_screenshot !== false;
    const quality = opts.quality ?? 70;

    const elements = [];
    const textParts = [];
    const frames = page.frames();

    for (let fIdx = 0; fIdx < frames.length; fIdx++) {
      const frame = frames[fIdx];
      let offsetX = 0;
      let offsetY = 0;
      if (fIdx > 0) {
        const off = await this.#getFrameViewportOffset(frame);
        offsetX = off.offsetX;
        offsetY = off.offsetY;
      }

      try {
        const frameData = await frame.evaluate(
          ({ remaining, txtLimit }) => {
            const vw = window.innerWidth || document.documentElement.clientWidth || 0;
            const vh = window.innerHeight || document.documentElement.clientHeight || 0;
            const selector =
              'a[href], button, input, textarea, select, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="checkbox"], [role="textbox"], [contenteditable="true"], [tabindex]:not([tabindex="-1"])';
            const nodes = Array.from(document.querySelectorAll(selector));
            const items = [];
            for (const el of nodes) {
              if (items.length >= remaining) break;
              const style = window.getComputedStyle(el);
              if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity || '1') === 0) continue;
              const rect = el.getBoundingClientRect();
              const isFile = el.tagName === 'INPUT' && el.getAttribute('type') === 'file';
              if (!isFile && (rect.width < 4 || rect.height < 4)) continue;
              const label = (
                el.innerText ||
                el.textContent ||
                el.value ||
                el.getAttribute('aria-label') ||
                el.getAttribute('placeholder') ||
                el.getAttribute('title') ||
                (isFile ? 'Subir archivo' : '')
              )
                .replace(/\s+/g, ' ')
                .trim()
                .slice(0, 120);
              if (!label && !['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) continue;
              items.push({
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
            const bodyText = (document.body?.innerText || '').replace(/\n{3,}/g, '\n\n').trim().slice(0, txtLimit);
            return { vw, vh, scrollY: Math.round(window.scrollY || 0), items, bodyText };
          },
          { remaining: Math.max(0, maxElements - elements.length), txtLimit: maxTextChars }
        );

        for (const it of frameData.items) {
          if (elements.length >= maxElements) break;
          elements.push({
            index: elements.length,
            ...(fIdx > 0 ? { frameIndex: fIdx, frameUrl: frame.url().slice(0, 120) } : {}),
            ...it,
            cx: Math.round(it.cx + offsetX),
            cy: Math.round(it.cy + offsetY),
            rect: {
              x: Math.round(it.rect.x + offsetX),
              y: Math.round(it.rect.y + offsetY),
              w: it.rect.w,
              h: it.rect.h
            }
          });
        }
        if (frameData.bodyText) {
          textParts.push(fIdx > 0 ? `[iframe ${fIdx}] ${frameData.bodyText}` : frameData.bodyText);
        }
      } catch {}
    }

    entry.lastElements = elements;
    let imageBase64 = null;
    let screenshotWarning = null;
    if (includeScreenshot) {
      try {
        const buf = await page.screenshot({ type: 'jpeg', quality: Math.max(20, Math.min(95, Number(quality) || 70)) });
        imageBase64 = buf.toString('base64');
      } catch (err) {
        screenshotWarning = err?.message || String(err);
      }
    }

    return {
      engine: 'playwright_headless',
      tab: {
        id: entry.id,
        active: false,
        title: await page.title().catch(() => ''),
        url: page.url(),
        owned: true
      },
      viewport: page.viewportSize(),
      scrollY: await page.evaluate(() => Math.round(window.scrollY || 0)).catch(() => 0),
      elements,
      text: textParts.join('\n\n').slice(0, maxTextChars),
      recentDialogs: entry.dialogs.slice(-5),
      recentDownloads: entry.downloads.slice(-5),
      domError: null,
      imageBase64,
      mimeType: imageBase64 ? 'image/jpeg' : null,
      screenshotWarning
    };
  }

  async shutdown() {
    for (const entry of this.tabs.values()) {
      try {
        if (!entry.page.isClosed()) await entry.page.close();
      } catch {}
    }
    this.tabs.clear();
    if (this.context) {
      try {
        await this.context.close();
      } catch {}
      this.context = null;
    }
    if (this.browser) {
      try {
        await this.browser.close();
      } catch {}
      this.browser = null;
    }
  }
}
