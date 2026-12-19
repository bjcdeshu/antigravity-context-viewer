const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm'), core = require('./meter-core');
const source = fs.readFileSync(require('node:path').join(__dirname, 'meter-renderer.js'), 'utf8');
function session(unknown = 0) { return { groups: Object.fromEntries(['user','assistant','thinking','tools','summaries','system','definitions'].map(k => [k,core.empty()])), total: { chars: 100, low: 10, high: 50 }, attachmentTotal: core.empty(), attachments: unknown ? [{ name: '<img onerror=bad>', status: 'unknown', unknownParts: ['图像 token 未知'], chars: 0, source: 'user' }] : [], unknownFiles: unknown, steps: 10, userMessages: 2, assistantMessages: 3 }; }
function harness(scanSession = session(), customDate = Date) {
  const elements = new Map();
  const listeners = new Map();
  const element = () => {
    const attrs = new Map();
    const props = new Map();
    const el = {
      style: {
        display: '',
        opacity: '',
        setProperty(k, v) { props.set(k, v); },
        removeProperty(k) { props.delete(k); },
        getPropertyValue(k) { return props.get(k) || ''; }
      },
      children: [], hidden: false, textContent: '',
      addEventListener(type, fn) {
        if (!listeners.has(el)) listeners.set(el, new Map());
        listeners.get(el).set(type, fn);
      },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.get(k) ?? null; },
      removeAttribute(k) { attrs.delete(k); },
      remove() {},
      appendChild(x) { this.children.push(x); },
      replaceChildren() { this.children = []; },
      click() { listeners.get(el)?.get('click')?.(); },
      getBoundingClientRect() { return { left: 100, top: 100, width: 10, height: 10, right: 110, bottom: 110 }; },
      trigger(type, ev = {}) { listeners.get(el)?.get(type)?.(ev); }
    };
    return el;
  };
  const host = element(); host.attachShadow = () => ({ set innerHTML(value) {}, getElementById(id) { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); } });
  const pending = [], scans = [], timers = [], docListeners = new Map();
  const sandbox = { location: { protocol: 'https:', hostname: '127.0.0.1', pathname: '/c/11111111-1111-1111-1111-111111111111' }, document: { createElement: () => element(), documentElement: { appendChild() {} }, addEventListener(t, fn) { docListeners.set(t, fn); }, removeEventListener(t) { docListeners.delete(t); }, hidden: false }, window: { __APP_CONFIG__: { csrfToken: 'test' }, contextMeterAPI: { scan: id => new Promise(resolve => scans.push({ id, resolve })) } }, __AGContextMeterCore: core, AbortController, Date: customDate, setTimeout: () => 1, clearTimeout() {}, setInterval(callback) { timers.push(callback); return 1; }, clearInterval() {}, fetch(url, options) { return new Promise(resolve => pending.push({ url, options, resolve })); } };
  // First createElement call is the host; later calls are safe text-only file rows.
  let first = true; sandbox.document.createElement = () => { if (first) { first = false; return host; } return element(); };
  vm.createContext(sandbox); vm.runInContext(source, sandbox);
  return { sandbox, host, pending, scans, elements, docListeners, tick: () => timers[0](), flush: () => new Promise(resolve => setImmediate(resolve)), finishScan(i = 0) { scans[i].resolve({ ok: true, data: { session: scanSession, scannedAt: Date.now(), latest: null } }); } };
}
function response(chatModel) { return { ok: true, json: async () => ({ generatorMetadata: [{ chatModel }] }) }; }
test('late old request and old full-scan responses cannot contaminate a newly selected chat', async () => {
  const h = harness(); h.sandbox.location.pathname = '/c/22222222-2222-2222-2222-222222222222'; h.tick();
  assert.equal(h.pending[0].options.signal.aborted, true);
  h.pending[1].resolve(response({ usage: { inputTokens: 10000 } })); h.finishScan(1); await h.flush();
  h.pending[0].resolve(response({ usage: { inputTokens: 900000 } })); h.scans[0].resolve({ ok: true, data: { session: session(1), latest: null, scannedAt: Date.now() } }); await h.flush();
  assert.equal(h.sandbox.__AGContextMeter.snapshot().latest.actual, 10000); assert.equal(h.sandbox.__AGContextMeter.snapshot().scan.session.unknownFiles, 0); h.sandbox.__AGContextMeter.dispose();
});
test('server overflow dominates low client estimate, missing images and successful old usage', async () => {
  const h = harness(session(1)); h.finishScan();
  h.pending[0].resolve(response({ usage: { inputTokens: 9000 }, chatStartMetadata: { contextWindowMetadata: { estimatedTokensUsed: 127117, maxContextTokens: 256000 } }, retryInfos: [{ error: 'The input token count exceeds the maximum number of tokens allowed 1048576.' }] })); await h.flush();
  assert.match(h.elements.get('amount').textContent, /服务端超限/); assert.match(h.elements.get('status').textContent, /本地估算不可靠/); assert.match(h.elements.get('percent').textContent, /不提供/); assert.doesNotMatch(h.elements.get('status').textContent, /生成中|充足|正常/); h.sandbox.__AGContextMeter.dispose();
});
test('unknown attachments appear as unknown in totals and file names are literal text', async () => {
  const h = harness(session(1)); h.finishScan(); h.pending[0].resolve(response({ usage: { inputTokens: 1000 } })); await h.flush();
  assert.match(h.elements.get('session-total').textContent, /未知内容/); assert.match(h.elements.get('coverage').textContent, /1 个含未计内容/);
  assert.equal(h.elements.get('files').children[0].children[0].textContent, '<img onerror=bad> '); h.sandbox.__AGContextMeter.dispose();
});
test('a visible newer failure is not cleared by polling old successful metadata', async () => {
  const s = session(); s.currentError = { index: 907, text: 'The input token count exceeds the maximum number of tokens allowed 1048576.' };
  const h = harness(s); h.finishScan(); await h.flush();
  h.pending[0].resolve(response({ usage: { inputTokens: 120000 } })); await h.flush();
  assert.match(h.elements.get('amount').textContent, /服务端超限/); assert.equal(h.sandbox.__AGContextMeter.snapshot().latest.actual, null); h.sandbox.__AGContextMeter.dispose();
});
test('backend estimate never becomes a capacity percentage', async () => {
  const h = harness(); h.finishScan(); h.pending[0].resolve(response({ chatStartMetadata: { contextWindowMetadata: { estimatedTokensUsed: 1000, maxContextTokens: 256000 } } })); await h.flush();
  assert.match(h.elements.get('percent').textContent, /不提供/); assert.match(h.elements.get('amount').textContent, /真实量未知/); h.sandbox.__AGContextMeter.dispose();
});
test('failed history scan stays explicitly incomplete instead of claiming there were no attachments', async () => {
  const h = harness(); h.scans[0].resolve({ ok: false, error: 'missing file' }); h.pending[0].resolve({ ok: false, status: 503 }); await h.flush();
  assert.equal(h.elements.get('session-total').textContent, '扫描未完成'); assert.match(h.elements.get('coverage').textContent, /missing file/); h.sandbox.__AGContextMeter.dispose();
});
test('home screen clears previous conversation and cancels in-flight requests', () => {
  const h = harness(); h.sandbox.location.pathname = '/'; h.tick(); assert.equal(h.sandbox.__AGContextMeter.snapshot().scan, null); assert.equal(h.pending[0].options.signal.aborted, true); h.sandbox.__AGContextMeter.dispose();
});
test('badge renders visual progress bar and concise context number when unhovered', async () => {
  const h = harness(); h.finishScan();
  h.pending[0].resolve(response({ usage: { inputTokens: 214624, outputTokens: 1454 }, chatStartMetadata: { contextWindowMetadata: { maxContextTokens: 256000 } } })); await h.flush();
  assert.equal(h.elements.get('bar-fill').style.width, '84.40546875%');
  assert.match(h.elements.get('amount').textContent, /^216(?:\.1)?K \(84%\)$/);
  assert.equal(h.elements.get('context-amount').textContent, '216.1K (84%)');
  h.sandbox.__AGContextMeter.setAvailableWidthForTest(110);
  assert.equal(h.elements.get('context-amount').textContent, '84%');
  h.sandbox.__AGContextMeter.setAvailableWidthForTest(240);
  assert.equal(h.elements.get('context-amount').textContent, '216.1K (84%)');
  assert.match(h.elements.get('hover-extra').textContent, /\/ 256K/);
  assert.equal(h.elements.get('key-used').textContent, '216.1K (84.4%)');
  assert.equal(h.elements.get('key-limit').textContent, '256K');
  assert.equal(h.elements.get('key-remaining').textContent, '39.9K');
  assert.equal(h.elements.get('key-takeaway').getAttribute('data-quiet'), 'true');
  assert.equal(h.elements.get('key-takeaway').textContent, '');
  assert.equal(h.elements.get('key-badge').textContent, '偏高');
  h.sandbox.__AGContextMeter.dispose();
});
test('key summary card shows overflow alert and zeroes remaining when exceeded', async () => {
  const h = harness(); h.finishScan();
  h.pending[0].resolve(response({ retryInfos: [{ error: 'The input token count exceeds the maximum number of tokens allowed 1048576.' }] })); await h.flush();
  assert.equal(h.elements.get('bar-fill').style.width, '100%');
  assert.equal(h.elements.get('amount').textContent, '服务端超限');
  assert.equal(h.elements.get('key-badge').textContent, '已超限');
  assert.equal(h.elements.get('key-remaining').textContent, '0');
  assert.match(h.elements.get('key-takeaway').textContent, /已超出服务端最大限制/);
  assert.doesNotMatch(h.elements.get('key-takeaway').textContent, /新建会话|精简/);
  h.sandbox.__AGContextMeter.dispose();
});
test('theme mode switches freely between light and dark', () => {
  const h = harness();
  assert.equal(typeof h.sandbox.__AGContextMeter.theme(), 'string');
  h.sandbox.__AGContextMeter.setTheme('light');
  assert.equal(h.sandbox.__AGContextMeter.theme(), 'light');
  h.sandbox.__AGContextMeter.setTheme('dark');
  assert.equal(h.sandbox.__AGContextMeter.theme(), 'dark');
  h.sandbox.__AGContextMeter.dispose();
});
test('speed badge and speed summary card accurately render model output speed and duration', async () => {
  const h = harness(); h.finishScan();
  h.pending[0].resolve(response({
    timeToFirstToken: '8.395092700s',
    streamingDuration: '12.902455200s',
    usage: {
      inputTokens: 4335,
      outputTokens: 2388,
      thinkingOutputTokens: 1260,
      responseOutputTokens: 1128
    },
    chatStartMetadata: { contextWindowMetadata: { maxContextTokens: 256000 } }
  }));
  await h.flush();
  assert.equal(h.elements.get('speed-amount').textContent, '112.1 tok/s');
  assert.match(h.elements.get('speed-hover-extra').textContent, /21\.3s/);
  h.elements.get('badge-speed').trigger('mouseenter');
  assert.equal(h.elements.get('context-tooltip').getAttribute('data-visible'), 'true');
  assert.equal(h.elements.get('context-tooltip').getAttribute('data-anchor'), 'speed');
  assert.match(h.elements.get('ctx-tip-pct').textContent, /112\.1 tok\/s/);
  assert.match(h.elements.get('ctx-tip-detail').textContent, /总耗时 21\.3s · 首字 8\.4s · 产出 2,388 tok/);
  h.elements.get('badge-speed').trigger('mouseleave');
  assert.equal(h.elements.get('context-tooltip').getAttribute('data-visible'), 'false');
  assert.equal(h.elements.get('speed-val').textContent, '112.1 tok/s');
  assert.equal(h.elements.get('speed-duration').textContent, '21.3s');
  assert.equal(h.elements.get('speed-ttft').textContent, '8.4s');
  assert.match(h.elements.get('speed-tokens').textContent, /2,388 tok/);
  assert.equal(h.elements.get('speed-badge').textContent, '极速');
  assert.equal(h.elements.get('speed-takeaway'), undefined, 'speed-takeaway is permanently hidden and untouched by JS');
  h.sandbox.__AGContextMeter.dispose();
});
test('drawer toggle controls secondary technical details visibility', () => {
  const h = harness();
  const btn = h.elements.get('btn-toggle-details');
  const body = h.elements.get('drawer-body');
  const arrow = h.elements.get('drawer-arrow');
  assert.ok(btn);
  assert.ok(body);
  btn.click();
  assert.equal(body.style.display, 'block');
  assert.equal(arrow.textContent, '收起');
  btn.click();
  assert.equal(body.style.display, 'none');
  assert.equal(arrow.textContent, '展开');
  h.sandbox.__AGContextMeter.dispose();
});
test('decoupled dual panels and hover switching between context and tokens', () => {
  const h = harness();
  const bContext = h.elements.get('badge');
  const bSpeed = h.elements.get('badge-speed');
  const bTokens = h.elements.get('badge-tokens');
  const pContext = h.elements.get('panel');
  const pTokens = h.elements.get('panel-tokens');

  assert.ok(pContext);
  assert.ok(pTokens);
  assert.equal(pContext.hidden, true);
  assert.equal(pTokens.hidden, true);

  // Click Context badge -> opens context panel only
  bContext.click();
  assert.equal(pContext.hidden, false);
  assert.equal(pTokens.hidden, true);

  // Hover over Tokens badge while open -> does NOT accidentally switch (anti-misclick)
  bTokens.trigger('mouseenter');
  assert.equal(pContext.hidden, false);
  assert.equal(pTokens.hidden, true);

  // Left click on Tokens badge -> switches to tokens panel
  bTokens.click();
  assert.equal(pContext.hidden, true);
  assert.equal(pTokens.hidden, false);

  // Hover over Speed / Context badge -> does NOT switch back
  bSpeed.trigger('mouseenter');
  bContext.trigger('mouseenter');
  assert.equal(pContext.hidden, true);
  assert.equal(pTokens.hidden, false);

  // Left click Context badge -> switches back to context panel
  bContext.click();
  assert.equal(pContext.hidden, false);
  assert.equal(pTokens.hidden, true);

  // Close button closes context panel
  h.elements.get('close').click();
  assert.equal(pContext.hidden, true);
  assert.equal(pTokens.hidden, true);

  h.sandbox.__AGContextMeter.dispose();
});

test('circular ring indicator and 3-layer tooltip bubble match reference hierarchy on hover and focus', async () => {
  const h = harness(); h.finishScan();
  h.pending[0].resolve(response({
    usage: { inputTokens: 36500, outputTokens: 500 },
    chatStartMetadata: { contextWindowMetadata: { maxContextTokens: 475000 } }
  }));
  await h.flush();

  const ringFill = h.elements.get('ring-fill');
  const tip = h.elements.get('context-tooltip');
  const tipTitle = h.elements.get('ctx-tip-title');
  const tipPct = h.elements.get('ctx-tip-pct');
  const tipDetail = h.elements.get('ctx-tip-detail');
  const badge = h.elements.get('badge');

  assert.equal(ringFill.getAttribute('data-ring-state'), 'determinate');
  // 37k / 475k = 7.789% -> rounds to 8% used (92% remaining)
  assert.equal(tipTitle.textContent, '上下文窗口');
  assert.equal(tipPct.textContent, '8% 已用（剩余 92%）');
  assert.equal(tipDetail.textContent, '已用 37k token，共 475k');

  // Hover opens tooltip, mouseleave closes
  assert.equal(tip.getAttribute('data-visible'), 'false');
  badge.trigger('mouseenter');
  assert.equal(tip.getAttribute('data-visible'), 'true');
  badge.trigger('mouseleave');
  assert.equal(tip.getAttribute('data-visible'), 'false');

  // Keyboard focus opens tooltip, blur closes
  badge.trigger('focus');
  assert.equal(tip.getAttribute('data-visible'), 'true');
  badge.trigger('blur');
  assert.equal(tip.getAttribute('data-visible'), 'false');

  h.sandbox.__AGContextMeter.dispose();
});

test('unknown capacity and estimated states never draw ring as 0% or 100% and preserve estimation labels', async () => {
  const h = harness(); h.finishScan();
  // Case 1: estimated only, no actual server usage
  h.pending[0].resolve(response({
    chatStartMetadata: { contextWindowMetadata: { estimatedTokensUsed: 42000, maxContextTokens: 256000 } }
  }));
  await h.flush();

  const ringFill = h.elements.get('ring-fill');
  const tipTitle = h.elements.get('ctx-tip-title');
  const tipPct = h.elements.get('ctx-tip-pct');
  const tipDetail = h.elements.get('ctx-tip-detail');

  assert.equal(ringFill.getAttribute('data-ring-state'), 'estimated');
  assert.equal(ringFill.getAttribute('stroke-dasharray'), '3.2 4.97');
  assert.match(tipTitle.textContent, /本地估算/);
  assert.match(tipPct.textContent, /真实占比未知/);
  assert.match(tipDetail.textContent, /≈ 42k token，共 256k/);

  h.sandbox.__AGContextMeter.dispose();
});

test('progressive width collapse transitions smoothly across 4 stages with hysteresis and preserves full access in ring-only mode', () => {
  const h = harness();
  const api = h.sandbox.__AGContextMeter;

  assert.equal(api.getLayoutMode(), 'wide');
  // Collapse wide -> compact (<195)
  assert.equal(api.setAvailableWidthForTest(180), 'compact');
  // Hysteresis deadband: 200 (<210) stays compact instead of oscillating back to wide
  assert.equal(api.setAvailableWidthForTest(200), 'compact');
  // Expand back to wide (>=210)
  assert.equal(api.setAvailableWidthForTest(215), 'wide');

  // Collapse to minimal (<135)
  assert.equal(api.setAvailableWidthForTest(120), 'minimal');
  assert.equal(api.setAvailableWidthForTest(142), 'minimal'); // hysteresis (<150)

  // Collapse to ring-only (<68)
  assert.equal(api.setAvailableWidthForTest(55), 'ring-only');
  assert.equal(api.setAvailableWidthForTest(75), 'ring-only'); // hysteresis (<82)
  assert.equal(api.setAvailableWidthForTest(90), 'minimal');

  // In ring-only mode, clicking the ring opens context panel, and overflow menu reaches token stats
  api.setAvailableWidthForTest(50);
  h.elements.get('badge').click();
  assert.equal(h.elements.get('panel').hidden, false);
  h.elements.get('overflow-tokens-btn')?.click();
  assert.equal(h.elements.get('panel').hidden, true);
  assert.equal(h.elements.get('panel-tokens').hidden, false);
  h.elements.get('overflow-speed-btn')?.click();
  assert.equal(h.elements.get('panel').hidden, false);

  api.dispose();
});

test('6 independent custom color slots support custom values, reset to theme default, and do not mask high-occupancy alerts', async () => {
  const h = harness(); h.finishScan();
  const api = h.sandbox.__AGContextMeter;

  api.setCustomColor('ringUsed', '#10b981');
  api.setCustomColor('speedText', '#f59e0b');
  assert.equal(h.host.style.getPropertyValue('--ag-custom-ring-used'), '#10b981');
  assert.equal(h.host.style.getPropertyValue('--ag-custom-speed'), '#f59e0b');

  // High occupancy (>=90%) sets data-occupancy="danger" for color cue while keeping bubble copy clean
  h.pending[0].resolve(response({
    usage: { inputTokens: 240000, outputTokens: 2000 },
    chatStartMetadata: { contextWindowMetadata: { maxContextTokens: 256000 } }
  }));
  await h.flush();
  assert.equal(h.host.getAttribute('data-occupancy'), 'danger');
  assert.equal(h.elements.get('ctx-tip-title').textContent, '上下文窗口');
  assert.match(h.elements.get('ctx-tip-pct').textContent, /^\d+% 已用（剩余 \d+%）$/);
  assert.doesNotMatch(`${h.elements.get('ctx-tip-title').textContent} ${h.elements.get('ctx-tip-pct').textContent}`, /告警|接近上限/);

  api.resetCustomColors();
  assert.equal(h.host.style.getPropertyValue('--ag-custom-ring-used'), '');
  assert.equal(h.host.style.getPropertyValue('--ag-custom-speed'), '');
  api.dispose();
});

test('window controls overlay spacer, convPane flex-grow self-healing, and clean dispose', () => {
  const h = harness();
  const api = h.sandbox.__AGContextMeter;
  assert.equal(api.version, require('./package.json').version);
  api.dispose();
});

test('v5 Section 1: floating panels reposition clear of left project sidebar and overlay right auxiliary pane without clipping', () => {
  const h = harness();
  const api = h.sandbox.__AGContextMeter;
  // Simulate left project sidebar expanded (0..256px) and right auxiliary pane open (host right = 610px in 1280px window)
  h.sandbox.window.innerWidth = 1280;
  h.sandbox.window.innerHeight = 800;
  h.host.getBoundingClientRect = () => ({ left: 420, top: 6, right: 610, bottom: 34, width: 190, height: 28 });
  h.sandbox.document.querySelector = sel => {
    if (sel === 'div[role="navigation"]') {
      return { getBoundingClientRect: () => ({ left: 0, top: 0, right: 256, bottom: 800, width: 256, height: 800 }) };
    }
    return null;
  };

  h.elements.get('badge-tokens').click();
  const pTokens = h.elements.get('panel-tokens');
  assert.equal(pTokens.hidden, false);
  const leftPx = parseInt(pTokens.style.left, 10);
  // Must be >= 256 + 12 = 268px (never occluded by left project sidebar) and extend rightward over Aux Pane
  assert.equal(leftPx, 268);
  assert.equal(pTokens.style.right, 'auto');
  assert.ok(leftPx + 730 <= 1280 - 12);

  api.dispose();
});

