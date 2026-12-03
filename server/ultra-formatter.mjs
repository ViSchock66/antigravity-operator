/**
 * Ultra-Token Markdown formatter, dynamic visual escalation detector,
 * and per-tab DOM diff engine for Antigravity Operator.
 */

const VALID_FORMATS = new Set(['auto', 'ultra', 'full']);

export function resolveFormatOptions(args = {}, isAct = false) {
  const rawFormat = typeof args?.format === 'string' ? args.format.toLowerCase() : 'auto';
  const format = VALID_FORMATS.has(rawFormat) ? rawFormat : 'auto';
  const isUltra = format !== 'full';

  const includeScreenshot =
    args?.include_screenshot !== undefined ? Boolean(args.include_screenshot) : !isUltra;

  const viewportOnly =
    args?.viewport_only !== undefined ? Boolean(args.viewport_only) : isUltra;

  const maxCharsRaw = Number(args?.max_chars);
  const maxChars = Number.isFinite(maxCharsRaw) && maxCharsRaw > 0 ? Math.max(400, maxCharsRaw) : 3500;

  const diff = isAct
    ? args?.diff !== undefined
      ? Boolean(args.diff)
      : isUltra
    : false;

  return {
    format,
    isUltra,
    includeScreenshot,
    viewportOnly,
    maxChars,
    diff
  };
}

export function shouldAutoEscalateVisual(rawSnap, args = {}) {
  const rawFormat = typeof args?.format === 'string' ? args.format.toLowerCase() : 'auto';
  if (rawFormat !== 'auto') return false;
  if (args?.include_screenshot !== undefined) return false;
  if (!rawSnap || rawSnap.imageBase64) return false;

  const elements = Array.isArray(rawSnap.elements) ? rawSnap.elements : [];
  const textLen = String(rawSnap.text || '').trim().length;
  const hasOpaqueVisuals = Boolean(rawSnap.hasOpaqueVisuals);

  if (elements.length === 0 && textLen < 80) return true;
  if (hasOpaqueVisuals && elements.length <= 2 && textLen < 120) return true;
  return false;
}

function shortQuote(s, max = 60) {
  const clean = String(s ?? '').replace(/\s+/g, ' ').trim();
  const clipped = clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
  return JSON.stringify(clipped);
}

function describeKind(el) {
  const tag = String(el.tag || '').toLowerCase();
  const role = String(el.role || '').toLowerCase();
  if (tag === 'a') return 'link';
  if (tag === 'button' || role === 'button') return 'btn';
  if (tag === 'input') return `input(${el.type || 'text'})`;
  if (tag === 'textarea') return 'textarea';
  if (tag === 'select') return 'select';
  if (role) return role;
  return tag || 'el';
}

export function formatElementLine(el) {
  const parts = [`[${el.index}]`];
  if (el.frameIndex > 0) parts.push(`(f${el.frameIndex})`);
  parts.push(describeKind(el));

  if (el.text) {
    parts.push(shortQuote(el.text, 70));
  } else if (el.ariaLabel) {
    parts.push(shortQuote(el.ariaLabel, 70));
  }

  if (el.placeholder && el.placeholder !== el.text) {
    parts.push(`placeholder=${shortQuote(el.placeholder, 40)}`);
  }
  if (el.value !== undefined && el.value !== '') {
    parts.push(`val=${shortQuote(el.value, 50)}`);
  } else if (el.tag === 'input' && !['checkbox', 'radio', 'file', 'submit', 'button'].includes(el.type)) {
    parts.push('val=""');
  }
  if (el.selectedText !== undefined && el.selectedText !== '') {
    parts.push(`val=${shortQuote(el.selectedText, 40)}`);
  }
  if (Array.isArray(el.options) && el.options.length > 0) {
    parts.push(`opts=${JSON.stringify(el.options.slice(0, 5))}`);
  }
  if (typeof el.checked === 'boolean') {
    parts.push(el.checked ? 'checked' : 'unchecked');
  }
  if (el.disabled) {
    parts.push('disabled');
  }
  if (el.href) {
    const href = String(el.href);
    parts.push(`-> ${href.length > 80 ? `${href.slice(0, 79)}…` : href}`);
  }

  return parts.join(' ');
}

function summarizeActions(actions) {
  if (!Array.isArray(actions) || actions.length === 0) return '';
  return actions
    .map((a) => {
      if (!a || !a.type) return '';
      const target =
        typeof a.index === 'number'
          ? `[${a.index}]`
          : typeof a.ref === 'number'
            ? `[${a.ref}]`
            : a.selector
              ? `(${a.selector})`
              : '';
      return `${a.type}${target}:${a.ok === false ? 'FAIL' : 'ok'}`;
    })
    .filter(Boolean)
    .join(', ');
}

