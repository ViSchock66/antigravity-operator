import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectUltraFrame } from '../../shared/ultra-dom.mjs';
import { PlaywrightFallbackEngine } from '../playwright-fallback.mjs';
import {
  resolveFormatOptions,
  shouldAutoEscalateVisual,
  formatUltraSnapshot,
  UltraStateStore
} from '../ultra-formatter.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_ENTRY = path.resolve(__dirname, '..', 'index.mjs');

const SAMPLE_HTML = `<!doctype html>
<html>
<head><title>Ultra Test App</title></head>
<body style="margin:0; font-family: sans-serif;">
  <main>
    <h1>Panel Principal</h1>
    <div style="display:none"><button id="hidden-btn">Oculto</button></div>
    <div style="opacity:0"><a href="/invisible">Invisible</a></div>
    <div aria-hidden="true"><button>AriaHidden</button></div>
    <form>
      <label for="user-email">Correo</label>
      <input id="user-email" type="email" placeholder="tu@correo.com" value="" />
      <label for="user-pass">Clave</label>
      <input id="user-pass" type="password" value="supersecret123" />
      <select id="role-sel" aria-label="Rol">
        <option value="dev" selected>Desarrollador</option>
        <option value="admin">Admin</option>
      </select>
      <input id="agree" type="checkbox" aria-label="Acepto" />
      <button id="submit-btn" type="button" onclick="document.getElementById('status').textContent='Guardado'; const b=document.createElement('button'); b.textContent='Nuevo'; document.getElementById('dyn').appendChild(b);">Enviar</button>
    </form>
    <div id="status">Pendiente</div>
    <div id="dyn"></div>
    <div id="shadow-host"></div>
    <iframe id="sub" srcdoc="<html><body><h2>Iframe Interno</h2><button id='if-btn'>BtnIframe</button></body></html>" style="width:300px;height:120px;"></iframe>
    <div style="margin-top: 2200px;">
      <button id="far-btn">Lejos Abajo</button>
    </div>
  </main>
  <script>
    const host = document.getElementById('shadow-host');
    const sr = host.attachShadow({ mode: 'open' });
    const sb = document.createElement('button');
    sb.textContent = 'ShadowBtn';
    sr.appendChild(sb);
  </script>
</body>
</html>`;

const CANVAS_HTML = `<!doctype html>
<html>
<head><title>Canvas Only</title></head>
<body style="margin:0">
  <canvas id="c" width="640" height="480" style="display:block;background:#222"></canvas>
</body>
</html>`;

test('resolveFormatOptions & shouldAutoEscalateVisual behavior', () => {
  const autoFmt = resolveFormatOptions({}, false);
  assert.equal(autoFmt.format, 'auto');
  assert.equal(autoFmt.isUltra, true);
  assert.equal(autoFmt.includeScreenshot, false);
  assert.equal(autoFmt.viewportOnly, true);

  const fullFmt = resolveFormatOptions({ format: 'full' }, true);
  assert.equal(fullFmt.format, 'full');
  assert.equal(fullFmt.isUltra, false);
  assert.equal(fullFmt.includeScreenshot, true);
  assert.equal(fullFmt.diff, false);

  assert.equal(
    shouldAutoEscalateVisual({ elements: [], text: '', hasOpaqueVisuals: true }, {}),
    true
  );
  assert.equal(
    shouldAutoEscalateVisual({ elements: [], text: '', hasOpaqueVisuals: true }, { format: 'ultra' }),
    false
  );
  assert.equal(
    shouldAutoEscalateVisual({ elements: [], text: '', hasOpaqueVisuals: true }, { include_screenshot: false }),
    false
  );
});