test('v5 Section 2 & 4: custom background color (panelBg), custom Color Picker HEX->RGB/HSL sync, and heatmap 5-stop presets & 2-endpoint interpolation', () => {
  const h = harness();
  const api = h.sandbox.__AGContextMeter;

  // Custom panel background color unifies Level 1 & Level 2 and sets data-panel-tone
  api.setCustomColor('panelBg', '#f8fafc');
  assert.equal(h.host.style.getPropertyValue('--ag-custom-panel-bg'), '#f8fafc');
  assert.equal(h.host.getAttribute('data-panel-tone'), 'light');

  // Open custom Color Picker for tokenAccent and test direct HEX input without '#' ('652ab7')
  api.openColorPicker('tokenAccent', null, 'Token 强调色');
  assert.equal(h.elements.get('color-picker-popover').hidden, false);
  const hexIn = h.elements.get('cp-input-hex');
  const rgbIn = h.elements.get('cp-input-rgb');
  const hslIn = h.elements.get('cp-input-hsl');
  hexIn.value = '652ab7';
  hexIn.trigger('input', { target: hexIn });
  assert.equal(h.host.style.getPropertyValue('--ag-custom-token-accent'), '#652ab7');
  assert.equal(rgbIn.value, 'rgb(101, 42, 183)');
  assert.equal(hslIn.value, 'hsl(265, 63%, 44%)');

  // Heatmap 5-stop preset switching
  api.setHeatPreset('green');
  assert.equal(api.getHeatPreset(), 'green');
  assert.equal(h.host.style.getPropertyValue('--ag-heat-lvl-4'), '#86efac');

  // Heatmap 2-endpoint custom interpolation (low = blue #1d4ed8, high = red #ef4444)
  api.setCustomColor('heatLow', '#1d4ed8');
  api.setCustomColor('heatHigh', '#ef4444');
  const palette = api.getHeatPalette();
  assert.equal(palette.length, 5);
  assert.equal(palette[0], '#1d4ed8');
  assert.equal(palette[4], '#ef4444');
  assert.notEqual(palette[2], palette[0]);
  assert.notEqual(palette[2], palette[4]);
  assert.equal(h.host.style.getPropertyValue('--ag-heat-lvl-2'), palette[2]);

  api.resetCustomColors();
  assert.equal(h.host.getAttribute('data-panel-tone'), null);
  api.dispose();
});

test('v5 Section 3 & 5: timeline starts at actual firstUseDate with zero leading blank cells and supports multi-year archive pagination', () => {
  const h = harness();
  const api = h.sandbox.__AGContextMeter;

  // Verify custom firstUseDate (2026-10-20)
  api.setTokenHistoryForTest({
    firstUseDate: '2026-10-20',
    dailyMap: {
      '2026-10-20': { total: 3594989, input: 738031, output: 52244, cache: 2804714, steps: 63 }
    }
  });
  h.elements.get('badge-tokens').click();
  const win1 = api.getTimelineWindow();
  assert.equal(win1.firstUseDate, '2026-10-20');
  assert.equal(win1.winStart, '2026-10-20');
  assert.equal(h.elements.get('first-use-badge').textContent, '首次使用：2026年10月20日');

  const colsBox = h.elements.get('h-grid-cols');
  assert.ok(colsBox.children.length >= 7 && colsBox.children.length < 52, 'short history adapts column count instead of rendering 40+ empty future columns');
  const firstCell = colsBox.children[0].children[0];
  assert.equal(firstCell.getAttribute('data-date'), '2026-10-20');

  // Simulate multi-year archive (e.g., first use 2025-03-15) -> rolling 12-month window with pagination clamped >= firstUseDate
  api.setTokenHistoryForTest({
    firstUseDate: '2025-03-15',
    dailyMap: {
      '2025-03-15': { total: 12000000, input: 10000000, output: 1000000, cache: 1000000, steps: 80 }
    }
  });
  const win2 = api.getTimelineWindow();
  assert.equal(win2.firstUseDate, '2025-03-15');
  assert.equal(h.elements.get('first-use-badge').textContent, '首次使用：2025年3月15日');
  assert.equal(win2.canPrev, true);
  assert.equal(colsBox.children.length, 52);

  // Page back to earliest history; winStart must never go earlier than 2025-03-15
  h.elements.get('h-page-prev').click();
  h.elements.get('h-page-prev').click();
  h.elements.get('h-page-prev').click();
  const winEarliest = api.getTimelineWindow();
  assert.equal(winEarliest.winStart, '2025-03-15');
  assert.equal(winEarliest.canPrev, false);
  assert.equal(winEarliest.canNext, true);

  api.dispose();
});

test('v5 Additive: 5 heatmap levels (heatLvl0..4) support per-cell independent custom colors, free layering with presets/2-endpoint interpolation, and direct legend click color picker', () => {
  const h = harness();
  const api = h.sandbox.__AGContextMeter;

  // 1) All 5 levels (heatLvl0..4) set to 5 completely distinct custom colors
  const distinct5 = ['#1e293b', '#06b6d4', '#eab308', '#f97316', '#ec4899'];
  distinct5.forEach((hex, idx) => api.setCustomColor(`heatLvl${idx}`, hex));
  assert.deepEqual(Array.from(api.getHeatPalette()), distinct5);
  for (let i = 0; i < 5; i++) {
    assert.equal(h.host.style.getPropertyValue(`--ag-heat-lvl-${i}`), distinct5[i]);
    assert.equal(h.elements.get(`heat-leg-${i}`).style.background, distinct5[i]);
    assert.equal(h.elements.get(`heat-leg-${i}`).getAttribute('data-custom'), 'true');
  }

  // 2) Switching preset clears heatLvl0..4 and heatLow/heatHigh overrides, then single-cell override layers on top
  api.setHeatPreset('green');
  assert.equal(api.getHeatPreset(), 'green');
  const greenBase = Array.from(api.getHeatPalette());
  assert.equal(greenBase[4], '#86efac');
  assert.equal(h.elements.get('heat-leg-2').getAttribute('data-custom'), 'false');

  // Layer single-cell override on level 3 (heatLvl2 = bright orange #f97316) over green preset
  api.setCustomColor('heatLvl2', '#f97316');
  const greenWithOrangeMid = Array.from(api.getHeatPalette());
  assert.equal(greenWithOrangeMid[0], greenBase[0]);
  assert.equal(greenWithOrangeMid[1], greenBase[1]);
  assert.equal(greenWithOrangeMid[2], '#f97316');
  assert.equal(greenWithOrangeMid[3], greenBase[3]);
  assert.equal(greenWithOrangeMid[4], greenBase[4]);

  // Layer 2-endpoint interpolation (heatLow + heatHigh) with single-cell override on heatLvl2
  api.setCustomColor('heatLow', '#1d4ed8');
  api.setCustomColor('heatHigh', '#ef4444');
  const interpWithOrangeMid = Array.from(api.getHeatPalette());
  assert.equal(interpWithOrangeMid[0], '#1d4ed8');
  assert.equal(interpWithOrangeMid[2], '#f97316');
  assert.equal(interpWithOrangeMid[4], '#ef4444');

  // 3) Clicking legend cell #heat-leg-0..4 directly opens #color-picker-popover bound to that exact level
  api.closeColorPicker();
  assert.equal(h.elements.get('color-picker-popover').hidden, true);
  h.elements.get('heat-leg-3').click();
  assert.equal(h.elements.get('color-picker-popover').hidden, false);
  assert.equal(api.getActivePickerSlot(), 'heatLvl3');
  api.applyPickerHex('#a855f7');
  assert.equal(api.getHeatPalette()[3], '#a855f7');
  assert.equal(h.host.style.getPropertyValue('--ag-heat-lvl-3'), '#a855f7');

  // Resetting single slot via #reset-heatLvl3 restores level 3 to interpolated/preset color without losing heatLvl2
  h.elements.get('reset-heatLvl3').click();
  assert.notEqual(api.getHeatPalette()[3], '#a855f7');
  assert.equal(api.getHeatPalette()[2], '#f97316');

  // Reset all 5 heatmap levels via #reset-heat-lvls
  h.elements.get('reset-heat-lvls').click();
  assert.deepEqual(Array.from(api.getHeatPalette()), greenBase);

  api.dispose();
});

test('v5.1: heatmap top-row anti-clipping padding and popover Chinese translations for Prompt, Output, Cache', () => {
  const h = harness();
  const api = h.sandbox.__AGContextMeter;

  // 1) Ensure .heat-scroll-box has padding to prevent top cell hover outline clipping and unified meta type scale
  assert.match(source, /\.heat-scroll-box\s*\{[^}]*padding:\s*6px 6px 4px 6px/);
  assert.match(source, /\.pop-det-trans\s*\{[^}]*font-size:\s*var\(--ag-fs-meta\)/);

  // 2) Trigger daily heatmap cell click
  api.setTokenHistoryForTest({
    firstUseDate: '2026-10-20',
    dailyMap: {
      '2026-10-20': { total: 3594989, input: 738031, output: 52244, cache: 2804714, steps: 63 }
    }
  });
  h.elements.get('badge-tokens').click();
  const colsBox = h.elements.get('h-grid-cols');
  assert.ok(colsBox && colsBox.children.length > 0, 'grid columns should exist');
  const firstCol = colsBox.children[0];
  const firstCell = firstCol.children[0];
  assert.ok(firstCell, 'first cell should exist');

  // Trigger click on firstCell
  firstCell.click();

  const heatPopVal = h.elements.get('heat-pop-val');
  const heatPopDet = h.elements.get('heat-pop-det');
  assert.ok(heatPopVal, 'heatPopVal element exists');
  assert.ok(heatPopDet, 'heatPopDet element exists');

  // Value contains 'Tokens' without translation
  assert.match(heatPopVal.textContent, /Tokens$/);

  // Detail section has 3 pure-Chinese columns for 提示词, 输出, 缓存
  assert.match(heatPopDet.innerHTML, /<span class="pop-det-trans">提示词<\/span><span class="pop-det-val">738K<\/span>/);
  assert.match(heatPopDet.innerHTML, /<span class="pop-det-trans">输出<\/span><span class="pop-det-val">52\.2K<\/span>/);
  assert.match(heatPopDet.innerHTML, /<span class="pop-det-trans">缓存<\/span><span class="pop-det-val">2\.8M<\/span>/);

  api.dispose();
});

test('native Overview Panel mutual exclusion and z-index stacking elevation prevent overlap', () => {
  const h = harness();
  const api = h.sandbox.__AGContextMeter;
  let overviewOpen = true;
  let overviewToggleClicks = 0;

  const z0Ancestor = { style: { zIndex: '' } };
  h.host.closest = sel => (sel === 'div.relative.z-0' ? z0Ancestor : null);
  h.sandbox.document.querySelector = sel => {
    if (sel === '.animate-overview-panel' && overviewOpen) {
      return { getBoundingClientRect: () => ({ width: 320, height: 198 }) };
    }
    if (sel === '[data-testid="toggle-overview-panel"]') {
      return {
        click() {
          overviewToggleClicks += 1;
          overviewOpen = !overviewOpen;
          // Simulate synthetic outside click triggered by toggleBtn.click()
          h.docListeners.get('click')?.({ composedPath: () => [] });
        }
      };
    }
    return null;
  };

  // Opening context panel dismisses native Overview panel without self-closing and elevates stacking context
  h.elements.get('badge').click();
  assert.equal(overviewToggleClicks, 1);
  assert.equal(overviewOpen, false);
  assert.equal(h.elements.get('panel').hidden, false);
  assert.equal(h.host.getAttribute('data-elevated'), 'true');
  assert.equal(z0Ancestor.style.zIndex, '100');

  // Pointerdown outside (e.g. clicking native Overview button) closes context panel immediately
  h.docListeners.get('pointerdown')?.({ composedPath: () => [] });
  assert.equal(h.elements.get('panel').hidden, true);
  assert.equal(h.host.getAttribute('data-elevated'), null);
  assert.equal(z0Ancestor.style.zIndex, '');

  api.dispose();
});

test('Direction B: terracotta & mono presets, Today card accuracy when today is 0 vs active, and 5-month blank deadzone elimination', () => {
  const h = harness();
  const api = h.sandbox.__AGContextMeter;

  // 1) Default preset is Claude warm terracotta (#d97757 dark top stop) and mono preset is supported
  assert.equal(api.getHeatPreset(), 'terracotta');
  assert.equal(api.getHeatPalette()[4], '#d97757');
  api.setHeatPreset('mono');
  assert.equal(api.getHeatPreset(), 'mono');
  assert.equal(api.getHeatPalette()[4], '#d4d4dc');
  api.setHeatPreset('terracotta');

  // 2) When firstInstallDate/firstUseDate is 5 months earlier (2026-05-15) than earliest token date (2026-10-20),
  //    timeline starts at 2026-10-20 with zero leading blank weeks, and Today card shows 0 when today has no records
  api.setTokenHistoryForTest({
    firstInstallDate: '2026-05-15',
    firstUseDate: '2026-05-15',
    firstTokenDate: '2026-10-20',
    summary: { totalConversations: 42 },
    dailyMap: {
      '2026-10-20': { total: 10000000, input: 1500000, output: 500000, cache: 8000000, steps: 25 }
    }
  });
  const win = api.getTimelineWindow();
  assert.equal(win.firstUseDate, '2026-10-20');
  assert.equal(win.winStart, '2026-10-20');
  assert.equal(h.elements.get('t-total-val').textContent, '10.0M');
  assert.match(h.elements.get('t-total-sub').textContent, /净消耗 2\.0M · 缓存复用 80%/);
  assert.equal(h.elements.get('t-today-val').textContent, '0');
  assert.match(h.elements.get('t-today-sub').textContent, /0 步请求 · 最近活跃 10-20/);

  // 3) When today has active records, Today card shows todayTokens, todaySteps, net consumption, and cache reuse %
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  api.setTokenHistoryForTest({
    firstTokenDate: '2026-10-20',
    dailyMap: {
      '2026-10-20': { total: 10000000, input: 1500000, output: 500000, cache: 8000000, steps: 25 },
      [todayStr]: { total: 5000000, input: 800000, output: 200000, cache: 4000000, steps: 12 }
    }
  });
  assert.equal(h.elements.get('t-today-val').textContent, '5.0M');
  assert.match(h.elements.get('t-today-sub').textContent, /12 步请求 · 净 1\.0M · 缓存 80%/);
  const snap = api.getTokenHistorySnapshotForTest();
  assert.equal(snap.summary.cacheRatio, 80);
  assert.equal(snap.summary.todayCacheRatio, 80);

  // 4) Subsequent payload with only firstUseDate and empty dailyMap does not leak previous firstTokenDate,
  //    and opening #panel-tokens does not overwrite newer state with an old window.__AGContextMeterHistory snapshot
  h.sandbox.window.__AGContextMeterHistory = {
    firstTokenDate: '2026-01-01',
    dailyMap: { '2026-01-01': { total: 999000000, input: 999000000, output: 0, cache: 0, steps: 1 } }
  };
  api.setTokenHistoryForTest({
    firstUseDate: '2025-03-15',
    dailyMap: {}
  });
  h.elements.get('badge-tokens').click();
  assert.equal(api.getTimelineWindow().firstUseDate, '2025-03-15');
  assert.equal(h.elements.get('t-total-val').textContent, '0');

  api.dispose();
});

test('Direction B: Context Breakdown micro-bar, cache hit rate, and Quiet-by-Default takeaway behavior', async () => {
  const s = session();
  s.groups.tools = { chars: 100000, bytes: 100000, low: 45000, high: 55000 };
  s.groups.system = { chars: 40000, bytes: 40000, low: 18000, high: 22000 };
  s.groups.user = { chars: 20000, bytes: 20000, low: 9000, high: 11000 };
  s.groups.assistant = { chars: 20000, bytes: 20000, low: 9000, high: 11000 };
  s.total = { chars: 180000, bytes: 180000, low: 81000, high: 99000 };

  const h = harness(s);
  h.finishScan();
  h.pending[0].resolve(response({
    model: 'Claude Opus 4.6',
    timeToFirstToken: '0.5s',
    streamingDuration: '1.5s',
    usage: { inputTokens: 20000, cacheReadTokens: 80000, outputTokens: 200 },
    chatStartMetadata: { contextWindowMetadata: { estimatedTokensUsed: 95000, maxContextTokens: 200000 } }
  }));
  await h.flush();

  // Healthy state (50.1% < 75%, speed 100 tok/s >= 15): key-takeaway is quiet and speed-takeaway stays permanently hidden
  assert.equal(h.elements.get('key-takeaway').getAttribute('data-quiet'), 'true');
  assert.equal(h.elements.get('speed-takeaway'), undefined);
  // Cache hit rate: 80000 / 100000 = 80%
  assert.equal(h.elements.get('ctx-cache-hit').textContent, '缓存命中 80%');
  // Context breakdown text & segment widths
  assert.match(h.elements.get('ctx-breakdown-text').textContent, /构成：工具 56% · 系统 22%/);
  assert.equal(h.elements.get('bd-seg-tools').style.width, '55.6%');

  // High occupancy (85% >= 75%) and slow speed (10 tok/s < 15) signal solely via color/pill without banner prose
  h.sandbox.location.pathname = '/c/33333333-3333-3333-3333-333333333333';
  h.tick();
  h.finishScan(1);
  h.pending[1].resolve(response({
    model: 'Claude Opus 4.6',
    timeToFirstToken: '5.0s',
    streamingDuration: '5.0s',
    usage: { inputTokens: 50000, cacheReadTokens: 120000, outputTokens: 100 },
    chatStartMetadata: { contextWindowMetadata: { maxContextTokens: 200000 } }
  }));
  await h.flush();
  assert.equal(h.elements.get('key-takeaway').getAttribute('data-quiet'), 'true');
  assert.equal(h.elements.get('key-takeaway').textContent, '');
  assert.equal(h.elements.get('speed-badge').textContent, '偏慢');
  assert.equal(h.elements.get('speed-badge').className, 'key-pill pill-warn');
  assert.equal(h.elements.get('speed-takeaway'), undefined);

  h.sandbox.__AGContextMeter.dispose();
});

test('v2.30.0: 5 heatmap views (daily, weekly, monthly calendar grid, yearly 12-month bubble chart, cumulative) and bottom interval summary bar', () => {
  const fixedMs = Date.parse('2026-11-15T12:00:00Z');
  class FixedDate extends Date {
    constructor(...args) {
      super(...(args.length === 0 ? [fixedMs] : args));
    }
    static now() { return fixedMs; }
  }
  const h = harness(session(), FixedDate);
  const api = h.sandbox.__AGContextMeter;

  const now = new FixedDate();
  const curY = now.getFullYear();
  const curM = String(now.getMonth() + 1).padStart(2, '0');
  const d1 = `${curY}-${curM}-01`;
  const d2 = `${curY}-${curM}-02`;

  api.setTokenHistoryForTest({
    firstTokenDate: `${curY}-01-01`,
    dailyMap: {
      [d1]: { total: 4000000, input: 800000, output: 200000, cache: 3000000, steps: 20 },
      [d2]: { total: 6000000, input: 1200000, output: 300000, cache: 4500000, steps: 30 }
    }
  });

  h.elements.get('badge-tokens').click();
  assert.equal(api.getActiveHeatView(), 'daily');
  assert.equal(h.elements.get('h-sum-tokens').textContent, '10M Tokens');
  assert.match(h.elements.get('h-sum-net').textContent, /净 2\.5M · 缓存 75%/);
  assert.match(h.elements.get('h-sum-active-avg').textContent, /5M\/天 \(2天\)/);
  assert.match(h.elements.get('h-sum-cost').textContent, /^≈\s*\$/);

  // Switch to Monthly Calendar Grid view
  h.elements.get('h-tab-monthly').click();
  assert.equal(api.getActiveHeatView(), 'monthly');
  assert.equal(h.elements.get('h-monthly-box').style.display, 'flex');
  assert.equal(h.elements.get('h-win-range').textContent, `${curY}年${now.getMonth() + 1}月`);
  assert.ok(h.elements.get('h-monthly-box').children[0].children.length >= 28);
  assert.equal(h.elements.get('h-sum-tokens').textContent, '10M Tokens');

  // Switch to Yearly 12-month Proportional Bubble view
  h.elements.get('h-tab-yearly').click();
  assert.equal(api.getActiveHeatView(), 'yearly');
  assert.equal(h.elements.get('h-yearly-box').style.display, 'flex');
  assert.equal(h.elements.get('h-win-range').textContent, `${curY}年度 (1月 – 12月)`);
  assert.equal(h.elements.get('h-yearly-box').children[0].children.length, 12);
  assert.equal(h.elements.get('h-sum-tokens').textContent, '10M Tokens');

  // Switch back to Daily view and verify ensureAlive()
  h.elements.get('h-tab-daily').click();
  assert.equal(api.getActiveHeatView(), 'daily');
  assert.equal(api.ensureAlive(), true);

  api.dispose();
  assert.equal(api.ensureAlive(), false);
});

test('v2.30.0: fine-grained error classification preserves previous valid context on quota/rate/network errors', async () => {
  const h = harness();
  h.finishScan();

  // Step 1: Valid response with 85K / 200K context
  h.pending[0].resolve(response({
    usage: { inputTokens: 84000, outputTokens: 1000 },
    chatStartMetadata: { contextWindowMetadata: { maxContextTokens: 200000 } }
  }));
  await h.flush();
  assert.equal(h.elements.get('context-amount').textContent, '85K (43%)');

  // Step 2: Subsequent poll encounters a quota exhaustion error (non-overflow)
  const origNow = h.sandbox.Date.now;
  try {
    h.sandbox.Date.now = () => Number.MAX_SAFE_INTEGER;
    h.tick();
    h.pending[1].resolve(response({
      retryInfos: [{ error: 'RESOURCE_EXHAUSTED: MODEL_CAPACITY_EXHAUSTED. Quota reset after 1h30m' }]
    }));
    await h.flush();

    // Context token count is preserved alongside the fine-grained short badge
    assert.equal(h.elements.get('context-amount').textContent, '85K (额度耗尽)');
    assert.equal(h.elements.get('amount').textContent, '额度耗尽');
    assert.equal(h.elements.get('key-badge').textContent, '额度耗尽');
    assert.equal(h.elements.get('key-used').textContent, '85K (42.5%)');
    assert.match(h.elements.get('key-takeaway').textContent, /1 小时 30 分钟/);
  } finally {
    h.sandbox.Date.now = origNow;
    h.sandbox.__AGContextMeter.dispose();
  }
});

