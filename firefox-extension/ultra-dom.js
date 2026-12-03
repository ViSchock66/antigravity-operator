// AUTO-GENERATED from shared/ultra-dom.mjs — do not edit directly.
/**
 * Shared self-contained DOM serializer for Antigravity Operator.
 * Must remain 100% self-contained inside `collectUltraFrame` (no external imports or outer closures)
 * so it can be serialized via `.toString()` or passed to `chrome.scripting.executeScript` / `frame.evaluate`.
 */
function collectUltraFrame(opts = {}) {
  const maxElements = Math.max(0, Number(opts.maxElements ?? 50));
  const maxTextChars = Math.max(0, Number(opts.maxTextChars ?? 4000));
  const viewportOnly = opts.viewportOnly !== false;
  const viewportMargin = Number.isFinite(Number(opts.viewportMargin)) ? Number(opts.viewportMargin) : 150;
  const includeHeadings = opts.includeHeadings !== false;
  const collectSameOriginIframes = Boolean(opts.collectSameOriginIframes);

  const vw = window.innerWidth || document.documentElement.clientWidth || 0;
  const vh = window.innerHeight || document.documentElement.clientHeight || 0;
  const scrollY = Math.round(window.scrollY || 0);
  const scrollHeight = Math.round(
    Math.max(document.documentElement?.scrollHeight || 0, document.body?.scrollHeight || 0, vh)
  );

  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'HEAD', 'META', 'LINK', 'TITLE']);
  const INTERACTIVE_ROLES = new Set([
    'button',
    'link',
    'tab',
    'menuitem',
    'checkbox',
    'radio',
    'switch',
    'combobox',
    'textbox',
    'option',
    'searchbox'
  ]);
  const HEADING_TAGS = new Set(['H1', 'H2', 'H3', 'H4']);
  const LANDMARK_TAGS = new Set(['DIALOG', 'MAIN', 'NAV', 'FORM']);

  const elements = [];
  const blocks = [];
  const textParts = [];
  let hasOpaqueVisuals = false;
  let aboveViewport = 0;
  let belowViewport = 0;
  let nextRefId = 1;
  let nextFrameIndex = 0;

  const normalizeText = (s) => String(s || '').replace(/\s+/g, ' ').trim();

  const isInteractiveEl = (el) => {
    if (!el || el.nodeType !== 1) return false;
    const tag = el.tagName;
    if (tag === 'A' && el.hasAttribute('href')) return true;
    if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (el.getAttribute('contenteditable') === 'true' || el.isContentEditable) return true;
    const role = (el.getAttribute('role') || '').toLowerCase();
    if (role && INTERACTIVE_ROLES.has(role)) return true;
    const tabIdx = el.getAttribute('tabindex');
    if (tabIdx !== null && tabIdx !== '-1' && tabIdx !== '') return true;
    return false;
  };

  const isHiddenEl = (el, win) => {
    if (!el || el.nodeType !== 1) return true;
    if (el.id && el.id.startsWith('__antigravity_op_')) return true;
    if (el.hasAttribute('hidden')) return true;
    if (el.getAttribute('aria-hidden') === 'true') return true;
    try {
      const style = win.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity || '1') === 0) {
        return true;
      }
    } catch {}
    return false;
  };

  const collectDoc = (doc, win, offsetX, offsetY, frameIndex) => {
    if (!doc) return;
    const root = doc.body || doc.documentElement;
    if (!root) return;

    const refMap = new Map();
    try {
      win.__agUltraRefs = refMap;
    } catch {}

    let lastHeading = '';
    const seenHeadings = new Set();

    const walk = (node, insideInteractive) => {
      if (!node || node.nodeType !== 1) return;
      const tag = node.tagName;
      if (SKIP_TAGS.has(tag)) return;
      if (isHiddenEl(node, win)) return;

      // Detect opaque visual canvases/embeds/videos
      if (tag === 'CANVAS' || tag === 'VIDEO' || tag === 'EMBED' || tag === 'OBJECT') {
        try {
          const r = node.getBoundingClientRect();
          if (r.width >= 150 && r.height >= 100) {
            hasOpaqueVisuals = true;
          }
        } catch {}
      }

      const interactive = isInteractiveEl(node);
      const role = (node.getAttribute('role') || '').toLowerCase();

      // Structural landmarks (only emit when meaningful and not nested noisily)
      if (includeHeadings && blocks.length < 220) {
        if (HEADING_TAGS.has(tag) && !interactive) {
          const hText = normalizeText(node.innerText || node.textContent).slice(0, 100);
          if (hText) {
            const level = Number(tag.slice(1)) || 2;
            lastHeading = hText;
            const hKey = `${frameIndex}:${level}:${hText}`;
            if (!seenHeadings.has(hKey)) {
              seenHeadings.add(hKey);
              blocks.push({
                kind: 'heading',
                level,
                text: hText,
                ...(frameIndex > 0 ? { frameIndex } : {})
              });
            }
          }
        } else if ((LANDMARK_TAGS.has(tag) || role === 'dialog') && !insideInteractive) {
          const rect = node.getBoundingClientRect();
          if (rect.width >= 40 && rect.height >= 30) {
            const lmName = role === 'dialog' ? 'dialog' : tag.toLowerCase();
            const lmLabel = normalizeText(node.getAttribute('aria-label') || '').slice(0, 60);
            blocks.push({
              kind: 'landmark',
              landmark: lmName,
              ...(lmLabel ? { text: lmLabel } : {}),
              ...(frameIndex > 0 ? { frameIndex } : {})
            });
          }
        }
      }

      if (interactive && elements.length < maxElements) {
        const isFile = tag === 'INPUT' && (node.getAttribute('type') || '').toLowerCase() === 'file';
        const rect = node.getBoundingClientRect();
        const sizeOk = isFile || (rect.width >= 4 && rect.height >= 4);

        if (sizeOk) {
          const absX = Math.round(rect.left + offsetX);
          const absY = Math.round(rect.top + offsetY);
          let inViewport = true;
          if (viewportOnly && !isFile) {
            if (absY + rect.height < -viewportMargin) {
              aboveViewport += 1;
              inViewport = false;
            } else if (absY > vh + viewportMargin) {
              belowViewport += 1;
              inViewport = false;
            } else if (absX + rect.width < -viewportMargin || absX > vw + viewportMargin) {
              inViewport = false;
            }
          }

          if (inViewport) {
            const inputType = tag === 'INPUT' ? (node.getAttribute('type') || 'text').toLowerCase() : undefined;
            const ariaLabelRaw = normalizeText(node.getAttribute('aria-label'));
            const placeholderRaw = normalizeText(node.getAttribute('placeholder'));
            const titleRaw = normalizeText(node.getAttribute('title'));

            let rawLabel = '';
            if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
              rawLabel = ariaLabelRaw || placeholderRaw || titleRaw || (isFile ? 'Subir archivo' : '');
              if (!rawLabel && node.id) {
                try {
                  const lbl = doc.querySelector(`label[for="${CSS.escape(node.id)}"]`);
                  if (lbl) rawLabel = normalizeText(lbl.innerText || lbl.textContent);
                } catch {}
              }
              if (!rawLabel) {
                const parentLabel = node.closest?.('label');
                if (parentLabel) rawLabel = normalizeText(parentLabel.innerText || parentLabel.textContent);
              }
            } else {
              rawLabel = normalizeText(
                node.innerText || node.textContent || ariaLabelRaw || placeholderRaw || titleRaw
              );
            }

            const label = rawLabel.slice(0, 120);
            const isFormControl = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

            if (label || isFormControl) {
              const localRefId = nextRefId++;
              try {
                refMap.set(localRefId, typeof WeakRef === 'function' ? new WeakRef(node) : { deref: () => node });
              } catch {}

              let value;
              if (tag === 'INPUT' || tag === 'TEXTAREA') {
                if (inputType === 'password') {
                  value = node.value ? '***' : '';
                } else if (inputType !== 'checkbox' && inputType !== 'radio' && inputType !== 'file') {
                  value = String(node.value ?? '').slice(0, 80);
                }
              }

              let checked;
              if (
                (tag === 'INPUT' && (inputType === 'checkbox' || inputType === 'radio')) ||
                role === 'checkbox' ||
                role === 'radio' ||
                role === 'switch'
              ) {
                checked =
                  typeof node.checked === 'boolean'
                    ? node.checked
                    : node.getAttribute('aria-checked') === 'true';
              }

              const disabled = Boolean(node.disabled || node.getAttribute('aria-disabled') === 'true');

              let options;
              let selectedText;
              if (tag === 'SELECT') {
                const optsArr = Array.from(node.options || []);
                const selOpt = optsArr.find((o) => o.selected);
                selectedText = selOpt ? normalizeText(selOpt.text || selOpt.value).slice(0, 60) : '';
                options = optsArr
                  .slice(0, 6)
                  .map((o) => normalizeText(o.text || o.value).slice(0, 40))
                  .filter(Boolean);
              }

              const item = {
                localRefId,
                ...(frameIndex > 0 ? { frameIndex } : {}),
                tag: tag.toLowerCase(),
                ...(inputType ? { type: inputType } : {}),
                ...(role ? { role } : {}),
                text: label,
                ...(ariaLabelRaw && ariaLabelRaw !== label ? { ariaLabel: ariaLabelRaw.slice(0, 100) } : {}),
                ...(placeholderRaw && placeholderRaw !== label ? { placeholder: placeholderRaw.slice(0, 100) } : {}),
                ...(value !== undefined ? { value } : {}),
                ...(checked !== undefined ? { checked } : {}),
                ...(disabled ? { disabled: true } : {}),
                ...(selectedText !== undefined ? { selectedText } : {}),
                ...(options && options.length > 0 ? { options } : {}),
                ...(tag === 'A' ? { href: (node.getAttribute('href') || '').slice(0, 160) } : {}),
                ...(lastHeading ? { headingContext: lastHeading } : {}),
                cx: Math.round(absX + rect.width / 2),
                cy: Math.round(absY + rect.height / 2),
                rect: {
                  x: absX,
                  y: absY,
                  w: Math.round(rect.width),
                  h: Math.round(rect.height)
                }
              };

              const elIdx = elements.length;
              elements.push(item);
              if (blocks.length < 300) {
                blocks.push({ kind: 'el', elIdx, ...(frameIndex > 0 ? { frameIndex } : {}) });
              }
            }
          }
        }
      }

      // Traverse open Shadow DOM first, then light DOM children
      const childInteractive = insideInteractive || interactive;
      if (node.shadowRoot) {
        const sChildren = node.shadowRoot.children || [];
        for (let i = 0; i < sChildren.length; i++) {
          walk(sChildren[i], childInteractive);
        }
      }
      const children = node.children || [];
      for (let i = 0; i < children.length; i++) {
        walk(children[i], childInteractive);
      }
    };

    walk(root, false);

    if (maxTextChars > 0) {
      const txt = (doc.body?.innerText || '').replace(/\n{3,}/g, '\n\n').trim();
      if (txt) textParts.push(frameIndex > 0 ? `[iframe ${frameIndex}] ${txt}` : txt);
    }

    if (collectSameOriginIframes) {
      const iframes = Array.from(doc.querySelectorAll('iframe, frame'));
      for (let i = 0; i < iframes.length; i++) {
        try {
          const fr = iframes[i];
          if (isHiddenEl(fr, win)) continue;
          const childDoc = fr.contentDocument;
          if (!childDoc) continue;
          const r = fr.getBoundingClientRect();
          const cs = win.getComputedStyle(fr);
          const bl = parseFloat(cs.borderLeftWidth) || 0;
          const bt = parseFloat(cs.borderTopWidth) || 0;
          const pl = parseFloat(cs.paddingLeft) || 0;
          const pt = parseFloat(cs.paddingTop) || 0;
          nextFrameIndex += 1;
          collectDoc(
            childDoc,
            childDoc.defaultView || win,
            offsetX + r.left + bl + pl,
            offsetY + r.top + bt + pt,
            nextFrameIndex
          );
        } catch {}
      }
    }
  };

  collectDoc(document, window, 0, 0, 0);

  return {
    url: location.href,
    title: document.title,
    viewport: { width: vw, height: vh },
    scrollY,
    scrollHeight,
    hasOpaqueVisuals,
    aboveViewport,
    belowViewport,
    blocks,
    elements,
    text: textParts.join('\n\n').slice(0, maxTextChars)
  };
}

globalThis.collectUltraFrame = collectUltraFrame;