function buildHeaderLines(rawSnap, opts = {}) {
  const tab = rawSnap.tab || {};
  const vp = rawSnap.viewport || {};
  const lines = [];

  const groupTag = typeof tab.groupId === 'number' && tab.groupId >= 0 ? ` | group=${tab.groupId}` : '';
  lines.push(`TAB #${tab.id ?? '?'} | ${rawSnap.engine || 'browser'}${groupTag} | ${tab.url || ''}`);

  const title = String(tab.title || '').replace(/\s+/g, ' ').trim().slice(0, 90);
  const scrollStr = `${rawSnap.scrollY ?? 0}/${rawSnap.scrollHeight ?? vp.height ?? 0}`;
  const vpStr = vp.width ? ` (${vp.width}x${vp.height})` : '';
  lines.push(`TITLE: ${title || '(untitled)'} | SCROLL: ${scrollStr}${vpStr}`);

  const actSummary = summarizeActions(opts.actions ?? rawSnap.actions ?? rawSnap.actionsExecuted ?? rawSnap.results);
  if (actSummary) lines.push(`ACTIONS: ${actSummary}`);

  if (opts.autoEscalated || rawSnap.autoEscalated) {
    lines.push(`AUTO-ESCALATED: ${opts.autoEscalated || rawSnap.autoEscalated} (screenshot attached)`);
  }
  if (Array.isArray(rawSnap.recentDialogs) && rawSnap.recentDialogs.length > 0) {
    const lastD = rawSnap.recentDialogs[rawSnap.recentDialogs.length - 1];
    lines.push(`DIALOG: [${lastD.type || 'alert'}] ${String(lastD.message || '').slice(0, 100)}`);
  }
  if (Array.isArray(rawSnap.recentDownloads) && rawSnap.recentDownloads.length > 0) {
    const lastDl = rawSnap.recentDownloads[rawSnap.recentDownloads.length - 1];
    lines.push(`DOWNLOAD: ${lastDl.filename || lastDl.path || 'file'}`);
  }
  if (rawSnap.fallbackReason) lines.push(`FALLBACK: ${rawSnap.fallbackReason}`);
  if (rawSnap.screenshotWarning) lines.push(`WARN: ${rawSnap.screenshotWarning}`);
  if (rawSnap.domError) lines.push(`DOM_ERROR: ${rawSnap.domError}`);

  return lines;
}

function buildFooterLine(charLen, rawSnap, { truncatedCount = 0, hasFailedAction = false } = {}) {
  const estTokens = Math.max(1, Math.round(charLen / 4));
  const above = rawSnap.aboveViewport ?? 0;
  const below = rawSnap.belowViewport ?? 0;
  const parts = [`ultra ~${estTokens} tok`, `↑${above} ↓${below}`];
  if (truncatedCount > 0) parts.push(`+${truncatedCount} truncated`);
  parts.push('full JSON: format="full"');
  parts.push('visual: include_screenshot=true');

  let footer = `---\n[${parts.join(' | ')}]`;
  if (hasFailedAction) {
    footer += '\n[Hint] Action failed; retry with format="full" or include_screenshot=true.';
  }
  return footer;
}