test('UltraStateStore diffing, resets, and >70% token reduction', () => {
  const store = new UltraStateStore();
  const baseSnap = {
    engine: 'playwright_headless',
    tab: { id: 900001, url: 'https://example.com/a', title: 'Page A', groupId: -1 },
    viewport: { width: 1280, height: 800 },
    scrollY: 0,
    scrollHeight: 2000,
    aboveViewport: 0,
    belowViewport: 3,
    blocks: [
      { kind: 'heading', level: 1, text: 'Panel Principal' },
      { kind: 'el', elIdx: 0 },
      { kind: 'el', elIdx: 1 }
    ],
    elements: [
      { index: 0, tag: 'input', type: 'text', text: 'Buscar', value: '', cx: 100, cy: 100, rect: { x: 50, y: 80, w: 100, h: 40 } },
      { index: 1, tag: 'button', text: 'Enviar', cx: 200, cy: 100, rect: { x: 160, y: 80, w: 80, h: 40 } }
    ],
    text: 'Panel Principal Buscar Enviar'
  };

  const fullJsonLen = JSON.stringify(baseSnap, null, 2).length;
  const ultraText = store.formatOrDiff(baseSnap, { format: 'auto', maxChars: 3500, isAct: false });
  assert.ok(ultraText.includes('# Panel Principal'));
  assert.ok(ultraText.includes('[0] input(text)'));
  assert.ok(ultraText.includes('format="full"'));
  assert.ok(ultraText.length < fullJsonLen * 0.55, `Expected compact output, got ${ultraText.length} vs ${fullJsonLen}`);

  // Same URL, value changed + element added -> diff
  const nextSnap = {
    ...baseSnap,
    elements: [
      { index: 0, tag: 'input', type: 'text', text: 'Buscar', value: 'hola', cx: 100, cy: 100, rect: { x: 50, y: 80, w: 100, h: 40 } },
      { index: 1, tag: 'button', text: 'Enviar', cx: 200, cy: 100, rect: { x: 160, y: 80, w: 80, h: 40 } },
      { index: 2, tag: 'a', text: 'Resultado', href: '/res', cx: 100, cy: 160, rect: { x: 50, y: 140, w: 100, h: 30 } }
    ]
  };
  const diffText = store.formatOrDiff(nextSnap, {
    format: 'auto',
    maxChars: 3500,
    isAct: true,
    diff: true,
    actions: [{ type: 'type', index: 0, ok: true }]
  });
  assert.ok(diffText.includes('DIFF (+1 / -0 / ~1)'));
  assert.ok(diffText.includes('~ [0]'));
  assert.ok(diffText.includes('+ [2] link "Resultado"'));

  // Label text change on same control ("Enviar" -> "Guardado") reports as ~ instead of -/+
  const labelChangeSnap = {
    ...nextSnap,
    actionsExecuted: [{ type: 'click_element', index: 1, ok: true }],
    elements: [
      { index: 0, tag: 'input', type: 'text', text: 'Buscar', value: 'hola', cx: 100, cy: 100, rect: { x: 50, y: 80, w: 100, h: 40 } },
      { index: 1, tag: 'button', text: 'Guardado', cx: 200, cy: 100, rect: { x: 160, y: 80, w: 80, h: 40 } },
      { index: 2, tag: 'a', text: 'Resultado', href: '/res', cx: 100, cy: 160, rect: { x: 50, y: 140, w: 100, h: 30 } }
    ]
  };
  const labelDiffText = store.formatOrDiff(labelChangeSnap, {
    format: 'auto',
    maxChars: 3500,
    isAct: true,
    diff: true
  });
  assert.ok(labelDiffText.includes('ACTIONS: click_element[1]:ok'));
  assert.ok(labelDiffText.includes('DIFF (+0 / -0 / ~1)'));
  assert.ok(labelDiffText.includes('text "Enviar" -> "Guardado"'));

  // URL change resets to full ultra snapshot
  const navSnap = { ...nextSnap, tab: { ...nextSnap.tab, url: 'https://example.com/b' } };
  const afterNav = store.formatOrDiff(navSnap, { format: 'auto', maxChars: 3500, isAct: true, diff: true });
  assert.ok(!afterNav.includes('DIFF ('));
  assert.ok(afterNav.includes('# Panel Principal'));

  // Action failure resets + includes Hint
  const failText = store.formatOrDiff(navSnap, {
    format: 'auto',
    maxChars: 3500,
    isAct: true,
    diff: true,
    actions: [{ type: 'click_element', index: 99, ok: false }]
  });
  assert.ok(failText.includes('[Hint] Action failed'));
});