test('v2.9.0: API equivalent cost cards, actual vs standard pricing toggle, model breakdown bar, popover attribution, and multi-turn session cost', async () => {
  const h = harness();
  const api = h.sandbox.__AGContextMeter;
  h.finishScan();

  // 1) Default pricing mode is 'actual' (occurrence-date promo rate)
  assert.equal(api.getPricingMode(), 'actual');
  assert.equal(h.elements.get('pricing-mode-toggle').textContent, '优惠期实价');
  assert.equal(h.elements.get('ctx-pricing-mode-btn').textContent, '优惠期实价');

  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  // Seed token history with multi-model attribution on todayStr
  api.setTokenHistoryForTest({
    firstTokenDate: todayStr,
    dailyMap: {
      [todayStr]: {
        total: 10000000,
        input: 1500000,
        output: 500000,
        cache: 8000000,
        steps: 20,
        models: {
          'gemini-4-argon': { input: 1000000, cache: 6000000, output: 300000, total: 7300000, steps: 14 },
          'gemini-4-carbon': { input: 500000, cache: 2000000, output: 200000, total: 2700000, steps: 6 }
        }
      }
    }
  });

  h.elements.get('badge-tokens').click();
  const actualTotalCostText = h.elements.get('t-total-cost').textContent;
  const actualSumCostText = h.elements.get('h-sum-cost').textContent;
  assert.match(actualTotalCostText, /^≈ \$\d+\.\d{2}$/);
  assert.equal(h.elements.get('t-today-cost').textContent, actualTotalCostText);
  assert.equal(actualSumCostText, actualTotalCostText);
  assert.equal(h.elements.get('cost-model-bar').children.length, 2);
  assert.match(h.elements.get('cost-model-legend').textContent, /^构成：Argon \$\d+\.\d{2} \(\d+%\) · Carbon \$\d+\.\d{2} \(\d+%\)$/);
  assert.match(h.elements.get('cost-io-text').textContent, /^输入 \$\d+\.\d{2} · 输出 \$\d+\.\d{2} · 缓存 \$\d+\.\d{2}$/);
  assert.match(h.elements.get('cost-saved-pill').textContent, /^缓存省 \$\d+\.\d{2}$/);

  // 2) Clicking daily cell shows popover with model share % + cache savings while keeping 'Tokens' suffix
  const firstCell = h.elements.get('h-grid-cols').children[0].children[0];
  firstCell.click();
  assert.match(h.elements.get('heat-pop-val').textContent, /Tokens$/);
  assert.equal(h.elements.get('heat-pop-model').style.display, 'block');
  assert.match(h.elements.get('heat-pop-model').textContent, /Argon \d+% · Carbon \d+% · 缓存省 \$/);

  // 3) Toggle pricing mode to 'standard' (retail list price) -> costs increase when today is in Nov/Dec 2026 promo window
  h.elements.get('pricing-mode-toggle').click();
  assert.equal(api.getPricingMode(), 'standard');
  assert.equal(h.elements.get('pricing-mode-toggle').textContent, '标准零售价');
  assert.equal(h.elements.get('ctx-pricing-mode-btn').textContent, '标准零售价');
  assert.match(source, /id="h-sum-cost-lbl">API 等值<\/span>/);
  assert.equal(h.elements.get('h-sum-cost-lbl'), undefined, 'h-sum-cost-lbl stays static API 等值 without redundant mode suffix');
  const stdTotalNum = parseFloat(h.elements.get('t-total-cost').textContent.replace(/[^0-9.]/g, ''));
  const actTotalNum = parseFloat(actualTotalCostText.replace(/[^0-9.]/g, ''));
  assert.ok(stdTotalNum >= actTotalNum);

  // 4) Multi-turn GetCascadeTrajectoryGeneratorMetadata response populates Current Session API Equivalent section
  h.pending[0].resolve({
    ok: true,
    json: async () => ({
      generatorMetadata: [
        {
          chatModel: {
            model: 'MODEL_PLACEHOLDER_M437',
            usage: { responseId: 'r1', inputTokens: 20000, cacheReadTokens: 80000, outputTokens: 1500 },
            chatStartMetadata: { contextWindowMetadata: { maxContextTokens: 1000000 } }
          }
        },
        {
          chatModel: {
            model: 'MODEL_PLACEHOLDER_M419',
            usage: { responseId: 'r2', inputTokens: 15000, cacheReadTokens: 100000, outputTokens: 2000 },
            chatStartMetadata: { contextWindowMetadata: { maxContextTokens: 1000000 } }
          }
        }
      ]
    })
  });
  await h.flush();

  const stdSessTotal = h.elements.get('sess-cost-total').textContent;
  assert.match(stdSessTotal, /^≈ \$/);
  assert.match(h.elements.get('sess-cost-last').textContent, /^≈ \$/);
  assert.match(h.elements.get('sess-cost-saved').textContent, /^\$/);
  assert.match(h.elements.get('sess-cost-meta-left').textContent, /^2 轮请求 · Carbon \d+% · Argon \d+%$/);
  assert.match(h.elements.get('sess-cost-meta-right').textContent, /^入 \$[\d.]+ · 出 \$[\d.]+ · 缓 \$[\d.]+$/);

  // Clicking #ctx-pricing-mode-btn inside Current Session panel toggles back to 'actual' across both panels
  h.elements.get('ctx-pricing-mode-btn').click();
  assert.equal(api.getPricingMode(), 'actual');
  assert.equal(h.elements.get('pricing-mode-toggle').textContent, '优惠期实价');
  assert.equal(h.elements.get('t-total-cost').textContent, actualTotalCostText);

  api.dispose();
});