export function formatUltraSnapshot(rawSnap, opts = {}) {
  const maxChars = Number(opts.maxChars) > 0 ? Number(opts.maxChars) : 3500;
  const actions = opts.actions ?? rawSnap.actions ?? rawSnap.actionsExecuted ?? rawSnap.results;
  const hasFailedAction = Array.isArray(actions) && actions.some((a) => a && a.ok === false);

  const headerLines = buildHeaderLines(rawSnap, opts);
  const headerText = headerLines.join('\n');

  const elements = Array.isArray(rawSnap.elements) ? rawSnap.elements : [];
  const blocks = Array.isArray(rawSnap.blocks) && rawSnap.blocks.length > 0
    ? rawSnap.blocks
    : elements.map((_, idx) => ({ kind: 'el', elIdx: idx }));

  const footerReserve = 160;
  const budget = Math.max(250, maxChars - headerText.length - footerReserve);

  const bodyLines = [];
  let usedChars = 0;
  let renderedElements = 0;
  let truncatedCount = 0;
  let budgetExhausted = false;

  for (const blk of blocks) {
    if (budgetExhausted) {
      if (blk.kind === 'el') truncatedCount += 1;
      continue;
    }

    let line = '';
    if (blk.kind === 'heading') {
      const hashes = '#'.repeat(Math.max(1, Math.min(4, Number(blk.level) || 2)));
      line = `\n${hashes} ${blk.text}`;
    } else if (blk.kind === 'landmark') {
      line = blk.text ? `\n[${blk.landmark}: ${blk.text}]` : `\n[${blk.landmark}]`;
    } else if (blk.kind === 'el') {
      const el = elements[blk.elIdx];
      if (!el) continue;
      line = formatElementLine(el);
    } else {
      continue;
    }

    if (usedChars + line.length + 1 > budget) {
      budgetExhausted = true;
      if (blk.kind === 'el') truncatedCount += 1;
      continue;
    }

    bodyLines.push(line);
    usedChars += line.length + 1;
    if (blk.kind === 'el') renderedElements += 1;
  }

  // If few interactive elements or plenty of budget left, include compact text excerpt
  const rawText = String(rawSnap.text || '').replace(/\n{3,}/g, '\n\n').trim();
  if (!budgetExhausted && rawText && (elements.length < 8 || usedChars < budget * 0.5)) {
    const remaining = budget - usedChars - 12;
    if (remaining > 80) {
      const snippet = rawText.length > remaining ? `${rawText.slice(0, remaining - 1)}…` : rawText;
      bodyLines.push(`\nTEXT:\n${snippet}`);
      usedChars += snippet.length + 8;
    }
  }

  if (elements.length === 0 && !rawText) {
    bodyLines.push('(no visible interactive elements or text)');
  } else if (renderedElements === 0 && elements.length > 0 && truncatedCount === 0) {
    truncatedCount = elements.length;
  }

  const mainContent = `${headerText}\n\n${bodyLines.join('\n').trim()}`;
  const footer = buildFooterLine(mainContent.length, rawSnap, {
    truncatedCount,
    hasFailedAction
  });

  const combined = `${mainContent}\n\n${footer}`;
  if (combined.length > maxChars) {
    const allowedMain = Math.max(100, maxChars - footer.length - 4);
    return `${mainContent.slice(0, allowedMain)}…\n\n${footer}`;
  }
  return combined;
}

function elementSignature(el) {
  return [
    el.frameIndex || 0,
    el.tag || '',
    el.role || '',
    el.text || el.ariaLabel || el.placeholder || el.href || ''
  ].join('|');
}

function stateProps(el) {
  return {
    value: el.value ?? '',
    selectedText: el.selectedText ?? '',
    checked: el.checked,
    disabled: Boolean(el.disabled),
    text: el.text ?? ''
  };
}

export class UltraStateStore {
  constructor(maxEntries = 100) {
    this.maxEntries = maxEntries;
    this.states = new Map();
  }

  makeKey(engine, tabId) {
    return `${engine || 'browser'}:${tabId ?? 'unknown'}`;
  }

  get(engine, tabId) {
    return this.states.get(this.makeKey(engine, tabId)) || null;
  }

  set(engine, tabId, state) {
    const key = this.makeKey(engine, tabId);
    if (this.states.has(key)) this.states.delete(key);
    this.states.set(key, state);
    if (this.states.size > this.maxEntries) {
      const oldest = this.states.keys().next().value;
      if (oldest !== undefined) this.states.delete(oldest);
    }
  }

  deleteByTabId(tabId) {
    if (tabId == null) return;
    const suffix = `:${tabId}`;
    for (const key of Array.from(this.states.keys())) {
      if (key.endsWith(suffix)) {
        this.states.delete(key);
      }
    }
  }

  clear() {
    this.states.clear();
  }

  formatOrDiff(rawSnap, opts = {}) {
    const tabId = rawSnap?.tab?.id;
    const engine = rawSnap?.engine || 'browser';
    const curUrl = rawSnap?.tab?.url || '';
    const curScrollY = rawSnap?.scrollY ?? 0;
    const vpHeight = rawSnap?.viewport?.height || 800;
    const elements = Array.isArray(rawSnap?.elements) ? rawSnap.elements : [];
    const actions = opts.actions ?? rawSnap?.actions ?? rawSnap?.actionsExecuted ?? rawSnap?.results;
    const hasFailedAction = Array.isArray(actions) && actions.some((a) => a && a.ok === false);

    const prev = tabId != null ? this.get(engine, tabId) : null;
    const nextSnapshotRecord = {
      url: curUrl,
      title: rawSnap?.tab?.title || '',
      scrollY: curScrollY,
      elements: elements.map((el) => ({
        index: el.index,
        sig: elementSignature(el),
        props: stateProps(el),
        el
      }))
    };

    const bigScroll = prev ? Math.abs(curScrollY - prev.scrollY) > vpHeight * 0.25 : false;
    const canDiff =
      Boolean(opts.isAct) &&
      opts.diff !== false &&
      Boolean(prev) &&
      prev.url === curUrl &&
      !hasFailedAction &&
      !bigScroll &&
      !opts.autoEscalated;

    if (tabId != null) {
      this.set(engine, tabId, nextSnapshotRecord);
    }

    if (!canDiff) {
      return formatUltraSnapshot(rawSnap, opts);
    }

    return formatUltraDiff(prev, nextSnapshotRecord, rawSnap, opts);
  }
}