test('PlaywrightFallbackEngine + collectUltraFrame E2E (Shadow DOM, masking, viewport, iframe, canvas)', async () => {
  const pw = new PlaywrightFallbackEngine({ sessionId: 'test_ultra_iso' });
  try {
    const url = `data:text/html;charset=utf-8,${encodeURIComponent(SAMPLE_HTML)}`;
    const snap = await pw.open({ url, include_screenshot: false, viewport_only: true, wait_ms: 200 });

    const texts = snap.elements.map((e) => e.text);
    assert.ok(!texts.includes('Oculto'), 'display:none must be pruned');
    assert.ok(!texts.includes('Invisible'), 'opacity:0 must be pruned');
    assert.ok(!texts.includes('AriaHidden'), 'aria-hidden must be pruned');
    assert.ok(!texts.includes('Lejos Abajo'), 'off-viewport element must be pruned when viewport_only=true');
    assert.ok(snap.belowViewport >= 1, 'belowViewport should count offscreen button');
    assert.ok(texts.includes('ShadowBtn'), 'open Shadow DOM button must be captured');
    assert.ok(texts.includes('BtnIframe'), 'iframe button must be captured');

    const passEl = snap.elements.find((e) => e.type === 'password');
    assert.ok(passEl);
    assert.equal(passEl.value, '***', 'password value must be masked');

    const selEl = snap.elements.find((e) => e.tag === 'select');
    assert.ok(selEl);
    assert.equal(selEl.selectedText, 'Desarrollador');
    assert.deepEqual(selEl.options, ['Desarrollador', 'Admin']);

    // Test Firefox same-origin iframe option directly on main frame
    const entry = pw.tabs.get(snap.tab.id);
    const ffLike = await entry.page.evaluate(collectUltraFrame, {
      maxElements: 50,
      maxTextChars: 2000,
      viewportOnly: true,
      collectSameOriginIframes: true
    });
    assert.ok(ffLike.elements.some((e) => e.text === 'BtnIframe' && e.frameIndex === 1));

    // Act using ref alias
    const btnEl = snap.elements.find((e) => e.text === 'Enviar');
    assert.ok(btnEl);
    const actSnap = await pw.act({
      tab_id: snap.tab.id,
      actions: [{ type: 'click_element', ref: btnEl.index }],
      include_screenshot: false,
      viewport_only: true,
      wait_after_ms: 150
    });
    assert.ok(actSnap.elements.some((e) => e.text === 'Nuevo'), 'clicking Enviar via ref must add Nuevo button');

    // Canvas opaque page check
    const canvasUrl = `data:text/html;charset=utf-8,${encodeURIComponent(CANVAS_HTML)}`;
    const canvasSnap = await pw.open({ url: canvasUrl, include_screenshot: false, viewport_only: true, wait_ms: 100 });
    assert.equal(canvasSnap.hasOpaqueVisuals, true);
    assert.equal(shouldAutoEscalateVisual(canvasSnap, {}), true);

    await pw.closeTab(snap.tab.id);
    await pw.closeTab(canvasSnap.tab.id);
  } finally {
    await pw.shutdown();
  }
});