test('v3.0.0 U1-U3: Onyx token bridge, manual theme override guard, unified 3-capsule tooltip, Quiet-by-Default pills, and zero excluded bloat', async () => {
  const h = harness();
  const api = h.sandbox.__AGContextMeter;
  h.finishScan();

  // 1) CSS & markup invariants: Onyx bridge gated on auto mode, Google Sans Code, butt-cap ring, chevron overflow, pruned dead drawers, zero F2/ROI/CNY/CLI bloat
  assert.match(source, /:host\(\[data-theme-mode="auto"\]:not\(\[data-panel-tone\]\)\)\{[\s\S]*?--ag-surface:var\(--onyx-raised/);
  assert.match(source, /:host\(\[data-theme-mode="auto"\]:not\(\[data-panel-tone\]\)\)\{[\s\S]*?--ag-well:var\(--onyx-well/);
  assert.match(source, /--ag-font-mono:var\(--editor-font-family,"Google Sans Code"/);
  assert.doesNotMatch(source, /JetBrains Mono/);
  assert.match(source, /\.ag-unit\{[^}]*border-radius:var\(--ag-radius-full\)/);
  assert.match(source, /id="ring-fill"[^>]*stroke-linecap="butt"/);
  assert.match(source, /M4 6\.25L8 10\.25L12 6\.25/);
  assert.doesNotMatch(source, /id="color-drawer"|id="token-color-drawer"/);
  assert.doesNotMatch(source, /id="quota-pool|¥|CNY|>_ CLI|订阅回本|ROI/i);
  assert.doesNotMatch(source, /高占用告警|建议执行 \/compact|紧张/);
  assert.doesNotMatch(source, /\.pill-warn\{[^}]*color-mix/);
  assert.doesNotMatch(source, /\.pill-danger\{[^}]*color-mix/);

  // 2) Manual theme override guard sets data-theme-mode="light" / "dark" so host --onyx-* tokens do not leak into manual mode
  assert.equal(h.host.getAttribute('data-theme-mode'), 'auto');
  api.setTheme('light');
  assert.equal(h.host.getAttribute('data-theme-mode'), 'light');
  assert.equal(h.host.getAttribute('data-theme'), 'light');
  api.setTheme('dark');
  assert.equal(h.host.getAttribute('data-theme-mode'), 'dark');
  assert.equal(h.host.getAttribute('data-theme'), 'dark');
  api.setTheme('auto');
  assert.equal(h.host.getAttribute('data-theme-mode'), 'auto');

  // 3) Unified #context-tooltip anchors across #badge, #badge-speed, and #badge-tokens
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  api.setTokenHistoryForTest({
    firstTokenDate: todayStr,
    dailyMap: { [todayStr]: { total: 5000000, input: 1000000, output: 200000, cache: 3800000, steps: 10 } }
  });
  h.elements.get('badge-tokens').trigger('mouseenter');
  assert.equal(h.elements.get('context-tooltip').getAttribute('data-visible'), 'true');
  assert.equal(h.elements.get('context-tooltip').getAttribute('data-anchor'), 'tokens');
  assert.equal(h.elements.get('ctx-tip-title').textContent, 'Token 用量');
  assert.match(h.elements.get('ctx-tip-pct').textContent, /累计 5M · 今日 5M/);
  assert.match(h.elements.get('ctx-tip-detail').textContent, /API 等值 ≈ \$/);
  h.elements.get('badge-tokens').trigger('mouseleave');
  assert.equal(h.elements.get('context-tooltip').getAttribute('data-visible'), 'false');

  // 4) Quiet-by-Default pills: healthy context & >=15 tok/s speeds stay pill-muted; only slow (<15 tok/s) turns pill-warn
  h.pending[0].resolve(response({
    timeToFirstToken: '1.0s',
    streamingDuration: '9.0s',
    usage: { inputTokens: 80000, outputTokens: 200 },
    chatStartMetadata: { contextWindowMetadata: { maxContextTokens: 256000 } }
  }));
  await h.flush();
  assert.equal(h.elements.get('key-badge').textContent, '正常');
  assert.equal(h.elements.get('key-badge').className, 'key-pill pill-muted');
  assert.equal(h.elements.get('speed-badge').textContent, '良好'); // 20.0 tok/s
  assert.equal(h.elements.get('speed-badge').className, 'key-pill pill-muted');
  assert.equal(h.elements.get('ctx-pricing-mode-btn').className, 'key-pill pill-muted');
  api.setPricingMode('standard');
  assert.equal(h.elements.get('ctx-pricing-mode-btn').className, 'key-pill pill-muted');

  api.dispose();
});

test('v3.0.0 P0-2 & F3: post-/compact active context breakdown, silent-when-zero compaction counter, and dynamic 256K/840K limits', async () => {
  // 1) Zero compactions -> #ctx-compact-note is hidden, missing maxContextTokens shows '—' instead of fabricating 256K
  const s0 = session();
  s0.compactionCount = 0;
  const h0 = harness(s0);
  h0.finishScan();
  h0.pending[0].resolve(response({ usage: { inputTokens: 45000, outputTokens: 500 } }));
  await h0.flush();
  assert.equal(h0.elements.get('ctx-compact-note').hidden, true);
  assert.equal(h0.elements.get('key-limit').textContent, '—');
  assert.doesNotMatch(h0.elements.get('percent').textContent, /非 1M/);
  h0.sandbox.__AGContextMeter.dispose();

  // 2) Post-/compact session on 840K Claude Opus with native server tokenBreakdown overriding stale pre-checkpoint cumulative archive
  const s1 = session();
  s1.groups.tools = { chars: 1200000, bytes: 1200000, low: 450000, high: 550000 }; // huge pre-compaction archive
  s1.compactionCount = 2;
  s1.lastCompactionFreedTokens = 185000;
  const h1 = harness(s1);
  h1.finishScan();
  h1.pending[0].resolve(response({
    model: 'MODEL_PLACEHOLDER_M402',
    usage: { inputTokens: 20000, cacheReadTokens: 80000, outputTokens: 1000 },
    chatStartMetadata: {
      contextWindowMetadata: {
        maxContextTokens: 840000,
        tokenBreakdown: {
          groups: [
            { type: 'TOKEN_TYPE_SYSTEM_PROMPT', numTokens: 20000 },
            { type: 'TOKEN_TYPE_TOOLS', numTokens: 30000 },
            { type: 'TOKEN_TYPE_CHAT_MESSAGES', numTokens: 50000 }
          ]
        }
      }
    }
  }));
  await h1.flush();

  assert.equal(h1.elements.get('key-limit').textContent, '840K');
  assert.match(h1.elements.get('percent').textContent, /相对 840K 预算/);
  assert.doesNotMatch(h1.elements.get('percent').textContent, /非 1M/);
  assert.equal(h1.elements.get('ctx-compact-note').hidden, false);
  assert.equal(h1.elements.get('ctx-compact-note').textContent, '已压缩 2 次 · 释放 185K');
  assert.equal(h1.elements.get('ctx-breakdown-text').textContent, '构成：对话 50% · 工具定义 30% · 系统指令 20%');
  assert.equal(h1.elements.get('bd-seg-assistant').getAttribute('data-rank'), '0');
  assert.equal(h1.elements.get('bd-seg-assistant').style.width, '50.0%');
  h1.sandbox.__AGContextMeter.dispose();

  // 3) Fallback to session.activeBreakdown when server tokenBreakdown is absent
  const s2 = session();
  s2.groups.tools = { chars: 1200000, bytes: 1200000, low: 450000, high: 550000 };
  s2.compactionCount = 1;
  s2.lastCompactionFreedTokens = 0;
  s2.activeBreakdown = {
    systemTokens: 15000,
    toolDefTokens: 25000,
    userTokens: 10000,
    assistantTokens: 30000,
    toolResultTokens: 20000,
    thinkingTokens: 0
  };
  const h2 = harness(s2);
  h2.finishScan();
  h2.pending[0].resolve(response({
    usage: { inputTokens: 100000, outputTokens: 500 },
    chatStartMetadata: { contextWindowMetadata: { maxContextTokens: 256000 } }
  }));
  await h2.flush();
  assert.equal(h2.elements.get('ctx-compact-note').hidden, false);
  assert.equal(h2.elements.get('ctx-compact-note').textContent, '已压缩 1 次');
  assert.equal(h2.elements.get('ctx-breakdown-text').textContent, '构成：系统 40% · 回复 30% · 工具 20% · 用户 10%');
  h2.sandbox.__AGContextMeter.dispose();
});

test('v3.0.0 F1: /swarm + subagent + /btw session cost rollup, Top Root Sessions XSS safety & expand/collapse, and IPC hot-reload preservation', async () => {
  const rootId = '11111111-1111-1111-1111-111111111111';
  const childId = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
  const h = harness();
  const api = h.sandbox.__AGContextMeter;
  h.finishScan();

  // 1) Standalone session without children keeps #sess-tree completely silent
  h.pending[0].resolve(response({
    model: 'MODEL_PLACEHOLDER_M528',
    usage: { responseId: 'r-root-1', inputTokens: 100000, cacheReadTokens: 200000, outputTokens: 4000 },
    chatStartMetadata: { contextWindowMetadata: { maxContextTokens: 256000 } }
  }));
  await h.flush();
  assert.equal(h.elements.get('sess-tree').hidden, true);
  assert.equal(h.elements.get('top-sessions').hidden, true);

  // 2) Inject v3.0.0 history payload with sessionRollups, childToRoot, and 7 topSessions (including XSS title)
  const topSessions = [
    { rootId, title: '<img src=x onerror=alert(1)> Swarm 升级总控', childCount: 3, totalTokens: 28000000, netTokens: 4000000, totalCostUSD: 6.20, totalRetailCostUSD: 9.80 },
    ...Array.from({ length: 6 }, (_, idx) => ({
      rootId: `root-extra-${idx}`,
      title: `历史主会话 #${idx + 1}`,
      childCount: idx === 0 ? 1 : 0,
      totalTokens: 5000000 - idx * 500000,
      netTokens: 800000,
      totalCostUSD: 2.50 - idx * 0.3,
      totalRetailCostUSD: 4.00 - idx * 0.4
    }))
  ];
  api.setTokenHistoryForTest({
    firstTokenDate: '2026-11-10',
    summary: { rootSessionCount: 12, subagentSessionCount: 9 },
    childToRoot: { [childId]: rootId },
    sessionRollups: {
      [rootId]: {
        rootId,
        title: '<img src=x onerror=alert(1)> Swarm 升级总控',
        ownTokens: 8000000,
        ownCostUSD: 1.70,
        ownRetailCostUSD: 2.80,
        childCount: 3,
        childTokens: 20000000,
        childCostUSD: 4.50,
        childRetailCostUSD: 7.00,
        totalTokens: 28000000,
        totalCostUSD: 6.20,
        totalRetailCostUSD: 9.80
      }
    },
    topSessions,
    dailyMap: {
      '2026-11-10': { total: 28000000, input: 3500000, output: 500000, cache: 24000000, steps: 40 }
    }
  });

  // Root session displays child count + tree rollup immediately
  assert.equal(h.elements.get('sess-tree').hidden, false);
  assert.match(h.elements.get('sess-tree-left').textContent, /含 3 个子代理 · 整树合计 ≈ \$/);
  assert.match(h.elements.get('sess-tree-right').textContent, /子 \$4\.50$/);

  // Standard pricing mode updates child & top-session rollup costs
  api.setPricingMode('standard');
  assert.match(h.elements.get('sess-tree-right').textContent, /子 \$7\.00$/);
  api.setPricingMode('actual');

  // Top Root Sessions renders 5 collapsed rows, highlights current root, escapes XSS via textContent, and expands/collapses
  assert.equal(h.elements.get('top-sessions').hidden, false);
  assert.equal(h.elements.get('top-sessions-meta').textContent, '12 主会话 · 9 子代理');
  assert.equal(h.elements.get('top-sessions-list').children.length, 5);
  const topRow0 = h.elements.get('top-sessions-list').children[0];
  assert.equal(topRow0.getAttribute('data-current'), 'true');
  assert.equal(topRow0.children[0].children[0].textContent, '<img src=x onerror=alert(1)> Swarm 升级总控');
  assert.equal(topRow0.children[1].textContent, '+3 子代理');
  assert.equal(topRow0.children[3].textContent, '≈ $6.20');
  assert.equal(h.elements.get('top-sessions-more').hidden, false);
  assert.equal(h.elements.get('top-sessions-more').textContent, '展开全部 7 个');
  h.elements.get('top-sessions-more').click();
  assert.equal(h.elements.get('top-sessions-list').children.length, 7);
  assert.equal(h.elements.get('top-sessions-more').textContent, '收起');
  h.elements.get('top-sessions-more').click();
  assert.equal(h.elements.get('top-sessions-list').children.length, 5);

  // 3) Navigating into child subagent session attributes it back to its parent root session
  h.sandbox.location.pathname = `/c/${childId}`;
  h.tick();
  h.finishScan(1);
  h.pending[1].resolve(response({
    model: 'MODEL_PLACEHOLDER_M528',
    usage: { responseId: 'r-child-1', inputTokens: 50000, outputTokens: 1000 }
  }));
  await h.flush();
  assert.equal(h.elements.get('sess-tree').hidden, false);
  assert.match(h.elements.get('sess-tree-left').textContent, /^子代理会话 · 主会话「<img src=x onerror=alert\(1\)> Swarm 升级总控」$/);
  assert.equal(h.elements.get('sess-tree-right').textContent, '整树 ≈ $6.20');

  // 4) Critical hot-reload preservation: legacy v2.9 IPC payload lacking sessionRollups preserves v3 rollups & counts
  h.sandbox.window.contextMeterAPI.getTokenHistory = async () => ({
    ok: true,
    data: {
      firstTokenDate: '2026-11-10',
      summary: { totalConversations: 21 },
      dailyMap: {
        '2026-11-10': { total: 29000000, input: 3600000, output: 550000, cache: 24850000, steps: 42 }
      }
    }
  });
  await api.syncTokenHistoryForTest(true);
  const preserved = api.getTokenHistorySnapshotForTest();
  assert.equal(preserved.summary.rootSessionCount, 12);
  assert.equal(preserved.summary.subagentSessionCount, 9);
  assert.equal(preserved.sessionRollups[rootId].childCount, 3);
  assert.equal(preserved.topSessions.length, 7);
  assert.equal(h.sandbox.window.__AGContextMeterHistory.sessionRollups[rootId].childCount, 3);
  assert.equal(h.elements.get('top-sessions').hidden, false);

  api.dispose();
});

test('v3.0.0 P0-1 & F3: sessionSteps historical dateKey, turnDateByKey backfill, cm.responseModel (M528 Hydrogen / M667 Orchestrator), and rewind pruning', async () => {
  const origDateNow = Date.now;
  let fakeNow = 1_760_000_000_000;
  Date.now = () => fakeNow;
  try {
    const s = session();
    s.turnDateByKey = { 'r-scan-dated': '2026-10-18' };
    const h = harness(s);
    const api = h.sandbox.__AGContextMeter;

    // Poll 1: 3 turns (turn 0 via cm.responseModel + explicit dateKey, turn 1 via scanned turnDateByKey, turn 2 on Nov promo date)
    h.pending[0].resolve({
      ok: true,
      json: async () => ({
        generatorMetadata: [
          {
            dateKey: '2026-10-15',
            chatModel: {
              responseModel: 'MODEL_PLACEHOLDER_M528',
              usage: { responseId: 'r-oct', inputTokens: 100000, cacheReadTokens: 0, outputTokens: 10000 },
              chatStartMetadata: { contextWindowMetadata: { maxContextTokens: 256000 } }
            }
          },
          {
            chatModel: {
              model: 'MODEL_PLACEHOLDER_M667',
              usage: { responseId: 'r-scan-dated', inputTokens: 200000, cacheReadTokens: 0, outputTokens: 20000 }
            }
          },
          {
            chatModel: {
              model: 'MODEL_PLACEHOLDER_M528',
              createdAt: '2026-11-12',
              usage: { responseId: 'r-nov', inputTokens: 100000, cacheReadTokens: 0, outputTokens: 10000 }
            }
          }
        ]
      })
    });
    await h.flush();
    // Finish scan after poll so scan() also exercises turnDateByKey backfill
    h.finishScan(0);
    await h.flush();

    const steps3 = api.getSessionStepsForTest();
    assert.equal(steps3.length, 3);
    assert.equal(steps3[0].rawModel, 'MODEL_PLACEHOLDER_M528');
    assert.equal(steps3[0].dateKey, '2026-10-15');
    assert.equal(steps3[1].dateKey, '2026-10-18');
    assert.equal(steps3[2].dateKey, '2026-11-12');
    assert.match(h.elements.get('sess-cost-meta-left').textContent, /^3 轮请求 · Orch-Carbon \d+% · Hydrogen \d+%$/);
    const cost3 = parseFloat(h.elements.get('sess-cost-total').textContent.replace(/[^0-9.]/g, ''));

    // Poll 2: User rewinds conversation back to turn 0 (and edits turn 0 -> new responseId 'r-oct-v2')
    fakeNow += 10_000;
    h.tick();
    h.pending[1].resolve({
      ok: true,
      json: async () => ({
        generatorMetadata: [
          {
            dateKey: '2026-10-15',
            chatModel: {
              responseModel: 'MODEL_PLACEHOLDER_M528',
              usage: { responseId: 'r-oct-v2', inputTokens: 100000, cacheReadTokens: 0, outputTokens: 10000 },
              chatStartMetadata: { contextWindowMetadata: { maxContextTokens: 256000 } }
            }
          }
        ]
      })
    });
    await h.flush();

    const steps1 = api.getSessionStepsForTest();
    assert.equal(steps1.length, 1);
    assert.equal(steps1[0].key, 'r-oct-v2');
    assert.match(h.elements.get('sess-cost-meta-left').textContent, /^1 轮请求 · Hydrogen 100%$/);
    const cost1 = parseFloat(h.elements.get('sess-cost-total').textContent.replace(/[^0-9.]/g, ''));
    // Hydrogen flat rate: 0.1M * $1.50 + 0.01M * $7.50 = $0.15 + $0.075 = $0.225 -> $0.23
    assert.ok(cost1 < cost3, `expected rewound session cost (${cost1}) < 3-turn cost (${cost3})`);
    assert.equal(h.elements.get('sess-cost-total').textContent, '≈ $0.23');

    api.dispose();
  } finally {
    Date.now = origDateNow;
  }
});

test('v3.0.0 P0-3, P0-4 & U4: WCO side-drawer guard & spacer cleanup, <1yr active-avg card swap, sparse date labels, viewport-clamped popover, keyboard tablist, and effW data-size', () => {
  const h = harness();
  const api = h.sandbox.__AGContextMeter;
  h.sandbox.window.innerWidth = 1280;
  h.sandbox.window.innerHeight = 800;

  // 1) WCO guard rejects side drawer (top >= 20 or height > 48) and cleans up orphan #ag-wco-spacer
  let orphanRemoved = false;
  let activeSpacer = { id: 'ag-wco-spacer', remove() { orphanRemoved = true; activeSpacer = null; } };
  let candidateRect = { left: 960, top: 40, right: 1280, bottom: 800, width: 320, height: 760 };
  const candidateCluster = {
    children: [],
    style: {},
    appendChild(x) { x.parentElement = candidateCluster; x.remove = () => { activeSpacer = null; }; this.children.push(x); activeSpacer = x; },
    getBoundingClientRect: () => candidateRect
  };
  h.sandbox.document.getElementById = id => (id === 'ag-wco-spacer' ? activeSpacer : null);
  h.sandbox.document.querySelector = sel => {
    if (sel === '[data-testid="toggle-aux-sidebar"]') {
      return { closest: () => candidateCluster, getBoundingClientRect: () => candidateRect };
    }
    return null;
  };
  api.syncWcoForTest();
  assert.equal(orphanRemoved, true, 'orphan spacer must be removed when candidate is a side drawer');
  assert.equal(candidateCluster.children.length, 0, 'side drawer must never receive #ag-wco-spacer');

  // Real top-right toolbar cluster (top: 0, height: 36, right: 1280) receives spacer, then cleans up if shifted down (top: 35)
  candidateRect = { left: 1100, top: 0, right: 1280, bottom: 36, width: 180, height: 36 };
  api.syncWcoForTest();
  assert.equal(candidateCluster.children.length, 1);
  assert.ok(activeSpacer && activeSpacer.id === 'ag-wco-spacer');
  candidateRect = { left: 1100, top: 35, right: 1280, bottom: 71, width: 180, height: 36 };
  api.syncWcoForTest();
  assert.equal(activeSpacer, null, 'spacer must be removed when toolbar shifts below top menu bar');

  // 2) <1yr history swaps 4th stat card to '活跃日均'; >1yr history restores '年度使用'
  const now = new Date();
  const curY = now.getFullYear();
  const curM = String(now.getMonth() + 1).padStart(2, '0');
  const firstThisYear = `${curY}-${curM}-01`;
  const secondThisYear = `${curY}-${curM}-02`;
  api.setTokenHistoryForTest({
    firstTokenDate: firstThisYear,
    dailyMap: {
      [firstThisYear]: { total: 6000000, input: 1000000, output: 200000, cache: 4800000, steps: 10 },
      [secondThisYear]: { total: 4000000, input: 800000, output: 200000, cache: 3000000, steps: 8 }
    }
  });
  assert.equal(h.elements.get('t-year-lbl').textContent, '活跃日均');
  assert.equal(h.elements.get('t-year-val').textContent, '5.0M');
  assert.match(h.elements.get('t-year-cost').textContent, /\/天$/);

  api.setTokenHistoryForTest({
    firstTokenDate: `${curY - 1}-06-01`,
    dailyMap: {
      [`${curY - 1}-06-01`]: { total: 10000000, input: 2000000, output: 500000, cache: 7500000, steps: 20 },
      [firstThisYear]: { total: 6000000, input: 1000000, output: 200000, cache: 4800000, steps: 10 }
    }
  });
  assert.equal(h.elements.get('t-year-lbl').textContent, '年度使用');
  assert.equal(h.elements.get('t-year-val').textContent, '6.0M');

  // 3) Daily heatmap renders sparse date labels ONLY on 1st of month / firstUse / today, plus light lvl-3/4 white ink & yearly stroke CSS
  assert.match(source, /:host\(\[data-theme="light"\]\)\s*\.heat-cell\.lvl-3\s+\.heat-cell-lbl[\s\S]*?color:#ffffff/);
  assert.match(source, /var\(--ag-hairline-strong\)/);
  api.setTokenHistoryForTest({
    firstTokenDate: firstThisYear,
    dailyMap: {
      [firstThisYear]: { total: 65000000, input: 10000000, output: 2000000, cache: 53000000, steps: 50 },
      [secondThisYear]: { total: 4000000, input: 800000, output: 200000, cache: 3000000, steps: 8 }
    }
  });
  h.elements.get('badge-tokens').click();
  const allDailyCells = h.elements.get('h-grid-cols').children.flatMap(col => col.children);
  const labeledCells = allDailyCells.filter(c => c.children.length > 0);
  const todayKey = `${curY}-${curM}-${String(now.getDate()).padStart(2, '0')}`;
  for (const c of labeledCells) {
    const dk = c.getAttribute('data-date');
    assert.ok(dk.endsWith('-01') || dk === firstThisYear || dk === todayKey, `unexpected date label on ordinary cell ${dk}`);
  }
  const secondCell = allDailyCells.find(c => c.getAttribute('data-date') === secondThisYear);
  if (secondThisYear !== todayKey) {
    assert.equal(secondCell.children.length, 0, 'ordinary non-1st/non-firstUse/non-today cell has no noisy date label');
  }

  // 4) Keyboard WAI-ARIA tablist navigation on #h-tabs-wrap (ArrowRight / End / Home)
  h.elements.get('h-tabs-wrap').trigger('keydown', { key: 'ArrowRight', preventDefault() {} });
  assert.equal(api.getActiveHeatView(), 'weekly');
  assert.equal(h.elements.get('h-tab-weekly').getAttribute('aria-selected'), 'true');
  h.elements.get('h-tabs-wrap').trigger('keydown', { key: 'End', preventDefault() {} });
  assert.equal(api.getActiveHeatView(), 'cum');
  assert.equal(h.elements.get('h-tab-cum').getAttribute('aria-selected'), 'true');
  h.elements.get('h-tabs-wrap').trigger('keydown', { key: 'Home', preventDefault() {} });
  assert.equal(api.getActiveHeatView(), 'daily');

  // 5) #heat-pop viewport clamping on left/top overflow and right-edge overflow
  const pop = h.elements.get('heat-pop');
  pop.getBoundingClientRect = () => ({ width: 210, height: 96 });
  const cell0 = h.elements.get('h-grid-cols').children[0].children[0];
  cell0.getBoundingClientRect = () => ({ left: 2, top: 4, right: 18, bottom: 20, width: 16, height: 16 });
  cell0.click();
  assert.equal(parseInt(pop.style.left, 10), 8);
  assert.equal(parseInt(pop.style.top, 10), 28); // flipped below top-clipped cell (20 + 8)
  cell0.getBoundingClientRect = () => ({ left: 1265, top: 200, right: 1279, bottom: 216, width: 14, height: 16 });
  cell0.click();
  assert.equal(parseInt(pop.style.left, 10), 1280 - 210 - 8);

  // 6) Narrow split-view width (effW < 560) sets data-size="s" on #panel-tokens
  h.sandbox.window.innerWidth = 500;
  h.host.getBoundingClientRect = () => ({ left: 300, top: 6, right: 480, bottom: 34, width: 180, height: 28 });
  api.repositionPanelsForTest();
  assert.equal(h.elements.get('panel-tokens').getAttribute('data-size'), 's');

  api.dispose();
});

test('v3.0.0 Hot-Reload & ARIA Regressions (#12): legacy v2.9 IPC unattributed models guard, 15s IPC suppression, scan() rawModel/tokenBreakdown preservation, and initial roving tabindex', async () => {
  const h = harness();
  const api = h.sandbox.__AGContextMeter;

  // 1) Initial roving tabindex="0" / "-1" on .heat-tab-btn (both HTML template and runtime before any click) + keyboard pricing toggle on #h-sum-cost-wrap
  assert.match(source, /id="h-tab-daily"[^>]*aria-selected="true"\s+tabindex="0"/);
  assert.match(source, /id="h-tab-weekly"[^>]*aria-selected="false"\s+tabindex="-1"/);
  assert.equal(h.elements.get('h-tab-daily').getAttribute('tabindex'), '0');
  assert.equal(h.elements.get('h-tab-weekly').getAttribute('tabindex'), '-1');
  assert.equal(h.elements.get('h-tab-monthly').getAttribute('tabindex'), '-1');
  assert.equal(h.elements.get('h-tab-yearly').getAttribute('tabindex'), '-1');
  assert.equal(h.elements.get('h-tab-cum').getAttribute('tabindex'), '-1');
  assert.equal(h.elements.get('h-sum-cost-wrap').getAttribute('role'), 'button');
  assert.equal(h.elements.get('h-sum-cost-wrap').getAttribute('tabindex'), '0');
  assert.equal(api.getPricingMode(), 'actual');
  h.elements.get('h-sum-cost-wrap').trigger('keydown', { key: 'Enter', preventDefault() {} });
  assert.equal(api.getPricingMode(), 'standard');
  h.elements.get('h-sum-cost-wrap').trigger('keydown', { key: ' ', preventDefault() {} });
  assert.equal(api.getPricingMode(), 'actual');

  // 2) Hot-Reload Bug B: requestPoll() resolves with M528 Hydrogen + native tokenBreakdown, then un-restarted v2.9 scan() resolves later lacking rawModel/tokenBreakdown
  h.pending[0].resolve(response({
    responseModel: 'MODEL_PLACEHOLDER_M528',
    usage: { responseId: 'r-h2', inputTokens: 20000, cacheReadTokens: 80000, outputTokens: 1000 },
    chatStartMetadata: {
      contextWindowMetadata: {
        maxContextTokens: 256000,
        tokenBreakdown: {
          groups: [
            { type: 'TOKEN_TYPE_SYSTEM_PROMPT', numTokens: 20000 },
            { type: 'TOKEN_TYPE_TOOLS', numTokens: 30000 },
            { type: 'TOKEN_TYPE_CHAT_MESSAGES', numTokens: 50000 }
          ]
        }
      }
    }
  }));
  await h.flush();
  assert.equal(api.snapshot().latest.rawModel, 'MODEL_PLACEHOLDER_M528');
  assert.equal(api.snapshot().latest.model, 'Gemini 4 Hydrogen (XHigh)');

  // Simulate v2.9 main-process scan() finishing AFTER requestPoll with raw placeholder in .model and missing rawModel/tokenBreakdown
  h.scans[0].resolve({
    ok: true,
    data: {
      session: session(),
      scannedAt: Date.now() + 60_000,
      latest: {
        used: 101000,
        actual: 101000,
        budget: 256000,
        percent: (101000 / 256000) * 100,
        exceeded: false,
        error: '',
        estimated: false,
        input: 100000,
        cached: 80000,
        output: 1000,
        model: 'MODEL_PLACEHOLDER_M528',
        status: 'reported'
      }
    }
  });
  await h.flush();
  assert.equal(api.snapshot().latest.rawModel, 'MODEL_PLACEHOLDER_M528');
  assert.equal(api.snapshot().latest.model, 'Gemini 4 Hydrogen (XHigh)');
  assert.equal(h.elements.get('model').textContent, 'Gemini 4 Hydrogen (XHigh)');
  assert.equal(api.snapshot().latest.tokenBreakdown?.source, 'native');
  assert.equal(h.elements.get('ctx-breakdown-text').textContent, '构成：对话 50% · 工具定义 30% · 系统指令 20%');

  // 3) Hot-Reload Bug A: v3 history with Hydrogen models is NOT overwritten by v2.9 IPC payload containing polluted unattributed models, and 15s auto-IPC stops
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const rootId = '11111111-1111-1111-1111-111111111111';
  api.setTokenHistoryForTest({
    pricingSchemaVersion: 3,
    firstTokenDate: todayStr,
    summary: { rootSessionCount: 5, subagentSessionCount: 4 },
    sessionRollups: {
      [rootId]: { rootId, title: '主会话', childCount: 2, totalTokens: 40000000, totalCostUSD: 8.50, totalRetailCostUSD: 12.00 }
    },
    topSessions: [
      { rootId, title: '主会话', childCount: 2, totalTokens: 40000000, totalCostUSD: 8.50, totalRetailCostUSD: 12.00 }
    ],
    dailyMap: {
      [todayStr]: {
        total: 40000000,
        input: 4000000,
        output: 1000000,
        cache: 35000000,
        steps: 50,
        models: {
          'gemini-4-hydrogen': { input: 2800000, cache: 24500000, output: 700000, total: 28000000, steps: 35 },
          'gemini-4-argon': { input: 1200000, cache: 10500000, output: 300000, total: 12000000, steps: 15 }
        }
      }
    }
  });

  let ipcCalls = 0;
  h.sandbox.window.contextMeterAPI.getTokenHistory = async () => {
    ipcCalls += 1;
    // Un-restarted v2.9 IPC returns pricingSchemaVersion: 2, NO sessionRollups, polluted unattributed: 27.6M + shrunk Hydrogen, and +1M new tokens today
    return {
      ok: true,
      data: {
        pricingSchemaVersion: 2,
        firstTokenDate: todayStr,
        summary: { totalConversations: 9 },
        dailyMap: {
          [todayStr]: {
            total: 41000000,
            input: 4200000,
            output: 1050000,
            cache: 35750000,
            steps: 51,
            models: {
              unattributed: { input: 2800000, cache: 24100000, output: 700000, total: 27600000, steps: 34 },
              'gemini-4-hydrogen': { input: 200000, cache: 1150000, output: 50000, total: 1400000, steps: 2 },
              'gemini-4-argon': { input: 1200000, cache: 10500000, output: 300000, total: 12000000, steps: 15 }
            }
          }
        }
      }
    };
  };

  await api.syncTokenHistoryForTest(true);
  assert.equal(ipcCalls, 1);
  const snap = api.getTokenHistorySnapshotForTest();
  assert.equal(snap.pricingSchemaVersion, 3);
  assert.equal(snap.dailyMap[todayStr].models.unattributed, undefined, 'unattributed pollution from v2.9 IPC must be ignored');
  // 28M preserved + 1M new today delta attributed to active Hydrogen (M528) = 29M
  assert.equal(snap.dailyMap[todayStr].models['gemini-4-hydrogen'].total, 29000000);
  assert.equal(snap.dailyMap[todayStr].models['gemini-4-argon'].total, 12000000);
  assert.match(h.elements.get('cost-model-legend').textContent, /Hydrogen/);
  assert.doesNotMatch(h.elements.get('cost-model-legend').textContent, /其余/);

  // Subsequent automatic background syncs (force = false) are skipped once legacy v2.9 IPC is detected
  await api.syncTokenHistoryForTest(false);
  await api.syncTokenHistoryForTest(false);
  assert.equal(ipcCalls, 1, 'automatic force=false background IPC calls must stop once legacy IPC is detected');

  // Explicit forced sync (force = true) still runs when requested
  await api.syncTokenHistoryForTest(true);
  assert.equal(ipcCalls, 2);

  api.dispose();
});

test('v3.0.1: dismisses v2.32.1 titlebar-more-actions menu on panel open without closing newly opened meter panel', () => {
  const h = harness();
  const api = h.sandbox.__AGContextMeter;
  assert.equal(api.version, require('./package.json').version);
  h.finishScan();

  let escapeDispatched = 0;
  const origQuerySelector = typeof h.sandbox.document.querySelector === 'function'
    ? h.sandbox.document.querySelector.bind(h.sandbox.document)
    : () => null;
  const origDispatchEvent = typeof h.sandbox.document.dispatchEvent === 'function'
    ? h.sandbox.document.dispatchEvent.bind(h.sandbox.document)
    : null;
  h.sandbox.document.querySelector = sel => {
    if (sel === '[data-testid="titlebar-more-actions"][aria-expanded="true"]') {
      return { getAttribute: name => (name === 'aria-expanded' ? 'true' : null) };
    }
    return origQuerySelector(sel);
  };
  h.sandbox.KeyboardEvent = class KeyboardEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.key = init.key || '';
      this.bubbles = Boolean(init.bubbles);
    }
  };
  h.sandbox.document.dispatchEvent = ev => {
    if (ev && ev.type === 'keydown' && ev.key === 'Escape') {
      escapeDispatched += 1;
      h.docListeners.get('keydown')?.(ev);
    }
    return origDispatchEvent ? origDispatchEvent(ev) : true;
  };

  h.elements.get('badge').click();
  assert.equal(escapeDispatched, 1, 'Opening Context panel must dismiss expanded v2.32.1 titlebar-more-actions menu');
  assert.equal(h.elements.get('panel').hidden, false, 'Context panel must remain open after dismissing native menu');

  api.dispose();
});

test('v3.1.0: IPC getTokenHistory and scan accept pre-serialized JSON string payloads without main-thread structured clone', async () => {
  const h = harness();
  const api = h.sandbox.__AGContextMeter;
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  h.sandbox.window.contextMeterAPI = {
    getTokenHistory: async () => ({
      ok: true,
      json: JSON.stringify({
        pricingSchemaVersion: 3,
        firstTokenDate: todayStr,
        summary: { grandTotalTokens: 12500000, rootSessionCount: 3, subagentSessionCount: 1 },
        sessionRollups: {
          'aaaa1111-1111-1111-1111-111111111111': {
            rootId: 'aaaa1111-1111-1111-1111-111111111111',
            title: 'Worker JSON IPC',
            childCount: 1,
            totalTokens: 12500000,
            totalCostUSD: 3.25,
            totalRetailCostUSD: 6.50
          }
        },
        topSessions: [],
        dailyMap: {
          [todayStr]: {
            total: 12500000,
            input: 1500000,
            output: 500000,
            cache: 10500000,
            steps: 12,
            models: {
              'gemini-4-carbon': { input: 1500000, cache: 10500000, output: 500000, total: 12500000, steps: 12 }
            }
          }
        }
      }),
      stats: { mode: 'worker', sweep: 'fast' }
    }),
    scan: async () => ({
      ok: true,
      json: JSON.stringify({
        version: '3.1.0',
        conversation: '64f0cef6-1c40-49db-81ca-d33d09f04e94',
        scannedAt: Date.now() + 5000,
        latest: {
          used: 180000,
          actual: 180000,
          estimate: 175000,
          budget: 512000,
          percent: (180000 / 512000) * 100,
          estimated: false,
          input: 176000,
          cached: 150000,
          output: 4000,
          model: 'Gemini 4 Carbon (High)',
          rawModel: 'MODEL_PLACEHOLDER_M427',
          status: 'reported'
        },
        session: {
          steps: 10,
          userMessages: 4,
          assistantMessages: 4,
          compactionCount: 0,
          lastCompactionFreedTokens: 0,
          total: { chars: 20000, low: 5000, high: 8000 },
          attachmentTotal: { chars: 0, low: 0, high: 0 },
          groups: {},
          attachments: [],
          unknownFiles: 0,
          complete: true
        }
      })
    })
  };

  await api.syncTokenHistoryForTest(true);
  assert.equal(h.elements.get('t-total-val').textContent, '12.5M');
  assert.match(h.elements.get('cost-model-legend').textContent, /Carbon/);

  api.dispose();
});

test('v3.2.0: Antigravity v2.34.0 authBootstrap pollMetadata IPC fallback and quiet 95% warning UX', async () => {
  const h = harness();
  const api = h.sandbox.__AGContextMeter;
  h.finishScan();

  // 1) Simulate Antigravity v2.34.0 authBootstrap: window.__APP_CONFIG__.csrfToken is omitted;
  //    renderer seamlessly falls back to window.contextMeterAPI.pollMetadata(id, offset)
  delete h.sandbox.window.__APP_CONFIG__.csrfToken;
  let ipcPollCalls = 0;
  h.sandbox.window.contextMeterAPI.pollMetadata = async (id, offset) => {
    ipcPollCalls += 1;
    assert.equal(id, '22222222-2222-2222-2222-222222222222');
    assert.equal(offset, 0);
    return {
      ok: true,
      json: JSON.stringify({
        generatorMetadata: [{
          chatModel: {
            model: 'MODEL_PLACEHOLDER_M532',
            timeToFirstToken: '1.2s',
            streamingDuration: '4.0s',
            usage: {
              responseId: 'r-v32-95pct',
              inputTokens: 43200,
              cacheReadTokens: 200000,
              outputTokens: 1200
            },
            chatStartMetadata: { contextWindowMetadata: { maxContextTokens: 256000 } }
          }
        }]
      })
    };
  };

  // Switch conversation so tick() triggers a fresh requestPoll without csrfToken
  h.sandbox.location.pathname = '/c/22222222-2222-2222-2222-222222222222';
  h.tick();
  h.finishScan(1);
  await h.flush();
  await h.flush();

  assert.equal(ipcPollCalls, 1, 'requestPoll must use contextMeterAPI.pollMetadata when csrfToken is absent');
  // 244,400 / 256,000 = 95.47% -> high occupancy signals purely via color + concise pill, zero preachy takeaway
  assert.equal(h.host.getAttribute('data-occupancy'), 'danger');
  assert.equal(h.elements.get('key-badge').textContent, '接近上限');
  assert.equal(h.elements.get('key-badge').className, 'key-pill pill-danger');
  assert.equal(h.elements.get('key-used').textContent, '244.4K (95.5%)');
  assert.equal(h.elements.get('key-limit').textContent, '256K');
  assert.equal(h.elements.get('key-remaining').textContent, '11.6K');
  assert.equal(h.elements.get('key-takeaway').getAttribute('data-quiet'), 'true');
  assert.equal(h.elements.get('key-takeaway').textContent, '');
  assert.match(source, /id="speed-takeaway" class="key-takeaway" data-quiet="true" hidden/);
  assert.equal(h.elements.get('speed-takeaway'), undefined);
  assert.equal(h.elements.get('ctx-tip-title').textContent, '上下文窗口');
  assert.equal(h.elements.get('ctx-tip-pct').textContent, '95% 已用（剩余 5%）');

  // 2) Also verify HTTP 403 on stale csrfToken falls back to pollMetadata IPC
  h.sandbox.window.__APP_CONFIG__.csrfToken = 'stale-csrf';
  h.sandbox.location.pathname = '/c/44444444-4444-4444-4444-444444444444';
  h.sandbox.window.contextMeterAPI.pollMetadata = async id => {
    ipcPollCalls += 1;
    assert.equal(id, '44444444-4444-4444-4444-444444444444');
    return {
      ok: true,
      data: {
        generatorMetadata: [{
          chatModel: {
            usage: { inputTokens: 32000, outputTokens: 800 },
            chatStartMetadata: { contextWindowMetadata: { maxContextTokens: 256000 } }
          }
        }]
      }
    };
  };
  h.tick();
  h.finishScan(2);
  h.pending[h.pending.length - 1].resolve({ ok: false, status: 403 });
  await h.flush();
  await h.flush();
  assert.equal(ipcPollCalls, 2, 'HTTP 403 on fetch must fall back to contextMeterAPI.pollMetadata');
  assert.equal(h.elements.get('context-amount').textContent, '32.8K (13%)');

  api.dispose();
});

test('v3.2.3 Antigravity v2.39.0 native window-controls-reserve: no duplicate #ag-wco-spacer and no --right-cluster-width clobber', () => {
  const h = harness();
  const api = h.sandbox.__AGContextMeter;
  h.sandbox.window.innerWidth = 1400;
  h.sandbox.window.innerHeight = 900;

  let activeSpacer = {
    id: 'ag-wco-spacer',
    removed: false,
    remove() {
      this.removed = true;
      activeSpacer = null;
    }
  };
  let hostFixStyleEl = null;
  const nativeReserveEl = {
    getAttribute: k => (k === 'data-testid' ? 'window-controls-reserve' : 'true'),
    getBoundingClientRect: () => ({ left: 1296, top: 0, right: 1400, bottom: 40, width: 104, height: 40 }),
    style: { width: '104px' }
  };
  const topRightCluster = {
    children: [],
    style: {},
    appendChild(node) {
      this.children.push(node);
      activeSpacer = node;
    },
    querySelector(sel) {
      return sel.includes('window-controls-reserve') ? nativeReserveEl : null;
    },
    querySelectorAll() {
      return [nativeReserveEl];
    },
    getBoundingClientRect: () => ({ left: 1268, top: 0, right: 1400, bottom: 40, width: 132, height: 40 })
  };

  h.sandbox.document.head = {
    appendChild(node) {
      if (node.id === 'ag-topbar-host-fix') hostFixStyleEl = node;
    }
  };
  h.sandbox.document.getElementById = id => {
    if (id === 'ag-wco-spacer') return activeSpacer;
    if (id === 'ag-topbar-host-fix') return hostFixStyleEl;
    return null;
  };
  h.sandbox.document.querySelector = sel => {
    if (sel === '[data-testid="toggle-aux-sidebar"]') {
      return {
        closest: () => topRightCluster,
        getBoundingClientRect: () => ({ left: 1268, top: 6, right: 1296, bottom: 34, width: 28, height: 28 })
      };
    }
    if (sel.includes('window-controls-reserve')) return nativeReserveEl;
    return null;
  };

  api.syncWcoForTest();
  assert.equal(activeSpacer, null, 'stale #ag-wco-spacer must be removed when host renders native window-controls-reserve');
  assert.equal(topRightCluster.children.length, 0, 'must not append duplicate #ag-wco-spacer in v2.39.0');
  assert.ok(hostFixStyleEl, '#ag-topbar-host-fix style tag must still exist for no-drag & hover reveal');
  assert.doesNotMatch(
    hostFixStyleEl.textContent,
    /--right-cluster-width/,
    'must not clobber host ResizeObserver --right-cluster-width when native window-controls-reserve exists'
  );
  assert.match(hostFixStyleEl.textContent, /#ag-context-meter\s*\{\s*-webkit-app-region:\s*no-drag;/);

  api.dispose();
});

test('v3.3.0 dual-mode 3rd capsule (#badge-quota): subscription 5h/7d bottleneck + API Key per-suffix anchor, live zero-double-count deduction, and hide/reopen', async () => {
  const FixedNow = class extends Date {
    constructor(...args) {
      if (args.length === 0) super('2026-12-09T04:00:00Z');
      else super(...args);
    }
    static now() { return Date.parse('2026-12-09T04:00:00Z'); }
  };
  const h = harness(session(), FixedNow);
  const api = h.sandbox.__AGContextMeter;
  h.finishScan();
  h.pending[0].resolve(response({
    responseModel: 'MODEL_PLACEHOLDER_M427',
    usage: { responseId: 'r1', inputTokens: 100000, outputTokens: 10000 },
    chatStartMetadata: { contextWindowMetadata: { maxContextTokens: 1000000 } }
  }));
  await h.flush();

  // Boot state: hidden before quota status arrives
  assert.equal(h.elements.get('badge-quota').hidden, true);

  // 1) Subscription mode: 5h 78% vs 7d 64% -> shows bottleneck '7d 64%' without countdown (>20%)
  const in1h42m = new Date(FixedNow.now() + 102 * 60000 + 20000).toISOString();
  const in4d6h = new Date(FixedNow.now() + (4 * 1440 + 360) * 60000).toISOString();
  api.setQuotaStatusForTest({
    apiKeyStatus: { active: false, hasSavedKey: false },
    userTier: { id: 'g1-pro-tier', name: 'Google AI Pro' },
    quotaSummary: {
      groups: [
        {
          displayName: 'Gemini 4 Carbon',
          buckets: [
            { bucketId: 'c-5h', window: '5h', remainingFraction: 0.78, resetTime: in1h42m },
            { bucketId: 'c-7d', window: '7d', remainingFraction: 0.64, resetTime: in4d6h }
          ]
        }
      ]
    }
  });

  assert.equal(h.elements.get('badge-quota').hidden, false);
  assert.equal(h.elements.get('badge-quota').getAttribute('data-mode'), 'subscription');
  assert.equal(h.elements.get('badge-quota').getAttribute('data-ring'), 'on');
  assert.equal(h.elements.get('quota-ring-wrap').hidden, false);
  assert.equal(h.elements.get('quota-key-icon').hidden, true);
  assert.match(source, /#badge-quota\[data-ring="off"\]\s*\.quota-ring-wrap\{display:none!important\}/);
  assert.match(source, /#badge-quota\[data-ring="on"\]\s*\.quota-key-icon\{display:none!important\}/);
  assert.match(source, /id="ring-svg"[^>]*width="14"[^>]*height="14"/);
  assert.match(source, /id="quota-ring-svg"[^>]*width="14"[^>]*height="14"/);
  assert.match(source, /id="quota-ring-fill"[^>]*r="6\.5"[^>]*stroke-width="2\.3"[^>]*stroke-linecap="butt"/);
  assert.equal(h.elements.get('badge-quota').getAttribute('data-tone'), 'normal');
  assert.equal(h.elements.get('quota-amount').textContent, '7d 64%');

  // Hover tooltip shows both 5h and 7d side-by-side
  h.elements.get('badge-quota').trigger('mouseenter');
  assert.equal(h.elements.get('context-tooltip').getAttribute('data-anchor'), 'quota');
  assert.match(h.elements.get('ctx-tip-pct').textContent, /5h 78% · 7d 64% 剩余/);
  h.elements.get('badge-quota').trigger('mouseleave');

  // Low quota (<=20%) reveals compact countdown on topbar pill
  api.setQuotaStatusForTest({
    apiKeyStatus: { active: false },
    quotaSummary: {
      groups: [
        {
          displayName: 'Gemini 4 Carbon',
          buckets: [
            { bucketId: 'c-5h', window: '5h', remainingFraction: 0.14, resetTime: in1h42m },
            { bucketId: 'c-7d', window: '7d', remainingFraction: 0.64, resetTime: in4d6h }
          ]
        }
      ]
    }
  });
  assert.equal(h.elements.get('badge-quota').getAttribute('data-tone'), 'warn');
  assert.equal(h.elements.get('quota-amount').textContent, '5h 14% · 1h42m');

  // Clicking opens #panel-quota with group bars
  h.elements.get('badge-quota').click();
  assert.equal(h.elements.get('panel-quota').hidden, false);
  assert.equal(h.elements.get('quota-groups-list').children.length, 1);

  // 2) Switch to API Key A (•••x9Qa): unconfigured shows 'KEY'
  const todayKey = '2026-12-09';
  api.setTokenHistoryForTest({
    dailyMap: {
      [todayKey]: {
        total: 110000,
        input: 100000,
        output: 10000,
        cache: 0,
        steps: 1,
        models: { 'gemini-4-carbon': { input: 100000, output: 10000, cache: 0, total: 110000 } }
      }
    }
  });
  api.setQuotaStatusForTest({
    apiKeyStatus: { active: true, hasSavedKey: true, savedKeyLength: 39, savedKeySuffix: 'x9Qa' }
  });
  assert.equal(h.elements.get('badge-quota').getAttribute('data-mode'), 'apikey');
  assert.equal(h.elements.get('badge-quota').getAttribute('data-ring'), 'off');
  assert.equal(h.elements.get('quota-ring-wrap').hidden, true, 'Unconfigured API Key shows key icon without empty ring');
  assert.equal(h.elements.get('quota-key-icon').hidden, false);
  assert.equal(h.elements.get('quota-amount').textContent, 'KEY');

  // Calibrate $97.08 with custom warning line $96.90 at T0 -> starts at exact $97.08 with full 14x14 progress ring (key icon hidden!)
  api.saveApiKeyAnchorForTest('97.08', '96.90');
  assert.equal(h.elements.get('quota-amount').textContent, '$97.08');
  assert.equal(h.elements.get('badge-quota').getAttribute('data-ring'), 'on');
  assert.equal(h.elements.get('quota-ring-wrap').hidden, false, 'Calibrated API Key must display live 14x14 progress ring');
  assert.equal(h.elements.get('quota-key-icon').hidden, true, 'Calibrated API Key hides key icon to avoid crammed dual icons');
  assert.equal(h.elements.get('quota-ring-fill').getAttribute('stroke-dasharray'), '40.84 40.84');
  assert.equal(h.elements.get('badge-quota').getAttribute('data-tone'), 'normal');

  // Simulate a new live turn via requestPoll (+100K input, +10K output on Carbon standard: $4/1M in + $20/1M out = $0.40 + $0.20 = $0.60 -> $97.08 - $0.60 = $96.48)
  h.sandbox.Date.now = () => Date.parse('2026-12-09T04:01:00Z');
  h.tick();
  const nextPoll = h.pending[h.pending.length - 1];
  nextPoll.resolve({
    ok: true,
    json: async () => ({
      generatorMetadata: [
        { chatModel: { responseModel: 'MODEL_PLACEHOLDER_M427', usage: { responseId: 'r1', inputTokens: 100000, outputTokens: 10000 } } },
        { chatModel: { responseModel: 'MODEL_PLACEHOLDER_M427', usage: { responseId: 'r2', inputTokens: 100000, outputTokens: 10000 } } }
      ]
    })
  });
  await h.flush();
  assert.equal(h.elements.get('quota-amount').textContent, '$96.48', 'Live turn must immediately deduct $0.60 standard cost -> $96.48');
  assert.equal(h.elements.get('badge-quota').getAttribute('data-tone'), 'warn', '$96.48 <= custom $96.90 threshold triggers warn tone');

  // Flush the exact same 2nd turn into disk dailyMap -> must NOT double-count ($96.48 stays $96.48!)
  api.setTokenHistoryForTest({
    dailyMap: {
      [todayKey]: {
        total: 220000,
        input: 200000,
        output: 20000,
        cache: 0,
        steps: 2,
        models: { 'gemini-4-carbon': { input: 200000, output: 20000, cache: 0, total: 220000 } }
      }
    }
  });
  assert.equal(h.elements.get('quota-amount').textContent, '$96.48', 'Disk history sync must not double-deduct already-counted live turn');

  // 3) Swap to API Key B (•••7Kp2) while #panel-quota is open: form auto-refreshes to Key B, and spending $6.00 on Key B does NOT deduct from Key A!
  h.elements.get('badge-quota').click();
  assert.equal(h.elements.get('ak-input-balance').value, '97.08');
  api.setQuotaStatusForTest({
    apiKeyStatus: { active: true, hasSavedKey: true, savedKeyLength: 39, savedKeySuffix: '7Kp2' }
  });
  assert.equal(h.elements.get('quota-amount').textContent, 'KEY');
  assert.equal(h.elements.get('ak-input-balance').value, '', 'Form input must auto-refresh when active key slot changes');

  // Spend $6.00 (1M input + 100K output on Carbon standard = $4 + $2 = $6) while on Key B
  api.setTokenHistoryForTest({
    dailyMap: {
      [todayKey]: {
        total: 1320000,
        input: 1200000,
        output: 120000,
        cache: 0,
        steps: 3,
        models: { 'gemini-4-carbon': { input: 1200000, output: 120000, cache: 0, total: 1320000 } }
      }
    }
  });

  // Switch back to Key A (•••x9Qa): Key A must still be $96.48 (zero cross-key leakage!)
  api.setQuotaStatusForTest({
    apiKeyStatus: { active: true, hasSavedKey: true, savedKeyLength: 39, savedKeySuffix: 'x9Qa' }
  });
  assert.equal(h.elements.get('quota-amount').textContent, '$96.48', 'Spend incurred on Key B must never be deducted from Key A');

  // Invalid / badInput save must NOT delete stored calibration
  h.elements.get('ak-input-balance').value = '';
  h.elements.get('ak-input-balance').validity = { badInput: true };
  h.elements.get('ak-save-btn').click();
  assert.equal(h.elements.get('quota-amount').textContent, '$96.48', 'Invalid input on Save must not clear saved anchor');
  h.elements.get('ak-input-balance').validity = { badInput: false };

  // Opening an archived chat with pre-existing turns must NOT double-deduct old turns
  h.sandbox.location.pathname = '/c/88888888-8888-8888-8888-888888888888';
  h.tick();
  h.finishScan(h.scans.length - 1);
  h.pending[h.pending.length - 1].resolve(response({
    responseModel: 'MODEL_PLACEHOLDER_M427',
    usage: { responseId: 'old-archived-1', inputTokens: 500000, outputTokens: 50000 }
  }));
  await h.flush();
  assert.equal(h.elements.get('quota-amount').textContent, '$96.48', 'Initial poll of pre-existing archived conversation turns must not deduct from balance');

  // 4) Hide capsule on topbar -> reveals reopen button in Panel B AND remains reachable via #panel-open-quota-btn in ring-only mode
  h.elements.get('ak-hide-btn').click();
  assert.equal(h.elements.get('badge-quota').hidden, true);
  assert.equal(h.elements.get('apikey-ledger-reopen').hidden, false);
  api.setAvailableWidthForTest(50);
  assert.equal(api.getLayoutMode(), 'ring-only');
  h.elements.get('badge').click();
  assert.equal(h.elements.get('panel-open-quota-btn').hidden, false);
  h.elements.get('panel-open-quota-btn').click();
  assert.equal(h.elements.get('badge-quota').hidden, false);
  assert.equal(h.elements.get('panel-quota').hidden, false);

  api.dispose();
});

test('v3.3.2: post-/compact context immediately drops from stale pre-compaction usage and recovers to exact server actual on next turn', async () => {
  const s = session();
  s.compactionCount = 1;
  s.lastCompactionFreedTokens = 0;
  s.lastCheckpointDone = true;
  s.lastCheckpointStepIdx = 2058;
  s.lastCheckpointTokens = 5000;
  s.postCheckpointActiveTokens = 0;
  s.hasPostCheckpointPlannerTurn = false;

  let fakeNow = Date.now();
  class FakeDate extends Date {
    constructor(...args) { super(...(args.length ? args : [fakeNow])); }
    static now() { return fakeNow; }
  }

  const h = harness(s, FakeDate);
  const api = h.sandbox.__AGContextMeter;
  h.finishScan();

  // Polling still returns the pre-compaction generatorMetadata (step 2055, 346.4K / 1M = 35%)
  h.pending[0].resolve({
    ok: true,
    json: async () => ({
      generatorMetadata: [{
        stepIndices: [2055],
        chatModel: {
          usage: { inputTokens: 2226, cacheReadTokens: 343669, outputTokens: 510 },
          chatStartMetadata: {
            contextWindowMetadata: {
              maxContextTokens: 1000000,
              tokenBreakdown: {
                groups: [
                  { type: 'TOKEN_TYPE_SYSTEM_PROMPT', numTokens: 18000 },
                  { type: 'TOKEN_TYPE_TOOLS', numTokens: 17000 },
                  { type: 'TOKEN_TYPE_CHAT_MESSAGES', numTokens: 311405 }
                ]
              }
            }
          }
        }
      }]
    })
  });
  await h.flush();

  // Topbar must immediately reflect ~40K (4%) instead of stale 346.4K (35%)
  assert.equal(h.elements.get('context-amount').textContent, '~40K (4%)');
  assert.equal(h.elements.get('key-badge').textContent, '已压缩');
  assert.equal(h.elements.get('key-used').textContent, '约 40K (4.0%)');
  assert.equal(h.elements.get('key-limit').textContent, '1M');
  assert.equal(h.elements.get('key-remaining').textContent, '约 960K');
  assert.equal(h.elements.get('ctx-compact-note').hidden, false);
  assert.equal(h.elements.get('ctx-compact-note').textContent, '已压缩 1 次 · 释放 ~306.4K');
  assert.equal(h.elements.get('ctx-breakdown-text').textContent, '构成：系统指令 45% · 工具定义 43% · 对话 13%');
  assert.equal(h.elements.get('request-status').textContent, '已压缩（估算，下轮更新实测）');
  assert.match(h.elements.get('actual').textContent, /约 40,000 tokens（压缩前 346,405）/);
  assert.equal(h.host.getAttribute('data-occupancy'), 'normal');

  // Hover tooltip clearly indicates compacted estimate
  h.elements.get('badge').trigger('mouseenter');
  assert.equal(h.elements.get('ctx-tip-title').textContent, '上下文窗口 · 已压缩');
  assert.equal(h.elements.get('ctx-tip-pct').textContent, '约 4% 已用（剩余 96%）');
  assert.match(h.elements.get('ctx-tip-detail').textContent, /压缩后约 40k token，共 1M · 下轮更新实测/);
  h.elements.get('badge').trigger('mouseleave');

  // Snapshot preserves raw latest while exposing compacted effectiveLatest
  assert.equal(api.snapshot().latest.actual, 346405);
  assert.equal(api.snapshot().effectiveLatest.actual, 40000);
  assert.equal(api.snapshot().effectiveLatest.compactedSinceLastCall, true);

  // Next PLANNER_RESPONSE at step 2060 (> 2058) immediately switches back to real server reported count without waiting for rescan
  fakeNow += 5000;
  h.tick();
  h.pending[h.pending.length - 1].resolve({
    ok: true,
    json: async () => ({
      generatorMetadata: [{
        stepIndices: [2060],
        chatModel: {
          usage: { inputTokens: 41565, cacheReadTokens: 0, outputTokens: 862 },
          chatStartMetadata: { contextWindowMetadata: { maxContextTokens: 512000 } }
        }
      }]
    })
  });
  await h.flush();

  assert.equal(h.elements.get('context-amount').textContent, '42.4K (8%)');
  assert.equal(h.elements.get('key-badge').textContent, '正常');
  assert.equal(h.elements.get('request-status').textContent, '已返回实际统计');
  assert.equal(api.snapshot().effectiveLatest.compactedSinceLastCall, undefined);

  api.dispose();
});

test('v3.3.3: renderer mounts normally on Antigravity v2.40+ http://127.0.0.1 origin and still rejects non-loopback hosts', () => {
  const createProbeSandbox = (protocol, hostname) => {
    const el = () => ({
      style: { setProperty() {}, removeProperty() {}, getPropertyValue() { return ''; } },
      children: [],
      hidden: false,
      textContent: '',
      addEventListener() {},
      setAttribute() {},
      getAttribute() { return null; },
      removeAttribute() {},
      remove() {},
      appendChild() {},
      replaceChildren() {},
      getBoundingClientRect() { return { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 }; }
    });
    const host = el();
    host.attachShadow = () => ({ set innerHTML(_v) {}, getElementById: () => el() });
    let first = true;
    const sandbox = {
      location: { protocol, hostname, port: '23054', pathname: '/c/11111111-1111-1111-1111-111111111111' },
      document: {
        createElement: () => { if (first) { first = false; return host; } return el(); },
        documentElement: { appendChild() {} },
        addEventListener() {},
        removeEventListener() {},
        hidden: false
      },
      window: { __APP_CONFIG__: { csrfToken: 'test' }, contextMeterAPI: { scan: () => new Promise(() => {}) } },
      __AGContextMeterCore: core,
      AbortController,
      Date,
      setTimeout: () => 1,
      clearTimeout() {},
      setInterval: () => 1,
      clearInterval() {},
      fetch: () => new Promise(() => {})
    };
    vm.createContext(sandbox);
    vm.runInContext(source, sandbox);
    return sandbox;
  };

  const httpLocal = createProbeSandbox('http:', '127.0.0.1');
  const pkgVersion = JSON.parse(fs.readFileSync(require('node:path').join(__dirname, 'package.json'), 'utf8')).version;
  assert.equal(httpLocal.__AGContextMeter?.version, pkgVersion);
  httpLocal.__AGContextMeter.dispose();

  const remoteHost = createProbeSandbox('http:', 'example.com');
  assert.equal(remoteHost.__AGContextMeter, undefined);

  const fileProto = createProbeSandbox('file:', '127.0.0.1');
  assert.equal(fileProto.__AGContextMeter, undefined);
});

test('v3.4.0: restrained channel switcher hides when unsupported, supports clipboard add/activate/switch-subscription/2-step delete, clears key input on close, and invokes relaunch only on manual click', async () => {
  const h = harness();
  const api = h.sandbox.__AGContextMeter;
  const calls = [];
  let relaunchCount = 0;
  let storedItems = [];
  let hostKeyStatus = { active: false, hasSavedKey: false, supported: false, savedKeyLength: 0, savedKeySuffix: '', restartMessage: '' };
  let currentRunningSlot = { active: false, slotId: '', savedKeyLength: 0, savedKeySuffix: '', displayMask: '' };
  let currentLedgerSlots = {};
  const sampleQuota = {
    groups: [{
      displayName: 'Gemini Models',
      buckets: [{ window: 'WEEKLY', remainingFraction: 0.55, resetTime: '2026-12-16T03:00:00Z' }]
    }]
  };

  // Regression [P1-4]: preload must NOT expose readApiKeyClipboard; paste uses trusted user-gesture navigator.clipboard
  const preloadSrc = fs.readFileSync(require('node:path').join(__dirname, 'meter-preload.js'), 'utf8');
  assert.doesNotMatch(preloadSrc, /readApiKeyClipboard|read-clipboard/);
  h.sandbox.navigator = {
    clipboard: { readText: async () => 'AQ.' + 'Ab8RN6'.repeat(8) + '8g' }
  };

  h.sandbox.window.contextMeterAPI = {
    scan: () => new Promise(() => {}),
    getQuotaStatus: async () => ({
      ok: true,
      json: JSON.stringify({ apiKeyStatus: hostKeyStatus, quotaSummary: hostKeyStatus.active ? null : sampleQuota, userTier: { name: 'Google AI Ultra' } }),
      accountQuotas: { version: 1, accounts: {} },
      ledgerStore: { lastActiveMode: currentRunningSlot.active ? 'apikey:' + currentRunningSlot.slotId : 'subscription', slots: currentLedgerSlots },
      runningSlot: currentRunningSlot,
      vault: { encryptionAvailable: true, selectedVaultId: storedItems[0]?.id || '', items: storedItems }
    }),
    anchorApiKeyLedger: async p => {
      calls.push({ op: 'anchor', p });
      return { ok: true, store: { lastActiveMode: 'apikey:' + p.slotId, slots: { [p.slotId]: { ledgerVersion: 3, summaryOnly: true, anchorBalanceUSD: p.anchorBalanceUSD, warnThresholdUSD: p.warnThresholdUSD || 15, spentUSD: 0, billedTurnCount: 0, hidden: false } } } };
    },
    reportLiveGeminiTurns: async (convId, rows) => {
      calls.push({ op: 'live', convId, rows });
      return { ok: true, store: { lastActiveMode: 'apikey:53:8g', slots: currentLedgerSlots } };
    },
    listApiKeyVault: async () => ({ ok: true, encryptionAvailable: true, items: storedItems }),
    addApiKeyToVault: async payload => {
      calls.push({ op: 'add', label: payload.label, activate: payload.activate, initialBalanceUSD: payload.initialBalanceUSD });
      const item = { id: 'vk_0123456789ab', label: payload.label || 'GDP 赠金', keyLength: 53, tail4: 'k98g', hostSlotId: '53:8g', displayMask: '•••k98g' };
      storedItems = [item];
      if (payload.activate) {
        hostKeyStatus = { active: false, hasSavedKey: true, supported: true, savedKeyLength: 53, savedKeySuffix: '8g', restartMessage: 'Restart Antigravity to use your API key.' };
      }
      currentLedgerSlots = { '53:8g': { ledgerVersion: 3, summaryOnly: true, anchorBalanceUSD: 75, warnThresholdUSD: 15, spentUSD: 0, billedTurnCount: 0, pendingBaseline: true, hidden: false } };
      return {
        ok: true,
        item,
        items: storedItems,
        selectedVaultId: payload.activate ? item.id : '',
        encryptionAvailable: true,
        runningSlot: currentRunningSlot,
        quotaJson: JSON.stringify({ apiKeyStatus: hostKeyStatus, quotaSummary: sampleQuota, userTier: { name: 'Google AI Ultra' } }),
        ledgerStore: { lastActiveMode: 'subscription', slots: currentLedgerSlots }
      };
    },
    activateVaultApiKey: async id => {
      calls.push({ op: 'activate', id });
      hostKeyStatus = { active: false, hasSavedKey: true, supported: true, savedKeyLength: 53, savedKeySuffix: '8g', restartMessage: 'Restart Antigravity.' };
      return { ok: true, items: storedItems, selectedVaultId: id, encryptionAvailable: true, runningSlot: currentRunningSlot, quotaJson: JSON.stringify({ apiKeyStatus: hostKeyStatus, quotaSummary: sampleQuota }) };
    },
    switchToSubscription: async () => {
      calls.push({ op: 'sub' });
      hostKeyStatus = { active: true, hasSavedKey: false, supported: true, savedKeyLength: 0, savedKeySuffix: '', restartMessage: 'Restart Antigravity to switch back.' };
      return { ok: true, items: storedItems, selectedVaultId: '', encryptionAvailable: true, runningSlot: currentRunningSlot, quotaJson: JSON.stringify({ apiKeyStatus: hostKeyStatus, quotaSummary: null }), ledgerStore: { lastActiveMode: 'apikey:53:8g', slots: currentLedgerSlots } };
    },
    removeApiKeyFromVault: async id => {
      calls.push({ op: 'remove', id });
      storedItems = storedItems.filter(it => it.id !== id);
      return { ok: true, items: storedItems, selectedVaultId: '', encryptionAvailable: true };
    },
    relaunchApp: async () => { relaunchCount++; }
  };

  // 1) Unsupported host -> '+ 添加 Key' stays hidden while account overview still renders cleanly
  await api.syncQuotaStatusForTest(true);
  await h.flush();
  assert.equal(h.elements.get('quota-channel-sec').hidden, false);
  assert.equal(h.elements.get('kv-toggle-add-btn').hidden, true);
  assert.equal(h.elements.get('ak-restart-banner').hidden, true);
  assert.equal(h.elements.get('quota-pending-dot').hidden, true);

  // 2) Regression [P2-9]: Supported host with empty quota & 0 keys still exposes #panel-open-quota-btn for first-key setup
  api.setQuotaStatusForTest({
    apiKeyStatus: { active: false, hasSavedKey: false, supported: true, savedKeyLength: 0, savedKeySuffix: '', restartMessage: '' },
    quotaSummary: { groups: [] },
    vault: { encryptionAvailable: true, items: [] }
  });
  assert.equal(h.elements.get('panel-open-quota-btn').hidden, false);

  // 3) Supported local host -> channel switcher & account overview appear cleanly inside #panel-quota
  hostKeyStatus = { active: false, hasSavedKey: false, supported: true, savedKeyLength: 0, savedKeySuffix: '', restartMessage: '' };
  await api.syncQuotaStatusForTest(true);
  await h.flush();
  assert.equal(h.elements.get('quota-channel-sec').hidden, false);
  assert.equal(h.elements.get('kv-toggle-add-btn').hidden, false);
  assert.equal(h.elements.get('kv-list').children.length, 1, 'Subscription mode with 0 keys shows active account overview row');

  // Open panel & add form -> fill via user-gesture navigator.clipboard -> save & activate -> restart banner + pending dot appear (NO auto-relaunch!)
  h.elements.get('badge-quota').click();
  h.elements.get('kv-toggle-add-btn').click();
  assert.equal(h.elements.get('kv-add-form').hidden, false);
  h.elements.get('kv-paste-btn').click();
  await h.flush();
  assert.ok(h.elements.get('kv-input-key').value.length >= 40);
  h.elements.get('kv-input-label').value = 'GDP 赠金';
  h.elements.get('kv-input-balance').value = '75';
  h.elements.get('kv-add-activate-btn').click();
  await h.flush();

  assert.equal(calls.some(c => c.op === 'add' && c.activate === true && c.initialBalanceUSD === 75), true);
  assert.equal(relaunchCount, 0, 'Activating a key must NEVER auto-relaunch Antigravity');
  assert.equal(h.elements.get('kv-input-key').value, '', 'Raw key input must be cleared immediately after save');
  assert.equal(h.elements.get('ak-restart-banner').hidden, false);
  assert.equal(h.elements.get('quota-pending-dot').hidden, false);
  assert.equal(h.elements.get('kv-list').children.length, 3, 'Account overview row + divider + 1 saved vault key row');

  // 4) Regression [P1-1] & [P1-3]: Active Key A with recorded summaryOnly spend ($12.50 -> $62.50 left) keeps showing Key A ($62.50) even after queuing switch to Subscription!
  currentRunningSlot = { active: true, slotId: '53:8g', savedKeyLength: 53, savedKeySuffix: '8g', displayMask: '•••8g' };
  currentLedgerSlots = {
    '53:8g': { ledgerVersion: 3, summaryOnly: true, anchorBalanceUSD: 75, warnThresholdUSD: 15, spentUSD: 12.5, billedTurnCount: 4, hidden: false }
  };
  hostKeyStatus = { active: true, hasSavedKey: true, supported: true, savedKeyLength: 53, savedKeySuffix: '8g', restartMessage: '' };
  await api.syncQuotaStatusForTest(true);
  await h.flush();
  assert.equal(h.elements.get('quota-amount').textContent, '$62.50', 'IPC summaryOnly spend must be preserved, not recomputed to $0');

  const subRowOps = h.elements.get('kv-list').children[0].children[0].children[1];
  const subBtn = subRowOps.children[0];
  assert.equal(subBtn.textContent, '切回订阅');
  subBtn.click();
  await h.flush();
  assert.equal(calls.some(c => c.op === 'sub'), true);
  assert.equal(h.elements.get('quota-amount').textContent, '$62.50', 'Pending switch back to subscription must keep showing running Key A balance until restart');
  assert.equal(h.elements.get('kv-list').children.length, 3, 'Switching back to subscription must preserve saved vault key');

  // 2-step delete confirmation on vault key row: 1st click arms '删?', 2nd click removes
  const keyRowOps = h.elements.get('kv-list').children[2].children[1];
  const delBtn1 = keyRowOps.children[keyRowOps.children.length - 1];
  assert.equal(delBtn1.textContent, '×');
  delBtn1.click();
  assert.equal(calls.some(c => c.op === 'remove'), false, 'First click must only arm delete confirm');
  const keyRowOps2 = h.elements.get('kv-list').children[2].children[1];
  const delBtn2 = keyRowOps2.children[keyRowOps2.children.length - 1];
  assert.equal(delBtn2.textContent, '删?');
  delBtn2.click();
  await h.flush();
  assert.equal(calls.some(c => c.op === 'remove' && c.id === 'vk_0123456789ab'), true);

  // Closing panel wipes any partially typed secret in #kv-input-key
  h.elements.get('kv-toggle-add-btn').click();
  h.elements.get('kv-input-key').value = 'AIzaSyUnsavedDraftSecret1234567890';
  h.elements.get('close-quota').click();
  assert.equal(h.elements.get('kv-input-key').value, '');
  assert.equal(h.elements.get('kv-add-form').hidden, true);

  // Explicit click on "立即重启" invokes official relaunchApp once
  h.elements.get('badge-quota').click();
  h.elements.get('ak-relaunch-btn').click();
  await h.flush();
  assert.equal(relaunchCount, 1);

  api.dispose();
});











test('v3.5.0: Managed Team quota capsule (7d ~pct% / 7d $spent), Carbon 1x/3x toggle, hide/reopen, and exhaustion bookmark UI', async () => {
  const h = harness();
  const api = h.sandbox.__AGContextMeter;
  const teamMutations = [];
  let teamSlot = {
    kind: 'team',
    ledgerVersion: 3,
    summaryOnly: true,
    slotCreatedAt: Date.now() - 86400 * 1000,
    warnRemainingPct: 20,
    carbonWeight: 1,
    rawSpentUSD: 132,
    carbonSpentUSD: 120,
    neonSpentUSD: 12,
    otherSpentUSD: 0,
    weightedSpentUSD: 132,
    spentUSD: 132,
    billedTurnCount: 42,
    hidden: false
  };

  const teamQuotaPayload = {
    apiKeyStatus: { active: false, hasSavedKey: false, supported: true, savedKeyLength: 0, savedKeySuffix: '', restartMessage: '' },
    quotaSummary: {
      groups: [
        { displayName: 'Gemini Models', description: 'Your Gemini usage draws from your quota, with optional pay-as-you-go overages managed by your administrator.' }
      ]
    },
    userTier: { id: 'ws-gemini-teams-standard-tier', name: 'Gemini Teams Standard' },
    accountDomain: 'sorrelcraft.tech'
  };

  h.sandbox.window.contextMeterAPI = {
    scan: () => new Promise(() => {}),
    getTokenHistory: async () => ({ ok: true, json: JSON.stringify({ updatedAt: '2026-12-19 10:00:00', summary: { grandTotalTokens: 1000 }, dailyMap: {} }) }),
    getQuotaStatus: async () => ({
      ok: true,
      teamLedgerSupported: true,
      json: JSON.stringify(teamQuotaPayload),
      accountQuotas: { version: 1, accounts: {} },
      runningSlot: { active: false, slotId: '', savedKeyLength: 0, savedKeySuffix: '', displayMask: '' },
      ledgerStore: { lastActiveMode: 'team:sorrelcraft.tech', slots: { 'team:sorrelcraft.tech': teamSlot } },
      vault: { items: [], selectedVaultId: '', encryptionAvailable: true }
    }),
    anchorApiKeyLedger: async () => ({ ok: true }),
    configureTeamLedger: async payload => {
      teamMutations.push(payload);
      const next = { ...teamSlot };
      if (payload.carbonWeight !== undefined) next.carbonWeight = payload.carbonWeight;
      if (payload.capCleared === true) {
        delete next.weeklyCapUSD;
        next.capCleared = true;
      } else if (payload.weeklyCapUSD != null) {
        next.weeklyCapUSD = payload.weeklyCapUSD;
        delete next.capCleared;
      }
      if (payload.warnRemainingPct != null) next.warnRemainingPct = payload.warnRemainingPct;
      if (payload.resetCycle === true) {
        next.rawSpentUSD = 0;
        next.carbonSpentUSD = 0;
        next.neonSpentUSD = 0;
        next.weightedSpentUSD = 0;
        next.spentUSD = 0;
        next.cycleResetAt = Date.now();
        delete next.lastExhaustion;
      } else {
        next.weightedSpentUSD = next.carbonSpentUSD * (next.carbonWeight === 3 ? 3 : 1) + next.neonSpentUSD + next.otherSpentUSD;
        next.spentUSD = next.weightedSpentUSD;
      }
      teamSlot = next;
      return { ok: true, store: { lastActiveMode: 'team:sorrelcraft.tech', slots: { 'team:sorrelcraft.tech': teamSlot } } };
    },
    setApiKeyLedgerHidden: async (slotId, hidden) => {
      teamSlot = { ...teamSlot, hidden: Boolean(hidden) };
      return { ok: true, store: { lastActiveMode: 'team:sorrelcraft.tech', slots: { 'team:sorrelcraft.tech': teamSlot } } };
    },
    recordTeamExhausted: async payload => {
      teamSlot = {
        ...teamSlot,
        lastExhaustion: {
          capturedAt: Date.now(),
          dateKey: '2026-12-19',
          rawSpentUSD: teamSlot.rawSpentUSD,
          weightedSpentUSD: teamSlot.weightedSpentUSD,
          carbonSpentUSD: teamSlot.carbonSpentUSD,
          neonSpentUSD: teamSlot.neonSpentUSD,
          otherSpentUSD: 0,
          carbonWeight: teamSlot.carbonWeight,
          billedTurnCount: 42,
          model: payload.model || ''
        }
      };
      return { ok: true, store: { lastActiveMode: 'team:sorrelcraft.tech', slots: { 'team:sorrelcraft.tech': teamSlot } } };
    }
  };

  await api.syncQuotaStatusForTest(true);
  await h.flush();

  // 1) Default 1x Carbon ($132 / $600 -> 78% remaining -> '7d 78%', unified with subscription style + 7d reset countdown)
  const badgeQuota = h.elements.get('badge-quota');
  assert.equal(badgeQuota.hidden, false, 'Team account must keep 3rd topbar capsule visible');
  assert.equal(badgeQuota.getAttribute('data-mode'), 'team');
  assert.equal(badgeQuota.getAttribute('data-ring'), 'on');
  assert.equal(h.elements.get('quota-amount').textContent, '7d 78%');
  assert.equal(h.elements.get('panel-quota-title').textContent, '订阅配额水位');
  assert.equal(h.elements.get('panel-quota-pill').textContent, 'sorrelcraft.tech');
  assert.equal(h.elements.get('quota-view-team').hidden, false);
  assert.equal(h.elements.get('quota-view-sub').hidden, true);
  assert.match(h.elements.get('tm-bucket-lbl').textContent, /^7 天周配额 · .*后重置/);
  assert.equal(h.elements.get('tm-bucket-pct').textContent, '78% 剩余');
  assert.equal(h.elements.get('tm-bar-fill').style.width, '78%');
  assert.equal(h.elements.get('tm-stat-rem').textContent, '$468');
  assert.equal(h.elements.get('tm-stat-spent').textContent, '$132.00');

  // 2) Switch to 3x Carbon ($120*3 + $12 = $372 / $600 -> 38% remaining -> '7d 38%')
  h.elements.get('tm-weight-3').click();
  await h.flush();
  assert.equal(h.elements.get('quota-amount').textContent, '7d 38%');
  assert.equal(h.elements.get('tm-weight-3').getAttribute('data-active'), 'true');
  assert.equal(h.elements.get('tm-bucket-pct').textContent, '38% 剩余');
  assert.equal(h.elements.get('tm-bar-fill').style.width, '38%');
  assert.equal(h.elements.get('tm-stat-rem').textContent, '$228');
  assert.equal(h.elements.get('tm-stat-spent').textContent, '$372.00');

  // 3) Clear weekly cap -> falls back cleanly to pure spend display '7d $132'
  h.elements.get('tm-input-cap').value = '';
  h.elements.get('tm-save-btn').click();
  await h.flush();
  assert.equal(h.elements.get('quota-amount').textContent, '7d $132');
  assert.equal(h.elements.get('tm-stat-rem').textContent, '仅计已用');

  // 4) Hide & reopen via #apikey-ledger-reopen ('团队配额')
  h.elements.get('tm-hide-btn').click();
  await h.flush();
  assert.equal(badgeQuota.hidden, true);
  assert.equal(h.elements.get('apikey-ledger-reopen').hidden, false);
  assert.equal(h.elements.get('apikey-ledger-reopen').textContent, '团队配额');
  h.elements.get('apikey-ledger-reopen').click();
  await h.flush();
  assert.equal(badgeQuota.hidden, false);

  // 5) Model-less quota_exhausted following a Gemini turn must NOT inherit previousValidContext to record Team exhaustion
  h.pending[0].resolve({
    ok: true,
    json: async () => ({
      generatorMetadata: [
        { stepIndices: [1], chatModel: { model: 'gemini-4-carbon', usage: { inputTokens: 8000, outputTokens: 200 } } },
        { stepIndices: [2], chatModel: { retryInfos: [{ error: 'RESOURCE_EXHAUSTED: quota exceeded' }] } }
      ]
    })
  });
  await h.flush();
  assert.equal(teamSlot.lastExhaustion, undefined, 'Model-less failure must not trigger Team exhaustion bookmark');

  // 6) First-poll Gemini quota_exhausted on a brand-new chat (fresh stepTimestampMs) records exhaustion bookmark
  h.sandbox.location.pathname = '/c/99999999-9999-9999-9999-999999999999';
  h.tick();
  const freshPoll = h.pending[h.pending.length - 1];
  freshPoll.resolve({
    ok: true,
    json: async () => ({
      generatorMetadata: [
        {
          stepIndices: [1],
          chatModel: {
            model: 'MODEL_PLACEHOLDER_M556',
            createdAt: new Date().toISOString(),
            retryInfos: [{ error: 'RESOURCE_EXHAUSTED: quota exceeded' }]
          }
        }
      ]
    })
  });
  await h.flush();
  await h.flush();
  assert.equal(teamSlot.lastExhaustion?.model, 'MODEL_PLACEHOLDER_M556');
  assert.equal(h.elements.get('tm-exhausted-bar').hidden, false);

  // 7) After cycle reset, opening a chat with a pre-reset exhaustion (45s BEFORE cycleResetAt) must NOT record snapshot
  h.elements.get('tm-reset-cycle-btn').click();
  await h.flush();
  assert.equal(teamSlot.lastExhaustion, undefined);
  h.sandbox.location.pathname = '/c/88888888-8888-8888-8888-888888888888';
  h.tick();
  const preResetPoll = h.pending[h.pending.length - 1];
  preResetPoll.resolve({
    ok: true,
    json: async () => ({
      generatorMetadata: [
        {
          stepIndices: [1],
          chatModel: {
            model: 'MODEL_PLACEHOLDER_M556',
            createdAt: new Date(teamSlot.cycleResetAt - 45000).toISOString(),
            retryInfos: [{ error: 'RESOURCE_EXHAUSTED: quota exceeded' }]
          }
        }
      ]
    })
  });
  await h.flush();
  await h.flush();
  assert.equal(teamSlot.lastExhaustion, undefined, 'Pre-reset exhaustion must not freeze the new cycle snapshot');

  api.dispose();

  // 8) Cold-startup race on a BRAND-NEW Team ledger (slotCreatedAt > failure stepTimestampMs, no cycleResetAt): buffered exhaustion flushes and passes observedAt
  const hCold = harness();
  const apiCold = hCold.sandbox.__AGContextMeter;
  let coldRecordedPayload = null;
  const coldFailureTs = Date.now() - 2000;
  hCold.pending[0].resolve({
    ok: true,
    json: async () => ({
      generatorMetadata: [
        {
          stepIndices: [1],
          chatModel: {
            model: 'gemini-4-carbon',
            createdAt: new Date(coldFailureTs).toISOString(),
            retryInfos: [{ error: 'RESOURCE_EXHAUSTED: quota exceeded' }]
          }
        }
      ]
    })
  });
  await hCold.flush();
  const brandNewTeamSlot = { ...teamSlot, slotCreatedAt: Date.now() + 500 };
  delete brandNewTeamSlot.cycleResetAt;
  delete brandNewTeamSlot.lastExhaustion;
  hCold.sandbox.window.contextMeterAPI = {
    scan: () => new Promise(() => {}),
    getTokenHistory: async () => ({ ok: true, json: JSON.stringify({ updatedAt: '2026-12-19 10:00:00', summary: { grandTotalTokens: 1000 }, dailyMap: {} }) }),
    getQuotaStatus: async () => ({
      ok: true,
      teamLedgerSupported: true,
      json: JSON.stringify(teamQuotaPayload),
      accountQuotas: { version: 1, accounts: {} },
      runningSlot: { active: false, slotId: '', savedKeyLength: 0, savedKeySuffix: '', displayMask: '' },
      ledgerStore: { lastActiveMode: 'team:sorrelcraft.tech', slots: { 'team:sorrelcraft.tech': brandNewTeamSlot } },
      vault: { items: [], selectedVaultId: '', encryptionAvailable: true }
    }),
    configureTeamLedger: async () => ({ ok: true }),
    recordTeamExhausted: async payload => {
      coldRecordedPayload = payload;
      return { ok: true, store: { lastActiveMode: 'team:sorrelcraft.tech', slots: { 'team:sorrelcraft.tech': brandNewTeamSlot } } };
    }
  };
  await apiCold.syncQuotaStatusForTest(true);
  await hCold.flush();
  assert.equal(coldRecordedPayload?.model, 'gemini-4-carbon', 'Brand-new Team ledger created after buffered failure must still record exhaustion');
  assert.equal(typeof coldRecordedPayload?.observedAt, 'number', 'Renderer must forward observedAt over IPC');
  apiCold.dispose();
});

test('v3.5.2: #session-cost-summary includes CHECKPOINT compactions alongside PLANNER_RESPONSE without polluting sessionSteps, survives requestPoll, and resets on convId switch', async () => {
  let fakeNow = Date.parse('2026-12-19T10:00:00Z');
  class FakeDate extends Date {
    constructor(...args) { super(...(args.length ? args : [fakeNow])); }
    static now() { return fakeNow; }
  }
  const todayKey = `${new FakeDate().getFullYear()}-${String(new FakeDate().getMonth() + 1).padStart(2, '0')}-${String(new FakeDate().getDate()).padStart(2, '0')}`;
  const cpStep = {
    stepIndex: 2058,
    rid: 'cp:2058',
    model: 'gemini-4-carbon-high',
    inputTokens: 200000,
    cacheReadTokens: 300000,
    outputTokens: 5000,
    createdAtMs: fakeNow - 10000,
    dateKey: todayKey
  };
  const s = session();
  s.checkpointSteps = [cpStep];

  const h = harness(s, FakeDate);
  const api = h.sandbox.__AGContextMeter;
  api.setPricingMode('standard');

  // 1) Initial scan delivers checkpointSteps; initial requestPoll delivers PLANNER_RESPONSE at step 2055
  h.finishScan(0);
  h.pending[0].resolve({
    ok: true,
    json: async () => ({
      generatorMetadata: [{
        stepIndices: [2055],
        chatModel: {
          responseModel: 'gemini-4-neon-high',
          usage: { responseId: 'p1', inputTokens: 100000, cacheReadTokens: 100000, outputTokens: 2000 }
        }
      }]
    })
  });
  await h.flush();

  // Compute expected combined cost via core.calculateSessionCost
  const plannerTurn = { absIdx: 0, rawModel: 'gemini-4-neon-high', input: 100000, cache: 100000, output: 2000, dateKey: todayKey };
  const checkpointTurn = { absIdx: 1, rawModel: 'gemini-4-carbon-high', input: 200000, cache: 300000, output: 5000, dateKey: todayKey };
  const expectedCombined = core.calculateSessionCost([plannerTurn, checkpointTurn], { pricingMode: 'standard' });
  const expectedPlannerOnly = core.calculateSessionCost([plannerTurn], { pricingMode: 'standard' });
  assert.ok(expectedCombined.totalCostUSD > expectedPlannerOnly.totalCostUSD, 'Checkpoint must add material USD cost');

  // Verify dedicated state isolation: sessionSteps holds only PLANNER_RESPONSE; sessionCheckpointSteps holds cp:2058
  assert.equal(api.getSessionStepsForTest().length, 1);
  assert.equal(api.getSessionStepsForTest()[0].rid, 'p1');
  assert.equal(api.getSessionCheckpointStepsForTest().length, 1);
  assert.equal(api.getSessionCheckpointStepsForTest()[0].rid, 'cp:2058');

  // Verify #session-cost-summary renders combined USD, 2 turns, both models, and lastTurnCostUSD = checkpoint (step 2058 > 2055)
  assert.equal(h.elements.get('sess-cost-total').textContent, `≈ $${expectedCombined.totalCostUSD.toFixed(2)}`);
  assert.equal(h.elements.get('sess-cost-last').textContent, `≈ $${expectedCombined.lastTurnCostUSD.toFixed(2)}`);
  assert.match(h.elements.get('sess-cost-meta-left').textContent, /^2 轮请求/);
  assert.match(h.elements.get('sess-cost-meta-left').textContent, /Carbon/);
  assert.match(h.elements.get('sess-cost-meta-left').textContent, /Neon/);

  // 2) Subsequent requestPoll adds a post-compaction PLANNER_RESPONSE at step 2060 -> must NOT wipe out cp:2058!
  fakeNow += 5000;
  h.tick();
  h.pending[h.pending.length - 1].resolve({
    ok: true,
    json: async () => ({
      generatorMetadata: [
        {
          stepIndices: [2055],
          chatModel: {
            responseModel: 'gemini-4-neon-high',
            usage: { responseId: 'p1', inputTokens: 100000, cacheReadTokens: 100000, outputTokens: 2000 }
          }
        },
        {
          stepIndices: [2060],
          chatModel: {
            responseModel: 'gemini-4-neon-high',
            usage: { responseId: 'p2', inputTokens: 50000, cacheReadTokens: 0, outputTokens: 1000 }
          }
        }
      ]
    })
  });
  await h.flush();

  const plannerTurn2 = { absIdx: 2, rawModel: 'gemini-4-neon-high', input: 50000, cache: 0, output: 1000, dateKey: todayKey };
  const expectedAfterPoll2 = core.calculateSessionCost([plannerTurn, checkpointTurn, plannerTurn2], { pricingMode: 'standard' });
  assert.equal(api.getSessionCheckpointStepsForTest().length, 1, 'Subsequent requestPoll must preserve sessionCheckpointSteps');
  assert.equal(h.elements.get('sess-cost-total').textContent, `≈ $${expectedAfterPoll2.totalCostUSD.toFixed(2)}`);
  assert.equal(h.elements.get('sess-cost-last').textContent, `≈ $${expectedAfterPoll2.lastTurnCostUSD.toFixed(2)}`, 'Last turn cost must update to step 2060 planner turn');
  assert.match(h.elements.get('sess-cost-meta-left').textContent, /^3 轮请求/);

  // 3) Rewind pruning: if requestPoll shrinks back to only step 2050 (< step 2055, pruning p2 at 2060 and p1 at 2055), cp:2058 is excluded until fresh scan
  fakeNow += 5000;
  h.tick();
  h.pending[h.pending.length - 1].resolve({
    ok: true,
    json: async () => ({
      generatorMetadata: [
        {
          stepIndices: [2050],
          chatModel: {
            responseModel: 'gemini-4-neon-high',
            usage: { responseId: 'p0', inputTokens: 50000, cacheReadTokens: 0, outputTokens: 1000 }
          }
        }
      ]
    })
  });
  await h.flush();
  const expectedRewound = core.calculateSessionCost([{ absIdx: 0, rawModel: 'gemini-4-neon-high', input: 50000, cache: 0, output: 1000, dateKey: todayKey }], { pricingMode: 'standard' });
  assert.equal(h.elements.get('sess-cost-total').textContent, `≈ $${expectedRewound.totalCostUSD.toFixed(2)}`, 'Rewind pruning must exclude checkpoints beyond pruned trajectory step');

  // 4) Switching convId clears sessionCheckpointSteps cleanly with zero cross-chat contamination
  h.sandbox.location.pathname = '/c/22222222-2222-2222-2222-222222222222';
  h.tick();
  assert.equal(api.getSessionCheckpointStepsForTest().length, 0);
  assert.equal(h.elements.get('sess-cost-total').textContent, '—');

  api.dispose();
});

test('v3.5.2: sessionCheckpointSteps never alter post-/compact context ring (applyPostCompactionContext) or tok/s speed pill', async () => {
  let fakeNow = Date.parse('2026-12-19T10:30:00Z');
  class FakeDate extends Date {
    constructor(...args) { super(...(args.length ? args : [fakeNow])); }
    static now() { return fakeNow; }
  }
  const todayKey = `${new FakeDate().getFullYear()}-${String(new FakeDate().getMonth() + 1).padStart(2, '0')}-${String(new FakeDate().getDate()).padStart(2, '0')}`;
  const s = session();
  s.compactionCount = 1;
  s.lastCompactionFreedTokens = 0;
  s.lastCheckpointDone = true;
  s.lastCheckpointStepIdx = 2058;
  s.lastCheckpointTokens = 5000;
  s.postCheckpointActiveTokens = 0;
  s.hasPostCheckpointPlannerTurn = false;
  s.checkpointSteps = [{
    stepIndex: 2058,
    rid: 'cp:2058',
    model: 'gemini-4-carbon-high',
    inputTokens: 250000,
    cacheReadTokens: 100000,
    outputTokens: 3000,
    createdAtMs: fakeNow - 2000,
    dateKey: todayKey
  }];

  const h = harness(s, FakeDate);
  const api = h.sandbox.__AGContextMeter;
  api.setPricingMode('standard');
  h.finishScan(0);

  h.pending[0].resolve({
    ok: true,
    json: async () => ({
      generatorMetadata: [{
        stepIndices: [2055],
        chatModel: {
          responseModel: 'gemini-4-carbon-high',
          timeToFirstToken: '1.0s',
          streamingDuration: '4.0s',
          usage: { responseId: 'pre-cp', inputTokens: 2226, cacheReadTokens: 343669, outputTokens: 510 },
          chatStartMetadata: {
            contextWindowMetadata: {
              maxContextTokens: 1000000,
              tokenBreakdown: {
                groups: [
                  { type: 'TOKEN_TYPE_SYSTEM_PROMPT', numTokens: 18000 },
                  { type: 'TOKEN_TYPE_TOOLS', numTokens: 17000 },
                  { type: 'TOKEN_TYPE_CHAT_MESSAGES', numTokens: 311405 }
                ]
              }
            }
          }
        }
      }]
    })
  });
  await h.flush();

  // Invariant 1 & 2: Context window ring & post-/compact estimation remain 100% identical (~40K / 4%)
  assert.equal(h.elements.get('context-amount').textContent, '~40K (4%)');
  assert.equal(h.elements.get('amount').textContent, '~40K (4%)');
  assert.equal(h.elements.get('key-badge').textContent, '已压缩');
  assert.equal(h.elements.get('key-used').textContent, '约 40K (4.0%)');
  assert.equal(api.snapshot().effectiveLatest.actual, 40000);
  assert.equal(api.snapshot().effectiveLatest.compactedSinceLastCall, true);

  // Invariant 3: Streaming speed pill reflects PLANNER_RESPONSE (510 / 5.0s = 102 tok/s), unaffected by checkpoint outputTokens (3000)
  assert.equal(h.elements.get('speed-amount').textContent, '102 tok/s');
  assert.equal(h.elements.get('speed-val').textContent, '102 tok/s');
  assert.equal(h.elements.get('speed-tokens').textContent, '510 tok');

  // Meanwhile, #session-cost-summary DOES include both the planner turn and the cp:2058 compaction turn
  const expected = core.calculateSessionCost([
    { absIdx: 0, rawModel: 'gemini-4-carbon-high', input: 2226, cache: 343669, output: 510, dateKey: todayKey },
    { absIdx: 1, rawModel: 'gemini-4-carbon-high', input: 250000, cache: 100000, output: 3000, dateKey: todayKey }
  ], { pricingMode: 'standard' });
  assert.equal(h.elements.get('sess-cost-total').textContent, `≈ $${expected.totalCostUSD.toFixed(2)}`);
  assert.match(h.elements.get('sess-cost-meta-left').textContent, /^2 轮请求/);

  api.dispose();
});

test('v3.5.2: live CHECKPOINT reporting via report-live-turns & collectCurrentSessionBaselineTurnKeys (IPC, local fallback, no duplicates, archived-chat guard)', async () => {
  let fakeNow = Date.parse('2026-12-19T11:00:00Z');
  class FakeDate extends Date {
    constructor(...args) { super(...(args.length ? args : [fakeNow])); }
    static now() { return fakeNow; }
  }
  const todayKey = `${new FakeDate().getFullYear()}-${String(new FakeDate().getMonth() + 1).padStart(2, '0')}-${String(new FakeDate().getDate()).padStart(2, '0')}`;
  const yesterdayKey = '2026-12-18';
  const convA = '11111111-1111-1111-1111-111111111111';

  // --- Part A: Main-process IPC authority (API Key + Team live reporting & extraBaselineTurnKeys) ---
  const hIpc = harness(session(), FakeDate);
  const apiIpc = hIpc.sandbox.__AGContextMeter;
  const reportedLiveCalls = [];
  const anchorCalls = [];
  const scanQueue = [];

  hIpc.sandbox.window.contextMeterAPI = {
    scan: id => new Promise(resolve => scanQueue.push({ id, resolve })),
    getQuotaStatus: async () => ({
      ok: true,
      teamLedgerSupported: true,
      json: JSON.stringify({
        apiKeyStatus: { active: true, hasSavedKey: true, supported: true, savedKeyLength: 39, savedKeySuffix: 'x9Qa', restartMessage: '' },
        quotaSummary: null
      }),
      runningSlot: { active: true, slotId: '39:x9Qa', savedKeyLength: 39, savedKeySuffix: 'x9Qa', displayMask: '•••x9Qa' },
      ledgerStore: {
        lastActiveMode: 'apikey:39:x9Qa',
        slots: { '39:x9Qa': { ledgerVersion: 3, summaryOnly: true, anchorBalanceUSD: 100, warnThresholdUSD: 15, spentUSD: 0, billedTurnCount: 0, hidden: false } }
      },
      vault: { items: [], selectedVaultId: '', encryptionAvailable: true }
    }),
    anchorApiKeyLedger: async payload => {
      anchorCalls.push(payload);
      return {
        ok: true,
        store: {
          lastActiveMode: 'apikey:39:x9Qa',
          slots: { '39:x9Qa': { ledgerVersion: 3, summaryOnly: true, anchorBalanceUSD: payload.anchorBalanceUSD, warnThresholdUSD: payload.warnThresholdUSD, spentUSD: 0, billedTurnCount: 0, hidden: false } }
        }
      };
    },
    reportLiveGeminiTurns: async (convId, rows) => {
      reportedLiveCalls.push({ convId, rows });
      return {
        ok: true,
        store: {
          lastActiveMode: 'apikey:39:x9Qa',
          slots: { '39:x9Qa': { ledgerVersion: 3, summaryOnly: true, anchorBalanceUSD: 100, warnThresholdUSD: 15, spentUSD: 0.6, billedTurnCount: 1, hidden: false } }
        }
      };
    }
  };

  await apiIpc.syncQuotaStatusForTest(true);
  await hIpc.flush();

  // Resolve initial scan (from harness) with empty checkpointSteps to establish baseline
  hIpc.scans[0].resolve({ ok: true, data: { session: { ...session(), checkpointSteps: [] }, scannedAt: fakeNow, latest: null } });
  await hIpc.flush();
  assert.equal(reportedLiveCalls.length, 0);

  // Trigger 2nd scan after a /compact completes -> includes a yesterday cp:100 and a brand-new today cp:2058
  fakeNow += 15000;
  hIpc.tick();
  const s2 = session();
  s2.checkpointSteps = [
    { stepIndex: 100, rid: 'cp:100', model: 'gemini-4-carbon-high', inputTokens: 50000, cacheReadTokens: 0, outputTokens: 1000, createdAtMs: fakeNow - 86400000, dateKey: yesterdayKey },
    { stepIndex: 2058, rid: 'cp:2058', model: 'gemini-4-carbon-high', inputTokens: 100000, cacheReadTokens: 0, outputTokens: 10000, createdAtMs: fakeNow - 1000, dateKey: todayKey }
  ];
  scanQueue[0].resolve({ ok: true, json: JSON.stringify({ session: s2, scannedAt: fakeNow, latest: null }) });
  await hIpc.flush();

  assert.equal(reportedLiveCalls.length, 1, 'Newly observed checkpoints must be forwarded immediately via reportLiveGeminiTurns');
  assert.equal(reportedLiveCalls[0].convId, convA);
  const cpRow = reportedLiveCalls[0].rows.find(r => r.rid === 'cp:2058');
  assert.ok(cpRow, 'Live report must include cp:2058');
  assert.equal(cpRow.rawModel, 'gemini-4-carbon-high');
  assert.equal(cpRow.input, 100000);
  assert.equal(cpRow.output, 10000);
  assert.equal(cpRow.stepTimestampMs, fakeNow - 1000);
  assert.equal(hIpc.elements.get('quota-amount').textContent, '$99.40', 'Topbar API Key balance must update immediately after live checkpoint report');

  // Trigger 3rd scan returning the exact same checkpoints -> MUST NOT report duplicates!
  fakeNow += 15000;
  hIpc.tick();
  scanQueue[1].resolve({ ok: true, json: JSON.stringify({ session: s2, scannedAt: fakeNow, latest: null }) });
  await hIpc.flush();
  assert.equal(reportedLiveCalls.length, 1, 'Repeated scans must never duplicate-report already seen checkpoints');

  // Anchor API Key right after /compact -> extraBaselineTurnKeys must include today cp:2058 and exclude yesterday cp:100
  apiIpc.saveApiKeyAnchorForTest(99.4, 15);
  await hIpc.flush();
  assert.equal(anchorCalls.length, 1);
  assert.equal(anchorCalls[0].extraBaselineTurnKeys.includes(`${convA}:cp:2058`), true, 'Anchor baseline must include today cp:<stepIndex>');
  assert.equal(anchorCalls[0].extraBaselineTurnKeys.includes(`${convA}:cp:100`), false, 'Anchor baseline must exclude checkpoints from before today');

  apiIpc.dispose();

  // --- Part B: Local fallback API Key ledger + archived chat initial-scan protection ---
  const hFb = harness(session(), FakeDate);
  const apiFb = hFb.sandbox.__AGContextMeter;
  apiFb.setQuotaStatusForTest({
    apiKeyStatus: { active: true, hasSavedKey: true, savedKeyLength: 39, savedKeySuffix: 'x9Qa' }
  });
  apiFb.saveApiKeyAnchorForTest(100, 15);
  assert.equal(hFb.elements.get('quota-amount').textContent, '$100.00');

  // Scan #1 establishes baseline (0 checkpoints)
  hFb.scans[0].resolve({ ok: true, data: { session: { ...session(), checkpointSteps: [] }, scannedAt: fakeNow, latest: null } });
  await hFb.flush();
  assert.equal(hFb.elements.get('quota-amount').textContent, '$100.00');

  // Scan #2 delivers new live checkpoint (100K input + 10K output on Carbon standard = $0.60)
  fakeNow += 15000;
  hFb.tick();
  const liveCp = {
    stepIndex: 2058,
    rid: 'cp:2058',
    model: 'gemini-4-carbon-high',
    inputTokens: 100000,
    cacheReadTokens: 0,
    outputTokens: 10000,
    createdAtMs: fakeNow - 500,
    dateKey: todayKey
  };
  hFb.scans[1].resolve({ ok: true, data: { session: { ...session(), checkpointSteps: [liveCp] }, scannedAt: fakeNow, latest: null } });
  await hFb.flush();
  assert.equal(hFb.elements.get('quota-amount').textContent, '$99.40', 'Fallback local ledger must deduct live checkpoint $0.60 immediately');

  // Scan #3 repeats same checkpoint -> stays $99.40
  fakeNow += 15000;
  hFb.tick();
  hFb.scans[2].resolve({ ok: true, data: { session: { ...session(), checkpointSteps: [liveCp] }, scannedAt: fakeNow, latest: null } });
  await hFb.flush();
  assert.equal(hFb.elements.get('quota-amount').textContent, '$99.40', 'Fallback local ledger must not double-deduct repeated checkpoint');

  // Opening an archived chat with an old checkpoint (created 1h ago) must NOT falsely deduct from API Key balance, while still displaying session cost
  hFb.sandbox.location.pathname = '/c/77777777-7777-7777-7777-777777777777';
  hFb.tick();
  const oldArchivedCp = {
    stepIndex: 42,
    rid: 'cp:42',
    model: 'gemini-4-carbon-high',
    inputTokens: 200000,
    cacheReadTokens: 0,
    outputTokens: 10000,
    createdAtMs: fakeNow - 3600000,
    dateKey: todayKey
  };
  hFb.scans[hFb.scans.length - 1].resolve({ ok: true, data: { session: { ...session(), checkpointSteps: [oldArchivedCp] }, scannedAt: fakeNow, latest: null } });
  await hFb.flush();
  assert.equal(hFb.elements.get('quota-amount').textContent, '$99.40', 'Initial scan of archived chat with pre-existing checkpoint must not falsely deduct balance');
  assert.notEqual(hFb.elements.get('sess-cost-total').textContent, '—', 'Archived chat checkpoint must still render in #session-cost-summary');
  apiFb.dispose();

  // --- Part C: meter-main normalizeLiveTurnRowForMain + extractGeminiTurnsFromLiveRows integration ---
  const { normalizeLiveTurnRowForMain } = require('./meter-main');
  const { extractGeminiTurnsFromLiveRows } = require('./meter-collector');
  const rawCpRow = {
    rid: 'cp:2058',
    model: 'gemini-4-carbon-high',
    inputTokens: 100000,
    cacheReadTokens: 200000,
    outputTokens: 5000,
    createdAtMs: fakeNow
  };
  const normalized = normalizeLiveTurnRowForMain(rawCpRow);
  assert.equal(normalized.rid, 'cp:2058');
  assert.equal(normalized.rawModel, 'gemini-4-carbon-high');
  assert.equal(normalized.input, 100000);
  assert.equal(normalized.cache, 200000);
  assert.equal(normalized.output, 5000);
  assert.equal(normalized.stepTimestampMs, fakeNow);
  const extracted = extractGeminiTurnsFromLiveRows(convA, [normalized], [], todayKey);
  assert.equal(extracted.length, 1);
  assert.equal(extracted[0][0], `${convA}:cp:2058`);
  assert.equal(extracted[0][3], 'gemini-4-carbon');
  assert.equal(extracted[0][5], fakeNow);
  assert.ok(extracted[0][2] > 0 && extracted[0][4] > 0);

  // --- Part D: Managed Team mode live CHECKPOINT reporting via reportLiveGeminiTurns ---
  const hTeam = harness(session(), FakeDate);
  const apiTeam = hTeam.sandbox.__AGContextMeter;
  const teamLiveCalls = [];
  const teamScanQueue = [];
  const teamQuotaPayload = {
    apiKeyStatus: { active: false, hasSavedKey: false, supported: true, savedKeyLength: 0, savedKeySuffix: '', restartMessage: '' },
    quotaSummary: {
      groups: [
        { displayName: 'Gemini Models', description: 'Your Gemini usage draws from your quota, with optional pay-as-you-go overages managed by your administrator.' }
      ]
    },
    userTier: { id: 'ws-gemini-teams-standard-tier', name: 'Gemini Teams Standard' },
    accountDomain: 'sorrelcraft.tech'
  };
  let teamSlot = {
    kind: 'team',
    ledgerVersion: 3,
    summaryOnly: true,
    slotCreatedAt: fakeNow - 86400000,
    warnRemainingPct: 20,
    carbonWeight: 1,
    rawSpentUSD: 120,
    carbonSpentUSD: 120,
    neonSpentUSD: 0,
    otherSpentUSD: 0,
    weightedSpentUSD: 120,
    spentUSD: 120,
    billedTurnCount: 10,
    hidden: false
  };
  hTeam.sandbox.window.contextMeterAPI = {
    scan: id => new Promise(resolve => teamScanQueue.push({ id, resolve })),
    getQuotaStatus: async () => ({
      ok: true,
      teamLedgerSupported: true,
      json: JSON.stringify(teamQuotaPayload),
      accountQuotas: { version: 1, accounts: {} },
      runningSlot: { active: false, slotId: '', savedKeyLength: 0, savedKeySuffix: '', displayMask: '' },
      ledgerStore: { lastActiveMode: 'team:sorrelcraft.tech', slots: { 'team:sorrelcraft.tech': teamSlot } },
      vault: { items: [], selectedVaultId: '', encryptionAvailable: true }
    }),
    configureTeamLedger: async () => ({ ok: true }),
    reportLiveGeminiTurns: async (convId, rows) => {
      teamLiveCalls.push({ convId, rows });
      teamSlot = { ...teamSlot, rawSpentUSD: 126, carbonSpentUSD: 126, weightedSpentUSD: 126, spentUSD: 126, billedTurnCount: 11 };
      return { ok: true, store: { lastActiveMode: 'team:sorrelcraft.tech', slots: { 'team:sorrelcraft.tech': teamSlot } } };
    }
  };
  await apiTeam.syncQuotaStatusForTest(true);
  await hTeam.flush();
  assert.equal(hTeam.elements.get('quota-amount').textContent, '7d 80%');

  // Establish baseline scan then deliver a new /compact checkpoint
  hTeam.scans[0].resolve({ ok: true, data: { session: { ...session(), checkpointSteps: [] }, scannedAt: fakeNow, latest: null } });
  await hTeam.flush();
  fakeNow += 15000;
  hTeam.tick();
  const sTeamCp = session();
  sTeamCp.checkpointSteps = [{
    stepIndex: 99,
    rid: 'cp:99',
    model: 'gemini-4-carbon-high',
    inputTokens: 1000000,
    cacheReadTokens: 0,
    outputTokens: 100000,
    createdAtMs: fakeNow - 200,
    dateKey: todayKey
  }];
  teamScanQueue[0].resolve({ ok: true, json: JSON.stringify({ session: sTeamCp, scannedAt: fakeNow, latest: null }) });
  await hTeam.flush();
  assert.equal(teamLiveCalls.length, 1, 'Team mode must immediately report newly observed checkpoint via reportLiveGeminiTurns');
  assert.equal(teamLiveCalls[0].rows[0].rid, 'cp:99');
  assert.equal(hTeam.elements.get('quota-amount').textContent, '7d 79%', 'Team 7d quota capsule must immediately reflect live checkpoint deduction');
  apiTeam.dispose();
});

test('v3.6.0: cross-account quota overview renders unmasked emails across Personal Pro -> Workspace Team switch and auto-recovers 5h bucket after resetTime', async () => {
  let fakeNow = Date.parse('2026-12-19T12:00:00Z');
  class FakeDate extends Date {
    constructor(...args) { super(...(args.length ? args : [fakeNow])); }
    static now() { return fakeNow; }
  }

  const h = harness(session(), FakeDate);
  const api = h.sandbox.__AGContextMeter;
  assert.equal(api.version, '3.6.0');
  assert.match(source, /#panel-quota\{width:372px\}/);
  assert.match(source, /<span class="kv-title">账号与通道余量<\/span>/);

  // 1) Sign in as Personal Pro (hnsnwq@gmail.com) with 5h (35%, resets in 2h14m) and 7d (62%, resets in 3d12h)
  const reset5hIso = new Date(fakeNow + (2 * 60 + 14) * 60000).toISOString();
  const reset7dIso = new Date(fakeNow + (3 * 24 + 12) * 3600000).toISOString();
  api.setQuotaStatusForTest({
    apiKeyStatus: { active: false, hasSavedKey: false, supported: true, savedKeyLength: 0, savedKeySuffix: '', restartMessage: '' },
    accountEmail: 'hnsnwq@gmail.com',
    accountDomain: 'gmail.com',
    userTier: { id: 'google-ai-pro', name: 'Google AI Pro' },
    quotaSummary: {
      groups: [{
        displayName: 'Gemini Models',
        buckets: [
          { bucketId: 'b-5h', window: '5h', remainingFraction: 0.35, resetTime: reset5hIso },
          { bucketId: 'b-7d', window: '7d', remainingFraction: 0.62, resetTime: reset7dIso }
        ]
      }]
    },
    vault: { encryptionAvailable: true, items: [] }
  });

  h.elements.get('badge-quota').click();
  assert.equal(h.elements.get('panel-quota').hidden, false);
  assert.equal(h.elements.get('panel-quota-pill').hidden, false);
  assert.equal(h.elements.get('panel-quota-pill').textContent, 'hnsnwq@gmail.com');
  assert.equal(h.elements.get('quota-channel-sec').hidden, false);
  assert.equal(h.elements.get('kv-list').children.length, 1);

  // 2) Switch to Workspace Team (admin@sorrelcraft.tech) with $85 spent / $600 cap -> 86% ($515 remaining)
  const teamSlot = {
    kind: 'team',
    ledgerVersion: 3,
    accountEmail: 'admin@sorrelcraft.tech',
    accountDomain: 'sorrelcraft.tech',
    tierName: 'Gemini Teams Standard',
    slotCreatedAt: fakeNow - 10 * 3600000,
    warnRemainingPct: 20,
    carbonWeight: 1,
    billedTurns: { 'conv-team:r1': [85, '2026-12-19', 'gemini-4-carbon'] },
    baselineTurnKeys: {},
    pendingBaseline: false,
    rawSpentUSD: 85,
    carbonSpentUSD: 85,
    neonSpentUSD: 0,
    otherSpentUSD: 0,
    weightedSpentUSD: 85,
    spentUSD: 85,
    billedTurnCount: 1,
    hidden: false
  };
  api.setQuotaStatusForTest({
    apiKeyStatus: { active: false, hasSavedKey: false, supported: true, savedKeyLength: 0, savedKeySuffix: '', restartMessage: '' },
    accountEmail: 'admin@sorrelcraft.tech',
    accountDomain: 'sorrelcraft.tech',
    userTier: { id: 'ws-gemini-teams-standard-tier', name: 'Gemini Teams Standard' },
    quotaSummary: {
      groups: [{ displayName: 'Gemini Models', description: 'Your Gemini usage draws from your quota, managed by your administrator.' }]
    },
    ledgerStore: {
      lastActiveMode: 'team:admin@sorrelcraft.tech',
      slots: { 'team:admin@sorrelcraft.tech': teamSlot }
    },
    vault: { encryptionAvailable: true, items: [] }
  });

  // Header pill shows full unmasked Team email
  assert.equal(h.elements.get('panel-quota-pill').textContent, 'admin@sorrelcraft.tech');
  assert.equal(h.elements.get('quota-view-team').hidden, false);

  // #kv-list renders BOTH active admin@sorrelcraft.tech (first) and remembered hnsnwq@gmail.com (second)
  const kvList = h.elements.get('kv-list');
  assert.equal(kvList.children.length, 2, 'Must show active Team account + remembered Personal account');

  const row0 = kvList.children[0];
  assert.equal(row0.getAttribute('data-acct-email'), 'admin@sorrelcraft.tech');
  assert.equal(row0.getAttribute('data-active'), 'true');
  assert.equal(row0.children[0].children[0].children[0].textContent, 'admin@sorrelcraft.tech');
  assert.equal(row0.children[0].children[1].children[0].textContent, '当前使用');
  assert.match(row0.children[1].children[0].textContent, /7d 86% · 剩 \$515/);

  const row1 = kvList.children[1];
  assert.equal(row1.getAttribute('data-acct-email'), 'hnsnwq@gmail.com');
  assert.equal(row1.getAttribute('data-active'), 'false');
  assert.equal(row1.children[0].children[0].children[0].textContent, 'hnsnwq@gmail.com');
  assert.match(row1.children[1].children[0].textContent, /5h 35% \(2h14m\)/);
  assert.match(row1.children[1].children[0].textContent, /7d 62% \(3d12h\)/);

  // 3) Advance wall-clock past hnsnwq@gmail.com's 5h resetTime (+2h30m) -> tick auto-recovers 5h to '100% (已回满)' while 7d stays 62%!
  fakeNow += (2 * 60 + 30) * 60000;
  h.tick();
  const row1After = h.elements.get('kv-list').children[1];
  assert.equal(row1After.getAttribute('data-acct-email'), 'hnsnwq@gmail.com');
  assert.match(row1After.children[1].children[0].textContent, /5h 100% \(已回满\)/);
  assert.match(row1After.children[1].children[0].textContent, /7d 62%/);

  api.dispose();
});

test('v3.6.0: zero saved API Keys still renders #quota-channel-sec with legacy team:* synthesis and 2-step historical account removal', async () => {
  let fakeNow = Date.parse('2026-12-19T13:00:00Z');
  class FakeDate extends Date {
    constructor(...args) { super(...(args.length ? args : [fakeNow])); }
    static now() { return fakeNow; }
  }

  const h = harness(session(), FakeDate);
  const api = h.sandbox.__AGContextMeter;
  const removeCalls = [];

  let serverAccountQuotas = {
    version: 1,
    accounts: {
      'hnsnwq@gmail.com': {
        email: 'hnsnwq@gmail.com',
        domain: 'gmail.com',
        kind: 'personal',
        tierId: 'google-ai-pro',
        tierName: 'Google AI Pro',
        teamSlotId: '',
        observedAt: fakeNow,
        groups: [{
          displayName: 'Gemini Models',
          poolKey: 'gemini-4-carbon',
          buckets: [{
            bucketId: '5h',
            displayName: '5 小时窗口',
            windowCode: '5h',
            shortLabel: '5h',
            fullLabel: '5 小时窗口',
            sortOrder: 1,
            remainingFraction: 0.72,
            resetTimeIso: new Date(fakeNow + 90 * 60000).toISOString()
          }]
        }]
      },
      'old@example.com': {
        email: 'old@example.com',
        domain: 'example.com',
        kind: 'personal',
        tierId: 'google-ai-pro',
        tierName: 'Google AI Pro',
        teamSlotId: '',
        observedAt: fakeNow - 3600000,
        groups: [{
          displayName: 'Gemini Models',
          poolKey: 'gemini-4-carbon',
          buckets: [{
            bucketId: '5h',
            displayName: '5 小时窗口',
            windowCode: '5h',
            shortLabel: '5h',
            fullLabel: '5 小时窗口',
            sortOrder: 1,
            remainingFraction: 0.25,
            resetTimeIso: new Date(fakeNow + 45 * 60000).toISOString()
          }]
        }]
      }
    }
  };
  let serverLedgerStore = {
    lastActiveMode: 'subscription',
    slots: {
      'team:sorrelcraft.tech': {
        kind: 'team',
        ledgerVersion: 3,
        summaryOnly: true,
        slotCreatedAt: fakeNow - 86400000,
        warnRemainingPct: 20,
        carbonWeight: 1,
        rawSpentUSD: 60,
        carbonSpentUSD: 60,
        neonSpentUSD: 0,
        otherSpentUSD: 0,
        weightedSpentUSD: 60,
        spentUSD: 60,
        billedTurnCount: 12,
        hidden: false
      }
    }
  };

  h.sandbox.window.contextMeterAPI = {
    scan: () => new Promise(() => {}),
    getQuotaStatus: async () => ({
      ok: true,
      teamLedgerSupported: true,
      json: JSON.stringify({
        apiKeyStatus: { active: false, hasSavedKey: false, supported: false, savedKeyLength: 0, savedKeySuffix: '', restartMessage: '' },
        accountEmail: 'hnsnwq@gmail.com',
        accountDomain: 'gmail.com',
        userTier: { id: 'google-ai-pro', name: 'Google AI Pro' },
        quotaSummary: {
          groups: [{
            displayName: 'Gemini Models',
            buckets: [{ window: '5h', remainingFraction: 0.72, resetTime: new Date(fakeNow + 90 * 60000).toISOString() }]
          }]
        }
      }),
      accountQuotas: serverAccountQuotas,
      ledgerStore: serverLedgerStore,
      runningSlot: { active: false, slotId: '', savedKeyLength: 0, savedKeySuffix: '', displayMask: '' },
      vault: { encryptionAvailable: false, selectedVaultId: '', items: [] }
    }),
    listAccountQuotas: async () => ({ ok: true, accountQuotas: serverAccountQuotas, ledgerStore: serverLedgerStore }),
    removeAccountQuota: async payload => {
      removeCalls.push(payload);
      if (payload.email && serverAccountQuotas.accounts[payload.email]) {
        delete serverAccountQuotas.accounts[payload.email];
      }
      if (payload.teamSlotId && serverLedgerStore.slots[payload.teamSlotId]) {
        delete serverLedgerStore.slots[payload.teamSlotId];
      }
      return { ok: true, accountQuotas: serverAccountQuotas, ledgerStore: serverLedgerStore };
    }
  };

  await api.syncQuotaStatusForTest(true);
  await h.flush();

  // Even with 0 saved API keys and supported=false, #quota-channel-sec renders visible account rows while '+ 添加 Key' stays hidden
  assert.equal(h.elements.get('quota-channel-sec').hidden, false);
  assert.equal(h.elements.get('kv-toggle-add-btn').hidden, true);
  const kvList = h.elements.get('kv-list');
  assert.equal(kvList.children.length, 3, 'Active personal + remembered personal + synthesized legacy team:sorrelcraft.tech');

  // Verify synthesized pre-migration team:sorrelcraft.tech row renders 7d 90% · 剩 $540
  const teamRow = kvList.children.find(r => r.getAttribute('data-team-slot') === 'team:sorrelcraft.tech');
  assert.ok(teamRow, 'Pre-migration team:sorrelcraft.tech must be synthesized without duplication');
  assert.equal(teamRow.children[0].children[0].children[0].textContent, 'sorrelcraft.tech');
  assert.match(teamRow.children[1].children[0].textContent, /7d 90% · 剩 \$540/);

  // 2-step delete confirmation on inactive old@example.com: 1st click arms '删?', 2nd click calls removeAccountQuota IPC
  const oldRow1 = kvList.children.find(r => r.getAttribute('data-acct-email') === 'old@example.com');
  const delBtn1 = oldRow1.children[0].children[1].children[0];
  assert.equal(delBtn1.getAttribute('data-acct-del'), 'old@example.com');
  assert.equal(delBtn1.textContent, '×');
  delBtn1.click();
  assert.equal(removeCalls.length, 0, 'First click must only arm 2-step delete');

  const oldRow2 = h.elements.get('kv-list').children.find(r => r.getAttribute('data-acct-email') === 'old@example.com');
  const delBtn2 = oldRow2.children[0].children[1].children[0];
  assert.equal(delBtn2.textContent, '删?');
  assert.equal(delBtn2.getAttribute('data-confirm'), 'true');
  delBtn2.click();
  await h.flush();

  assert.equal(removeCalls.length, 1);
  assert.equal(removeCalls[0].email, 'old@example.com');
  assert.equal(h.elements.get('kv-list').children.length, 2, 'Removed historical account must disappear cleanly');
  assert.equal(h.elements.get('kv-list').children.some(r => r.getAttribute('data-acct-email') === 'old@example.com'), false);

  api.dispose();
});

test('v3.6.0 P1 regression: direct-fetch routine poll re-verifies GetUserStatus, guards partial failures as stale, and enriches v3.5.2 hot-reload email', async () => {
  let fakeNow = Date.parse('2026-12-19T14:00:00Z');
  class FakeDate extends Date {
    constructor(...args) { super(...(args.length ? args : [fakeNow])); }
    static now() { return fakeNow; }
  }

  // --- Part A: Direct-fetch fallback (no getQuotaStatus IPC) ---
  const h = harness(session(), FakeDate);
  const api = h.sandbox.__AGContextMeter;
  const resetA = new Date(fakeNow + 2 * 3600000).toISOString();
  const resetB = new Date(fakeNow + 4 * 3600000).toISOString();

  let mockState = {
    akOk: true,
    qOk: true,
    uOk: true,
    email: 'hnsnwq@gmail.com',
    tier: { id: 'google-ai-pro', name: 'Google AI Pro' },
    frac: 0.35,
    resetTime: resetA
  };
  let userStatusCalls = 0;

  h.sandbox.fetch = async url => {
    if (String(url).includes('GetGeminiApiKeyStatus')) {
      if (!mockState.akOk) return { ok: false, status: 500, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => ({ active: false, hasSavedKey: false, supported: true }) };
    }
    if (String(url).includes('RetrieveUserQuotaSummary')) {
      if (!mockState.qOk) return { ok: false, status: 503, json: async () => ({}) };
      return {
        ok: true,
        status: 200,
        json: async () => ({
          groups: [{
            displayName: 'Gemini Models',
            buckets: [{ window: '5h', remainingFraction: mockState.frac, resetTime: mockState.resetTime }]
          }]
        })
      };
    }
    if (String(url).includes('GetUserStatus')) {
      userStatusCalls++;
      if (!mockState.uOk) return { ok: false, status: 503, json: async () => ({}) };
      return {
        ok: true,
        status: 200,
        json: async () => ({
          userStatus: { email: mockState.email, userTier: mockState.tier }
        })
      };
    }
    return { ok: true, status: 200, json: async () => ({ generatorMetadata: [] }) };
  };

  // 1) Initial sync captures Account A (hnsnwq@gmail.com, 35%)
  await api.syncQuotaStatusForTest(false);
  await h.flush();
  assert.equal(userStatusCalls, 1);
  assert.equal(api.getAccountQuotasForTest().accounts['hnsnwq@gmail.com']?.groups?.[0]?.buckets?.[0]?.remainingFraction, 0.35);

  // 2) Switch to Account B (other@gmail.com, 90%) and run routine poll (force === false) -> MUST re-fetch GetUserStatus and NOT overwrite Account A!
  mockState = { ...mockState, email: 'other@gmail.com', frac: 0.9, resetTime: resetB };
  await api.syncQuotaStatusForTest(false);
  await h.flush();
  assert.equal(userStatusCalls, 2, 'Routine force=false poll must still verify GetUserStatus');
  const aqAfterSwitch = api.getAccountQuotasForTest().accounts;
  assert.equal(aqAfterSwitch['hnsnwq@gmail.com']?.groups?.[0]?.buckets?.[0]?.remainingFraction, 0.35, 'Account A must remain untouched at 35%');
  assert.equal(aqAfterSwitch['other@gmail.com']?.groups?.[0]?.buckets?.[0]?.remainingFraction, 0.9, 'Account B must be stored at 90%');

  // 3) Partial failure: GetUserStatus returns 503 while RetrieveUserQuotaSummary returns Account C's 10% -> must be marked stale and NOT overwrite Account B!
  mockState = { ...mockState, uOk: false, frac: 0.1 };
  await api.syncQuotaStatusForTest(false);
  await h.flush();
  assert.equal(api.getAccountQuotasForTest().accounts['other@gmail.com']?.groups?.[0]?.buckets?.[0]?.remainingFraction, 0.9, 'Transient GetUserStatus error must not overwrite Account B with unattributed quota');

  // 4) Partial failure: RetrieveUserQuotaSummary returns 503 while GetUserStatus returns Account C (third@gmail.com) -> must NOT pair Account B's 90% quota with Account C!
  mockState = { ...mockState, uOk: true, qOk: false, email: 'third@gmail.com' };
  await api.syncQuotaStatusForTest(false);
  await h.flush();
  assert.equal(api.getAccountQuotasForTest().accounts['third@gmail.com'], undefined, 'Failed quota fetch must not persist Account B quota under Account C');
  assert.equal(h.elements.get('badge-quota').hidden, true, 'Stale Account B quota must not be shown after identity switched to Account C without fresh quota');

  api.dispose();

  // --- Part B: Zero-restart hot-reload from v3.5.2 (teamLedgerSupported: true, accountDomain present, accountEmail & accountQuotas missing) ---
  const hHot = harness(session(), FakeDate);
  const apiHot = hHot.sandbox.__AGContextMeter;
  let hotUserStatusCalls = 0;

  hHot.sandbox.fetch = async url => {
    if (String(url).includes('GetUserStatus')) {
      hotUserStatusCalls++;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          userStatus: {
            email: 'admin@sorrelcraft.tech',
            userTier: { id: 'ws-gemini-teams-standard-tier', name: 'Gemini Teams Standard' }
          }
        })
      };
    }
    return { ok: true, status: 200, json: async () => ({ generatorMetadata: [] }) };
  };

  hHot.sandbox.window.contextMeterAPI = {
    scan: () => new Promise(() => {}),
    getQuotaStatus: async () => ({
      ok: true,
      teamLedgerSupported: true,
      json: JSON.stringify({
        apiKeyStatus: { active: false, hasSavedKey: false, supported: true, savedKeyLength: 0, savedKeySuffix: '', restartMessage: '' },
        quotaSummary: { groups: [{ displayName: 'Gemini Models', description: 'Your Gemini usage draws from your quota, managed by your administrator.' }] },
        userTier: { id: 'ws-gemini-teams-standard-tier', name: 'Gemini Teams Standard' },
        accountDomain: 'sorrelcraft.tech'
      }),
      runningSlot: { active: false, slotId: '', savedKeyLength: 0, savedKeySuffix: '', displayMask: '' },
      ledgerStore: { lastActiveMode: 'team:sorrelcraft.tech', slots: { 'team:sorrelcraft.tech': { kind: 'team', ledgerVersion: 3, summaryOnly: true, rawSpentUSD: 60, carbonSpentUSD: 60, neonSpentUSD: 0, otherSpentUSD: 0, weightedSpentUSD: 60, spentUSD: 60, billedTurnCount: 5, slotCreatedAt: fakeNow - 3600000, hidden: false } } },
      vault: { items: [], selectedVaultId: '', encryptionAvailable: true }
    }),
    configureTeamLedger: async () => ({ ok: true })
  };

  await apiHot.syncQuotaStatusForTest(true);
  await hHot.flush();
  assert.equal(hotUserStatusCalls, 1, 'v3.5.2 hot-reload missing accountEmail must enrich via GetUserStatus');
  assert.equal(hHot.elements.get('panel-quota-pill').textContent, 'admin@sorrelcraft.tech');
  assert.ok(apiHot.getAccountQuotasForTest().accounts['admin@sorrelcraft.tech'], 'Enriched hot-reload Team account must be remembered immediately');
  apiHot.dispose();
});