function formatUltraDiff(prev, next, rawSnap, opts = {}) {
  const maxChars = Number(opts.maxChars) > 0 ? Number(opts.maxChars) : 3500;
  const headerLines = buildHeaderLines(rawSnap, opts);

  const prevBySig = new Map();
  for (const item of prev.elements) {
    if (!prevBySig.has(item.sig)) prevBySig.set(item.sig, []);
    prevBySig.get(item.sig).push(item);
  }

  const added = [];
  const changed = [];
  const matchedPrev = new Set();

  for (const cur of next.elements) {
    const queue = prevBySig.get(cur.sig);
    const match = queue && queue.length > 0 ? queue.shift() : null;
    if (!match) {
      added.push(cur);
    } else {
      matchedPrev.add(match);
      const diffs = [];
      if (match.props.value !== cur.props.value) {
        diffs.push(`val ${shortQuote(match.props.value, 30)} -> ${shortQuote(cur.props.value, 30)}`);
      }
      if (match.props.selectedText !== cur.props.selectedText) {
        diffs.push(`val ${shortQuote(match.props.selectedText, 30)} -> ${shortQuote(cur.props.selectedText, 30)}`);
      }
      if (match.props.checked !== cur.props.checked) {
        diffs.push(cur.props.checked ? 'checked' : 'unchecked');
      }
      if (match.props.disabled !== cur.props.disabled) {
        diffs.push(cur.props.disabled ? 'disabled' : 'enabled');
      }
      if (diffs.length > 0) {
        changed.push({ cur, diffs });
      }
    }
  }

  let removed = prev.elements.filter((item) => !matchedPrev.has(item));

  // Second pass: pair same-position/same-control elements whose label text changed (e.g. "Save" -> "Saved")
  if (added.length > 0 && removed.length > 0) {
    const stillAdded = [];
    for (const addItem of added) {
      const remIdx = removed.findIndex(
        (r) =>
          (r.el.frameIndex || 0) === (addItem.el.frameIndex || 0) &&
          (r.el.tag || '') === (addItem.el.tag || '') &&
          (r.el.role || '') === (addItem.el.role || '') &&
          (r.index === addItem.index || (r.el.localRefId != null && r.el.localRefId === addItem.el.localRefId))
      );
      if (remIdx !== -1) {
        const [remItem] = removed.splice(remIdx, 1);
        const diffs = [`text ${shortQuote(remItem.props.text, 30)} -> ${shortQuote(addItem.props.text, 30)}`];
        if (remItem.props.value !== addItem.props.value) {
          diffs.push(`val ${shortQuote(remItem.props.value, 30)} -> ${shortQuote(addItem.props.value, 30)}`);
        }
        if (remItem.props.checked !== addItem.props.checked) {
          diffs.push(addItem.props.checked ? 'checked' : 'unchecked');
        }
        if (remItem.props.disabled !== addItem.props.disabled) {
          diffs.push(addItem.props.disabled ? 'disabled' : 'enabled');
        }
        changed.push({ cur: addItem, diffs });
      } else {
        stillAdded.push(addItem);
      }
    }
    added.length = 0;
    added.push(...stillAdded);
  }

  const diffLines = [];
  if (prev.title !== next.title) {
    diffLines.push(`~ TITLE: ${shortQuote(prev.title, 40)} -> ${shortQuote(next.title, 40)}`);
  }
  for (const { cur, diffs } of changed) {
    diffLines.push(`~ ${formatElementLine(cur.el)} (${diffs.join(', ')})`);
  }
  for (const item of added) {
    diffLines.push(`+ ${formatElementLine(item.el)}`);
  }
  for (const item of removed) {
    diffLines.push(`- [${item.index}] ${describeKind(item.el)} ${item.el.text ? shortQuote(item.el.text, 50) : ''}`.trim());
  }

  if (diffLines.length === 0) {
    diffLines.push('(no DOM changes detected)');
  } else {
    diffLines.unshift(`DIFF (+${added.length} / -${removed.length} / ~${changed.length}):`);
  }

  const body = `${headerLines.join('\n')}\n\n${diffLines.join('\n')}`;
  const footer = buildFooterLine(body.length, rawSnap, {
    hasFailedAction: false
  });
  const full = `${body}\n\n${footer}`;
  if (full.length > maxChars) {
    const allowed = Math.max(120, maxChars - footer.length - 4);
    return `${body.slice(0, allowed)}…\n\n${footer}`;
  }
  return full;
}