test('Isolated MCP stdio server: auto ultra, auto-diff, canvas escalation, and format=full', async () => {
  const child = spawn(process.execPath, [SERVER_ENTRY], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: {
      ...process.env,
      AG_OPERATOR_PIPE_PREFIX: `ag-test-${process.pid}-${Date.now()}`
    }
  });

  const pending = new Map();
  let buffer = '';
  child.stdout.on('data', (chunk) => {
    buffer += chunk.toString('utf8');
    let nl;
    while ((nl = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line) continue;
      try {
        const msg = JSON.parse(line);
        if (msg.id != null && pending.has(msg.id)) {
          const { resolve } = pending.get(msg.id);
          pending.delete(msg.id);
          resolve(msg);
        }
      } catch {}
    }
  });

  let nextId = 1;
  const rpc = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`RPC timeout for ${method}`));
      }, 25000);
      pending.set(id, {
        resolve: (msg) => {
          clearTimeout(timer);
          resolve(msg);
        }
      });
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });

  try {
    const init = await rpc('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'ultra-test', version: '1.0.0' }
    });
    assert.ok(init.result?.serverInfo?.name);

    // 1. Open sample page with default format="auto"
    const sampleUrl = `data:text/html;charset=utf-8,${encodeURIComponent(SAMPLE_HTML)}`;
    const openRes = await rpc('tools/call', {
      name: 'operator_chrome_open',
      arguments: { url: sampleUrl, engine: 'playwright', wait_ms: 200 }
    });
    const openText = openRes.result?.content?.[0]?.text || '';
    assert.ok(openText.includes('# Panel Principal'), 'auto format should return ultra markdown');
    assert.equal(openRes.result?.content?.some((c) => c.type === 'image'), false, 'auto format should skip screenshot on normal DOM');

    const tabMatch = openText.match(/^TAB #(\d+)/);
    assert.ok(tabMatch, 'must expose tab id in header');
    const tabId = Number(tabMatch[1]);

    const btnMatch = openText.match(/\[(\d+)\]\s+btn\s+"Enviar"/);
    assert.ok(btnMatch, 'must expose Enviar button index');
    const btnRef = Number(btnMatch[1]);

    // 2. Act using ref -> should return compact diff
    const actRes = await rpc('tools/call', {
      name: 'operator_chrome_act',
      arguments: {
        tab_id: tabId,
        engine: 'playwright',
        actions: [{ type: 'click_element', ref: btnRef }],
        wait_after_ms: 150
      }
    });
    const actText = actRes.result?.content?.[0]?.text || '';
    assert.ok(actText.includes('DIFF (+'), `expected DIFF output, got:\n${actText}`);
    assert.ok(actText.includes('btn "Nuevo"'));

    // 3. Snapshot with format="full" -> JSON + image
    const fullRes = await rpc('tools/call', {
      name: 'operator_chrome_snapshot',
      arguments: { tab_id: tabId, engine: 'playwright', format: 'full' }
    });
    const fullJson = JSON.parse(fullRes.result?.content?.[0]?.text || '{}');
    assert.ok(Array.isArray(fullJson.elements));
    assert.equal(fullRes.result?.content?.some((c) => c.type === 'image'), true, 'full format should attach screenshot by default');

    // 4. Canvas page in format="auto" -> auto-escalates to screenshot
    const canvasUrl = `data:text/html;charset=utf-8,${encodeURIComponent(CANVAS_HTML)}`;
    const canvasRes = await rpc('tools/call', {
      name: 'operator_chrome_open',
      arguments: { url: canvasUrl, engine: 'playwright', wait_ms: 150 }
    });
    const canvasText = canvasRes.result?.content?.[0]?.text || '';
    assert.ok(canvasText.includes('AUTO-ESCALATED: visual_page'));
    assert.equal(canvasRes.result?.content?.some((c) => c.type === 'image'), true, 'canvas page should auto-escalate to screenshot');

    await rpc('tools/call', {
      name: 'operator_chrome_close_tab',
      arguments: { tab_id: tabId, engine: 'playwright' }
    });
  } finally {
    child.kill();
  }
});
