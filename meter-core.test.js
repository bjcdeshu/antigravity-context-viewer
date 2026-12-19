const { test } = require('node:test');
const assert = require('node:assert/strict');
const { summarize, analyzeSteps, measure } = require('./meter-core');
const entry = (usage, context = {}) => ({ chatModel: { usage, chatStartMetadata: { contextWindowMetadata: context } } });
const exceeded = 'INVALID_ARGUMENT (code 400): The input token count exceeds the maximum number of tokens allowed 1048576.';
test('cache counted once, thinking not counted twice, backend budget preserved', () => {
  const d = summarize(entry({ inputTokens: '1000', cacheReadTokens: '8000', outputTokens: '1000', thinkingOutputTokens: '500' }, { maxContextTokens: 256000 }));
  assert.equal(d.actual, 10000); assert.equal(d.budget, 256000); assert.equal(d.serviceLimit, null); assert.equal(d.percent, 10000 / 256000 * 100);
});
test('failed upload with 127117 estimate overrides a previous successful retry and suppresses percent', () => {
  const d = entry({ inputTokens: 9000 }, { estimatedTokensUsed: 127117, maxContextTokens: 256000 });
  d.chatModel.retryInfos = [{ usage: { inputTokens: 9000 } }, { error: exceeded, usage: { model: 'gemini' } }];
  const s = summarize(d);
  assert.equal(s.exceeded, true); assert.equal(s.actual, null); assert.equal(s.estimate, 127117); assert.equal(s.serviceLimit, 1048576); assert.equal(s.percent, null); assert.equal(s.status, 'exceeded');
});
test('estimated input never produces a safe remaining percent or invented million limit', () => {
  const s = summarize(entry({}, { estimatedTokensUsed: 127117 }));
  assert.equal(s.percent, null); assert.equal(s.budget, null); assert.equal(s.serviceLimit, null); assert.equal(s.status, 'estimated');
});
test('output only is not evidence for full input context', () => assert.equal(summarize(entry({ outputTokens: 100 })).actual, null));
test('model without chat metadata remains unknown', () => assert.equal(summarize({}), null));
test('canonical upload and inline preview are not counted as separate attachments', () => {
  const s = analyzeSteps([{ userInput: { userResponse: 'hello', items: [{ text: 'hello', media: { mimeType: 'image/png', inlineData: 'preview' } }], media: [{ uri: 'C:/a.xlsx', mimeType: 'application/xlsx', description: 'a.xlsx' }] } }]);
  assert.equal(s.media.length, 1); assert.equal(s.groups.user.chars, 5);
});
test('full history keeps old messages and repeated upload occurrences; duplicate rendered reply counted once', () => {
  const media = [{ uri: 'C:/a.xlsx', mimeType: 'application/xlsx' }];
  const s = analyzeSteps([{ userInput: { userResponse: 'one', media } }, { plannerResponse: { response: 'answer', modifiedResponse: 'answer', thinking: 'thought' } }, { checkpoint: { sessionSummary: 'summary' } }, { userInput: { userResponse: 'two', media } }, { generic: { result: 'tool output' } }]);
  assert.equal(s.groups.user.chars, 6); assert.equal(s.groups.assistant.chars, 6); assert.equal(s.media[0].references, 2); assert.equal(s.groups.summaries.chars, 7); assert.ok(s.groups.tools.chars > 0);
});
test('old error cleared after later user/assistant steps', () => {
  const error = { errorMessage: { error: { shortError: exceeded } } };
  assert.ok(analyzeSteps([{ userInput: { userResponse: 'a' } }, error]).currentError);
  assert.equal(analyzeSteps([error, { userInput: { userResponse: 'b' } }]).currentError, null);
});
test('Chinese and non-BMP Unicode characters measured without treating binary byte sizes as tokens', () => {
  const s = measure('中文😀0'); assert.equal(s.chars, 4); assert.equal(s.bytes, 11); assert.ok(s.high >= s.low);
});
test('model output speed and duration calculated accurately from timeToFirstToken and streamingDuration', () => {
  const d = summarize({
    chatModel: {
      timeToFirstToken: '8.395092700s',
      streamingDuration: '12.902455200s',
      usage: {
        inputTokens: '4335',
        outputTokens: '2388',
        thinkingOutputTokens: '1260',
        responseOutputTokens: '1128'
      }
    }
  });
  assert.ok(d.speed);
  assert.equal(d.speed.duration, 21.30);
  assert.equal(d.speed.ttft, 8.40);
  assert.equal(d.speed.streamingSec, 12.90);
  assert.equal(d.speed.outputTokens, 2388);
  assert.equal(d.speed.thinkingTokens, 1260);
  assert.equal(d.speed.responseTokens, 1128);
  assert.equal(d.speed.tps, 112.1);
  assert.equal(d.speed.streamingTps, 185.1);
});

test('inline attachments and images are fully counted and parsed instead of unknown', async () => {
  const { scanFiles } = require('./meter-collector');
  const zlib = require('zlib');
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(100, 0); ihdr.writeUInt32BE(80, 4);
  ihdr[8] = 8; ihdr[9] = 2;
  const idat = zlib.deflateSync(Buffer.alloc(80 * (100 * 3 + 1)));
  const pngBuf = Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    Buffer.from([0, 0, 0, 13]), Buffer.from('IHDR'), ihdr, Buffer.alloc(4),
    Buffer.from([0, 0, 0, idat.length]), Buffer.from('IDAT'), idat, Buffer.alloc(4),
    Buffer.from([0, 0, 0, 0]), Buffer.from('IEND'), Buffer.alloc(4)
  ]);
  const base64Png = pngBuf.toString('base64');

  const s = analyzeSteps([
    {
      plannerResponse: {
        response: 'generated file',
        attachment: {
          mimeType: 'image/png',
          description: 'result.png',
          inlineData: { data: base64Png, mimeType: 'image/png' }
        }
      }
    }
  ]);

  assert.equal(s.media.length, 1);
  assert.equal(s.media[0].name, 'result.png');
  assert.ok(s.media[0].inlineData);

  const scanned = await scanFiles(s.media);
  assert.equal(scanned.length, 1);
  assert.equal(scanned[0].status, 'parsed');
  assert.equal(scanned[0].width, 100);
  assert.equal(scanned[0].height, 80);
  assert.equal(scanned[0].low, 258);
  assert.deepEqual(scanned[0].unknownParts, []);
});

test('parsePlannerStepLine only counts real PLANNER_RESPONSE steps and ignores tool/code lines containing input_tokens', () => {
  const { parsePlannerStepLine } = require('./meter-collector');

  // 1) Valid PLANNER_RESPONSE line
  const validLine = JSON.stringify({
    type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
    metadata: {
      created_at: '2026-10-20T10:00:00Z',
      token_usage: { input_tokens: 1200, output_tokens: 300, cache_read_tokens: 8500 }
    },
    plannerResponse: {
      response: 'Here is some code mentioning "input_tokens": 99999999'
    }
  });
  const parsed = parsePlannerStepLine(validLine);
  assert.deepEqual(parsed, {
    createdAt: '2026-10-20T10:00:00Z',
    input: 1200,
    output: 300,
    cache: 8500,
    total: 10000
  });

  // 2) Tool output (e.g. VIEW_FILE) reading meter-collector.js that mentions PLANNER_RESPONSE and "input_tokens": 5000000
  const toolLine = JSON.stringify({
    type: 'CORTEX_STEP_TYPE_VIEW_FILE',
    metadata: { created_at: '2026-10-20T10:01:00Z' },
    viewFile: {
      content: 'if (line.includes("PLANNER_RESPONSE")) { const x = {"input_tokens": 5000000, "output_tokens": 2000000}; }'
    }
  });
  assert.equal(parsePlannerStepLine(toolLine), null);

  // 3) PLANNER_RESPONSE step that has no token_usage in metadata, only code mentioning input_tokens in response text
  const plannerWithoutUsage = JSON.stringify({
    type: 'PLANNER_RESPONSE',
    metadata: { created_at: '2026-10-20T10:02:00Z' },
    plannerResponse: {
      response: 'Example JSON: {"input_tokens": 123456, "output_tokens": 654321}'
    }
  });
  assert.equal(parsePlannerStepLine(plannerWithoutUsage), null);

  // 4) PLANNER_RESPONSE step where metadata contains a string property mentioning input_tokens (no token_usage object)
  const metadataStringTrap = JSON.stringify({
    type: 'PLANNER_RESPONSE',
    metadata: {
      created_at: '2026-10-20T10:03:00Z',
      customNote: '{"input_tokens": 9999999, "output_tokens": 8888888}'
    }
  });
  assert.equal(parsePlannerStepLine(metadataStringTrap), null);

  // 5) Malformed/truncated streaming PLANNER_RESPONSE line at EOF containing input_tokens in thinking/tool_calls
  const truncatedStreamingLine = '{"type":"PLANNER_RESPONSE","created_at":"2026-10-20T10:04:00Z","thinking":"example \\"input_tokens\\": 77777777';
  assert.equal(parsePlannerStepLine(truncatedStreamingLine), null);
});

test('collectTokenHistory separates firstTokenDate from older .pb firstInstallDate, purges v1 archive inflation, and computes netTokens & cacheRatio', () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const { collectTokenHistory } = require('./meter-collector');

  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-meter-test-'));
  try {
    const agDir = path.join(tmpHome, '.gemini', 'antigravity');
    const convDir = path.join(agDir, 'conversations');
    const brainSub = path.join(agDir, 'brain', 'conv-1', '.system_generated', 'logs');
    fs.mkdirSync(convDir, { recursive: true });
    fs.mkdirSync(brainSub, { recursive: true });

    // Create an old .pb file from May 2026 (5 months before first token record)
    const pbFile = path.join(convDir, 'old-session.pb');
    fs.writeFileSync(pbFile, 'dummy');
    const mayDate = new Date('2026-05-15T08:00:00Z');
    fs.utimesSync(pbFile, mayDate, mayDate);

    // Create a legacy v1 archive with inflated fake data (no schemaVersion: 2)
    fs.writeFileSync(path.join(agDir, 'token_usage_archive_v1.json'), JSON.stringify({
      firstUseDate: '2026-05-15',
      dailyMap: {
        '2026-05-15': { total: 999999999, input: 999999999, output: 0, cache: 0, steps: 1 }
      }
    }));

    // Create transcript.jsonl with 1 real PLANNER_RESPONSE on 2026-10-20, 1 tool output false-positive trap,
    // and 1 truncated streaming line at the tail
    const transcriptPath = path.join(brainSub, 'transcript.jsonl');
    const partialTail = '{"step_index":3,"source":"MODEL","type":"PLANNER_RESPONSE","created_at":"2026-10-20T09:10:00Z","input_tokens":3000,"output_tokens":1000,"cache_read_tokens":6000,"thinking":"streaming';
    const lines = [
      JSON.stringify({
        type: 'CORTEX_STEP_TYPE_VIEW_FILE',
        metadata: { created_at: '2026-10-20T09:00:00Z' },
        viewFile: { content: 'PLANNER_RESPONSE "input_tokens": 88888888' }
      }),
      JSON.stringify({
        type: 'PLANNER_RESPONSE',
        metadata: {
          created_at: '2026-10-20T09:05:00Z',
          token_usage: { input_tokens: 2000, output_tokens: 500, cache_read_tokens: 7500 }
        }
      }),
      partialTail
    ];
    fs.writeFileSync(transcriptPath, lines.join('\n'));

    const res = collectTokenHistory({ homeDir: tmpHome, force: true });
    assert.equal(res.firstTokenDate, '2026-10-20');
    assert.equal(res.firstUseDate, '2026-10-20');
    assert.equal(res.firstInstallDate, '2026-05-15');
    assert.equal(res.summary.grandTotalTokens, 10000);
    assert.equal(res.summary.netTokens, 2500);
    assert.equal(res.summary.cacheRatio, 75);
    assert.equal(res.dailyMap['2026-05-15'], undefined);
    assert.equal(res.dailyMap['2026-10-20'].total, 10000);
    assert.equal(res.dailyMap['2026-10-20'].steps, 1);

    // Once the truncated tail line finishes writing, transcriptFileCache invalidates and counts the 2nd step
    const completedLines = [
      lines[0],
      lines[1],
      partialTail + ' done"}\n'
    ];
    fs.writeFileSync(transcriptPath, completedLines.join('\n'));
    const resAfterComplete = collectTokenHistory({ homeDir: tmpHome, force: true });
    assert.equal(resAfterComplete.summary.grandTotalTokens, 20000);
    assert.equal(resAfterComplete.summary.netTokens, 6500);
    assert.equal(resAfterComplete.dailyMap['2026-10-20'].total, 20000);
    assert.equal(resAfterComplete.dailyMap['2026-10-20'].steps, 2);
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('classifyRequestError distinguishes context deadline exceeded from context overflow and preserves previousValidContext on non-overflow errors', () => {
  const { classifyRequestError, calculateIntervalCost } = require('./meter-core');

  // 1) Go's "context deadline exceeded" is a network timeout, NOT context_overflow
  const deadlineErr = classifyRequestError('Post "https://daily-cloudcode-pa.googleapis.com/...": context deadline exceeded');
  assert.equal(deadlineErr.kind, 'network_error');
  assert.equal(deadlineErr.shortBadge, '网络故障');

  // 2) Quota exhausted with reset timer
  const quotaErr = classifyRequestError('RESOURCE_EXHAUSTED: MODEL_CAPACITY_EXHAUSTED. Quota reset after 2h15m30s');
  assert.equal(quotaErr.kind, 'quota_exhausted');
  assert.equal(quotaErr.shortBadge, '额度耗尽');
  assert.equal(quotaErr.resetDurationZh, '2 小时 15 分钟');

  // 3) summarize with previousValidContext retains context usage on non-overflow error, clears on overflow
  const prev = summarize(entry({ inputTokens: 80000, outputTokens: 2000 }, { maxContextTokens: 200000 }));
  assert.equal(prev.actual, 82000);

  const afterQuota = summarize({
    chatModel: {
      retryInfos: [{ error: 'RESOURCE_EXHAUSTED: Quota exhausted, reset after 1h20m' }]
    }
  }, { previousValidContext: prev });
  assert.equal(afterQuota.exceeded, false);
  assert.equal(afterQuota.status, 'quota_exhausted');
  assert.equal(afterQuota.actual, 82000);
  assert.equal(afterQuota.budget, 200000);
  assert.equal(afterQuota.errorClassification.shortBadge, '额度耗尽');

  const afterOverflow = summarize({
    chatModel: {
      retryInfos: [{ error: exceeded }]
    }
  }, { previousValidContext: prev });
  assert.equal(afterOverflow.exceeded, true);
  assert.equal(afterOverflow.actual, null);
  assert.equal(afterOverflow.percent, null);

  // 4) Interval cost aggregation
  const interval = calculateIntervalCost({
    '2026-11-01': { total: 1000000, input: 200000, output: 50000, cache: 750000, steps: 10 },
    '2026-11-02': { total: 2000000, input: 400000, output: 100000, cache: 1500000, steps: 20 }
  }, ['2026-11-01', '2026-11-02', '2026-11-03']);
  assert.equal(interval.totalTokens, 3000000);
  assert.equal(interval.netTokens, 750000);
  assert.equal(interval.cacheRatio, 75);
  assert.equal(interval.activeDays, 2);
  assert.equal(interval.activeDailyAverageTokens, 1500000);
  assert.ok(interval.totalCostUSD > 0);
});

test('v2.9.0: per-model pricing catalog, placeholder mapping, promo vs standard pricing modes, and session cost tracking', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const {
    normalizeModelFamily,
    resolveModelDisplayLabel,
    getModelRates,
    calculateTurnCost,
    calculateSessionCost,
    getDailyReferenceCost,
    calculateIntervalCost
  } = require('./meter-core');
  const { collectTokenHistoryAsync } = require('./meter-collector');

  // 1) Placeholder & display name resolution for v2.31.0 models
  assert.equal(normalizeModelFamily('MODEL_PLACEHOLDER_M437'), 'gemini-4-carbon');
  assert.equal(normalizeModelFamily('MODEL_PLACEHOLDER_M417'), 'gemini-4-argon');
  assert.equal(normalizeModelFamily('MODEL_PLACEHOLDER_M322'), 'gemini-3.1-pro');
  assert.equal(normalizeModelFamily('MODEL_PLACEHOLDER_M400'), 'claude-opus-5-5');
  assert.equal(resolveModelDisplayLabel('MODEL_PLACEHOLDER_M427'), 'Gemini 4 Carbon (High)');
  assert.equal(resolveModelDisplayLabel('MODEL_PLACEHOLDER_M437'), 'Gemini 4 Carbon (Medium)');
  assert.equal(resolveModelDisplayLabel('MODEL_PLACEHOLDER_M438'), 'Gemini 4 Carbon (Low)');

  // 2) Official Promo (actual) vs Standard Retail pricing & date window cutoff
  const argonPromo = getModelRates('Gemini 4 Argon (High)', { pricingMode: 'actual', dateKey: '2026-11-11' });
  const argonStd = getModelRates('Gemini 4 Argon (High)', { pricingMode: 'standard', dateKey: '2026-11-11' });
  const argonPostPromo = getModelRates('Gemini 4 Argon (High)', { pricingMode: 'actual', dateKey: '2027-01-15' });
  assert.ok(argonPromo.input < argonStd.input, 'Nov 2026 promo rate should be lower than standard retail rate');
  assert.equal(argonPostPromo.input, argonStd.input, 'After promo window expires, actual mode uses standard rate');

  // >200K long-context tiering on Gemini 3.1 Pro single turn
  const shortTurn = calculateTurnCost({ model: 'Gemini 3.1 Pro', input: 100000, cache: 50000, output: 2000, dateKey: '2026-11-11' }, { pricingMode: 'actual' });
  const longTurn = calculateTurnCost({ model: 'Gemini 3.1 Pro', input: 150000, cache: 100000, output: 2000, dateKey: '2026-11-11' }, { pricingMode: 'actual' });
  assert.ok(longTurn.costUSD > shortTurn.costUSD * 2, '>200K prompt tokens trigger longContext tier');
  assert.ok(longTurn.cacheSavedUSD > 0, 'Prompt cache savings are tracked accurately');

  // 3) Daily & Interval per-model attribution with residual unattributed fallback
  const rec = {
    total: 5000000,
    input: 800000,
    cache: 4000000,
    output: 200000,
    steps: 20,
    models: {
      'gemini-4-argon': { input: 500000, cache: 2500000, output: 120000, total: 3120000, steps: 12 },
      'gemini-4-carbon': { input: 200000, cache: 1000000, output: 60000, total: 1260000, steps: 6 }
    }
  };
  const dailyAct = getDailyReferenceCost(rec, { dateKey: '2026-11-11', pricingMode: 'actual' });
  const dailyStd = getDailyReferenceCost(rec, { dateKey: '2026-11-11', pricingMode: 'standard' });
  assert.ok(dailyStd.costUSD > dailyAct.costUSD);
  assert.ok(dailyAct.cacheSavedUSD > 0);
  assert.equal(dailyAct.models[0].modelKey, 'gemini-4-argon');
  assert.ok(dailyAct.models.some(m => m.modelKey === 'unattributed'), 'Residual unattributed tokens fall back cleanly');

  const aggAct = calculateIntervalCost({ '2026-11-11': rec }, ['2026-11-11'], { pricingMode: 'actual' });
  const aggStd = calculateIntervalCost({ '2026-11-11': rec }, ['2026-11-11'], { pricingMode: 'standard' });
  assert.ok(aggStd.totalCostUSD > aggAct.totalCostUSD);
  assert.equal(aggAct.models[0].shortLabel, 'Argon');

  // 4) Multi-turn Current Session cost calculation
  const sessCost = calculateSessionCost([
    { absIdx: 0, rawModel: 'Gemini 4 Carbon (High)', input: 20000, cache: 80000, output: 1500, dateKey: '2026-11-11' },
    { absIdx: 1, rawModel: 'Gemini 4 Carbon (High)', input: 15000, cache: 95000, output: 2500, dateKey: '2026-11-11' }
  ], { pricingMode: 'actual' });
  assert.equal(sessCost.turnsCount, 2);
  assert.ok(sessCost.totalCostUSD > sessCost.lastTurnCostUSD);
  assert.ok(sessCost.cacheSavedUSD > 0);
  assert.equal(sessCost.models[0].shortLabel, 'Carbon');

  // 5) collectTokenHistoryAsync ignores empty brain/<uuid> dirs without transcript.jsonl (no phantom dates)
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v29-test-'));
  try {
    const emptyUuidDir = path.join(tmpHome, '.gemini', 'antigravity', 'brain', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
    fs.mkdirSync(emptyUuidDir, { recursive: true });
    const activeLogDir = path.join(tmpHome, '.gemini', 'antigravity', 'brain', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '.system_generated', 'logs');
    fs.mkdirSync(activeLogDir, { recursive: true });
    fs.writeFileSync(path.join(activeLogDir, 'transcript.jsonl'), [
      JSON.stringify({
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        created_at: '2026-11-10T10:00:00Z',
        usage: { input_tokens: 4000, cache_read_tokens: 16000, output_tokens: 1000 }
      })
    ].join('\n'), 'utf8');

    const out = await collectTokenHistoryAsync({ homeDir: tmpHome, force: true });
    assert.equal(out.firstTokenDate, '2026-11-10');
    assert.deepEqual(Object.keys(out.dailyMap), ['2026-11-10']);
    assert.equal(out.summary.grandTotalTokens, 21000);
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('v3.0.0: Antigravity v2.31.2 models (Hydrogen & Orchestrator), dual modelId/placeholder quota lookup, and clean pool labels', () => {
  const {
    normalizeModelFamily,
    resolveModelDisplayLabel,
    resolveModelQuota,
    getModelRates,
    calculateTurnCost
  } = require('./meter-core');

  // 1) Gemini 4 Hydrogen (Low/Medium/High/XHigh) & Orchestrator (Carbon/Argon)
  assert.equal(normalizeModelFamily('MODEL_PLACEHOLDER_M525'), 'gemini-4-hydrogen');
  assert.equal(normalizeModelFamily('MODEL_PLACEHOLDER_M528'), 'gemini-4-hydrogen');
  assert.equal(normalizeModelFamily('MODEL_PLACEHOLDER_M526'), 'gemini-4-hydrogen');
  assert.equal(normalizeModelFamily('MODEL_PLACEHOLDER_M527'), 'gemini-4-hydrogen');
  assert.equal(resolveModelDisplayLabel('MODEL_PLACEHOLDER_M528'), 'Gemini 4 Hydrogen (XHigh)');
  assert.equal(normalizeModelFamily('MODEL_PLACEHOLDER_M667'), 'gemini-pro-orchestrator');
  assert.equal(normalizeModelFamily('gemini-pro-orchestrator'), 'gemini-pro-orchestrator');
  assert.equal(normalizeModelFamily('MODEL_PLACEHOLDER_M681'), 'gemini-pro-orchestrator-argon');
  assert.equal(normalizeModelFamily('gemini-pro-orchestrator-argon'), 'gemini-pro-orchestrator-argon');

  // 2) Hydrogen flat pricing ($1.50 / $0.075 / $7.50) & Orchestrator promo/retail rates
  const hydroAct = getModelRates('MODEL_PLACEHOLDER_M525', { pricingMode: 'actual', dateKey: '2026-11-13' });
  const hydroStd = getModelRates('Gemini 4 Hydrogen (High)', { pricingMode: 'standard', dateKey: '2026-11-13' });
  assert.equal(hydroAct.shortLabel, 'Hydrogen');
  assert.equal(hydroAct.input, 1.50);
  assert.equal(hydroAct.cacheRead, 0.075);
  assert.equal(hydroAct.output, 7.50);
  assert.equal(hydroStd.input, 1.50);

  const orchCarbonTurn = calculateTurnCost({
    rawModel: 'gemini-pro-orchestrator',
    input: 100000,
    cache: 400000,
    output: 10000,
    dateKey: '2026-11-13'
  }, { pricingMode: 'actual' });
  assert.equal(orchCarbonTurn.modelKey, 'gemini-pro-orchestrator');
  assert.equal(orchCarbonTurn.shortLabel, 'Orch-Carbon');
  assert.ok(orchCarbonTurn.costUSD > 0);

  const orchArgonRates = getModelRates('MODEL_PLACEHOLDER_M681', { pricingMode: 'standard', dateKey: '2026-11-13' });
  assert.equal(orchArgonRates.modelKey, 'gemini-pro-orchestrator-argon');
  assert.equal(orchArgonRates.shortLabel, 'Orch-Argon');
  assert.equal(orchArgonRates.input, 4.00);

  // 3) Dual modelId + placeholder quota resolution & removal of stale "(周限额)"
  const liveConfigs = [
    {
      label: 'Gemini 4 Carbon (High)',
      modelId: 'MODEL_PLACEHOLDER_M427',
      placeholder: 'MODEL_PLACEHOLDER_M427',
      quotaInfo: { remainingFraction: 0.8, resetTime: '2026-11-13T07:00:00Z' }
    },
    {
      label: 'Orchestrator (Carbon)',
      modelId: 'gemini-pro-orchestrator',
      placeholder: 'MODEL_PLACEHOLDER_M667',
      quotaInfo: { remainingFraction: 0.65, resetTime: '2026-11-13T07:00:00Z' }
    },
    {
      label: 'Gemini 4 Hydrogen (High)',
      modelId: 'MODEL_PLACEHOLDER_M525',
      placeholder: 'MODEL_PLACEHOLDER_M525',
      quotaInfo: { remainingFraction: 1, resetTime: '2026-11-13T07:00:00Z' }
    }
  ];
  assert.equal(resolveModelDisplayLabel('MODEL_PLACEHOLDER_M667', liveConfigs), 'Orchestrator (Carbon)');
  assert.equal(resolveModelDisplayLabel('gemini-pro-orchestrator', liveConfigs), 'Orchestrator (Carbon)');

  const qCarbon = resolveModelQuota('MODEL_PLACEHOLDER_M427', liveConfigs);
  assert.equal(qCarbon.poolName, 'Gemini 4 Carbon 配额');
  assert.ok(!qCarbon.poolName.includes('周限额'));

  const qOrch = resolveModelQuota('MODEL_PLACEHOLDER_M667', liveConfigs);
  assert.equal(qOrch.poolName, 'Orchestrator (Carbon) 配额');
  assert.equal(qOrch.remainingFraction, 0.65);

  const qHydro = resolveModelQuota('Gemini 4 Hydrogen (Low)', liveConfigs);
  assert.equal(qHydro.poolName, 'Gemini 4 Hydrogen 配额');
});

test('v3.0.0: native chatStartMetadata.tokenBreakdown, post-/compact activeBreakdown, compactionCount, and step dateKey', () => {
  // 1) summarize parses native server tokenBreakdown.groups and preserves it across non-overflow errors
  const metaWithBreakdown = {
    chatModel: {
      model: 'MODEL_PLACEHOLDER_M525',
      usage: { inputTokens: '3831', cacheReadTokens: '10000', outputTokens: '669' },
      chatStartMetadata: {
        contextWindowMetadata: {
          estimatedTokensUsed: 13831,
          maxContextTokens: 1000000,
          tokenBreakdown: {
            totalTokens: 13831,
            groups: [
              { name: 'system_prompt', type: 'TOKEN_TYPE_SYSTEM_PROMPT', numTokens: 6200 },
              { name: 'tools', type: 'TOKEN_TYPE_TOOLS', numTokens: 4800 },
              { name: 'chat_messages', type: 'TOKEN_TYPE_CHAT_MESSAGES', numTokens: 2831 }
            ]
          }
        }
      }
    }
  };
  const s1 = summarize(metaWithBreakdown);
  assert.equal(s1.rawModel, 'MODEL_PLACEHOLDER_M525');
  assert.equal(s1.model, 'Gemini 4 Hydrogen (High)');
  assert.deepEqual(s1.tokenBreakdown, {
    system: 6200,
    tools: 4800,
    messages: 2831,
    total: 13831,
    source: 'native'
  });

  const retryErr = summarize({
    chatModel: {
      retryInfos: [{ error: 'Post "https://api.example.com": context deadline exceeded' }]
    }
  }, { previousValidContext: s1 });
  assert.deepEqual(retryErr.tokenBreakdown, s1.tokenBreakdown);

  const overflowErr = summarize({
    chatModel: {
      retryInfos: [{ error: exceeded }]
    }
  }, { previousValidContext: s1 });
  assert.equal(overflowErr.tokenBreakdown, null);

  // 2) analyzeSteps tracks post-CHECKPOINT activeBreakdown, compactionCount, lastCompactionFreedTokens, and step/turn dateKey
  const steps = [
    {
      metadata: { createdAt: '2026-11-12T10:00:00Z' },
      userInput: { userResponse: 'A'.repeat(4000) }
    },
    {
      metadata: {
        createdAt: '2026-11-12T10:01:00Z',
        chatModel: { usage: { inputTokens: 42927, cacheReadTokens: 200000, outputTokens: 1500 } }
      },
      plannerResponse: { response: 'B'.repeat(4000), thinking: 'T'.repeat(2000) }
    },
    {
      metadata: { createdAt: '2026-11-13T02:00:00Z' },
      checkpoint: {
        includedStepIndexEnd: 2,
        sessionSummary: 'Compacted summary',
        userIntent: 'Continue after compact'
      }
    },
    {
      metadata: { createdAt: '2026-11-13T02:01:00Z' },
      userInput: { userResponse: 'short follow-up' }
    },
    {
      metadata: {
        createdAt: '2026-11-13T02:02:00Z',
        chatModel: { usage: { inputTokens: 3831, cacheReadTokens: 10000, outputTokens: 400 } }
      },
      plannerResponse: { response: 'concise reply', thinking: 'brief thought' }
    }
  ];

  const analyzed = analyzeSteps(steps);
  assert.equal(analyzed.compactionCount, 1);
  assert.equal(analyzed.lastCompactionFreedTokens, 242927 - 13831);
  assert.ok(analyzed.groups.user.chars > 4000, 'Cumulative session history preserved in groups');
  assert.ok(analyzed.activeBreakdown.userTokens > 0 && analyzed.activeBreakdown.userTokens < 50, 'activeBreakdown counts only post-checkpoint steps');
  assert.ok(analyzed.activeBreakdown.assistantTokens > 0 && analyzed.activeBreakdown.assistantTokens < 50);
  assert.ok(analyzed.activeBreakdown.thinkingTokens > 0 && analyzed.activeBreakdown.thinkingTokens < 50);
  assert.equal(analyzed.turns.length, 2);
  assert.equal(analyzed.turns[0].dateKey, '2026-11-12');
  assert.equal(analyzed.turns[1].dateKey, '2026-11-13');
  assert.equal(analyzed.stepDates[0].dateKey, '2026-11-12');
  assert.equal(analyzed.stepDates[4].dateKey, '2026-11-13');
  assert.equal(analyzed.turnDateByKey['step:0'], '2026-11-12');
  assert.equal(analyzed.turnDateByKey['step:4'], '2026-11-13');

  // External generatorMetadata fallback when GetCascadeTrajectorySteps omits inline usage
  const stepsNoInlineUsage = steps.map(s => {
    const clone = JSON.parse(JSON.stringify(s));
    if (clone.metadata) delete clone.metadata.chatModel;
    return clone;
  });
  const analyzedFromGm = analyzeSteps(stepsNoInlineUsage, {
    generatorMetadata: [
      { stepIndices: [1], chatModel: { usage: { inputTokens: 42927, cacheReadTokens: 200000, outputTokens: 1500 } } },
      { stepIndices: [4], chatModel: { usage: { inputTokens: 3831, cacheReadTokens: 10000, outputTokens: 400 } } }
    ]
  });
  assert.equal(analyzedFromGm.compactionCount, 1);
  assert.equal(analyzedFromGm.lastCompactionFreedTokens, 242927 - 13831);
});

test('v3.0.0: purges stale archive oldModels.unattributed poisoning without scaling shrinkage and migrates v2 attribution cache', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { collectTokenHistory } = require('./meter-collector');

  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v3-poison-'));
  try {
    const agDir = path.join(tmpHome, '.gemini', 'antigravity');
    const logDir = path.join(agDir, 'brain', 'conv-hydro-1', '.system_generated', 'logs');
    fs.mkdirSync(logDir, { recursive: true });

    // Total on 2026-11-13 is 3,840,000 tokens (1,000,000 Argon + 2,840,000 Hydrogen)
    fs.writeFileSync(path.join(logDir, 'transcript.jsonl'), [
      JSON.stringify({
        type: 'PLANNER_RESPONSE',
        metadata: {
          created_at: '2026-11-13T01:00:00Z',
          token_usage: { input_tokens: 100000, cache_read_tokens: 850000, output_tokens: 50000 }
        }
      }),
      JSON.stringify({
        type: 'PLANNER_RESPONSE',
        metadata: {
          created_at: '2026-11-13T02:00:00Z',
          token_usage: { input_tokens: 400000, cache_read_tokens: 2400000, output_tokens: 40000 }
        }
      })
    ].join('\n'), 'utf8');

    // Poisoned v2.9.0 archive where Hydrogen was persisted under oldModels.unattributed
    fs.writeFileSync(path.join(agDir, 'token_usage_archive_v3.json'), JSON.stringify({
      schemaVersion: 3,
      firstInstallDate: '2026-11-13',
      firstTokenDate: '2026-11-13',
      dailyMap: {
        '2026-11-13': {
          total: 3840000,
          input: 500000,
          cache: 3250000,
          output: 90000,
          steps: 2,
          models: {
            'gemini-4-argon': { input: 100000, cache: 850000, output: 50000, total: 1000000, steps: 1 },
            unattributed: { input: 400000, cache: 2400000, output: 40000, total: 2840000, steps: 1 }
          }
        }
      }
    }), 'utf8');

    // Schema v2 legacy attribution cache containing raw placeholder MODEL_PLACEHOLDER_M525
    const legacyV1Path = path.join(agDir, 'model_attribution_cache_v1.json');
    const v3CachePath = path.join(agDir, 'model_attribution_cache_v3.json');
    const legacyV1Raw = JSON.stringify({
      schemaVersion: 2,
      conversations: {
        'conv-hydro-1': {
          tSize: 100,
          tMtime: 1000,
          items: [
            ['rid-1', 'MODEL_PLACEHOLDER_M417', '2026-11-13', 100000, 850000, 50000],
            ['rid-2', 'MODEL_PLACEHOLDER_M525', '2026-11-13', 400000, 2400000, 40000]
          ]
        }
      }
    });
    fs.writeFileSync(legacyV1Path, legacyV1Raw, 'utf8');

    const res = collectTokenHistory({ homeDir: tmpHome, force: true });
    const dayModels = res.dailyMap['2026-11-13'].models;
    assert.equal(dayModels.unattributed, undefined, 'Stale unattributed bucket must be stripped from mergedModels');
    assert.equal(dayModels['gemini-4-argon'].total, 1000000, 'Argon tokens must not be scaled down');
    assert.equal(dayModels['gemini-4-hydrogen'].total, 2840000, 'Hydrogen tokens must be attributed at 100% scale');

    // Verify model_attribution_cache_v3.json is created while legacy model_attribution_cache_v1.json remains untouched
    assert.equal(fs.existsSync(v3CachePath), true, 'model_attribution_cache_v3.json must be created');
    const v3Saved = JSON.parse(fs.readFileSync(v3CachePath, 'utf8'));
    assert.equal(v3Saved.schemaVersion, 3);
    assert.equal(v3Saved.conversations['conv-hydro-1'].needsV3Rescan, true, 'needsV3Rescan preserved until live LS rescan');
    assert.equal(fs.readFileSync(legacyV1Path, 'utf8'), legacyV1Raw, 'legacy model_attribution_cache_v1.json must remain untouched');

    // Simulate un-restarted v2.9.0 main process clobbering v1 cache + poisoning archive_v3 with unattributed & shrunk Hydrogen
    fs.writeFileSync(legacyV1Path, JSON.stringify({
      schemaVersion: 2,
      conversations: {
        'conv-hydro-1': {
          tSize: 100,
          tMtime: 1000,
          items: [
            ['rid-1', 'gemini-4-argon', '2026-11-13', 100000, 850000, 50000],
            ['rid-2', 'unattributed', '2026-11-13', 400000, 2400000, 40000]
          ]
        }
      }
    }), 'utf8');
    fs.writeFileSync(path.join(agDir, 'token_usage_archive_v3.json'), JSON.stringify({
      schemaVersion: 3,
      firstInstallDate: '2026-11-13',
      firstTokenDate: '2026-11-13',
      dailyMap: {
        '2026-11-13': {
          total: 3840000,
          input: 500000,
          cache: 3250000,
          output: 90000,
          steps: 2,
          models: {
            'gemini-4-argon': { input: 57000, cache: 487000, output: 28000, total: 572000, steps: 1 },
            'gemini-4-hydrogen': { input: 229000, cache: 1376000, output: 22000, total: 1627000, steps: 1 },
            unattributed: { input: 400000, cache: 2400000, output: 40000, total: 2840000, steps: 1 }
          }
        }
      }
    }), 'utf8');

    const resAfterV29Clobber = collectTokenHistory({ homeDir: tmpHome, force: true });
    const healedModels = resAfterV29Clobber.dailyMap['2026-11-13'].models;
    assert.equal(healedModels.unattributed, undefined);
    assert.equal(healedModels['gemini-4-argon'].total, 1000000);
    assert.equal(healedModels['gemini-4-hydrogen'].total, 2840000);
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('v3.0.0: /swarm + invoke_subagent + /btw session hierarchy, sessionRollups, topSessions, and zero dailyMap double-counting', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { collectTokenHistory } = require('./meter-collector');

  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v3-swarm-'));
  try {
    const agDir = path.join(tmpHome, '.gemini', 'antigravity');
    const writeTranscript = (convId, userText, inp, cac, out) => {
      const dir = path.join(agDir, 'brain', convId, '.system_generated', 'logs');
      fs.mkdirSync(dir, { recursive: true });
      const lines = [];
      if (userText) {
        lines.push(JSON.stringify({
          type: 'USER_INPUT',
          created_at: '2026-11-13T02:00:00Z',
          content: `<USER_REQUEST>${userText}</USER_REQUEST>`
        }));
      }
      lines.push(JSON.stringify({
        type: 'PLANNER_RESPONSE',
        metadata: {
          created_at: '2026-11-13T02:05:00Z',
          token_usage: { input_tokens: inp, cache_read_tokens: cac, output_tokens: out }
        }
      }));
      fs.writeFileSync(path.join(dir, 'transcript.jsonl'), lines.join('\n'), 'utf8');
    };

    // Root swarm session + 1 swarm worker + 1 direct subagent + 1 nested helper under swarm worker
    writeTranscript('root-conv-1111', '升级 Context Meter v3.0.0', 50000, 200000, 5000);
    writeTranscript('worker-conv-2222', 'You are ui-opus', 80000, 300000, 10000);
    writeTranscript('sub-conv-3333', 'Explore subagent', 20000, 50000, 2000);
    writeTranscript('helper-conv-4444', 'Nested verifier helper', 10000, 30000, 1000);

    // Standalone root session + 1 /btw side question
    writeTranscript('solo-conv-5555', '构建 Onyx 极简双主题热力图', 30000, 70000, 4000);
    writeTranscript('side-conv-6666', '顺便问一下 CSS 颜色变量', 5000, 10000, 500);

    // Link swarm members & subagents on disk
    const rootSys = path.join(agDir, 'brain', 'root-conv-1111', '.system_generated');
    fs.mkdirSync(path.join(rootSys, 'swarm'), { recursive: true });
    fs.writeFileSync(path.join(rootSys, 'swarm', 'members.json'), JSON.stringify({
      title: 'Context Meter v3.0 Swarm',
      members: {
        coordinator: { conversation_id: 'root-conv-1111', role: 'coordinator' },
        'ui-opus': { conversation_id: 'worker-conv-2222', role: 'worker' }
      }
    }), 'utf8');
    fs.mkdirSync(path.join(rootSys, 'subagents'), { recursive: true });
    fs.writeFileSync(path.join(rootSys, 'subagents', 'sub1.json'), JSON.stringify({
      conversationId: 'sub-conv-3333'
    }), 'utf8');

    const workerSubDir = path.join(agDir, 'brain', 'worker-conv-2222', '.system_generated', 'subagents');
    fs.mkdirSync(workerSubDir, { recursive: true });
    fs.writeFileSync(path.join(workerSubDir, 'helper1.json'), JSON.stringify({
      conversationId: 'helper-conv-4444'
    }), 'utf8');

    // Attribution cache v3 with per-conversation models & /btw sideQuestion link
    fs.writeFileSync(path.join(agDir, 'model_attribution_cache_v3.json'), JSON.stringify({
      schemaVersion: 3,
      conversations: {
        'root-conv-1111': { tSize: 1, tMtime: 1, items: [['r1', 'gemini-pro-orchestrator', '2026-11-13', 50000, 200000, 5000]] },
        'worker-conv-2222': { tSize: 1, tMtime: 1, items: [['r2', 'MODEL_PLACEHOLDER_M402', '2026-11-13', 80000, 300000, 10000]] },
        'sub-conv-3333': { tSize: 1, tMtime: 1, items: [['r3', 'MODEL_PLACEHOLDER_M525', '2026-11-13', 20000, 50000, 2000]] },
        'helper-conv-4444': { tSize: 1, tMtime: 1, items: [['r4', 'MODEL_PLACEHOLDER_M318', '2026-11-13', 10000, 30000, 1000]] },
        'solo-conv-5555': { tSize: 1, tMtime: 1, items: [['r5', 'MODEL_PLACEHOLDER_M525', '2026-11-13', 30000, 70000, 4000]] },
        'side-conv-6666': { tSize: 1, tMtime: 1, items: [['r6', 'MODEL_PLACEHOLDER_M318', '2026-11-13', 5000, 10000, 500]] }
      },
      trajectoryMeta: {
        titles: {},
        parentMap: {},
        sideQuestions: { 'side-conv-6666': 'solo-conv-5555' }
      }
    }), 'utf8');

    const out = collectTokenHistory({ homeDir: tmpHome, force: true });

    // Transitive childToRoot closure
    assert.equal(out.childToRoot['worker-conv-2222'], 'root-conv-1111');
    assert.equal(out.childToRoot['sub-conv-3333'], 'root-conv-1111');
    assert.equal(out.childToRoot['helper-conv-4444'], 'root-conv-1111');
    assert.equal(out.childToRoot['side-conv-6666'], 'solo-conv-5555');

    // Session rollup accuracy
    const swarmRollup = out.sessionRollups['root-conv-1111'];
    assert.ok(swarmRollup);
    assert.equal(swarmRollup.title, 'Context Meter v3.0 Swarm');
    assert.equal(swarmRollup.childCount, 3);
    assert.equal(swarmRollup.ownTokens, 255000);
    assert.equal(swarmRollup.childTokens, 390000 + 72000 + 41000);
    assert.equal(swarmRollup.totalTokens, 255000 + 390000 + 72000 + 41000);
    assert.ok(swarmRollup.childCostUSD > swarmRollup.ownCostUSD);
    assert.equal(Number((swarmRollup.ownCostUSD + swarmRollup.childCostUSD).toFixed(4)), swarmRollup.totalCostUSD);

    const soloRollup = out.sessionRollups['solo-conv-5555'];
    assert.ok(soloRollup);
    assert.equal(soloRollup.title, '构建 Onyx 极简双主题热力图');
    assert.equal(soloRollup.childCount, 1);
    assert.equal(soloRollup.totalTokens, 104000 + 15500);

    // Top Root Sessions & summary counts
    assert.equal(out.topSessions.length, 2);
    assert.equal(out.topSessions[0].rootId, 'root-conv-1111');
    assert.equal(out.topSessions[0].topModel, 'Opus 5.5');
    assert.equal(out.summary.rootSessionCount, 2);
    assert.equal(out.summary.subagentSessionCount, 4);

    // Zero double-counting in dailyMap / grandTotalTokens
    const expectedGrandTotal = 255000 + 390000 + 72000 + 41000 + 104000 + 15500;
    assert.equal(out.summary.grandTotalTokens, expectedGrandTotal);
    assert.equal(out.dailyMap['2026-11-13'].total, expectedGrandTotal);
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('v3.0.0: BaseWindow curtainView skipping in meter-main.js (no close hijack) and SHA-verified drift recovery in restore.js', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const crypto = require('node:crypto');
  const { getWindowWebContents, installContextMeter } = require('./meter-main');
  const { builtinAsar } = require('./asar-engine');
  const { canRecoverDriftedMeterArchive, restore } = require('./restore');

  // 1) BaseWindow with data: curtainView + https://127.0.0.1:7413/ hubWcv
  const curtainWc = { isDestroyed: () => false, getURL: () => 'data:text/html,<html></html>' };
  const hubWc = { isDestroyed: () => false, getURL: () => 'https://127.0.0.1:7413/workbench.html', on: () => {} };
  const events = {};
  const fakeBaseWin = {
    isDestroyed: () => false,
    webContents: undefined,
    contentView: {
      children: [
        { webContents: curtainWc },
        { webContents: hubWc }
      ]
    },
    on(ev, fn) {
      events[ev] = fn;
    }
  };
  assert.equal(getWindowWebContents(fakeBaseWin), hubWc, 'Must skip data: curtainView and return hubWcv webContents');

  installContextMeter(fakeBaseWin);
  assert.equal(events.close, undefined, 'Must NEVER register win.on("close") e.preventDefault() hijack');
  assert.equal(typeof events.closed, 'function', 'Must clean up timers on closed');
  events.closed();

  // 2) SHA-verified ASAR drift recovery in restore.js
  const tmpState = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v3-restore-'));
  const prevStateEnv = process.env.AG_METER_STATE_DIR;
  process.env.AG_METER_STATE_DIR = tmpState;
  try {
    const buildTestAsar = async (name, version, utilsCode) => {
      const src = path.join(tmpState, `src-${name}`);
      fs.mkdirSync(path.join(src, 'dist'), { recursive: true });
      fs.writeFileSync(path.join(src, 'package.json'), JSON.stringify({ name: 'antigravity', version }), 'utf8');
      fs.writeFileSync(path.join(src, 'dist', 'utils.js'), utilsCode, 'utf8');
      const outAsar = path.join(tmpState, `${name}.asar`);
      await builtinAsar.createPackageWithOptions(src, outAsar, {});
      return outAsar;
    };
    const shaFile = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

    const backupAsar = await buildTestAsar('backup', '2.31.2', '"use strict";\nvoid win.loadURL(url);');
    const driftedMeterAsar = await buildTestAsar('installed-drifted', '2.31.2', '"use strict";\nrequire("./meter-main").installContextMeter(win);\nvoid win.loadURL(url);');
    const upgradedHostAsar = await buildTestAsar('installed-upgraded', '2.32.0', '"use strict";\nvoid win.loadURL(url);');

    assert.equal(canRecoverDriftedMeterArchive(driftedMeterAsar, backupAsar), true);
    assert.equal(canRecoverDriftedMeterArchive(upgradedHostAsar, backupAsar), false);

    // Verify restore() succeeds on drifted meter archive with intact backup SHA
    const installedTarget = path.join(tmpState, 'app.asar');
    fs.copyFileSync(driftedMeterAsar, installedTarget);
    fs.writeFileSync(path.join(tmpState, 'installation.json'), JSON.stringify({
      meterVersion: '3.0.0',
      version: '2.31.2',
      installed: installedTarget,
      backup: backupAsar,
      originalSha256: shaFile(backupAsar),
      patchedSha256: '0'.repeat(64)
    }), 'utf8');

    const res = await restore();
    assert.equal(res.restored, installedTarget);
    assert.equal(shaFile(installedTarget), shaFile(backupAsar));

    // Verify restore() refuses to overwrite a clean upgraded host archive
    fs.copyFileSync(upgradedHostAsar, installedTarget);
    await assert.rejects(() => restore(), /Installed app has changed/);
  } finally {
    if (prevStateEnv === undefined) delete process.env.AG_METER_STATE_DIR;
    else process.env.AG_METER_STATE_DIR = prevStateEnv;
    fs.rmSync(tmpState, { recursive: true, force: true });
  }
});

test('v3.0.1: Antigravity v2.32.1 Remote-SSH window isolation, catcherView/plugin:// exclusion, and local-api SSH filtering', () => {
  const {
    getWindowWebContents,
    isLocalWindowTarget,
    isLocalWebContentsTarget,
    isLocalMainFrameSender,
    installContextMeter
  } = require('./meter-main');
  const { isRemotePageTarget } = require('./local-api');

  const defaultSes = { id: 'default' };
  const sshPartitionSes = { id: 'persist:remote-racknerd' };
  const sshPromptSes = { id: 'ssh-prompt' };

  // 1) v2.32.1 three-layer BaseWindow: clipView (no webContents) + hubWcv + catcherView (data:text/html;charset=utf-8,...) + MCP App (plugin://)
  const catcherWc = { isDestroyed: () => false, session: defaultSes, getURL: () => 'data:text/html;charset=utf-8,%3C!DOCTYPE%20html%3E' };
  const mcpAppWc = { isDestroyed: () => false, session: defaultSes, getURL: () => 'plugin://swarm--swarm_board-4976/?token=abc' };
  const hubWc = { isDestroyed: () => false, session: defaultSes, getURL: () => 'https://127.0.0.1:7690/c/123' };
  const threeLayerWin = {
    isDestroyed: () => false,
    contentView: {
      children: [
        {}, // clipView (electron.View without webContents)
        { webContents: catcherWc },
        { webContents: mcpAppWc },
        { webContents: hubWc }
      ]
    }
  };
  assert.equal(getWindowWebContents(threeLayerWin, { defaultSession: defaultSes }), hubWc);

  // 2) SSH Remote window (custom partition OR windowBackends.remoteBackendOf) is rejected in both window and IPC guards
  const sshWc = { isDestroyed: () => false, session: sshPartitionSes, mainFrame: {}, getURL: () => 'https://127.0.0.1:44123/c/remote' };
  const sshWinEvents = {};
  const sshWin = {
    isDestroyed: () => false,
    webContents: sshWc,
    on(ev, fn) { sshWinEvents[ev] = fn; }
  };
  assert.equal(isLocalWebContentsTarget(sshWc, { defaultSession: defaultSes }), false);
  assert.equal(isLocalWindowTarget(sshWin, { defaultSession: defaultSes }), false);
  assert.equal(getWindowWebContents(sshWin, { defaultSession: defaultSes }), null);
  assert.equal(
    isLocalMainFrameSender({ sender: sshWc, senderFrame: sshWc.mainFrame }, { defaultSession: defaultSes }),
    null,
    'IPC from SSH remote window must be rejected even though its tunneled URL is https://127.0.0.1:<port>'
  );

  // windowBackends explicit remote registration also blocks even if session matches
  const mockWb = {
    remoteBackendOf: wc => (wc === sshWc ? { hostId: 'racknerd' } : undefined),
    isLocalAppWindow: win => win !== sshWin
  };
  assert.equal(isLocalWindowTarget(sshWin, { windowBackends: mockWb }), false);
  assert.equal(isLocalMainFrameSender({ sender: sshWc, senderFrame: sshWc.mainFrame }, { windowBackends: mockWb }), null);

  // ssh-prompt modal window is also skipped cleanly
  const promptWin = {
    isDestroyed: () => false,
    webContents: { isDestroyed: () => false, session: sshPromptSes, getURL: () => 'data:text/html,prompt' }
  };
  assert.equal(isLocalWindowTarget(promptWin, { defaultSession: defaultSes }), false);

  // Local window passes IPC sender check
  const localMainFrame = { url: 'https://127.0.0.1:7690/c/local' };
  const localSender = { isDestroyed: () => false, session: defaultSes, mainFrame: localMainFrame, getURL: () => localMainFrame.url };
  const parsedLocal = isLocalMainFrameSender({ sender: localSender, senderFrame: localMainFrame }, { defaultSession: defaultSes });
  assert.equal(parsedLocal?.origin, 'https://127.0.0.1:7690');

  // 3) CDP page title helper recognizes SSH Remote windows
  assert.equal(isRemotePageTarget({ title: 'workspace - Antigravity (SSH: racknerd)' }), true);
  assert.equal(isRemotePageTarget({ title: '【Antigravity】Swarm讨论 - Antigravity' }), false);
});

test('v3.1.0: incremental byte-offset tail oracle (UTF-8 multibyte, CRLF, unterminated tail, rotation, truncation) & corrupt archive guard', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { collectTokenHistory, __test } = require('./meter-collector');

  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v31-oracle-'));
  try {
    const convId = '12345678-1234-4234-8234-1234567890ab';
    const agDir = path.join(tmpHome, '.gemini', 'antigravity');
    const logDir = path.join(agDir, 'brain', convId, '.system_generated', 'logs');
    fs.mkdirSync(logDir, { recursive: true });
    const tFile = path.join(logDir, 'transcript.jsonl');

    const mkUser = (idx, txt, iso) => JSON.stringify({
      step_index: idx,
      type: 'USER_INPUT',
      created_at: iso,
      content: `<USER_REQUEST>${txt}</USER_REQUEST>`
    });
    const mkPlan = (idx, inp, cac, out, iso, note) => JSON.stringify({
      step_index: idx,
      type: 'PLANNER_RESPONSE',
      created_at: iso,
      note,
      metadata: {
        created_at: iso,
        token_usage: { input_tokens: inp, cache_read_tokens: cac, output_tokens: out }
      }
    });

    for (const chunkSz of [7, 31, 256]) {
      __test.resetState();
      __test.setChunkSize(chunkSz);
      try { fs.unlinkSync(path.join(agDir, 'transcript_scan_index_v1.json')); } catch {}
      try { fs.unlinkSync(path.join(agDir, 'token_usage_archive_v3.json')); } catch {}

      // Step A: initial file with multi-byte Chinese/Emoji, CRLF, and UNTERMINATED last line
      const l0 = mkUser(0, '测试多字节🚀上下文增量索引边界校验', '2026-11-17T02:00:00Z');
      const l1 = mkPlan(1, 5000, 20000, 800, '2026-11-17T02:01:00Z', '中文字段✨'.repeat(8));
      const l2Incomplete = mkPlan(2, 6000, 25000, 900, '2026-11-17T02:02:00Z', '未换行末尾行🔥');
      fs.writeFileSync(tFile, `${l0}\r\n${l1}\r\n${l2Incomplete}`, 'utf8');

      const rA = collectTokenHistory({ homeDir: tmpHome, force: true });
      assert.equal(rA.summary.grandTotalTokens, (5000 + 20000 + 800) + (6000 + 25000 + 900));
      assert.equal(rA.dailyMap['2026-11-17'].steps, 2);

      // Step B: complete the unterminated line (\r\n) and append a new step on next day (without trailing \n)
      const l3 = mkPlan(3, 7000, 30000, 1000, '2026-11-18T03:00:00Z', '跨天增量追加🎯');
      // Advance mtime slightly so filesystem stat reflects change deterministically
      const nextContent = `${l0}\r\n${l1}\r\n${l2Incomplete}\r\n${l3}`;
      fs.writeFileSync(tFile, nextContent, 'utf8');
      const bumpedTime = new Date(Date.now() + 2000);
      fs.utimesSync(tFile, bumpedTime, bumpedTime);

      const rB = collectTokenHistory({ homeDir: tmpHome, force: true });
      const statsB = __test.getLastScanStats();
      assert.equal(statsB.filesTail, 1, `Expected tail read for chunkSize=${chunkSz}`);

      // Verify I3 Oracle: incremental result must deep-equal a clean rebuild-from-scratch parse
      try { fs.unlinkSync(path.join(agDir, 'token_usage_archive_v3.json')); } catch {}
      const rOracle = collectTokenHistory({ homeDir: tmpHome, force: true, rebuildIndex: true });
      assert.deepEqual(rB.dailyMap, rOracle.dailyMap);
      assert.equal(rB.summary.grandTotalTokens, rOracle.summary.grandTotalTokens);
      assert.deepEqual(rB.topSessions, rOracle.topSessions);
    }

    __test.setChunkSize(0);

    // Step C: Rotate-and-regrow past prev.o (anchor mismatch must fall back to FULL file read cleanly)
    try { fs.unlinkSync(path.join(agDir, 'token_usage_archive_v3.json')); } catch {}
    const rotated = [
      mkUser(0, '全新轮转日志但体积更大', '2026-11-18T05:00:00Z'),
      mkPlan(1, 1000, 2000, 300, '2026-11-18T05:01:00Z', '填充'.repeat(300))
    ].join('\n') + '\n';
    fs.writeFileSync(tFile, rotated, 'utf8');
    const rotTime = new Date(Date.now() + 5000);
    fs.utimesSync(tFile, rotTime, rotTime);

    const rRot = collectTokenHistory({ homeDir: tmpHome, force: true });
    assert.equal(__test.getLastScanStats().filesFull, 1, 'Anchor mismatch must trigger FULL re-read');
    assert.equal(rRot.summary.grandTotalTokens, 3300);

    // Step D: Corrupt non-empty OR 0-byte token_usage_archive_v3.json:
    //   - 1st strike preserves the torn file without clobbering
    //   - 2nd consecutive strike quarantines to .corrupt-<ts> and self-heals
    const archivePath = path.join(agDir, 'token_usage_archive_v3.json');
    const corruptContent = '{"schemaVersion":3,"dailyMap":{"2026-10-01":{"total":999999'; // torn JSON
    fs.writeFileSync(archivePath, corruptContent, 'utf8');
    collectTokenHistory({ homeDir: tmpHome, force: true });
    assert.equal(fs.readFileSync(archivePath, 'utf8'), corruptContent, '1st strike must not clobber torn archive');

    collectTokenHistory({ homeDir: tmpHome, force: true });
    const corruptBackups = fs.readdirSync(agDir).filter(n => n.startsWith('token_usage_archive_v3.json.corrupt-'));
    assert.equal(corruptBackups.length, 1, '2nd strike must quarantine torn archive to .corrupt-<ts>');
    assert.equal(fs.readFileSync(path.join(agDir, corruptBackups[0]), 'utf8'), corruptContent);
    const healedArchive = JSON.parse(fs.readFileSync(archivePath, 'utf8'));
    assert.ok(healedArchive.schemaVersion >= 2);
    assert.equal(healedArchive.dailyMap['2026-11-18'].total, 3300);

    // 0-byte v3 archive is also guarded on 1st strike
    fs.writeFileSync(archivePath, '', 'utf8');
    collectTokenHistory({ homeDir: tmpHome, force: true });
    assert.equal(fs.readFileSync(archivePath, 'utf8'), '', '1st strike on 0-byte v3 archive must preserve file');
  } finally {
    __test.resetState();
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('v3.1.0: eval-bootstrapped Worker, zero-byte cold restart, worker/fallback/sync parity, failSpawn fallback, and clean child exit', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { execFile } = require('node:child_process');
  const {
    collectTokenHistory,
    collectTokenHistoryJsonAsync,
    __test
  } = require('./meter-collector');

  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v31-worker-'));
  try {
    const agDir = path.join(tmpHome, '.gemini', 'antigravity');
    const rootId = 'aaaa1111-1111-4111-8111-111111111111';
    const childId = 'bbbb2222-2222-4222-8222-222222222222';
    const rootLogDir = path.join(agDir, 'brain', rootId, '.system_generated', 'logs');
    const subMetaDir = path.join(agDir, 'brain', rootId, '.system_generated', 'subagents');
    const childLogDir = path.join(agDir, 'brain', childId, '.system_generated', 'logs');
    fs.mkdirSync(rootLogDir, { recursive: true });
    fs.mkdirSync(subMetaDir, { recursive: true });
    fs.mkdirSync(childLogDir, { recursive: true });

    fs.writeFileSync(path.join(subMetaDir, 'sub1.json'), JSON.stringify({ conversationId: childId }), 'utf8');
    fs.writeFileSync(path.join(rootLogDir, 'transcript.jsonl'), [
      JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: '2026-11-18T01:00:00Z', content: '<USER_REQUEST>主任务测试</USER_REQUEST>' }),
      JSON.stringify({ step_index: 1, type: 'PLANNER_RESPONSE', metadata: { created_at: '2026-11-18T01:01:00Z', token_usage: { input_tokens: 10000, cache_read_tokens: 40000, output_tokens: 2000 } } })
    ].join('\n') + '\n', 'utf8');
    fs.writeFileSync(path.join(childLogDir, 'transcript.jsonl'), [
      JSON.stringify({ step_index: 0, type: 'PLANNER_RESPONSE', metadata: { created_at: '2026-11-18T01:02:00Z', token_usage: { input_tokens: 4000, cache_read_tokens: 10000, output_tokens: 1000 } } })
    ].join('\n') + '\n', 'utf8');

    // 1) Worker mode initial build
    __test.resetState();
    const wBuild = await collectTokenHistoryJsonAsync({ homeDir: tmpHome, force: true });
    assert.equal(wBuild.stats.mode, 'worker');
    assert.equal(wBuild.stats.filesFull, 2);
    const wObj = JSON.parse(wBuild.json);
    assert.equal(wObj.summary.grandTotalTokens, 67000);
    assert.equal(wObj.childToRoot[childId], rootId);
    assert.match(String(wObj.summary.firstInstallDate || ''), /^\d{4}-\d{2}-\d{2}$/);
    assert.match(String(wObj.updatedAt || ''), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    assert.equal(wObj.topSessions[0].childCount, 1);

    // 2) Cold restart simulation: terminate worker & clear RAM state -> reloads index with 0 bytes read
    await __test.shutdownWorker();
    __test.resetState();
    const wCold = await collectTokenHistoryJsonAsync({ homeDir: tmpHome, force: true });
    assert.equal(wCold.stats.mode, 'worker');
    assert.equal(wCold.stats.sweep, 'fast');
    assert.equal(wCold.stats.filesHit, 2);
    assert.equal(wCold.stats.bytesRead, 0);

    // 3) Parity across Worker, Fallback-Async (useWorker: false), failSpawn recovery, and Sync
    __test.setWorkerMode('failSpawn');
    const fbSpawn = await collectTokenHistoryJsonAsync({ homeDir: tmpHome, force: true });
    assert.equal(fbSpawn.stats.mode, 'fallback-async');

    __test.setWorkerMode('off');
    const fbOff = await collectTokenHistoryJsonAsync({ homeDir: tmpHome, force: true });
    assert.equal(fbOff.stats.mode, 'fallback-async');

    const syncObj = collectTokenHistory({ homeDir: tmpHome, force: true });
    for (const candidateJson of [wCold.json, fbSpawn.json, fbOff.json]) {
      const parsed = JSON.parse(candidateJson);
      assert.deepEqual(parsed.dailyMap, syncObj.dailyMap);
      assert.deepEqual(parsed.childToRoot, syncObj.childToRoot);
      assert.deepEqual(parsed.sessionRollups, syncObj.sessionRollups);
      assert.deepEqual(parsed.summary, syncObj.summary);
    }

    // 4) Standalone child process awaiting collectTokenHistoryAsync exits 0 promptly (unref works)
    __test.setWorkerMode('auto');
    const collectorPath = path.join(__dirname, 'meter-collector.js');
    const exitResult = await new Promise((resolve, reject) => {
      execFile(
        process.execPath,
        [
          '-e',
          `const { collectTokenHistoryJsonAsync } = require(${JSON.stringify(collectorPath)});` +
          `collectTokenHistoryJsonAsync({ homeDir: ${JSON.stringify(tmpHome)}, force: true }).then(r => console.log(r.stats.mode + ':' + r.stats.bytesRead));`
        ],
        { timeout: 6000, windowsHide: true },
        (err, stdout) => {
          if (err) reject(err);
          else resolve(stdout.trim());
        }
      );
    });
    assert.equal(exitResult, 'worker:0');
  } finally {
    await __test.shutdownWorker();
    __test.resetState();
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('v3.1.1: Antigravity v2.33.0 Gemini 4 Neon & Orchestrator (Neon) pricing, hubWindows DesktopHud exclusion, and main.log CDP-less discovery', () => {
  const {
    normalizeModelFamily,
    calculateTurnCost,
    resolveModelQuota
  } = require('./meter-core');
  const { isLocalWindowTarget } = require('./meter-main');
  const { extractLocalOriginsFromLogText } = require('./local-api');

  // 1) Gemini 4 Neon (M532..M535) & Orchestrator (Neon) (M537) pricing ($3.00 / $0.15 / $15.00 per 1M)
  assert.equal(normalizeModelFamily('MODEL_PLACEHOLDER_M532'), 'gemini-4-neon');
  assert.equal(normalizeModelFamily('MODEL_PLACEHOLDER_M535'), 'gemini-4-neon');
  assert.equal(normalizeModelFamily('Gemini 4 Neon (XHigh)'), 'gemini-4-neon');
  assert.equal(normalizeModelFamily('MODEL_PLACEHOLDER_M537'), 'gemini-pro-orchestrator-neon');
  assert.equal(normalizeModelFamily('Orchestrator (Neon)'), 'gemini-pro-orchestrator-neon');

  const neonCost = calculateTurnCost({
    rawModel: 'MODEL_PLACEHOLDER_M532',
    input: 1_000_000,
    cache: 1_000_000,
    output: 100_000,
    dateKey: '2026-11-19'
  }, { pricingMode: 'actual' });
  assert.equal(neonCost.modelKey, 'gemini-4-neon');
  assert.equal(neonCost.shortLabel, 'Neon');
  assert.equal(Number(neonCost.costUSD.toFixed(4)), Number((3.00 + 0.15 + 1.50).toFixed(4)));

  const orchNeonQuota = resolveModelQuota('MODEL_PLACEHOLDER_M537', [
    { label: 'Orchestrator (Neon)', modelOrAlias: { model: 'MODEL_PLACEHOLDER_M537' }, quotaInfo: { remainingFraction: 0.85 } }
  ]);
  assert.equal(orchNeonQuota?.poolName, 'Orchestrator (Neon) 配额');
  assert.equal(orchNeonQuota?.remainingFraction, 0.85);

  // 2) v2.33.0 hubWindows.isAuxWindow (AGY Desktop HUD) & popup window exclusion
  const hudWin = { isDestroyed: () => false, title: 'AGY Desktop HUD' };
  const popupWin = { isDestroyed: () => false, __isWebviewPopupWindow: true };
  assert.equal(isLocalWindowTarget(hudWin, { hubWindows: { isAuxWindow: w => w === hudWin } }), false);
  assert.equal(isLocalWindowTarget(popupWin), false);

  // 3) v2.33.0 main.log origin extraction (newest first, deduplicated)
  const sampleLog = [
    '[2026-11-18 07:40:00]   Local:       https://127.0.0.1:7575/',
    '[2026-11-19 08:05:12]   Local:       https://127.0.0.1:2541/',
    '[2026-11-19 08:06:00]   Local:       https://127.0.0.1:7575/',
    '[2026-11-19 08:06:30]   Local:       https://127.0.0.1:2541/'
  ].join('\n');
  assert.deepEqual(extractLocalOriginsFromLogText(sampleLog), [
    'https://127.0.0.1:2541',
    'https://127.0.0.1:7575'
  ]);
});

test('v3.2.0: ASAR in-place patch & byte-exact SHA-256 undo, streaming fallback, Fuse[4] guard, authBootstrap same-origin check, and heal.js --check', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const crypto = require('node:crypto');
  const { execFileSync } = require('node:child_process');
  const {
    patchAsarEntry,
    unpatchAsarEntry,
    inspectAsarStatus,
    locateAsarNodeByteRange,
    normalizeAsarEntryPath
  } = require('./asar-patch');
  const { getSyncLsAuth, resolveLsAuth } = require('./auth-provider');
  const { resolveOwningWindowForWebContents } = require('./host-adapter');
  const { isLocalMainFrameSender } = require('./meter-main');
  const { pollGeneratorMetadataJsonAsync, ALLOWED_LS_METHODS } = require('./meter-collector');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v32-arch-'));
  try {
    function buildSyntheticAsar(entrySource, { reverseKeys = false } = {}) {
      const entryBuf = Buffer.from(entrySource, 'utf8');
      const siblingBuf = Buffer.from('module.exports = { hello: "world" };\n', 'utf8');
      const pkgBuf = Buffer.from('{"name":"agy-mock","version":"2.34.0","main":"dist/main.js"}', 'utf8');
      const entrySha = crypto.createHash('sha256').update(entryBuf).digest('hex');
      const sibSha = crypto.createHash('sha256').update(siblingBuf).digest('hex');
      const mainNode = reverseKeys
        ? {
          offset: '0',
          integrity: { blocks: [entrySha], blockSize: 4194304, hash: entrySha, algorithm: 'SHA256' },
          size: entryBuf.length
        }
        : {
          size: entryBuf.length,
          offset: '0',
          integrity: { algorithm: 'SHA256', hash: entrySha, blockSize: 4194304, blocks: [entrySha] }
        };
      const headerJsonObj = {
        files: {
          'package.json': {
            size: pkgBuf.length,
            offset: String(entryBuf.length + siblingBuf.length)
          },
          dist: {
            files: {
              'main.js': mainNode,
              'other.js': {
                size: siblingBuf.length,
                offset: String(entryBuf.length),
                integrity: { algorithm: 'SHA256', hash: sibSha, blockSize: 4194304, blocks: [sibSha] }
              }
            }
          }
        }
      };
      const finalJsonBuf = Buffer.from(JSON.stringify(headerJsonObj), 'utf8');
      const jsonSize = finalJsonBuf.length;
      const padding = (4 - (jsonSize % 4)) % 4;
      const headerPickleSize = 4 + jsonSize + padding;
      const pre = Buffer.alloc(16);
      pre.writeUInt32LE(4, 0);
      pre.writeUInt32LE(headerPickleSize + 4, 4);
      pre.writeUInt32LE(headerPickleSize, 8);
      pre.writeUInt32LE(jsonSize, 12);
      return Buffer.concat([pre, finalJsonBuf, Buffer.alloc(padding), entryBuf, siblingBuf, pkgBuf]);
    }

    const loaderPath = path.join(tmpDir, 'loader.js');
    fs.writeFileSync(loaderPath, '// mock loader\n', 'utf8');

    // 1) Standard ASAR with integrity block & reversed JSON key order -> in-place patch + idempotent re-patch + byte-exact SHA-256 undo
    const origEntry = '"use strict";\nconst electron = require("electron");\nconsole.log(Boolean(electron));\n';
    const asarPadded = path.join(tmpDir, 'padded.asar');
    const origBuf = buildSyntheticAsar(origEntry, { reverseKeys: true });
    fs.writeFileSync(asarPadded, origBuf);
    const origSha = crypto.createHash('sha256').update(origBuf).digest('hex');

    // Verify locateAsarNodeByteRange handles arbitrary key ordering
    const hdrStrLen = origBuf.readUInt32LE(12);
    const range = locateAsarNodeByteRange(origBuf.subarray(16, 16 + hdrStrLen), 'dist/main.js');
    assert.ok(range && range.byteStart > 0 && range.byteEnd > range.byteStart && range.nodeObj.size === Buffer.byteLength(origEntry));

    const undoPadded = path.join(tmpDir, 'padded-undo.json');
    const p1 = patchAsarEntry({ asarPath: asarPadded, loaderPath, undoFilePath: undoPadded });
    assert.equal(p1.patched, true);
    assert.equal(p1.mode, 'in-place');

    const insp = inspectAsarStatus(asarPadded, loaderPath);
    assert.equal(insp.hooked, true);
    assert.equal(insp.hookMatchesExpected, true);

    const p2 = patchAsarEntry({ asarPath: asarPadded, loaderPath, undoFilePath: undoPadded });
    assert.equal(p2.patched, false);
    assert.equal(p2.alreadyPatched, true);
    assert.equal(p2.mode, 'noop');

    const u1 = unpatchAsarEntry({ asarPath: asarPadded, undoFilePath: undoPadded });
    assert.equal(u1.restored, true);
    assert.equal(u1.mode, 'byte-exact-undo');
    const restoredSha = crypto.createHash('sha256').update(fs.readFileSync(asarPadded)).digest('hex');
    assert.equal(restoredSha, origSha, 'unpatchAsarEntry must restore exact original SHA-256');

    // 2) Compact ASAR (0 slack, no integrity block so node grows wider) -> streaming rewrite fallback + clean unpatch
    const asarCompact = path.join(tmpDir, 'compact.asar');
    const compactBuf = (() => {
      const entryBuf = Buffer.from(origEntry, 'utf8');
      const pkgBuf = Buffer.from('{"name":"agy-mock","main":"dist/main.js"}', 'utf8');
      const hdrBuf = Buffer.from(JSON.stringify({
        files: {
          'package.json': { size: pkgBuf.length, offset: String(entryBuf.length) },
          dist: { files: { 'main.js': { size: entryBuf.length, offset: '0' } } }
        }
      }), 'utf8');
      const jsonSize = hdrBuf.length;
      const padding = (4 - (jsonSize % 4)) % 4;
      const headerPickleSize = 4 + jsonSize + padding;
      const pre = Buffer.alloc(16);
      pre.writeUInt32LE(4, 0);
      pre.writeUInt32LE(headerPickleSize + 4, 4);
      pre.writeUInt32LE(headerPickleSize, 8);
      pre.writeUInt32LE(jsonSize, 12);
      return Buffer.concat([pre, hdrBuf, Buffer.alloc(padding), entryBuf, pkgBuf]);
    })();
    fs.writeFileSync(asarCompact, compactBuf);
    const pc = patchAsarEntry({ asarPath: asarCompact, loaderPath });
    assert.equal(pc.patched, true);
    assert.equal(pc.mode, 'stream-rewrite');
    assert.equal(inspectAsarStatus(asarCompact, loaderPath).hookMatchesExpected, true);
    const uc = unpatchAsarEntry({ asarPath: asarCompact });
    assert.equal(uc.restored, true);
    assert.equal(inspectAsarStatus(asarCompact, loaderPath).hooked, false);

    // 3) Electron Fuse V1 EnableEmbeddedAsarIntegrityValidation (Fuse[4] = '1') & unknown fuse in strict mode must refuse patching
    assert.equal(normalizeAsarEntryPath('./dist/main.js'), 'dist/main.js');
    assert.equal(normalizeAsarEntryPath('\\dist\\main.js'), 'dist/main.js');

    const mockExe = path.join(tmpDir, 'AntigravityMock.exe');
    const sentinel = Buffer.from('dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX', 'utf8');
    const fuseMeta = Buffer.from([1, 9]); // version=1, length=9
    const fuseBitsOn = Buffer.from('101110011', 'ascii'); // index 4 === '1'
    fs.writeFileSync(mockExe, Buffer.concat([Buffer.alloc(128), sentinel, fuseMeta, fuseBitsOn, Buffer.alloc(128)]));
    assert.throws(
      () => patchAsarEntry({ asarPath: asarPadded, loaderPath, customExePath: mockExe }),
      err => err && err.code === 'ERR_ASAR_INTEGRITY_FUSE_ENABLED'
    );
    const mockExeV2Unknown = path.join(tmpDir, 'AntigravityV2.exe');
    fs.writeFileSync(mockExeV2Unknown, Buffer.concat([Buffer.alloc(64), sentinel, Buffer.from([2, 9]), fuseBitsOn, Buffer.alloc(64)]));
    assert.throws(
      () => patchAsarEntry({ asarPath: asarPadded, loaderPath, customExePath: mockExeV2Unknown }),
      err => err && err.code === 'ERR_ASAR_INTEGRITY_FUSE_UNKNOWN'
    );
    assert.throws(
      () => patchAsarEntry({ asarPath: asarPadded, loaderPath, strictFuseCheck: true }),
      err => err && err.code === 'ERR_ASAR_INTEGRITY_FUSE_UNKNOWN'
    );

    // 4) heal.js --check heals an unpatched ASAR inside a realistic <appRoot>/resources/app.asar layout with Fuse[4]='0'
    const appRoot = path.join(tmpDir, 'MockApp');
    const resDir = path.join(appRoot, 'resources');
    fs.mkdirSync(resDir, { recursive: true });
    const exeName = process.platform === 'win32' ? 'Antigravity.exe' : 'antigravity';
    const fuseBitsOff = Buffer.from('101100011', 'ascii'); // index 4 === '0'
    fs.writeFileSync(path.join(appRoot, exeName), Buffer.concat([Buffer.alloc(128), sentinel, fuseMeta, fuseBitsOff, Buffer.alloc(128)]));
    const healTargetAsar = path.join(resDir, 'app.asar');
    fs.copyFileSync(asarPadded, healTargetAsar);

    const stateDir = path.join(tmpDir, 'runtime-state');
    fs.mkdirSync(stateDir, { recursive: true });
    fs.writeFileSync(path.join(stateDir, 'loader.js'), '// runtime loader\n', 'utf8');
    execFileSync(
      process.execPath,
      [path.join(__dirname, 'heal.js'), '--check', '--asar', healTargetAsar, '--state-dir', stateDir],
      { windowsHide: true, timeout: 5000 }
    );
    assert.equal(inspectAsarStatus(healTargetAsar, path.join(stateDir, 'loader.js')).hookMatchesExpected, true);
    const healLog = fs.readFileSync(path.join(stateDir, 'state', 'heal-log.jsonl'), 'utf8').trim();
    assert.match(healLog, /"event":"check-healed"/);

    // 5) authBootstrap same-origin guard in auth-provider.js + IPC sender origin/aux validation in meter-main.js
    const mockAuthBootstrap = {
      getActiveLsCsrfToken: () => 'csrf-v234-token',
      getActiveLsPort: () => 7575,
      getActiveLsBaseUrl: () => 'https://127.0.0.1:7575'
    };
    assert.equal(getSyncLsAuth('https://127.0.0.1:7575', { authBootstrap: mockAuthBootstrap })?.csrfToken, 'csrf-v234-token');
    assert.equal(getSyncLsAuth('https://127.0.0.1:8888', { authBootstrap: mockAuthBootstrap }), null, 'Must never leak csrfToken to mismatched port');
    assert.equal(getSyncLsAuth('http://127.0.0.1:7575', { authBootstrap: mockAuthBootstrap }), null, 'Must never leak csrfToken over plain HTTP');
    assert.equal(getSyncLsAuth('https://127.0.0.1:7575', { authBootstrap: { getActiveLsCsrfToken: () => Promise.resolve('bad'), getActiveLsBaseUrl: () => 'https://127.0.0.1:7575' } }), null);
    const resolvedAuth = await resolveLsAuth('https://127.0.0.1:7575', null, { authBootstrap: mockAuthBootstrap });
    assert.equal(resolvedAuth?.csrfToken, 'csrf-v234-token');
    assert.equal(resolvedAuth?.source, 'authBootstrap');

    const mainWc = { isDestroyed: () => false, getURL: () => 'https://127.0.0.1:7575/c/11111111-1111-1111-1111-111111111111', mainFrame: {} };
    const wrongPortWc = { isDestroyed: () => false, getURL: () => 'https://127.0.0.1:9999/', mainFrame: {} };
    assert.equal(
      isLocalMainFrameSender({ sender: mainWc, senderFrame: mainWc.mainFrame }, { authBootstrap: mockAuthBootstrap, defaultSession: null })?.origin,
      'https://127.0.0.1:7575'
    );
    assert.equal(
      isLocalMainFrameSender({ sender: wrongPortWc, senderFrame: wrongPortWc.mainFrame }, { authBootstrap: mockAuthBootstrap, defaultSession: null }),
      null,
      'IPC sender on unrelated localhost port must be rejected when authBootstrap active origin is known'
    );

    // 6) BaseWindow contentView.children owning-window resolver
    const fakeWebContents = { id: 42 };
    const childView = { children: [{ webContents: fakeWebContents }] };
    const fakeBaseWin = { isDestroyed: () => false, contentView: { children: [childView] } };
    assert.equal(
      resolveOwningWindowForWebContents(fakeWebContents, { electron: { BaseWindow: { getAllWindows: () => [fakeBaseWin] } } }),
      fakeBaseWin
    );

    // 7) pollGeneratorMetadataJsonAsync input & auth validation + read-only ALLOWED_LS_METHODS allowlist
    assert.equal(ALLOWED_LS_METHODS.has('GetCascadeTrajectoryGeneratorMetadata'), true);
    assert.equal(ALLOWED_LS_METHODS.has('SendUserCascadeMessage'), false);
    await assert.rejects(
      () => pollGeneratorMetadataJsonAsync('https://127.0.0.1:7575', 'not-a-uuid', 0, { csrfToken: 'tok' }),
      /无效本机会话/
    );
    await assert.rejects(
      () => pollGeneratorMetadataJsonAsync('https://127.0.0.1:65534', '64f0cef6-1c40-49db-81ca-d33d09f04e94', 0, { csrfToken: '' }),
      err => err && err.code === 'AUTH'
    );

    // 8) v3.2.1 Regression: heal.js --wait-update never exits prematurely on old hooked ASAR after transient NSIS missing/mtime probe
    const { runHeal } = require('./heal');
    const buildVersionedAsar = ver => {
      const entryBuf = Buffer.from(`${origEntry}// ${'x'.repeat(1200)}\n`, 'utf8');
      const pkgBuf = Buffer.from(JSON.stringify({ name: 'agy-mock', version: ver, main: 'dist/main.js' }), 'utf8');
      const entrySha = crypto.createHash('sha256').update(entryBuf).digest('hex');
      const headerJsonObj = {
        files: {
          'package.json': { size: pkgBuf.length, offset: String(entryBuf.length) },
          dist: {
            files: {
              'main.js': {
                size: entryBuf.length,
                offset: '0',
                integrity: { algorithm: 'SHA256', hash: entrySha, blockSize: 4194304, blocks: [entrySha] }
              }
            }
          }
        }
      };
      const jBuf = Buffer.from(JSON.stringify(headerJsonObj), 'utf8');
      const pad = (4 - (jBuf.length % 4)) % 4;
      const pkl = 4 + jBuf.length + pad;
      const pre = Buffer.alloc(16);
      pre.writeUInt32LE(4, 0);
      pre.writeUInt32LE(pkl + 4, 4);
      pre.writeUInt32LE(pkl, 8);
      pre.writeUInt32LE(jBuf.length, 12);
      return Buffer.concat([pre, jBuf, Buffer.alloc(pad), entryBuf, pkgBuf]);
    };

    const runtimeLoader = path.join(stateDir, 'loader.js');
    // Prepare hooked v2.34.0 on disk
    fs.writeFileSync(healTargetAsar, buildVersionedAsar('2.34.0'));
    patchAsarEntry({ asarPath: healTargetAsar, loaderPath: runtimeLoader });
    const hooked234Buf = fs.readFileSync(healTargetAsar);
    const oldSt = fs.statSync(healTargetAsar);
    const oldSig = `${oldSt.size}:${Math.trunc(oldSt.mtimeMs)}`;

    const healPromise = runHeal({
      mode: 'wait-update',
      asarPath: healTargetAsar,
      stateDir,
      oldSig,
      oldVer: '2.34.0',
      timeoutMs: 8000
    });

    // Simulate NSIS transient missing stat -> old hooked 2.34.0 still visible (with original mtime AND touched mtime) -> replaced by unhooked 2.35.1
    await new Promise(r => setTimeout(r, 70));
    fs.unlinkSync(healTargetAsar); // triggers sawMissing = true
    await new Promise(r => setTimeout(r, 70));
    fs.writeFileSync(healTargetAsar, hooked234Buf);
    fs.utimesSync(healTargetAsar, oldSt.atime, oldSt.mtime); // exact same baselineSig after sawMissing
    await new Promise(r => setTimeout(r, 130));
    const touchedTime = new Date(oldSt.mtimeMs + 5000);
    fs.utimesSync(healTargetAsar, touchedTime, touchedTime); // even mtime touched on old hooked 2.34.0!
    await new Promise(r => setTimeout(r, 150));
    // Now NSIS extracts clean unhooked 2.35.1
    fs.writeFileSync(healTargetAsar, buildVersionedAsar('2.35.1'));

    const healRes = await healPromise;
    assert.equal(healRes.status, 'healed', 'heal.js must wait past transient missing & old hooked 2.34.0 to heal 2.35.1');
    assert.equal(healRes.appVersion, '2.35.1');
    assert.equal(inspectAsarStatus(healTargetAsar, runtimeLoader).hookMatchesExpected, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('regression: oversized single line (> MAX_LINE_BUFFER_BYTES) discards continuation chunks until real LF without polluting anchors or subsequent lines', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { collectTokenHistory, collectTokenHistoryAsync, __test } = require('./meter-collector');

  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-oversize-line-'));
  try {
    const convId = '11112222-3333-4444-8555-666677778888';
    const agDir = path.join(tmpHome, '.gemini', 'antigravity');
    const logDir = path.join(agDir, 'brain', convId, '.system_generated', 'logs');
    fs.mkdirSync(logDir, { recursive: true });
    const tFile = path.join(logDir, 'transcript.jsonl');

    // Poison payload embedded inside the tail of an oversized single line: if a truncated
    // continuation chunk were ever parsed as a standalone line, it would forge fake tokens & prompt!
    const embeddedFakeStep = JSON.stringify({
      step_index: 99,
      type: 'PLANNER_RESPONSE',
      created_at: '2026-11-20T01:00:00Z',
      content: '<USER_REQUEST>FAKE_PROMPT_FROM_TRUNCATED_TAIL</USER_REQUEST>',
      metadata: {
        created_at: '2026-11-20T01:00:00Z',
        token_usage: { input_tokens: 999999, cache_read_tokens: 999999, output_tokens: 999999 }
      }
    });
    const oversizeLine1 = JSON.stringify({
      step_index: 0,
      type: 'TOOL_RESULT',
      screenshot_b64: 'A'.repeat(420),
      tail_trap: embeddedFakeStep
    }).replace(/\n/g, '');

    const realUser = JSON.stringify({
      step_index: 1,
      type: 'USER_INPUT',
      created_at: '2026-11-20T02:00:00Z',
      content: '<USER_REQUEST>真实首条用户提问</USER_REQUEST>'
    });
    const realPlan1 = JSON.stringify({
      step_index: 2,
      type: 'PLANNER_RESPONSE',
      created_at: '2026-11-20T02:01:00Z',
      metadata: {
        created_at: '2026-11-20T02:01:00Z',
        token_usage: { input_tokens: 4000, cache_read_tokens: 16000, output_tokens: 500 }
      }
    });
    const oversizeMidLine = JSON.stringify({
      step_index: 3,
      type: 'TOOL_RESULT',
      screenshot_b64: 'B'.repeat(450),
      tail_trap: embeddedFakeStep
    }).replace(/\n/g, '');
    const realPlan2 = JSON.stringify({
      step_index: 4,
      type: 'PLANNER_RESPONSE',
      created_at: '2026-11-20T02:05:00Z',
      metadata: {
        created_at: '2026-11-20T02:05:00Z',
        token_usage: { input_tokens: 6000, cache_read_tokens: 24000, output_tokens: 800 }
      }
    });

    // Test across small multi-chunk sizes AND single-chunk threshold crossing (chunkSz=2048 > maxLine=320)
    // in both sync and async parsers.
    for (const useAsync of [false, true]) {
      for (const chunkSz of [7, 19, 64, 2048]) {
        __test.resetState();
        __test.setWorkerMode('off');
        __test.setChunkSize(chunkSz);
        __test.setMaxLineBufferBytes(320);
        try { fs.unlinkSync(path.join(agDir, 'transcript_scan_index_v1.json')); } catch {}
        try { fs.unlinkSync(path.join(agDir, 'token_usage_archive_v3.json')); } catch {}

        const runScan = async (extra = {}) => (
          useAsync
            ? await collectTokenHistoryAsync({ homeDir: tmpHome, force: true, useWorker: false, ...extra })
            : collectTokenHistory({ homeDir: tmpHome, force: true, ...extra })
        );

        // Phase 1: file starts with oversized line 1, followed by real user + planner + ending on oversized mid line (\r\n)
        const content1 = `${oversizeLine1}\n${realUser}\n${realPlan1}\r\n${oversizeMidLine}\r\n`;
        fs.writeFileSync(tFile, content1, 'utf8');

        const r1 = await runScan();
        assert.equal(r1.summary.grandTotalTokens, 20500, `Fake tail tokens must never leak (async=${useAsync}, chunk=${chunkSz})`);
        assert.equal(r1.dailyMap['2026-11-20'].steps, 1);
        assert.equal(r1.sessionRollups[convId].title, '真实首条用户提问');

        // Phase 2: append realPlan2 + an UNTERMINATED oversized line at EOF -> must hit incremental tail cursor (filesTail === 1)!
        const incompleteOversizeTail = `{"step_index":5,"blob":"${'C'.repeat(420)}","trap":${embeddedFakeStep}`;
        const content2 = `${content1}${realPlan2}\n${incompleteOversizeTail}`;
        fs.writeFileSync(tFile, content2, 'utf8');
        const t2 = new Date(Date.now() + 2000);
        fs.utimesSync(tFile, t2, t2);

        const r2 = await runScan();
        const st2 = __test.getLastScanStats();
        assert.equal(st2.filesTail, 1, `Rolling 64-byte anchor after oversized line must match disk for tail resume (async=${useAsync}, chunk=${chunkSz})`);
        assert.equal(st2.filesFull, 0);
        assert.equal(r2.summary.grandTotalTokens, 20500 + 30800);
        assert.equal(r2.dailyMap['2026-11-20'].steps, 2);

        // Phase 3: finish the unterminated oversized line with '\n' and append one more real step -> must still resume via tail!
        const realPlan3 = JSON.stringify({
          step_index: 6,
          type: 'PLANNER_RESPONSE',
          created_at: '2026-11-20T02:10:00Z',
          metadata: {
            created_at: '2026-11-20T02:10:00Z',
            token_usage: { input_tokens: 1000, cache_read_tokens: 3000, output_tokens: 200 }
          }
        });
        const content3 = `${content2}"}\n${realPlan3}\n`;
        fs.writeFileSync(tFile, content3, 'utf8');
        const t3 = new Date(Date.now() + 4000);
        fs.utimesSync(tFile, t3, t3);

        const r3 = await runScan();
        const st3 = __test.getLastScanStats();
        assert.equal(st3.filesTail, 1, `Unterminated oversized EOF must preserve prior committed anchor (async=${useAsync}, chunk=${chunkSz})`);
        assert.equal(r3.summary.grandTotalTokens, 20500 + 30800 + 4200);
        assert.equal(r3.dailyMap['2026-11-20'].steps, 3);

        // Oracle parity check against full index rebuild
        try { fs.unlinkSync(path.join(agDir, 'token_usage_archive_v3.json')); } catch {}
        const oracle = await runScan({ rebuildIndex: true });
        assert.deepEqual(r3.dailyMap, oracle.dailyMap);
        assert.equal(r3.summary.grandTotalTokens, oracle.summary.grandTotalTokens);
      }
    }
  } finally {
    __test.resetState();
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('regression: language_server transient RPC failure or empty array never poisons model_attribution_cache_v3 for non-empty local sessions while caching genuine 0-step sessions', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const crypto = require('node:crypto');
  const https = require('node:https');
  const { collectTokenHistoryAsync, __test } = require('./meter-collector');

  const derLen = n => {
    if (n < 0x80) return Buffer.from([n]);
    const hex = n.toString(16);
    const bytes = Buffer.from(hex.length % 2 ? '0' + hex : hex, 'hex');
    return Buffer.concat([Buffer.from([0x80 | bytes.length]), bytes]);
  };
  const tlv = (tag, body) => Buffer.concat([Buffer.from([tag]), derLen(body.length), body]);
  const seq = (...items) => tlv(0x30, Buffer.concat(items));
  const set = (...items) => tlv(0x31, Buffer.concat(items));
  const oid = bytes => tlv(0x06, Buffer.from(bytes));
  const utf8 = s => tlv(0x0c, Buffer.from(s, 'utf8'));
  const utctime = s => tlv(0x17, Buffer.from(s, 'ascii'));
  const makeTlsCreds = () => {
    const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const spki = publicKey.export({ type: 'spki', format: 'der' });
    const alg = seq(oid([0x2a, 0x86, 0x48, 0xce, 0x3d, 0x04, 0x03, 0x02]));
    const cn = seq(set(seq(oid([0x55, 0x04, 0x03]), utf8('127.0.0.1'))));
    const validity = seq(utctime('250101000000Z'), utctime('350101000000Z'));
    const tbs = seq(tlv(0x02, Buffer.from([0x01])), alg, cn, validity, cn, spki);
    const sig = crypto.sign('sha256', tbs, privateKey);
    const certDer = seq(tbs, alg, tlv(0x03, Buffer.concat([Buffer.from([0x00]), sig])));
    return {
      key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
      cert: `-----BEGIN CERTIFICATE-----\n${certDer.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`
    };
  };

  let serverHealthy = false;
  const metaRpcCounts = new Map();
  const convErrA = 'aaaa0001-0000-4000-8000-000000000001';      // transcript has steps -> Poll 1 HTTP 503
  const convEmptyRpcB = 'bbbb0002-0000-4000-8000-000000000002'; // transcript has steps -> Poll 1 returns []
  const convDbOnlyC = 'cccc0003-0000-4000-8000-000000000003';   // 0B transcript + non-empty .db -> Poll 1 returns []
  const convPriorD = 'dddd0004-0000-4000-8000-000000000004';    // prior valid cache + needsV3Rescan -> Poll 1 returns []
  const convZeroStepE = 'eeee0005-0000-4000-8000-000000000005'; // genuine 0-step empty conversation -> Poll 1 returns []
  const convCliOnlyF = 'ffff0006-0000-4000-8000-000000000006';  // antigravity-cli only -> never sent to GUI LS

  const srv = https.createServer(makeTlsCreds(), (req, res) => {
    let raw = '';
    req.on('data', c => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/GetUserStatus')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ userStatus: { userTier: { id: 'ultra', name: 'Ultra' }, cascadeModelConfigData: { clientModelConfigs: [] } } }));
        return;
      }
      if (req.url.endsWith('/GetAllCascadeTrajectories')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ trajectorySummaries: {} }));
        return;
      }
      if (req.url.endsWith('/GetCascadeTrajectoryGeneratorMetadata')) {
        const body = JSON.parse(raw || '{}');
        const cid = body.cascadeId;
        metaRpcCounts.set(cid, (metaRpcCounts.get(cid) || 0) + 1);
        if (cid === convZeroStepE) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ generatorMetadata: [] }));
          return;
        }
        if (!serverHealthy) {
          if (cid === convErrA) {
            res.writeHead(503, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'language_server busy' }));
            return;
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ generatorMetadata: [] }));
          return;
        }
        const modelByConv = {
          [convErrA]: ['Gemini 4 Carbon (High)', 10000, 40000, 2000],
          [convEmptyRpcB]: ['Gemini 4 Neon (High)', 20000, 60000, 3000],
          [convDbOnlyC]: ['Claude Opus 5.5', 5000, 15000, 1000],
          [convPriorD]: ['Claude Opus 5.5', 8000, 22000, 1500]
        };
        const m = modelByConv[cid];
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          generatorMetadata: m ? [{
            stepIndices: [1],
            chatModel: {
              modelDisplayName: m[0],
              usage: { responseId: `rid-${cid}`, inputTokens: m[1], cacheReadTokens: m[2], outputTokens: m[3] }
            }
          }] : []
        }));
        return;
      }
      res.writeHead(404);
      res.end();
    });
  });

  await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve));
  const origin = `https://127.0.0.1:${srv.address().port}`;
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-attr-guard-'));

  try {
    __test.resetState();
    const agDir = path.join(tmpHome, '.gemini', 'antigravity');
    const convDir = path.join(agDir, 'conversations');
    fs.mkdirSync(convDir, { recursive: true });

    const writeHostTranscript = (cid, content) => {
      const d = path.join(agDir, 'brain', cid, '.system_generated', 'logs');
      fs.mkdirSync(d, { recursive: true });
      fs.writeFileSync(path.join(d, 'transcript.jsonl'), content, 'utf8');
    };
    const mkPlanLine = (inp, cac, out) => JSON.stringify({
      step_index: 1,
      type: 'PLANNER_RESPONSE',
      created_at: '2026-11-25T03:00:00Z',
      metadata: {
        created_at: '2026-11-25T03:00:00Z',
        token_usage: { input_tokens: inp, cache_read_tokens: cac, output_tokens: out }
      }
    }) + '\n';

    writeHostTranscript(convErrA, mkPlanLine(10000, 40000, 2000));
    writeHostTranscript(convEmptyRpcB, mkPlanLine(20000, 60000, 3000));
    writeHostTranscript(convDbOnlyC, ''); // 0-byte transcript, but non-empty SQLite .db exists!
    fs.writeFileSync(path.join(convDir, `${convDbOnlyC}.db`), Buffer.alloc(4096, 0x53));
    writeHostTranscript(convPriorD, mkPlanLine(8000, 22000, 1500));
    writeHostTranscript(convZeroStepE, ''); // truly empty 0-step new conversation (no .db)

    // CLI-only conversation under ~/.gemini/antigravity-cli/brain
    const cliLogDir = path.join(tmpHome, '.gemini', 'antigravity-cli', 'brain', convCliOnlyF, '.system_generated', 'logs');
    fs.mkdirSync(cliLogDir, { recursive: true });
    fs.writeFileSync(path.join(cliLogDir, 'transcript.jsonl'), mkPlanLine(3000, 9000, 400), 'utf8');

    // Seed convPriorD in v3 cache with prior valid attribution + needsV3Rescan: true
    const attrPath = path.join(agDir, 'model_attribution_cache_v3.json');
    fs.writeFileSync(attrPath, JSON.stringify({
      schemaVersion: 3,
      conversations: {
        [convPriorD]: {
          tSize: 10,
          tMtime: 100,
          needsV3Rescan: true,
          items: [[`rid-${convPriorD}`, 'claude-opus-5-5', '2026-11-25', 8000, 22000, 1500]]
        }
      }
    }), 'utf8');

    // Poll 1 (language_server unhealthy: 503 on A, empty [] on B/C/D/E)
    serverHealthy = false;
    const out1 = await collectTokenHistoryAsync({ homeDir: tmpHome, origin, csrfToken: 'tok-1', force: true });
    const saved1 = JSON.parse(fs.readFileSync(attrPath, 'utf8'));

    assert.equal(saved1.conversations[convErrA], undefined, 'RPC 503 must NOT persist empty cache entry');
    assert.equal(saved1.conversations[convEmptyRpcB], undefined, 'Empty RPC on non-empty transcript must NOT persist empty cache entry');
    assert.equal(saved1.conversations[convDbOnlyC], undefined, 'Empty RPC on non-empty local .db must NOT persist empty cache entry');
    assert.equal(saved1.conversations[convPriorD].items.length, 1, 'Transient empty RPC must NOT clobber existing attribution');
    assert.equal(saved1.conversations[convPriorD].needsV3Rescan, true, 'Failed V3 rescan must retain needsV3Rescan flag');
    assert.deepEqual(saved1.conversations[convZeroStepE]?.items, [], 'Genuine 0-step empty conversation IS cached cleanly');
    assert.equal(metaRpcCounts.get(convCliOnlyF) || 0, 0, 'CLI-only conversation must not query GUI language_server');
    assert.equal(out1.dailyMap['2026-11-25'].models['claude-opus-5-5'].total, 31500);

    // Poll 2: language_server recovers; NO file mtime changes and NO force:true passed -> must auto-retry & heal!
    serverHealthy = true;
    const out2 = await collectTokenHistoryAsync({ homeDir: tmpHome, origin, csrfToken: 'tok-1' });
    const saved2 = JSON.parse(fs.readFileSync(attrPath, 'utf8'));

    assert.equal(metaRpcCounts.get(convZeroStepE), 1, 'Genuine 0-step session was NOT re-queried on Poll 2');
    assert.equal(saved2.conversations[convErrA]?.items?.[0]?.[1], 'gemini-4-carbon');
    assert.equal(saved2.conversations[convEmptyRpcB]?.items?.[0]?.[1], 'gemini-4-neon');
    assert.equal(saved2.conversations[convDbOnlyC]?.items?.[0]?.[1], 'claude-opus-5-5');
    assert.equal(saved2.conversations[convPriorD]?.needsV3Rescan, undefined, 'Succeeded V3 rescan clears needsV3Rescan');
    assert.equal(out2.dailyMap['2026-11-25'].models['gemini-4-carbon'].total, 52000);
    assert.equal(out2.dailyMap['2026-11-25'].models['gemini-4-neon'].total, 83000);

    // Poll 3 (steady state): forced poll performs 0 redundant metadata RPCs once all sessions are attributed
    const snapshotCounts = new Map(metaRpcCounts);
    await collectTokenHistoryAsync({ homeDir: tmpHome, origin, csrfToken: 'tok-1', force: true });
    assert.deepEqual(metaRpcCounts, snapshotCounts, 'All settled sessions hit disk attribution cache on Poll 3');
  } finally {
    await __test.shutdownWorker();
    __test.resetState();
    await new Promise(resolve => srv.close(resolve));
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('v3.3.0: normalizeQuotaSummary (5h/7d bottleneck, <=20% countdown, proto3 & oneof wire shapes) and per-suffix API Key balance ledger', () => {
  const core = require('./meter-core');
  const nowMs = Date.parse('2026-12-09T02:00:00Z');
  const reset5hIso = new Date(nowMs + (1 * 60 + 42) * 60000 + 15000).toISOString(); // 1h42m
  const reset7dSec = Math.floor((nowMs + (4 * 1440 + 6 * 60) * 60000) / 1000); // 4d6h

  // 1) Normal state (>20%): selects bottleneck between 5h (78%) and 7d (64%) -> 7d 64% (quiet: no countdown on pill)
  const norm = core.normalizeQuotaSummary({
    response: {
      groups: [
        {
          displayName: 'Gemini 4 Carbon',
          buckets: [
            { bucketId: 'carbon-5h', window: '5h', remainingFraction: 0.78, resetTime: reset5hIso },
            { bucketId: 'carbon-7d', window: 'weekly', remaining: { case: 'remainingFraction', value: 0.64 }, resetTime: { seconds: reset7dSec, nanos: 0 } }
          ]
        },
        {
          displayName: 'Claude Opus 5.5',
          buckets: [
            { bucketId: 'opus-5h', window: '5h', remainingFraction: 0.12, resetTime: reset5hIso },
            { bucketId: 'opus-7d', window: '7d', remainingFraction: 0.50, resetTime: { seconds: reset7dSec } }
          ]
        }
      ]
    }
  }, { currentModel: 'MODEL_PLACEHOLDER_M667', nowMs });

  assert.equal(norm.hasQuota, true);
  assert.equal(norm.activeGroup.displayName, 'Gemini 4 Carbon', 'Orchestrator (Carbon) M667 maps to Gemini 4 Carbon quota pool');
  assert.equal(norm.bottleneck.windowCode, '7d');
  assert.equal(norm.remainingPct, 64);
  assert.equal(norm.tone, 'normal');
  assert.equal(norm.pillText, '7d 64%', 'Quiet-by-default: >20% must hide countdown on topbar pill');
  assert.equal(norm.activeGroup.buckets[0].countdownCompact, '1h42m');
  assert.equal(norm.activeGroup.buckets[1].countdownCompact, '4d6h');

  // 2) Low quota (<=20%): Opus active -> bottleneck 5h 12% reveals compact countdown on pill
  const lowOpus = core.normalizeQuotaSummary({
    groups: [
      {
        displayName: 'Claude Opus 5.5',
        buckets: [
          { bucketId: 'opus-5h', window: '5h', remainingFraction: 0.14, resetTime: reset5hIso },
          { bucketId: 'opus-7d', window: '7d', remainingFraction: 0.50, resetTime: { seconds: reset7dSec } }
        ]
      }
    ]
  }, { currentModel: 'Claude Opus 5.5', nowMs });

  assert.equal(lowOpus.tone, 'warn');
  assert.equal(lowOpus.pillText, '5h 14% · 1h42m');
  assert.equal(lowOpus.compactPillText, '5h 14%');

  // 2b) v2.39.0 real umbrella groups ("Gemini Models" vs "Claude and GPT models"): matches active model family rather than unrelated lower group
  const umbrellaClaude = core.normalizeQuotaSummary({
    groups: [
      {
        displayName: 'Gemini Models',
        buckets: [
          { bucketId: 'gem-7d', window: 'weekly', remainingFraction: 0.02, resetTime: { seconds: reset7dSec } },
          { bucketId: 'gem-5h', window: '5h', remainingFraction: 1.0, resetTime: reset5hIso }
        ]
      },
      {
        displayName: 'Claude and GPT models',
        buckets: [
          { bucketId: 'cg-7d', window: 'weekly', remainingFraction: 1.0, resetTime: { seconds: reset7dSec } },
          { bucketId: 'cg-5h', window: '5h', remainingFraction: 1.0, resetTime: reset5hIso }
        ]
      }
    ]
  }, { currentModel: 'Claude Opus 5.5', nowMs });
  assert.equal(umbrellaClaude.activeGroup.displayName, 'Claude and GPT models');
  assert.equal(umbrellaClaude.remainingPct, 100);

  const umbrellaGemini = core.normalizeQuotaSummary({
    groups: [
      {
        displayName: 'Gemini Models',
        buckets: [
          { bucketId: 'gem-7d', window: 'weekly', remainingFraction: 0.75, resetTime: { seconds: reset7dSec } },
          { bucketId: 'gem-5h', window: '5h', remainingFraction: 1.0, resetTime: reset5hIso }
        ]
      },
      {
        displayName: 'Claude and GPT models',
        buckets: [
          { bucketId: 'cg-7d', window: 'weekly', remainingFraction: 0.05, resetTime: { seconds: reset7dSec } }
        ]
      }
    ]
  }, { currentModel: 'MODEL_PLACEHOLDER_M427', nowMs });
  assert.equal(umbrellaGemini.activeGroup.displayName, 'Gemini Models');
  assert.equal(umbrellaGemini.remainingPct, 75);

  // 3) Per-key suffix slot isolation & standard USD deduction
  const slotA = core.resolveApiKeySlotId({ active: true, savedKeyLength: 39, savedKeySuffix: 'x9Qa' });
  const slotB = core.resolveApiKeySlotId({ active: true, savedKeyLength: 39, savedKeySuffix: '7Kp2' });
  assert.notEqual(slotA.slotId, slotB.slotId);
  assert.equal(slotA.displayMask, '•••x9Qa');

  const unconf = core.evaluateApiKeyBalance(null, 12.5);
  assert.equal(unconf.configured, false);
  assert.equal(unconf.pillText, 'KEY');

  const dailyMap = {
    '2026-12-08': { total: 1000000, input: 1000000, output: 0, cache: 0, models: { 'gemini-4-carbon': { input: 1000000, output: 0, cache: 0, total: 1000000 } } },
    '2026-12-09': { total: 2000000, input: 1000000, output: 1000000, cache: 0, models: { 'gemini-4-carbon': { input: 1000000, output: 1000000, cache: 0, total: 2000000 } } }
  };
  const costSinceToday = core.computeStandardCostSinceDate(dailyMap, '2026-12-09');
  assert.ok(costSinceToday > 10, 'Standard cost on 2026-12-09 must exclude 2026-12-08 and apply standard retail rates');

  const entry = { anchorBalanceUSD: 50, warnThresholdUSD: 20, baselineCostUSD: 10, anchorDate: '2026-12-09', anchorAt: nowMs };
  const evNormal = core.evaluateApiKeyBalance(entry, 25); // spent $15 -> $35 left (> $20 warn, 70%)
  assert.equal(evNormal.pillText, '$35.00');
  assert.equal(evNormal.remainingFraction, 0.7);
  assert.equal(evNormal.remainingPct, 70);
  assert.equal(evNormal.tone, 'normal');

  const evWarn = core.evaluateApiKeyBalance(entry, 42.5); // spent $32.5 -> $17.50 left (<= $20 warn, 35%)
  assert.equal(evWarn.pillText, '$17.50');
  assert.equal(evWarn.remainingFraction, 0.35);
  assert.equal(evWarn.remainingPct, 35);
  assert.equal(evWarn.tone, 'warn');

  const evDepleted = core.evaluateApiKeyBalance(entry, 61.25); // spent $51.25 -> -$1.25 (<= 0 danger, clamped 0%)
  assert.equal(evDepleted.pillText, '-$1.25');
  assert.equal(evDepleted.remainingFraction, 0);
  assert.equal(evDepleted.remainingPct, 0);
  assert.equal(evDepleted.tone, 'danger');
});

test('v3.3.2: estimateCheckpointTokens and applyPostCompactionContext immediately reflect compacted context until next planner turn', () => {
  const core = require('./meter-core');

  // 1) Pre-compaction generatorMetadata at step 2055 (346.4K on 1M budget with native system+tools breakdown)
  const preLatest = core.summarize({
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
  });
  assert.equal(preLatest.actual, 346405);
  assert.equal(preLatest.lastStepIndex, 2055);

  // 2) Running or intentOnly checkpoint must NOT trigger post-compaction override
  const runningSteps = [
    { stepIndex: 2055, plannerResponse: { response: 'old reply' }, metadata: { modelUsage: { inputTokens: 2226, cacheReadTokens: 343669, outputTokens: 510 } } },
    { stepIndex: 2058, type: 'CORTEX_STEP_TYPE_CHECKPOINT', status: 'CORTEX_STEP_STATUS_RUNNING', checkpoint: { sessionSummary: 'partial' } }
  ];
  const runningSess = core.analyzeSteps(runningSteps);
  assert.equal(runningSess.lastCheckpointDone, false);
  assert.equal(core.applyPostCompactionContext(preLatest, runningSess), preLatest);

  const intentOnlySteps = [
    { stepIndex: 2055, plannerResponse: { response: 'old reply' } },
    { stepIndex: 2058, type: 'CORTEX_STEP_TYPE_CHECKPOINT', status: 'CORTEX_STEP_STATUS_DONE', checkpoint: { intentOnly: true, userIntent: 'fix bug' } }
  ];
  const intentSess = core.analyzeSteps(intentOnlySteps);
  assert.equal(intentSess.lastCheckpointDone, false);
  assert.equal(core.applyPostCompactionContext(preLatest, intentSess), preLatest);

  // 3) Completed CHECKPOINT at step 2058 with modelUsage responseOutputTokens + carried userRequests/artifacts
  const doneCpStep = {
    stepIndex: 2058,
    type: 'CORTEX_STEP_TYPE_CHECKPOINT',
    status: 'CORTEX_STEP_STATUS_DONE',
    metadata: {
      modelUsage: { inputTokens: 287455, outputTokens: 3518, thinkingOutputTokens: 89, responseOutputTokens: 3429 }
    },
    checkpoint: {
      includedStepIndexEnd: 2058,
      sessionSummary: 'Compacted summary',
      userRequests: ['x'.repeat(4000)],
      artifactSnapshots: [{ name: 'plan.md', path: 'C:/plan.md', summary: 'y'.repeat(2000) }]
    }
  };
  const cpTok = core.estimateCheckpointTokens(doneCpStep);
  // 3429 summary + floor((4000 + 7 + 10 + 2000) / 4) = 3429 + 1504 = 4933
  assert.equal(cpTok, 3429 + Math.floor((4000 + 7 + 10 + 2000) / 4));

  const postCpSess = core.analyzeSteps([
    { stepIndex: 2055, plannerResponse: { response: 'old reply' }, metadata: { modelUsage: { inputTokens: 2226, cacheReadTokens: 343669, outputTokens: 510 } } },
    doneCpStep
  ]);
  assert.equal(postCpSess.compactionCount, 1);
  assert.equal(postCpSess.lastCheckpointDone, true);
  assert.equal(postCpSess.lastCheckpointStepIdx, 2058);
  assert.equal(postCpSess.lastCheckpointTokens, cpTok);
  assert.equal(postCpSess.hasPostCheckpointPlannerTurn, false);

  const effective = core.applyPostCompactionContext(preLatest, postCpSess);
  assert.equal(effective.compactedSinceLastCall, true);
  assert.equal(effective.status, 'compacted');
  assert.equal(effective.preCompactionActual, 346405);
  assert.equal(effective.actual, 18000 + 17000 + cpTok);
  assert.equal(effective.compactionFreedTokens, 346405 - (18000 + 17000 + cpTok));
  assert.equal(effective.tokenBreakdown.source, 'compacted');
  assert.equal(effective.tokenBreakdown.messages, cpTok);
  assert.ok(effective.percent < 5, 'Post-compaction percent must drop from 35% to ~4%');

  // 4) Once next PLANNER_RESPONSE runs at step 2060 (> 2058), applyPostCompactionContext immediately yields to real server actual
  const nextTurnLatest = core.summarize({
    stepIndices: [2060],
    chatModel: {
      usage: { inputTokens: 41565, cacheReadTokens: 0, outputTokens: 862 },
      chatStartMetadata: { contextWindowMetadata: { maxContextTokens: 512000 } }
    }
  });
  assert.equal(nextTurnLatest.lastStepIndex, 2060);
  const afterNext = core.applyPostCompactionContext(nextTurnLatest, postCpSess);
  assert.equal(afterNext, nextTurnLatest);
  assert.equal(afterNext.actual, 42427);
  assert.equal(afterNext.compactedSinceLastCall, undefined);

  // 5) Hot-reload compatibility: pre-restart collector omitting lastCheckpointDone/lastCheckpointTokens still works via turns output
  const legacyHotReloadSess = {
    compactionCount: 1,
    lastCheckpointStepIdx: 2058,
    turns: [{ stepIndex: 2058, input: 287455, cache: 0, output: 3518 }],
    groups: { summaries: core.measure('summary') }
  };
  const legacyEff = core.applyPostCompactionContext(preLatest, legacyHotReloadSess);
  assert.equal(legacyEff.compactedSinceLastCall, true);
  assert.equal(legacyEff.actual, 18000 + 17000 + 3518);
});

test('v3.3.3: Antigravity v2.40+ local HTTP loopback origin works end-to-end across auth, IPC, preload, collector, and log discovery', async () => {
  const fs = require('node:fs');
  const http = require('node:http');
  const path = require('node:path');
  const vm = require('node:vm');
  const { getActiveLsOrigin, getSyncLsAuth, resolveLsAuth } = require('./auth-provider');
  const { isLocalMainFrameSender, getWindowWebContents } = require('./meter-main');
  const { pollGeneratorMetadataJsonAsync, collectQuotaStatusJsonAsync } = require('./meter-collector');
  const { extractLocalOriginsFromLogText } = require('./local-api');

  // 1) authBootstrap with v2.40 http://127.0.0.1:<port> matches exact origin & rejects wrong protocol/port
  const v240AuthBootstrap = {
    getActiveLsCsrfToken: () => 'csrf-v240-http-token',
    getActiveLsPort: () => 23054,
    getActiveLsBaseUrl: () => 'http://127.0.0.1:23054'
  };
  assert.equal(getActiveLsOrigin({ authBootstrap: v240AuthBootstrap }), 'http://127.0.0.1:23054');
  assert.equal(
    getSyncLsAuth('http://127.0.0.1:23054', { authBootstrap: v240AuthBootstrap })?.csrfToken,
    'csrf-v240-http-token'
  );
  assert.equal(
    getSyncLsAuth('https://127.0.0.1:23054', { authBootstrap: v240AuthBootstrap }),
    null,
    'Must reject protocol mismatch when active LS is HTTP'
  );
  assert.equal(
    getSyncLsAuth('http://127.0.0.1:23055', { authBootstrap: v240AuthBootstrap }),
    null,
    'Must reject port mismatch on local HTTP'
  );
  // Fallback when only getActiveLsPort + constants.WINDOW_ORIGIN are available
  assert.equal(
    getActiveLsOrigin({
      authBootstrap: { getActiveLsCsrfToken: () => 'tok', getActiveLsPort: () => 23054 },
      constants: { WINDOW_ORIGIN: 'http://127.0.0.1' }
    }),
    'http://127.0.0.1:23054'
  );
  const resolved = await resolveLsAuth('http://127.0.0.1:23054', null, { authBootstrap: v240AuthBootstrap });
  assert.equal(resolved?.source, 'authBootstrap');
  assert.equal(resolved?.csrfToken, 'csrf-v240-http-token');

  // 2) meter-main window detection & IPC sender validation for http://127.0.0.1:<port>
  const defaultSes = { id: 'default' };
  const sshSes = { id: 'persist:remote-ssh' };
  const httpMainFrame = { url: 'http://127.0.0.1:23054/c/11111111-1111-1111-1111-111111111111' };
  const httpHubWc = {
    isDestroyed: () => false,
    session: defaultSes,
    mainFrame: httpMainFrame,
    getURL: () => httpMainFrame.url
  };
  const win = { isDestroyed: () => false, contentView: { children: [{ webContents: httpHubWc }] } };
  assert.equal(getWindowWebContents(win, { defaultSession: defaultSes }), httpHubWc);
  assert.equal(
    isLocalMainFrameSender(
      { sender: httpHubWc, senderFrame: httpMainFrame },
      { authBootstrap: v240AuthBootstrap, defaultSession: defaultSes }
    )?.origin,
    'http://127.0.0.1:23054'
  );
  // Must still reject portless http://127.0.0.1/, wrong port, wrong protocol, and SSH session
  const portlessFrame = { url: 'http://127.0.0.1/c/11111111-1111-1111-1111-111111111111' };
  const portlessWc = { isDestroyed: () => false, session: defaultSes, mainFrame: portlessFrame, getURL: () => portlessFrame.url };
  assert.equal(isLocalMainFrameSender({ sender: portlessWc, senderFrame: portlessFrame }, { defaultSession: defaultSes }), null);
  const sshHttpWc = { isDestroyed: () => false, session: sshSes, mainFrame: httpMainFrame, getURL: () => httpMainFrame.url };
  assert.equal(
    isLocalMainFrameSender(
      { sender: sshHttpWc, senderFrame: httpMainFrame },
      { authBootstrap: v240AuthBootstrap, defaultSession: defaultSes }
    ),
    null
  );

  // 3) meter-preload exposes contextMeterAPI on local http://127.0.0.1:<port> & https://127.0.0.1:<port>, blocks external/SSH/portless
  const preloadSrc = fs.readFileSync(path.join(__dirname, 'meter-preload.js'), 'utf8');
  const runPreload = (loc, argv = [], isMainFrame = true) => {
    const exposed = {};
    const sandbox = {
      location: loc,
      globalThis: null,
      process: { argv, isMainFrame },
      require: id => {
        if (id !== 'electron') throw new Error(`unexpected require ${id}`);
        return {
          contextBridge: { exposeInMainWorld: (name, api) => { exposed[name] = api; } },
          ipcRenderer: { invoke: () => Promise.resolve() }
        };
      }
    };
    sandbox.globalThis = sandbox;
    vm.runInNewContext(preloadSrc, sandbox);
    return exposed;
  };
  assert.equal(typeof runPreload({ protocol: 'http:', hostname: '127.0.0.1', port: '23054' }).contextMeterAPI?.scan, 'function');
  assert.equal(typeof runPreload({ protocol: 'https:', hostname: '127.0.0.1', port: '20188' }).contextMeterAPI?.scan, 'function');
  assert.equal(runPreload({ protocol: 'http:', hostname: '127.0.0.1', port: '' }).contextMeterAPI, undefined);
  assert.equal(runPreload({ protocol: 'http:', hostname: 'example.com', port: '8080' }).contextMeterAPI, undefined);
  assert.equal(runPreload({ protocol: 'http:', hostname: '127.0.0.1', port: '23054' }, ['--agy-backend=ssh']).contextMeterAPI, undefined);

  // 4) local-api extractLocalOriginsFromLogText parses mixed v2.39 https:// and v2.40 http:// entries
  const mixedLog = [
    '[2026-12-12 10:33:46]   Local:       https://127.0.0.1:20188/',
    '[2026-12-12 12:59:28]   Local:       http://127.0.0.1:23813/',
    '[2026-12-12 13:00:21]   Local:       http://127.0.0.1:23054/'
  ].join('\n');
  assert.deepEqual(extractLocalOriginsFromLogText(mixedLog), [
    'http://127.0.0.1:23054',
    'http://127.0.0.1:23813',
    'https://127.0.0.1:20188'
  ]);

  // 5) meter-collector live loopback HTTP RPC succeeds without ERR_INVALID_PROTOCOL
  const srv = http.createServer((req, res) => {
    const token = req.headers['x-codeium-csrf-token'];
    if (token !== 'csrf-v240-http-token') {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ code: 'unauthenticated' }));
      return;
    }
    if (req.url === '/exa.language_server_pb.LanguageServerService/GetCascadeTrajectoryGeneratorMetadata') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        generatorMetadata: [{
          stepIndices: [3],
          chatModel: { usage: { inputTokens: 12345, outputTokens: 250 } }
        }]
      }));
      return;
    }
    if (req.url === '/exa.language_server_pb.LanguageServerService/GetUserStatus') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ userStatus: { userTier: { id: 'pro', name: 'Pro' }, cascadeModelConfigData: { clientModelConfigs: [] } } }));
      return;
    }
    if (req.url === '/exa.language_server_pb.LanguageServerService/GetGeminiApiKeyStatus') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ active: true, hasSavedKey: true, supported: true, savedKeyLength: 39, savedKeySuffix: 'ABCD' }));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve));
  const httpOrigin = `http://127.0.0.1:${srv.address().port}`;
  try {
    const metaOut = await pollGeneratorMetadataJsonAsync(
      httpOrigin,
      '64f0cef6-1c40-49db-81ca-d33d09f04e94',
      0,
      { csrfToken: 'csrf-v240-http-token' }
    );
    const parsedMeta = JSON.parse(metaOut.json);
    assert.equal(parsedMeta.generatorMetadata[0].chatModel.usage.inputTokens, 12345);

    const quotaOut = await collectQuotaStatusJsonAsync(httpOrigin, {
      force: true,
      csrfToken: 'csrf-v240-http-token'
    });
    const parsedQuota = JSON.parse(quotaOut.json);
    assert.equal(parsedQuota.apiKeyStatus.active, true);
    assert.equal(parsedQuota.apiKeyStatus.savedKeySuffix, 'ABCD');
    assert.equal(parsedQuota.userTier.name, 'Pro');
  } finally {
    await new Promise(resolve => srv.close(resolve));
  }
});

test('v3.4.0: per-turn v3 API Key ledger prevents double-counting, excludes non-Gemini models, applies actual promo rates, self-corrects downward, migrates v2 slots, and compacts old turns', () => {
  const {
    isGeminiApiKeyModel,
    anchorApiKeyLedgerSlot,
    reconcileApiKeyLedgerStore,
    evaluateApiKeyBalance
  } = require('./meter-core');
  const {
    extractRecentGeminiTurnsFromAttrCache,
    extractGeminiTurnsFromLiveRows
  } = require('./meter-collector');

  // 1) Gemini family filter strictly includes Gemini models and excludes Claude / GPT / unattributed
  assert.equal(isGeminiApiKeyModel('gemini-4-carbon'), true);
  assert.equal(isGeminiApiKeyModel('gemini-4-neon'), true);
  assert.equal(isGeminiApiKeyModel('gemini-4-hydrogen'), true);
  assert.equal(isGeminiApiKeyModel('gemini-pro-orchestrator'), true);
  assert.equal(isGeminiApiKeyModel('gemini-3.8-flash'), true);
  assert.equal(isGeminiApiKeyModel('MODEL_PLACEHOLDER_M427'), true);
  assert.equal(isGeminiApiKeyModel('MODEL_PLACEHOLDER_M535'), true);
  assert.equal(isGeminiApiKeyModel('claude-opus-5-5'), false);
  assert.equal(isGeminiApiKeyModel('claude-sonnet-5-5'), false);
  assert.equal(isGeminiApiKeyModel('gpt-oss-120b'), false);
  assert.equal(isGeminiApiKeyModel('unattributed'), false);

  // 2) extractRecentGeminiTurnsFromAttrCache filters out Claude and uses actual promo price for gemini-3.8-flash (through 2026-12-31)
  const attrCache = {
    cascadeModelConfigs: [],
    conversations: {
      'conv-1': {
        items: [
          ['rid-old', 'gemini-4-carbon', '2026-12-01', 1000000, 0, 100000], // >7d ago -> skipped
          ['rid-claude', 'claude-opus-5-5', '2026-12-14', 1000000, 0, 100000], // non-Gemini -> skipped
          ['rid-flash', 'gemini-3.8-flash', '2026-12-14', 1000000, 0, 100000], // promo $0.75 + $0.375 = $1.125 (NOT 2x $2.25!)
          ['rid-neon', 'gemini-4-neon', '2026-12-14', 100000, 0, 10000] // $0.30 + $0.15 = $0.45
        ]
      }
    }
  };
  const extracted = extractRecentGeminiTurnsFromAttrCache(attrCache, 7, '2026-12-14');
  assert.equal(extracted.turns.length, 2);
  const byKey = new Map(extracted.turns.map(([k, dk, c]) => [k, { dk, c }]));
  assert.equal(byKey.has('conv-1:rid-claude'), false);
  assert.equal(byKey.has('conv-1:rid-old'), false);
  assert.equal(byKey.get('conv-1:rid-flash').c, 1.125);
  assert.equal(byKey.get('conv-1:rid-neon').c, 0.45);

  const liveExtracted = extractGeminiTurnsFromLiveRows('conv-1', [
    { rid: 'rid-claude', rawModel: 'Claude Opus 5.5', input: 1000000, cache: 0, output: 100000, dateKey: '2026-12-14' },
    { rid: 'rid-neon', rawModel: 'MODEL_PLACEHOLDER_M532', input: 100000, cache: 0, output: 10000, dateKey: '2026-12-14' }
  ], [], '2026-12-14');
  assert.equal(liveExtracted.length, 1);
  assert.deepEqual(liveExtracted[0], ['conv-1:rid-neon', '2026-12-14', 0.45, 'gemini-4-neon', 0.45]);

  // 3) Anchor at T0 with existing pre-anchor turn 'conv-1:pre-1' -> pre-anchor turn must NEVER bill
  const akA = { active: true, hasSavedKey: true, supported: true, savedKeyLength: 53, savedKeySuffix: '8g' };
  const akSub = { active: false, hasSavedKey: false, supported: true, savedKeyLength: 0, savedKeySuffix: '' };
  let { store } = anchorApiKeyLedgerSlot(null, {
    slotId: '53:8g',
    anchorBalanceUSD: 75,
    warnThresholdUSD: 25,
    turns: [['conv-1:pre-1', '2026-12-14', 4.00]],
    turnsReady: true,
    extraBaselineTurnKeys: ['conv-1:pre-live-just-finished'],
    isActiveSlot: true,
    todayKey: '2026-12-14',
    nowMs: 1797200000000
  });
  assert.equal(store.slots['53:8g'].spentUSD, 0);

  // Live poll sees new turn 'conv-1:t1' ($0.60) + pre-anchor turns -> bills $0.60
  let r = reconcileApiKeyLedgerStore(store, {
    apiKeyStatus: akA,
    liveTurns: [
      ['conv-1:pre-1', '2026-12-14', 8.00], // retroactively repriced pre-anchor turn -> STILL ignored!
      ['conv-1:pre-live-just-finished', '2026-12-14', 1.20], // extraBaselineTurnKeys -> STILL ignored!
      ['conv-1:t1', '2026-12-14', 0.60]
    ],
    turnsReady: false,
    todayKey: '2026-12-14'
  });
  store = r.store;
  assert.equal(store.slots['53:8g'].spentUSD, 0.6);

  // Disk attrCache catches up with the EXACT SAME 'conv-1:t1' ($0.60) + subagent 'sub-1:s1' ($0.40) -> NO double-counting ($1.00 total, not $1.60!)
  r = reconcileApiKeyLedgerStore(store, {
    apiKeyStatus: akA,
    turns: [
      ['conv-1:pre-1', '2026-12-14', 8.00],
      ['conv-1:t1', '2026-12-14', 0.60],
      ['sub-1:s1', '2026-12-14', 0.40]
    ],
    turnsReady: true,
    todayKey: '2026-12-14'
  });
  store = r.store;
  assert.equal(store.slots['53:8g'].spentUSD, 1.0);

  // Downward self-correction: if 'conv-1:t1' is corrected from $0.60 -> $0.35, spentUSD drops to $0.75 (never ratchets!)
  r = reconcileApiKeyLedgerStore(store, {
    apiKeyStatus: akA,
    turns: [
      ['conv-1:t1', '2026-12-14', 0.35],
      ['sub-1:s1', '2026-12-14', 0.40]
    ],
    turnsReady: true,
    todayKey: '2026-12-14'
  });
  store = r.store;
  assert.equal(store.slots['53:8g'].spentUSD, 0.75);
  assert.equal(evaluateApiKeyBalance(store.slots['53:8g']).remainingUSD, 74.25);

  // 4) Switch to subscription -> spend $12 on subscription -> switch back to Key A -> Key A must NOT bill the $12!
  store = reconcileApiKeyLedgerStore(store, { apiKeyStatus: akSub, todayKey: '2026-12-14' }).store;
  assert.equal(store.lastActiveMode, 'subscription');
  store = reconcileApiKeyLedgerStore(store, {
    apiKeyStatus: akA,
    turns: [
      ['conv-1:t1', '2026-12-14', 0.35],
      ['sub-1:s1', '2026-12-14', 0.40],
      ['conv-sub:sub-turn', '2026-12-14', 12.00]
    ],
    turnsReady: true,
    todayKey: '2026-12-14'
  }).store;
  assert.equal(store.slots['53:8g'].spentUSD, 0.75);
  assert.equal(store.slots['53:8g'].carriedSpentUSD, 0.75);

  // New turn after switching back to Key A bills cleanly on top of carriedSpentUSD ($0.75 + $2.25 = $3.00)
  store = reconcileApiKeyLedgerStore(store, {
    apiKeyStatus: akA,
    turns: [
      ['conv-sub:sub-turn', '2026-12-14', 12.00],
      ['conv-2:after-back', '2026-12-14', 2.25]
    ],
    turnsReady: true,
    todayKey: '2026-12-14'
  }).store;
  assert.equal(store.slots['53:8g'].spentUSD, 3.0);

  // 5) Multi-day compaction (3 days later on 2026-12-17): 2026-12-14 turn rolls into settledSpentUSD, total stays $3.00
  store = reconcileApiKeyLedgerStore(store, {
    apiKeyStatus: akA,
    turns: [
      ['conv-2:after-back', '2026-12-14', 2.25],
      ['conv-3:day17', '2026-12-17', 1.50]
    ],
    turnsReady: true,
    todayKey: '2026-12-17'
  }).store;
  assert.equal(store.slots['53:8g'].spentUSD, 4.5);
  assert.equal(store.slots['53:8g'].settledSpentUSD, 2.25);
  assert.equal(store.slots['53:8g'].settledBeforeDate, '2026-12-15');
  assert.equal(Object.keys(store.slots['53:8g'].billedTurns).length, 1);

  // 6) Legacy v2 slot migration (like existing 53:8g): preserves spentUSD into carriedSpentUSD without re-billing old day
  const legacyV2 = {
    lastActiveMode: 'subscription',
    slots: {
      '53:8g': {
        anchorBalanceUSD: 75,
        warnThresholdUSD: 25,
        spentUSD: 10.5,
        cursorDate: '2026-12-12',
        cursorCostUSD: 29.3,
        anchorDate: '2026-12-12',
        anchorAt: 1797041474045,
        hidden: false
      }
    }
  };
  const migrated = reconcileApiKeyLedgerStore(legacyV2, {
    apiKeyStatus: akA,
    turns: [['conv-old:x1', '2026-12-14', 9.0]],
    turnsReady: true,
    snapshotComplete: true,
    todayKey: '2026-12-14'
  }).store;
  assert.equal(migrated.slots['53:8g'].ledgerVersion, 3);
  assert.equal(migrated.slots['53:8g'].carriedSpentUSD, 10.5);
  assert.equal(migrated.slots['53:8g'].spentUSD, 10.5);

  // 7) Regression [P1-2]: Unversioned legacy v2 slot ALREADY ACTIVE (same modeTag, no pendingBaseline) migrates cleanly without throwing!
  const legacyActiveV2 = {
    lastActiveMode: 'apikey:53:8g',
    slots: {
      '53:8g': {
        anchorBalanceUSD: 75,
        warnThresholdUSD: 25,
        spentUSD: 12.25,
        cursorDate: '2026-12-14',
        cursorCostUSD: 12.25,
        anchorDate: '2026-12-14',
        anchorAt: 1797200000000,
        hidden: false
      }
    }
  };
  const migratedActive = reconcileApiKeyLedgerStore(legacyActiveV2, {
    apiKeyStatus: akA,
    turns: [['conv-old:active-pre', '2026-12-14', 5.0]],
    turnsReady: true,
    snapshotComplete: true,
    todayKey: '2026-12-14'
  }).store;
  assert.equal(migratedActive.slots['53:8g'].ledgerVersion, 3);
  assert.equal(migratedActive.slots['53:8g'].carriedSpentUSD, 12.25);
  assert.equal(migratedActive.slots['53:8g'].spentUSD, 12.25);

  // 8) Regression [P1-1]: IPC public summary (summaryOnly: true, omitted turn maps) preserves spentUSD & billedTurnCount!
  const { normalizeApiKeyLedgerStore } = require('./meter-core');
  const adoptedSummary = normalizeApiKeyLedgerStore({
    lastActiveMode: 'apikey:53:8g',
    slots: {
      '53:8g': {
        ledgerVersion: 3,
        summaryOnly: true,
        anchorBalanceUSD: 75,
        warnThresholdUSD: 25,
        spentUSD: 14.75,
        billedTurnCount: 19,
        hidden: false
      }
    }
  });
  assert.equal(adoptedSummary.slots['53:8g'].spentUSD, 14.75);
  assert.equal(adoptedSummary.slots['53:8g'].billedTurnCount, 19);
  assert.equal(evaluateApiKeyBalance(adoptedSummary.slots['53:8g']).remainingUSD, 60.25);

  // 9) Regression [P2-1]: Incomplete snapshot (snapshotComplete: false) never finalizes baseline or advances settledBeforeDate
  const incompleteRes = reconcileApiKeyLedgerStore(legacyActiveV2, {
    apiKeyStatus: akA,
    turns: [['conv-old:active-pre', '2026-12-14', 5.0]],
    turnsReady: true,
    snapshotComplete: false,
    todayKey: '2026-12-14'
  });
  assert.equal(incompleteRes.mutated, false);
  assert.equal(incompleteRes.store.slots['53:8g'].ledgerVersion, undefined);

  // 10) Regression [P2-7]: Large turn map (> 4000 turns) preserves full billed spend without silent truncation
  const bigBilled = {};
  for (let i = 0; i < 4100; i++) bigBilled[`c:t${i}`] = [0.01, '2026-12-14'];
  const bigNorm = normalizeApiKeyLedgerStore({
    lastActiveMode: 'apikey:53:8g',
    slots: {
      '53:8g': {
        ledgerVersion: 3,
        anchorBalanceUSD: 100,
        carriedSpentUSD: 0,
        settledSpentUSD: 0,
        billedTurns: bigBilled,
        baselineTurnKeys: {}
      }
    }
  });
  assert.equal(Object.keys(bigNorm.slots['53:8g'].billedTurns).length, 4100);
  assert.equal(bigNorm.slots['53:8g'].spentUSD, 41);

  // 11) Regression: live charge arriving while pendingBaseline === true is billed immediately AND preserved (never excluded!) when complete snapshot lands
  let pend = anchorApiKeyLedgerSlot(null, {
    slotId: '53:8g',
    anchorBalanceUSD: 75,
    warnThresholdUSD: 15,
    turns: [],
    turnsReady: false,
    isActiveSlot: true,
    todayKey: '2026-12-14'
  }).store;
  assert.equal(pend.slots['53:8g'].pendingBaseline, true);
  pend = reconcileApiKeyLedgerStore(pend, {
    apiKeyStatus: akA,
    liveTurns: [['conv-live:post-1', '2026-12-14', 4.0]],
    turnsReady: false,
    snapshotComplete: false,
    todayKey: '2026-12-14'
  }).store;
  assert.equal(pend.slots['53:8g'].spentUSD, 4.0);
  pend = reconcileApiKeyLedgerStore(pend, {
    apiKeyStatus: akA,
    turns: [
      ['conv-pre:old-1', '2026-12-14', 9.0],
      ['conv-live:post-1', '2026-12-14', 4.0]
    ],
    turnsReady: true,
    snapshotComplete: true,
    todayKey: '2026-12-14'
  }).store;
  assert.equal(pend.slots['53:8g'].pendingBaseline, false);
  assert.equal(pend.slots['53:8g'].spentUSD, 4.0, 'Post-anchor live turn must stay billed after baseline finalizes');
  assert.equal(Object.prototype.hasOwnProperty.call(pend.slots['53:8g'].baselineTurnKeys, 'conv-pre:old-1'), true);
  assert.equal(Object.prototype.hasOwnProperty.call(pend.slots['53:8g'].baselineTurnKeys, 'conv-live:post-1'), false);

  // 12) Regression: legacy token-count fallback RID in attrCache canonicalizes identically to rescanned stable RID
  const convUuid = '11111111-2222-4333-8444-555555555555';
  const legacyAttrTurn = extractRecentGeminiTurnsFromAttrCache({
    cascadeModelConfigs: [],
    conversations: {
      [convUuid]: { items: [[`${convUuid}:3:10,11:100000:10000`, 'gemini-4-neon', '2026-12-14', 100000, 0, 10000]] }
    }
  }, 7, '2026-12-14');
  const rescannedAttrTurn = extractRecentGeminiTurnsFromAttrCache({
    cascadeModelConfigs: [],
    conversations: {
      [convUuid]: { items: [['idx:3:10,11', 'gemini-4-neon', '2026-12-14', 120000, 0, 12000]] }
    }
  }, 7, '2026-12-14');
  assert.equal(legacyAttrTurn.turns[0][0], rescannedAttrTurn.turns[0][0]);
});

test('v3.4.0: apikey-vault encrypts via OS adapter without plaintext leakage, rejects unavailable encryption, matches 2/4-char host suffixes, and setGeminiApiKeyAsync works over loopback HTTP', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const http = require('node:http');
  const { createApiKeyVault, doesVaultItemMatchHostStatus } = require('./apikey-vault');
  const { setGeminiApiKeyAsync } = require('./meter-collector');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agcm-vault-'));
  try {
    // 1) Refuses plaintext storage when OS encryption is unavailable
    const noEncVault = createApiKeyVault({
      stateDir: tmpDir,
      cryptoAdapter: { isAvailable: () => false, encryptString: () => Buffer.from(''), decryptString: () => '' }
    });
    const denied = noEncVault.saveKey({ apiKey: 'AIzaSyFakeKeyValue123456789012345678901', label: 'Test' });
    assert.equal(denied.ok, false);
    assert.equal(fs.existsSync(path.join(tmpDir, 'state', 'apikey-vault.json')), false);

    // 2) Reversible mock DPAPI adapter: XOR 0x5A so ciphertext never matches plaintext on disk
    const xorBuf = buf => Buffer.from(buf.map(b => b ^ 0x5a));
    const vault = createApiKeyVault({
      stateDir: tmpDir,
      cryptoAdapter: {
        isAvailable: () => true,
        encryptString: s => xorBuf(Buffer.from(String(s), 'utf8')),
        decryptString: b => xorBuf(Buffer.from(b)).toString('utf8')
      }
    });

    // Supports both 53-char key (like 53:8g) and 39-char AIza key; rejects whitespace/short keys
    assert.equal(vault.saveKey({ apiKey: 'short' }).ok, false);
    assert.equal(vault.saveKey({ apiKey: 'AIzaSyBad Key With Spaces 123456789' }).ok, false);

    const key53 = 'AQ.' + 'Ab8RN6'.repeat(8) + 'k98g'; // length 55 -> adjust to 53
    const exactKey53 = key53.slice(0, 51) + '8g';
    assert.equal(exactKey53.length, 53);
    const saved = vault.saveKey({ apiKey: exactKey53, label: 'GDP 赠金主 Key' });
    assert.equal(saved.ok, true);
    assert.equal(saved.item.keyLength, 53);
    assert.equal(saved.item.label, 'GDP 赠金主 Key');
    assert.equal(saved.item.cipherBase64, undefined, 'Public vault item must never leak cipherBase64');

    // Disk file must NEVER contain plaintext key
    const diskText = fs.readFileSync(path.join(tmpDir, 'state', 'apikey-vault.json'), 'utf8');
    assert.equal(diskText.includes(exactKey53), false);

    // Matches host status with 2-char suffix ('8g') and rejects wrong length/suffix
    assert.equal(doesVaultItemMatchHostStatus(saved.item, { hasSavedKey: true, savedKeyLength: 53, savedKeySuffix: '8g' }), true);
    assert.equal(doesVaultItemMatchHostStatus(saved.item, { hasSavedKey: true, savedKeyLength: 39, savedKeySuffix: '8g' }), false);
    assert.equal(doesVaultItemMatchHostStatus(saved.item, { hasSavedKey: true, savedKeyLength: 53, savedKeySuffix: 'zz' }), false);

    // Deduplicates same key on re-save & decrypts cleanly for main process
    const resaved = vault.saveKey({ apiKey: exactKey53, label: 'GDP 主 Key' });
    assert.equal(resaved.ok, true);
    assert.equal(resaved.items.length, 1);
    assert.equal(resaved.item.label, 'GDP 主 Key');
    const dec = vault.decryptKeyForMainProcess(saved.item.id);
    assert.equal(dec.ok, true);
    assert.equal(dec.key, exactKey53);

    // 3) Live loopback HTTP test for setGeminiApiKeyAsync (set key, switch back to subscription, and secret redaction on error)
    let storedKey = '';
    const srv = http.createServer((req, res) => {
      let body = '';
      req.on('data', c => { body += c; });
      req.on('end', () => {
        if (req.url === '/exa.language_server_pb.LanguageServerService/SetGeminiApiKey') {
          const parsed = JSON.parse(body || '{}');
          if (parsed.apiKey === 'BAD_ECHO_KEY_1234567890') {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ message: 'Invalid key: BAD_ECHO_KEY_1234567890' }));
            return;
          }
          storedKey = parsed.apiKey || '';
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end('{}');
          return;
        }
        if (req.url === '/exa.language_server_pb.LanguageServerService/GetGeminiApiKeyStatus') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({
            active: false,
            hasSavedKey: Boolean(storedKey),
            supported: true,
            savedKeyLength: storedKey.length,
            savedKeySuffix: storedKey ? storedKey.slice(-2) : '',
            restartMessage: storedKey ? 'Restart Antigravity to use your API key.' : 'Restart Antigravity to switch back.'
          }));
          return;
        }
        if (req.url === '/exa.language_server_pb.LanguageServerService/GetUserStatus') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ userStatus: { userTier: { id: 'ultra', name: 'Ultra' }, cascadeModelConfigData: { clientModelConfigs: [] } } }));
          return;
        }
        if (req.url === '/exa.language_server_pb.LanguageServerService/RetrieveUserQuotaSummary') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ groups: [] }));
          return;
        }
        res.writeHead(404);
        res.end();
      });
    });
    await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve));
    const origin = `http://127.0.0.1:${srv.address().port}`;
    try {
      const setOut = await setGeminiApiKeyAsync(origin, exactKey53, { csrfToken: 'tok-v340' });
      assert.equal(setOut.payload.apiKeyStatus.hasSavedKey, true);
      assert.equal(setOut.payload.apiKeyStatus.savedKeyLength, 53);
      assert.equal(setOut.payload.apiKeyStatus.savedKeySuffix, '8g');
      assert.match(setOut.payload.apiKeyStatus.restartMessage, /Restart/);

      const clearOut = await setGeminiApiKeyAsync(origin, '', { csrfToken: 'tok-v340' });
      assert.equal(clearOut.payload.apiKeyStatus.hasSavedKey, false);
      assert.match(clearOut.payload.apiKeyStatus.restartMessage, /Restart/);

      await assert.rejects(
        () => setGeminiApiKeyAsync(origin, 'BAD_ECHO_KEY_1234567890', { csrfToken: 'tok-v340' }),
        err => !String(err.message).includes('BAD_ECHO_KEY_1234567890')
      );
    } finally {
      await new Promise(resolve => srv.close(resolve));
    }

    assert.equal(vault.removeKey(saved.item.id).ok, true);
    assert.equal(vault.listPublicItems().items.length, 0);

    // 4) Regression [P2-3]: Duplicate 2-char suffix keys stay ambiguous unless selectedVaultId disambiguates
    const { resolveUniqueMatchedVaultItem } = require('./apikey-vault');
    const dupA = 'AQ.' + 'A'.repeat(46) + 'aa8g';
    const dupB = 'AQ.' + 'B'.repeat(46) + 'bb8g';
    const sA = vault.saveKey({ apiKey: dupA, label: 'Key A' });
    const sB = vault.saveKey({ apiKey: dupB, label: 'Key B' });
    assert.equal(sA.ok, true);
    assert.equal(sB.ok, true);
    const dupStatus = { hasSavedKey: true, savedKeyLength: 53, savedKeySuffix: '8g' };
    const amb = resolveUniqueMatchedVaultItem(vault.listPublicItems().items, dupStatus, '');
    assert.equal(amb.ambiguous, true);
    assert.equal(amb.item, null);
    const disamb = resolveUniqueMatchedVaultItem(vault.listPublicItems().items, dupStatus, sB.item.id);
    assert.equal(disamb.ambiguous, false);
    assert.equal(disamb.item?.id, sB.item.id);

    // 5) Regression [P2-8]: Corrupt vault file blocks writes instead of silently overwriting recoverable data
    const vaultPath = path.join(tmpDir, 'state', 'apikey-vault.json');
    fs.writeFileSync(vaultPath, '{corrupted json', 'utf8');
    const listedCorrupt = vault.listPublicItems();
    assert.ok(listedCorrupt.readError);
    const blockedSave = vault.saveKey({ apiKey: exactKey53, label: 'Should Fail' });
    assert.equal(blockedSave.ok, false);
    assert.equal(fs.readFileSync(vaultPath, 'utf8'), '{corrupted json', 'Corrupt vault file must never be overwritten');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});









test('v3.5.0: Gemini Helium pricing, external provider exclusion, Team rolling 7d pool ledger, channel-switch isolation, Carbon 1x/3x weight, and exhaustion snapshot', () => {
  const {
    normalizeModelFamily,
    isExternalProviderModel,
    isGeminiApiKeyModel,
    calculateTurnCost,
    summarize,
    resolveModelQuota,
    resolveManagedTeamProfile,
    normalizeApiKeyLedgerStore,
    configureTeamLedgerSlot,
    recordTeamExhaustionInStore,
    reconcileApiKeyLedgerStore,
    evaluateTeamQuotaPool
  } = require('./meter-core');

  // 1) Gemini Helium (M556..M559) & external provider guard
  assert.equal(normalizeModelFamily('MODEL_PLACEHOLDER_M556'), 'gemini-helium');
  assert.equal(normalizeModelFamily('MODEL_PLACEHOLDER_M559'), 'gemini-helium');
  assert.equal(normalizeModelFamily('Gemini Helium (XHigh)'), 'gemini-helium');
  const heliumTurn = calculateTurnCost({
    rawModel: 'MODEL_PLACEHOLDER_M556',
    input: 1_000_000,
    cache: 2_000_000,
    output: 100_000,
    dateKey: '2026-12-19'
  }, { pricingMode: 'actual' });
  assert.equal(heliumTurn.modelKey, 'gemini-helium');
  assert.equal(Number(heliumTurn.costUSD.toFixed(4)), Number((1.50 + 0.15 + 0.75).toFixed(4)));
  assert.equal(resolveModelQuota('MODEL_PLACEHOLDER_M556', [
    { label: 'Gemini Helium (High)', modelOrAlias: { model: 'MODEL_PLACEHOLDER_M556' }, quotaInfo: {} }
  ])?.poolName, 'Gemini Helium 配额');

  assert.equal(isExternalProviderModel('Gemini 4 Carbon · Devin (High)'), true);
  assert.equal(isExternalProviderModel('GLM-5.4 · WorkBuddy'), true);
  assert.equal(isExternalProviderModel('MODEL_EXT_DEVIN_1', [
    { modelId: 'MODEL_EXT_DEVIN_1', label: 'Gemini 4 Carbon · Devin (High)' }
  ]), true, 'Resolved display label must also trigger external provider exclusion');
  assert.equal(isGeminiApiKeyModel('MODEL_EXT_DEVIN_1', [
    { modelId: 'MODEL_EXT_DEVIN_1', label: 'Gemini 4 Carbon · Devin (High)' }
  ]), false);
  assert.equal(isExternalProviderModel('gemini-4-carbon-high'), false);
  assert.equal(isGeminiApiKeyModel('Gemini 4 Carbon · Devin (High)'), false, 'External plugin models must not bill Google Gemini quota/key');
  assert.equal(normalizeModelFamily('Gemini 4 Carbon · Devin (High)'), 'gemini-4-carbon', 'General cost estimation still maps family');

  // 2) Managed Team profile detection
  const teamQuotaSummary = {
    groups: [
      { displayName: 'Gemini Models', description: 'Your Gemini usage draws from your quota, with optional pay-as-you-go overages managed by your administrator.' },
      { displayName: 'Third-Party Models', description: 'Not included in base quota.' }
    ]
  };
  const tp = resolveManagedTeamProfile({
    apiKeyStatus: { active: false },
    quotaSummary: teamQuotaSummary,
    userTier: { id: 'ws-gemini-teams-standard-tier', name: 'Gemini Teams Standard' },
    accountDomain: 'admin@sorrelcraft.tech'
  });
  assert.equal(tp.active, true);
  assert.equal(tp.slotId, 'team:sorrelcraft.tech');
  assert.equal(tp.displayDomain, 'sorrelcraft.tech');
  assert.equal(tp.defaultCapUSD, 600);

  // Unidentified org (missing domain) marks identityPending and does NOT write to a shared team:workspace slot
  const tpNoDomain = resolveManagedTeamProfile({
    apiKeyStatus: { active: false },
    quotaSummary: teamQuotaSummary,
    userTier: { id: 'ws-gemini-teams-standard-tier', name: 'Gemini Teams Standard' },
    accountDomain: ''
  });
  assert.equal(tpNoDomain.active, true);
  assert.equal(tpNoDomain.identityPending, true);
  assert.equal(tpNoDomain.slotId, '');
  const pendingOrgRes = reconcileApiKeyLedgerStore(null, {
    apiKeyStatus: { active: false },
    teamProfile: tpNoDomain,
    turns: [],
    turnsReady: true,
    snapshotComplete: true
  });
  assert.equal(pendingOrgRes.mutated, true);
  assert.equal(pendingOrgRes.store.lastActiveMode, 'team:pending');
  assert.deepEqual(pendingOrgRes.store.slots, {});

  assert.equal(resolveManagedTeamProfile({
    apiKeyStatus: { active: true },
    quotaSummary: teamQuotaSummary,
    userTier: { id: 'ws-gemini-teams-standard-tier', name: 'Gemini Teams Standard' },
    accountDomain: 'admin@sorrelcraft.tech'
  }).active, false);

  // 3) Team slot baseline isolation, multi-model split, Carbon 1x vs 3x, and summaryOnly IPC parity
  const preExistingTurns = [
    ['c_old:r1', '2026-12-18', 25.0, 'gemini-4-carbon', 25.0]
  ];
  let store = reconcileApiKeyLedgerStore(null, {
    apiKeyStatus: { active: false },
    teamProfile: tp,
    turns: preExistingTurns,
    turnsReady: true,
    snapshotComplete: true,
    todayKey: '2026-12-19',
    nowMs: 1766110000000
  }).store;
  assert.equal(store.lastActiveMode, 'team:sorrelcraft.tech');
  assert.equal(store.slots['team:sorrelcraft.tech'].rawSpentUSD, 0, 'Pre-switch turns must be excluded in baseline');

  const day1Turns = [
    ...preExistingTurns,
    ['c_team:t1', '2026-12-19', 40.0, 'gemini-4-carbon', 40.0],
    ['c_team:t2', '2026-12-19', 12.0, 'gemini-4-neon', 12.0],
    ['c_team:t3', '2026-12-19', 3.0, 'gemini-helium', 3.0]
  ];
  store = reconcileApiKeyLedgerStore(store, {
    apiKeyStatus: { active: false },
    teamProfile: tp,
    turns: day1Turns,
    turnsReady: true,
    snapshotComplete: true,
    todayKey: '2026-12-19'
  }).store;

  const ev1x = evaluateTeamQuotaPool(store.slots['team:sorrelcraft.tech'], tp, 1766110000000 + 86400 * 1000);
  assert.equal(ev1x.rawSpentUSD, 55);
  assert.equal(ev1x.weightedSpentUSD, 55);
  assert.equal(ev1x.carbonSpentUSD, 40);
  assert.equal(ev1x.neonSpentUSD, 12);
  assert.equal(ev1x.otherSpentUSD, 3);
  assert.equal(ev1x.remainingUSD, 545);
  assert.equal(ev1x.remainingPct, 91);
  assert.equal(ev1x.pillText, '7d 91%');
  assert.equal(ev1x.compactPillText, '91%');
  assert.equal(ev1x.countdownSpaced, '6d');

  store = configureTeamLedgerSlot(store, {
    slotId: tp.slotId,
    carbonWeight: 3,
    todayKey: '2026-12-19'
  }).store;
  const ev3x = evaluateTeamQuotaPool(store.slots[tp.slotId], tp, 1766110000000 + 86400 * 1000);
  assert.equal(ev3x.rawSpentUSD, 55);
  assert.equal(ev3x.weightedSpentUSD, 135);
  assert.equal(ev3x.remainingUSD, 465);
  assert.equal(ev3x.pillText, '7d 78%');

  // Low-water (<=20%) appends compact reset countdown matching personal subscription ('7d 10% · 6d')
  const lowWaterEv = evaluateTeamQuotaPool({
    ...store.slots[tp.slotId],
    summaryOnly: true,
    carbonWeight: 1,
    carbonSpentUSD: 540,
    neonSpentUSD: 0,
    otherSpentUSD: 0,
    rawSpentUSD: 540
  }, tp, 1766110000000 + 86400 * 1000);
  assert.equal(lowWaterEv.pillText, '7d 10% · 6d');

  const ipcSummary = normalizeApiKeyLedgerStore({
    lastActiveMode: store.lastActiveMode,
    slots: {
      [tp.slotId]: {
        kind: 'team',
        ledgerVersion: 3,
        summaryOnly: true,
        carbonWeight: 3,
        warnRemainingPct: 20,
        rawSpentUSD: 55,
        carbonSpentUSD: 40,
        neonSpentUSD: 12,
        otherSpentUSD: 3,
        weightedSpentUSD: 135,
        spentUSD: 135,
        billedTurnCount: 3,
        hidden: false
      }
    }
  });
  assert.equal(evaluateTeamQuotaPool(ipcSummary.slots[tp.slotId], tp).weightedSpentUSD, 135);

  // 4) Switch away to API Key (spends $30 on c_ak:k1), then switch back to Team -> $30 excluded, prior $55 Team kept!
  store = configureTeamLedgerSlot(store, { slotId: tp.slotId, carbonWeight: 1, todayKey: '2026-12-19' }).store;
  store = reconcileApiKeyLedgerStore(store, {
    apiKeyStatus: { active: true, savedKeyLength: 53, savedKeySuffix: '8g' },
    turns: day1Turns,
    turnsReady: true,
    snapshotComplete: true,
    todayKey: '2026-12-20'
  }).store;
  const withAkTurn = [
    ...day1Turns,
    ['c_ak:k1', '2026-12-20', 30.0, 'gemini-4-carbon', 30.0]
  ];
  store = reconcileApiKeyLedgerStore(store, {
    apiKeyStatus: { active: false },
    teamProfile: tp,
    turns: withAkTurn,
    turnsReady: true,
    snapshotComplete: true,
    todayKey: '2026-12-20'
  }).store;
  assert.equal(store.slots[tp.slotId].rawSpentUSD, 55, 'Switching back to Team must keep prior Team turns and exclude away API Key turns');

  // 5) Rolling 7-day window aging: on 2026-12-26 (minDate = 2026-12-20), 2026-12-19 turns age out
  const day8Turns = [
    ['c_team:t_new', '2026-12-25', 18.5, 'gemini-4-carbon', 18.5]
  ];
  store = reconcileApiKeyLedgerStore(store, {
    apiKeyStatus: { active: false },
    teamProfile: tp,
    turns: day8Turns,
    turnsReady: true,
    snapshotComplete: true,
    todayKey: '2026-12-26'
  }).store;
  assert.equal(store.slots[tp.slotId].rawSpentUSD, 18.5, 'Turns older than 7 calendar days must age out of Team rolling window');

  // 6) Exhaustion snapshot (Gemini-only, first-of-cycle frozen), pending switch preservation on settings edit, deferred reset guard, hot-update merge, & cycle reset
  const ignoredExtEx = recordTeamExhaustionInStore(store, {
    slotId: tp.slotId,
    model: 'Gemini 4 Carbon · Devin (High)',
    todayKey: '2026-12-26',
    nowMs: 1766709000000
  });
  assert.equal(ignoredExtEx.mutated, false, 'External model quota_exhausted must never record Team pool snapshot');

  store = recordTeamExhaustionInStore(store, {
    slotId: tp.slotId,
    model: 'Gemini 4 Carbon (High)',
    todayKey: '2026-12-26',
    nowMs: 1766710000000
  }).store;
  assert.equal(store.slots[tp.slotId].lastExhaustion?.rawSpentUSD, 18.5);

  // Subsequent exhaustion later in the same cycle does NOT overwrite the frozen first snapshot
  const secondEx = recordTeamExhaustionInStore(store, {
    slotId: tp.slotId,
    model: 'Gemini 4 Neon (High)',
    todayKey: '2026-12-26',
    nowMs: 1766720000000
  });
  assert.equal(secondEx.mutated, false);
  assert.equal(secondEx.store.slots[tp.slotId].lastExhaustion?.model, 'Gemini 4 Carbon (High)');

  // Editing Team settings while returning from another channel before snapshot completes must NOT clobber lastActiveMode
  const awayStore = { ...store, lastActiveMode: 'apikey:53:8g' };
  const editedWhileAway = configureTeamLedgerSlot(awayStore, {
    slotId: tp.slotId,
    carbonWeight: 3,
    isActiveSlot: true,
    turnsReady: false,
    todayKey: '2026-12-26'
  }).store;
  assert.equal(editedWhileAway.lastActiveMode, 'apikey:53:8g');

  // Deferred reset when turnsReady is false refuses to create an incomplete pendingBaseline
  const deferredReset = configureTeamLedgerSlot(store, {
    slotId: tp.slotId,
    resetCycle: true,
    turnsReady: false,
    todayKey: '2026-12-26'
  });
  assert.equal(deferredReset.deferred, true);
  assert.equal(deferredReset.mutated, false);

  // summarize() distinguishes ownRawModel from inherited previousValidContext.rawModel and parses stepTimestampMs
  const modellessFailure = summarize(
    { chatModel: { retryInfos: [{ error: 'RESOURCE_EXHAUSTED: quota exceeded' }] } },
    { previousValidContext: { rawModel: 'gemini-4-carbon', actual: 12000, budget: 256000 } }
  );
  assert.equal(modellessFailure.status, 'quota_exhausted');
  assert.equal(modellessFailure.rawModel, 'gemini-4-carbon');
  assert.equal(modellessFailure.ownRawModel, '', 'Model-less failure must not fake ownRawModel from previousValidContext');

  const tsIso = '2026-12-19T04:15:30.000Z';
  const freshGeminiFailure = summarize({
    chatModel: {
      model: 'MODEL_PLACEHOLDER_M556',
      createdAt: tsIso,
      retryInfos: [{ error: 'RESOURCE_EXHAUSTED: quota exceeded' }]
    }
  });
  assert.equal(freshGeminiFailure.status, 'quota_exhausted');
  assert.equal(freshGeminiFailure.ownRawModel, 'MODEL_PLACEHOLDER_M556');
  assert.equal(freshGeminiFailure.stepTimestampMs, Date.parse(tsIso));

  store = configureTeamLedgerSlot(store, {
    slotId: tp.slotId,
    capCleared: true,
    todayKey: '2026-12-26'
  }).store;
  const evUnanchored = evaluateTeamQuotaPool(store.slots[tp.slotId], tp);
  assert.equal(evUnanchored.configured, false);
  assert.equal(evUnanchored.pillText, '7d $18.50');

  store = configureTeamLedgerSlot(store, {
    slotId: tp.slotId,
    capCleared: false,
    weeklyCapUSD: 600,
    resetCycle: true,
    turns: day8Turns,
    turnsReady: true,
    todayKey: '2026-12-26',
    nowMs: 1766750000000
  }).store;
  assert.equal(store.slots[tp.slotId].rawSpentUSD, 0);
  assert.equal(store.slots[tp.slotId].lastExhaustion, undefined);

  // Pre-reset exhaustion (stepTimestampMs 45s BEFORE cycleResetAt) must never freeze the new cycle's snapshot
  const preResetEx = recordTeamExhaustionInStore(store, {
    slotId: tp.slotId,
    model: 'Gemini 4 Carbon (High)',
    stepTimestampMs: 1766750000000 - 45000,
    todayKey: '2026-12-26',
    nowMs: 1766750005000
  });
  assert.equal(preResetEx.mutated, false);
  assert.equal(preResetEx.store.slots[tp.slotId].lastExhaustion, undefined);

  // Org A -> unidentified Org B (identityPending) -> Org A must exclude Org B's turns on return
  let orgStore = reconcileApiKeyLedgerStore(store, {
    apiKeyStatus: { active: false },
    teamProfile: tpNoDomain,
    turns: day8Turns,
    turnsReady: true,
    snapshotComplete: true,
    todayKey: '2026-12-26',
    nowMs: 1766751000000
  }).store;
  assert.equal(orgStore.lastActiveMode, 'team:pending');
  const withOrgBTurns = [
    ...day8Turns,
    ['c_org_b:b1', '2026-12-26', 22.0, 'gemini-4-carbon', 22.0, 1766751500000]
  ];
  orgStore = reconcileApiKeyLedgerStore(orgStore, {
    apiKeyStatus: { active: false },
    teamProfile: tp,
    turns: withOrgBTurns,
    turnsReady: true,
    snapshotComplete: true,
    todayKey: '2026-12-26',
    nowMs: 1766752000000
  }).store;
  assert.equal(orgStore.slots[tp.slotId].rawSpentUSD, 0, 'Unidentified org B turns must not leak into Team A on return');

  // Delayed switch baseline (incomplete snapshot on return) must exclude pre-return away turns yet bill post-return background Team turns
  let delayedStore = reconcileApiKeyLedgerStore(orgStore, {
    apiKeyStatus: { active: true, savedKeyLength: 53, savedKeySuffix: '8g' },
    turns: withOrgBTurns,
    turnsReady: true,
    snapshotComplete: true,
    todayKey: '2026-12-26',
    nowMs: 1766753000000
  }).store;
  delayedStore = reconcileApiKeyLedgerStore(delayedStore, {
    apiKeyStatus: { active: false },
    teamProfile: tp,
    turns: withOrgBTurns,
    turnsReady: true,
    snapshotComplete: false,
    deferredConvIds: ['c_def_away'],
    todayKey: '2026-12-26',
    nowMs: 1766754000000
  }).store;
  assert.equal(delayedStore.slots[tp.slotId].pendingSwitchBaseline, true);
  const completedTurns = [
    ...withOrgBTurns,
    ['c_def_away:a1', '2026-12-26', 14.0, 'gemini-4-carbon', 14.0, 1766753500000],
    ['c_bg_worker:w1', '2026-12-26', 9.5, 'gemini-4-neon', 9.5, 1766754500000]
  ];
  delayedStore = reconcileApiKeyLedgerStore(delayedStore, {
    apiKeyStatus: { active: false },
    teamProfile: tp,
    turns: completedTurns,
    turnsReady: true,
    snapshotComplete: true,
    todayKey: '2026-12-26',
    nowMs: 1766755000000
  }).store;
  assert.equal(delayedStore.slots[tp.slotId].pendingSwitchBaseline, undefined);
  assert.equal(delayedStore.slots[tp.slotId].rawSpentUSD, 9.5, 'Post-return background Team turn must be billed while pre-return deferred turn is excluded');

  // Immediate switch where scan finishes AFTER quotaObservedAt (nowMs = 1766760000000) must still bill turns arriving during the scan (tsMs = 1766760200000)
  let inScanStore = reconcileApiKeyLedgerStore(delayedStore, {
    apiKeyStatus: { active: true, savedKeyLength: 53, savedKeySuffix: '8g' },
    turns: completedTurns,
    turnsReady: true,
    snapshotComplete: true,
    todayKey: '2026-12-26',
    nowMs: 1766759000000
  }).store;
  const turnsDuringScan = [
    ...completedTurns,
    ['c_in_scan:t1', '2026-12-26', 6.25, 'gemini-4-carbon', 6.25, 1766760200000]
  ];
  inScanStore = reconcileApiKeyLedgerStore(inScanStore, {
    apiKeyStatus: { active: false },
    teamProfile: tp,
    turns: turnsDuringScan,
    turnsReady: true,
    snapshotComplete: true,
    todayKey: '2026-12-26',
    nowMs: 1766760000000
  }).store;
  assert.equal(inScanStore.slots[tp.slotId].rawSpentUSD, 15.75, 'Turn arriving after quotaObservedAt during immediate scan must be billed');

  // Newly created Team ledger sets slotCreatedAt (not cycleResetAt), and timestamp-less exhaustion observed before a real reset is rejected
  const freshSlotStore = reconcileApiKeyLedgerStore(null, {
    apiKeyStatus: { active: false },
    teamProfile: tp,
    turns: [],
    turnsReady: true,
    snapshotComplete: true,
    todayKey: '2026-12-26',
    nowMs: 1766770000000
  }).store;
  assert.equal(freshSlotStore.slots[tp.slotId].cycleResetAt, undefined);
  assert.equal(freshSlotStore.slots[tp.slotId].slotCreatedAt, 1766770000000);
  const preCreationAccepted = recordTeamExhaustionInStore(freshSlotStore, {
    slotId: tp.slotId,
    model: 'gemini-4-carbon',
    stepTimestampMs: 1766769999000,
    todayKey: '2026-12-26',
    nowMs: 1766770001000
  });
  assert.equal(preCreationAccepted.mutated, true, 'Newly created ledger must not drop buffered startup exhaustion observed just before slot creation');

  const resetForObsTest = configureTeamLedgerSlot(freshSlotStore, {
    slotId: tp.slotId,
    resetCycle: true,
    turns: [],
    turnsReady: true,
    todayKey: '2026-12-26',
    nowMs: 1766775000000
  }).store;
  const staleObsRejected = recordTeamExhaustionInStore(resetForObsTest, {
    slotId: tp.slotId,
    model: 'gemini-4-carbon',
    observedAt: 1766774999000,
    todayKey: '2026-12-26',
    nowMs: 1766775001000
  });
  assert.equal(staleObsRejected.mutated, false, 'Timestamp-less exhaustion observed before reset must not cross reset boundary');

  // Late-arriving background turn whose timestamp predates cycleResetAt (1766775000000) must be baselined, never billed to the new cycle
  const afterLatePreResetTurn = reconcileApiKeyLedgerStore(resetForObsTest, {
    apiKeyStatus: { active: false },
    teamProfile: tp,
    turns: [
      ['c_late_pre_reset:r1', '2026-12-26', 11.0, 'gemini-4-carbon', 11.0, 1766774998000],
      ['c_post_reset:r2', '2026-12-26', 4.5, 'gemini-4-neon', 4.5, 1766775002000]
    ],
    turnsReady: true,
    snapshotComplete: true,
    todayKey: '2026-12-26',
    nowMs: 1766775005000
  }).store;
  assert.equal(afterLatePreResetTurn.slots[tp.slotId].rawSpentUSD, 4.5, 'Late pre-reset turn must be excluded while post-reset turn is billed');

  // Tentative timestamp-less live report reversed when authoritative history later supplies a pre-reset or pre-switch timestamp
  let revStore = reconcileApiKeyLedgerStore(afterLatePreResetTurn, {
    apiKeyStatus: { active: false },
    teamProfile: tp,
    turns: [],
    turnsReady: false,
    liveTurns: [['c_rev:r1', '2026-12-26', 4.0, 'gemini-4-carbon', 4.0]],
    todayKey: '2026-12-26',
    nowMs: 1766775006000
  }).store;
  assert.equal(revStore.slots[tp.slotId].rawSpentUSD, 8.5);
  revStore = reconcileApiKeyLedgerStore(revStore, {
    apiKeyStatus: { active: false },
    teamProfile: tp,
    turns: [
      ['c_post_reset:r2', '2026-12-26', 4.5, 'gemini-4-neon', 4.5, 1766775002000],
      ['c_rev:r1', '2026-12-26', 4.0, 'gemini-4-carbon', 4.0, 1766774997000]
    ],
    turnsReady: true,
    snapshotComplete: true,
    todayKey: '2026-12-26',
    nowMs: 1766775007000
  }).store;
  assert.equal(revStore.slots[tp.slotId].rawSpentUSD, 4.5, 'Corrected pre-reset timestamp must reverse prior timestamp-less live charge');

  // Late live report with pre-switch timestamp while switch baseline is pending must never be billed
  let swStore = reconcileApiKeyLedgerStore(revStore, {
    apiKeyStatus: { active: true, savedKeyLength: 53, savedKeySuffix: '8g' },
    turns: [],
    turnsReady: true,
    snapshotComplete: true,
    todayKey: '2026-12-26',
    nowMs: 1766776000000
  }).store;
  swStore = reconcileApiKeyLedgerStore(swStore, {
    apiKeyStatus: { active: false },
    teamProfile: tp,
    turns: [],
    turnsReady: false,
    snapshotComplete: false,
    liveTurns: [['c_pre_sw_live:l1', '2026-12-26', 7.0, 'gemini-4-carbon', 7.0, 1766776500000]],
    todayKey: '2026-12-26',
    nowMs: 1766777000000
  }).store;
  assert.equal(swStore.slots[tp.slotId].rawSpentUSD, 4.5, 'Pre-switch live turn while baseline is pending must be rejected');

  // Visit 1 tentative turn keeps Visit 1 cutoff across a second switch; partial baseline untimestamped turn bills once post-cutoff timestamp arrives; >256 tentative turns all reverse
  let multiSwStore = reconcileApiKeyLedgerStore(null, {
    apiKeyStatus: { active: false },
    teamProfile: tp,
    turns: [],
    turnsReady: true,
    snapshotComplete: true,
    todayKey: '2026-12-26',
    nowMs: 1766780000000
  }).store;
  multiSwStore = reconcileApiKeyLedgerStore(multiSwStore, {
    apiKeyStatus: { active: false },
    teamProfile: tp,
    turns: [],
    turnsReady: false,
    liveTurns: [['c_v1:live1', '2026-12-26', 6.0, 'gemini-4-carbon', 6.0]],
    todayKey: '2026-12-26',
    nowMs: 1766780500000
  }).store;
  multiSwStore = reconcileApiKeyLedgerStore(multiSwStore, {
    apiKeyStatus: { active: true, savedKeyLength: 53, savedKeySuffix: '8g' },
    turns: [],
    turnsReady: true,
    snapshotComplete: true,
    todayKey: '2026-12-26',
    nowMs: 1766781000000
  }).store;
  // Return to Team with partial snapshot containing untimestamped post-switch turn 'c_v2:post1'
  multiSwStore = reconcileApiKeyLedgerStore(multiSwStore, {
    apiKeyStatus: { active: false },
    teamProfile: tp,
    turns: [['c_v2:post1', '2026-12-26', 8.0, 'gemini-4-neon', 8.0]],
    turnsReady: true,
    snapshotComplete: false,
    deferredConvIds: ['c_def'],
    todayKey: '2026-12-26',
    nowMs: 1766782000000
  }).store;
  // Complete scan supplies: Visit 1 turn timestamp (1766780500000 > 1766780000000), Visit 2 post-switch timestamp (1766782500000 > 1766782000000), and late pre-Visit-2 turn (1766781500000 <= 1766782000000)
  multiSwStore = reconcileApiKeyLedgerStore(multiSwStore, {
    apiKeyStatus: { active: false },
    teamProfile: tp,
    turns: [
      ['c_v1:live1', '2026-12-26', 6.0, 'gemini-4-carbon', 6.0, 1766780500000],
      ['c_v2:post1', '2026-12-26', 8.0, 'gemini-4-neon', 8.0, 1766782500000],
      ['c_away_late:a9', '2026-12-26', 20.0, 'gemini-4-carbon', 20.0, 1766781500000]
    ],
    turnsReady: true,
    snapshotComplete: true,
    todayKey: '2026-12-26',
    nowMs: 1766783000000
  }).store;
  assert.equal(multiSwStore.slots[tp.slotId].rawSpentUSD, 14.0, 'Visit 1 turn and Visit 2 post-cutoff turn must both bill while away turn is excluded');
  // Late history arriving AFTER baseline completion with pre-switch timestamp must also be excluded
  multiSwStore = reconcileApiKeyLedgerStore(multiSwStore, {
    apiKeyStatus: { active: false },
    teamProfile: tp,
    turns: [
      ['c_v1:live1', '2026-12-26', 6.0, 'gemini-4-carbon', 6.0, 1766780500000],
      ['c_v2:post1', '2026-12-26', 8.0, 'gemini-4-neon', 8.0, 1766782500000],
      ['c_away_very_late:a10', '2026-12-26', 15.0, 'gemini-4-carbon', 15.0, 1766781800000]
    ],
    turnsReady: true,
    snapshotComplete: true,
    todayKey: '2026-12-26',
    nowMs: 1766784000000
  }).store;
  assert.equal(multiSwStore.slots[tp.slotId].rawSpentUSD, 14.0, 'Late pre-switch history turn must not bill');

  // 300 (>256) timestamp-less live turns all carry per-turn minValidTs across normalization and all reverse when pre-cutoff timestamps arrive
  const bulkLive = Array.from({ length: 300 }, (_, idx) => [`c_bulk:r${idx}`, '2026-12-26', 1.0, 'gemini-4-carbon', 1.0]);
  let bulkStore = reconcileApiKeyLedgerStore(multiSwStore, {
    apiKeyStatus: { active: false },
    teamProfile: tp,
    turns: [],
    turnsReady: false,
    liveTurns: bulkLive,
    todayKey: '2026-12-26',
    nowMs: 1766784500000
  }).store;
  bulkStore = normalizeApiKeyLedgerStore(JSON.parse(JSON.stringify(bulkStore)));
  assert.equal(bulkStore.slots[tp.slotId].rawSpentUSD, 314.0);
  const bulkPreSwitchHistory = bulkLive.map(row => [...row, 1766781900000]);
  bulkStore = reconcileApiKeyLedgerStore(bulkStore, {
    apiKeyStatus: { active: false },
    teamProfile: tp,
    turns: bulkPreSwitchHistory,
    turnsReady: true,
    snapshotComplete: true,
    todayKey: '2026-12-26',
    nowMs: 1766785000000
  }).store;
  assert.equal(bulkStore.slots[tp.slotId].rawSpentUSD, 14.0, 'All 300 pre-cutoff tentative turns must reverse without any 256-entry truncation');
});

// Helper to construct minimal protobuf wire payloads for step_type=23 metadata & gen_metadata tests
function encodeProtoVarintForTest(n) {
  let v = BigInt(n);
  const out = [];
  do {
    let b = Number(v & 0x7fn);
    v >>= 7n;
    if (v > 0n) b |= 0x80;
    out.push(b);
  } while (v > 0n);
  return Buffer.from(out);
}
function encodeProtoFieldVarint(fieldNum, val) {
  return Buffer.concat([encodeProtoVarintForTest((fieldNum << 3) | 0), encodeProtoVarintForTest(val)]);
}
function encodeProtoFieldBytes(fieldNum, buf) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(String(buf), 'utf8');
  return Buffer.concat([encodeProtoVarintForTest((fieldNum << 3) | 2), encodeProtoVarintForTest(b.length), b]);
}
function makeCheckpointMetadataBlobForTest(modelEnumId) {
  const f9 = encodeProtoFieldVarint(1, modelEnumId);
  return encodeProtoFieldBytes(9, f9);
}
function makeGenMetadataBlobForTest(modelEnum, baseId, displayLabel) {
  const mapEntry = Buffer.concat([
    encodeProtoFieldBytes(1, 'model_enum'),
    encodeProtoFieldBytes(2, modelEnum)
  ]);
  const f1 = Buffer.concat([
    encodeProtoFieldBytes(19, baseId),
    encodeProtoFieldBytes(20, mapEntry),
    encodeProtoFieldBytes(21, displayLabel)
  ]);
  return encodeProtoFieldBytes(1, f1);
}

test('v3.6.0: CHECKPOINT step parsing, protobuf step_type=23 enum decoding, node:sqlite lookup, neighbor fallback, and active session checkpointSteps', () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const {
    parsePlannerStepLine,
    parseCheckpointStepLine,
    decodeCheckpointMetadataBlob,
    decodeGenMetadataPlaceholderMapping,
    resolveCheckpointModelFromEnumId,
    attributeConversationCheckpoints,
    buildActiveSessionCheckpointSteps,
    __test
  } = require('./meter-collector');

  // 1) parseCheckpointStepLine parses valid CHECKPOINT lines, skips 0-token legacy rows, and ignores tool outputs
  const validCp = JSON.stringify({
    step_index: 823,
    source: 'MODEL',
    type: 'CHECKPOINT',
    status: 'DONE',
    created_at: '2026-12-19T02:11:17Z',
    input_tokens: 107337,
    cache_read_tokens: 0,
    output_tokens: 5523
  });
  const parsedCp = parseCheckpointStepLine(validCp);
  assert.deepEqual(parsedCp, {
    stepIndex: 823,
    createdAt: '2026-12-19T02:11:17Z',
    input: 107337,
    output: 5523,
    cache: 0,
    total: 112860
  });
  // parsePlannerStepLine stays strictly PLANNER_RESPONSE
  assert.equal(parsePlannerStepLine(validCp), null);

  // step_index: 0 is preserved as 0 (not null)
  const zeroIdxCp = parseCheckpointStepLine(JSON.stringify({
    step_index: 0,
    type: 'CHECKPOINT',
    created_at: '2026-12-19T02:11:17Z',
    input_tokens: 1000,
    cache_read_tokens: 0,
    output_tokens: 200
  }));
  assert.equal(zeroIdxCp.stepIndex, 0);

  // 0-token legacy CHECKPOINT row is skipped
  const zeroTokenCp = JSON.stringify({
    step_index: 10,
    type: 'CHECKPOINT',
    created_at: '2026-11-01T00:00:00Z',
    input_tokens: 0,
    cache_read_tokens: 0,
    output_tokens: 0
  });
  assert.equal(parseCheckpointStepLine(zeroTokenCp), null);

  // Tool output mentioning CHECKPOINT & input_tokens is rejected
  const toolTrap = JSON.stringify({
    type: 'CORTEX_STEP_TYPE_VIEW_FILE',
    viewFile: { content: '{"type":"CHECKPOINT","input_tokens":999999,"output_tokens":1000}' }
  });
  assert.equal(parseCheckpointStepLine(toolTrap), null);

  // 2) Protobuf f9.f1 checkpoint metadata decoding + gen_metadata placeholder decoding
  const blobCarbon = makeCheckpointMetadataBlobForTest(1427);
  assert.deepEqual(decodeCheckpointMetadataBlob(blobCarbon), { modelEnumId: 1427 });
  assert.equal(resolveCheckpointModelFromEnumId(1427, null, []), 'gemini-4-carbon-high');
  assert.equal(resolveCheckpointModelFromEnumId(1535, null, []), 'gemini-4-neon-xhigh');
  assert.equal(resolveCheckpointModelFromEnumId(1525, null, []), 'gemini-4-hydrogen-high');
  assert.equal(resolveCheckpointModelFromEnumId(1556, null, []), 'gemini-helium-high');
  assert.equal(resolveCheckpointModelFromEnumId(1417, null, []), 'gemini-4-argon-high');
  assert.equal(resolveCheckpointModelFromEnumId(1318, null, []), 'gemini-3.8-flash-high');
  assert.equal(resolveCheckpointModelFromEnumId(1322, null, []), 'gemini-3.1-pro');
  assert.equal(resolveCheckpointModelFromEnumId(1047, null, []), 'gemini-2.5-pro');
  assert.equal(resolveCheckpointModelFromEnumId(1402, null, []), 'claude-opus-5-5-high');
  assert.equal(resolveCheckpointModelFromEnumId(1405, null, []), 'claude-sonnet-5-5-high');

  const gmBlob = makeGenMetadataBlobForTest('MODEL_PLACEHOLDER_M999', 'devin/claude-opus-5-5', 'Devin · Claude Opus 5.5');
  assert.deepEqual(decodeGenMetadataPlaceholderMapping(gmBlob), {
    modelEnum: 'MODEL_PLACEHOLDER_M999',
    baseId: 'devin/claude-opus-5-5',
    displayLabel: 'Devin · Claude Opus 5.5'
  });

  // 3) node:sqlite read-only DB lookup (when available) + neighbor PLANNER_RESPONSE fallback (following preferred over preceding)
  let nodeSqlite = null;
  try { nodeSqlite = require('node:sqlite'); } catch {}

  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-cp-attr-test-'));
  try {
    const agDir = path.join(tmpHome, '.gemini', 'antigravity');
    const convDir = path.join(agDir, 'conversations');
    const convId = '11111111-1111-4111-8111-111111111111';
    const logDir = path.join(agDir, 'brain', convId, '.system_generated', 'logs');
    fs.mkdirSync(convDir, { recursive: true });
    fs.mkdirSync(logDir, { recursive: true });

    // Transcript with preceding Carbon, checkpoint @ 20, following Neon, and trailing checkpoint @ 40 (no following)
    const transcriptLines = [
      JSON.stringify({ step_index: 10, type: 'PLANNER_RESPONSE', model: 'gemini-4-carbon-high', created_at: '2026-12-19T02:00:00Z', input_tokens: 10000, cache_read_tokens: 50000, output_tokens: 1000 }),
      JSON.stringify({ step_index: 20, type: 'CHECKPOINT', created_at: '2026-12-19T02:05:00Z', input_tokens: 80000, cache_read_tokens: 0, output_tokens: 4000 }),
      JSON.stringify({ step_index: 30, type: 'PLANNER_RESPONSE', model: 'gemini-4-neon-xhigh', created_at: '2026-12-19T02:10:00Z', input_tokens: 12000, cache_read_tokens: 40000, output_tokens: 1500 }),
      JSON.stringify({ step_index: 40, type: 'CHECKPOINT', created_at: '2026-12-19T02:15:00Z', input_tokens: 90000, cache_read_tokens: 0, output_tokens: 3000 })
    ];
    fs.writeFileSync(path.join(logDir, 'transcript.jsonl'), transcriptLines.join('\n') + '\n', 'utf8');

    const cpInputs = [
      { stepIndex: 20, inputTokens: 80000, cacheReadTokens: 0, outputTokens: 4000, createdAtMs: Date.parse('2026-12-19T02:05:00Z'), dateKey: '2026-12-19' },
      { stepIndex: 40, inputTokens: 90000, cacheReadTokens: 0, outputTokens: 3000, createdAtMs: Date.parse('2026-12-19T02:15:00Z'), dateKey: '2026-12-19' }
    ];

    // Without .db -> neighbor fallback prefers immediately FOLLOWING PLANNER_RESPONSE (step 30 Neon for cp@20), else PRECEDING (step 30 Neon for cp@40)
    const fallbackRes = attributeConversationCheckpoints(agDir, convId, cpInputs, {});
    assert.equal(fallbackRes.length, 2);
    assert.equal(fallbackRes[0].rid, 'cp:20');
    assert.equal(fallbackRes[0].model, 'gemini-4-neon-xhigh', 'Should prefer immediately following PLANNER_RESPONSE when .db is absent');
    assert.equal(fallbackRes[1].rid, 'cp:40');
    assert.equal(fallbackRes[1].model, 'gemini-4-neon-xhigh', 'Should fall back to immediately preceding PLANNER_RESPONSE when no following exists');

    if (nodeSqlite && typeof nodeSqlite.DatabaseSync === 'function') {
      const dbPath = path.join(convDir, `${convId}.db`);
      const db = new nodeSqlite.DatabaseSync(dbPath);
      try {
        db.exec('CREATE TABLE steps (idx INTEGER PRIMARY KEY, step_type INTEGER, metadata BLOB);');
        db.exec('CREATE TABLE gen_metadata (idx INTEGER PRIMARY KEY, data BLOB, size INTEGER);');
        db.prepare('INSERT INTO steps (idx, step_type, metadata) VALUES (?, ?, ?)').run(20, 23, makeCheckpointMetadataBlobForTest(1427));
        db.prepare('INSERT INTO steps (idx, step_type, metadata) VALUES (?, ?, ?)').run(40, 23, makeCheckpointMetadataBlobForTest(1999));
        db.prepare('INSERT INTO gen_metadata (idx, data, size) VALUES (?, ?, ?)').run(0, gmBlob, gmBlob.length);
      } finally {
        db.close();
      }

      // With .db -> exact protobuf enum overrides neighbor fallback (cp@20 -> Carbon, cp@40 -> dynamic Devin external model)
      const dbRes = attributeConversationCheckpoints(agDir, convId, cpInputs, {});
      assert.equal(dbRes[0].model, 'gemini-4-carbon-high');
      assert.equal(dbRes[0].modelKey, 'gemini-4-carbon');
      assert.equal(dbRes[1].model, 'Devin · Claude Opus 5.5');
      assert.equal(dbRes[1].modelKey, 'Devin · Claude Opus 5.5');

      // Active session buildActiveSessionCheckpointSteps returns exact contract shape
      const sessionCps = buildActiveSessionCheckpointSteps([
        { type: 'CORTEX_STEP_TYPE_USER_INPUT', userInput: { userResponse: 'compact please' } },
        {
          type: 'CORTEX_STEP_TYPE_CHECKPOINT',
          status: 'CORTEX_STEP_STATUS_DONE',
          metadata: {
            sourceTrajectoryStepInfo: { stepIndex: 20 },
            createdAt: '2026-12-19T02:05:00Z',
            modelUsage: { inputTokens: '80000', cacheReadTokens: '0', outputTokens: '4000' }
          },
          checkpoint: { sessionSummary: 'summary' }
        },
        {
          type: 'CORTEX_STEP_TYPE_CHECKPOINT',
          status: 'CORTEX_STEP_STATUS_DONE',
          metadata: {
            sourceTrajectoryStepInfo: { stepIndex: 21 },
            createdAt: '2026-12-19T02:06:00Z',
            modelUsage: { inputTokens: '0', cacheReadTokens: '0', outputTokens: '0' }
          },
          checkpoint: { sessionSummary: 'legacy zero token' }
        }
      ], convId, { homeDir: tmpHome });
      assert.equal(sessionCps.length, 1);
      assert.deepEqual(sessionCps[0], {
        stepIndex: 20,
        rid: 'cp:20',
        model: 'gemini-4-carbon-high',
        inputTokens: 80000,
        cacheReadTokens: 0,
        outputTokens: 4000,
        createdAtMs: Date.parse('2026-12-19T02:05:00Z'),
        dateKey: '2026-12-19'
      });

      // Forced disable of node:sqlite degrades gracefully to neighbor fallback without throwing
      __test.setDisableNodeSqlite(true);
      try {
        const degraded = attributeConversationCheckpoints(agDir, convId, cpInputs, {});
        assert.equal(degraded[0].model, 'gemini-4-neon-xhigh');
      } finally {
        __test.setDisableNodeSqlite(false);
      }
    }
  } finally {
    __test.resetState();
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('v3.6.0: scannedDaily + attrCache cpRev backfill reconciles without scaleInp distortion and avoids cross-conversation cp:stepIndex collision', async () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const {
    collectTokenHistoryAsync,
    INDEX_PARSER_VERSION,
    CHECKPOINT_ATTR_REV,
    __test
  } = require('./meter-collector');

  assert.ok(INDEX_PARSER_VERSION >= 2, 'INDEX_PARSER_VERSION must be bumped to trigger clean one-time full rescan');
  assert.equal(CHECKPOINT_ATTR_REV, 1);

  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-cp-backfill-test-'));
  try {
    const agDir = path.join(tmpHome, '.gemini', 'antigravity');
    const convA = 'aaaaaaaa-1111-4111-8111-111111111111';
    const convB = 'bbbbbbbb-2222-4222-8222-222222222222';
    const logA = path.join(agDir, 'brain', convA, '.system_generated', 'logs');
    const logB = path.join(agDir, 'brain', convB, '.system_generated', 'logs');
    fs.mkdirSync(logA, { recursive: true });
    fs.mkdirSync(logB, { recursive: true });

    // Both conversations have a CHECKPOINT at the exact same step_index=50 on 2026-12-19!
    const fileA = path.join(logA, 'transcript.jsonl');
    const fileB = path.join(logB, 'transcript.jsonl');
    fs.writeFileSync(fileA, [
      JSON.stringify({ step_index: 10, type: 'PLANNER_RESPONSE', model: 'gemini-4-carbon-high', created_at: '2026-12-19T02:00:00Z', input_tokens: 10000, cache_read_tokens: 40000, output_tokens: 2000 }),
      JSON.stringify({ step_index: 50, type: 'CHECKPOINT', created_at: '2026-12-19T02:10:00Z', input_tokens: 100000, cache_read_tokens: 0, output_tokens: 5000 })
    ].join('\n') + '\n', 'utf8');
    fs.writeFileSync(fileB, [
      JSON.stringify({ step_index: 10, type: 'PLANNER_RESPONSE', model: 'gemini-4-neon-xhigh', created_at: '2026-12-19T03:00:00Z', input_tokens: 20000, cache_read_tokens: 30000, output_tokens: 1000 }),
      JSON.stringify({ step_index: 50, type: 'CHECKPOINT', created_at: '2026-12-19T03:10:00Z', input_tokens: 80000, cache_read_tokens: 20000, output_tokens: 4000 })
    ].join('\n') + '\n', 'utf8');

    const stA = fs.statSync(fileA);
    const stB = fs.statSync(fileB);

    // Pre-seed an unchanged v3 attrCache WITHOUT cpRev and WITHOUT checkpoint items
    const attrPath = path.join(agDir, 'model_attribution_cache_v3.json');
    fs.writeFileSync(attrPath, JSON.stringify({
      schemaVersion: 3,
      userTier: null,
      cascadeModelConfigs: [],
      trajectoryMeta: { titles: {}, parentMap: {}, sideQuestions: {} },
      conversations: {
        [convA]: {
          tSize: stA.size,
          tMtime: Math.round(stA.mtimeMs),
          items: [['resp-a1', 'gemini-4-carbon', '2026-12-19', 10000, 40000, 2000, Date.parse('2026-12-19T02:00:00Z')]]
        },
        [convB]: {
          tSize: stB.size,
          tMtime: Math.round(stB.mtimeMs),
          items: [['resp-b1', 'gemini-4-neon', '2026-12-19', 20000, 30000, 1000, Date.parse('2026-12-19T03:00:00Z')]]
        }
      }
    }), 'utf8');

    __test.resetState();
    const out = await collectTokenHistoryAsync({ homeDir: tmpHome, force: true, useWorker: false });
    const day = out.dailyMap['2026-12-19'];
    assert.ok(day, '2026-12-19 daily bucket must exist');
    // scannedDaily totals = planner + both checkpoints:
    // input = 10000 + 100000 + 20000 + 80000 = 210000
    // cache = 40000 + 0 + 30000 + 20000 = 90000
    // output = 2000 + 5000 + 1000 + 4000 = 12000
    assert.equal(day.input, 210000);
    assert.equal(day.cache, 90000);
    assert.equal(day.output, 12000);
    assert.equal(day.total, 312000);
    assert.equal(day.steps, 4);

    // Exact model reconciliation with zero scaleInp distortion and zero cp:50 collision between convA & convB!
    assert.ok(day.models['gemini-4-carbon'], 'Carbon model bucket must be present');
    assert.ok(day.models['gemini-4-neon'], 'Neon model bucket must be present');
    assert.equal(day.models['gemini-4-carbon'].input, 110000);
    assert.equal(day.models['gemini-4-carbon'].cache, 40000);
    assert.equal(day.models['gemini-4-carbon'].output, 7000);
    assert.equal(day.models['gemini-4-carbon'].steps, 2);
    assert.equal(day.models['gemini-4-neon'].input, 100000);
    assert.equal(day.models['gemini-4-neon'].cache, 50000);
    assert.equal(day.models['gemini-4-neon'].output, 5000);
    assert.equal(day.models['gemini-4-neon'].steps, 2);

    // Verify disk attrCache was updated with cpRev: 1, cp:50, and exact tsMs
    const updatedAttr = JSON.parse(fs.readFileSync(attrPath, 'utf8'));
    assert.equal(updatedAttr.conversations[convA].cpRev, 1);
    assert.equal(updatedAttr.conversations[convB].cpRev, 1);
    const cpItemA = updatedAttr.conversations[convA].items.find(it => it[0] === 'cp:50');
    const cpItemB = updatedAttr.conversations[convB].items.find(it => it[0] === 'cp:50');
    assert.ok(cpItemA, 'convA must have backfilled cp:50 item');
    assert.ok(cpItemB, 'convB must have backfilled cp:50 item');
    assert.equal(cpItemA[6], Date.parse('2026-12-19T02:10:00Z'));
    assert.equal(cpItemB[6], Date.parse('2026-12-19T03:10:00Z'));
  } finally {
    __test.resetState();
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('v3.6.0: cp:<stepIndex> ledger handling — canonicalizeTurnRid, external devin exclusion, Team ledger, and API-Key pre-anchor non-deduction guard', () => {
  const {
    anchorApiKeyLedgerSlot,
    reconcileApiKeyLedgerStore,
    resolveManagedTeamProfile
  } = require('./meter-core');
  const {
    canonicalizeTurnRid,
    extractRecentGeminiTurnsFromAttrCache,
    extractGeminiTurnsFromLiveRows
  } = require('./meter-collector');

  // 1) canonicalizeTurnRid keeps cp:<stepIndex> intact and distinct from idx:*
  assert.equal(canonicalizeTurnRid('cp:823', 'conv-1', 0, '2026-12-19'), 'cp:823');
  assert.notEqual(canonicalizeTurnRid('cp:0', 'conv-1', 0, '2026-12-19'), canonicalizeTurnRid('', 'conv-1', 0, '2026-12-19'));

  // 2) External devin/... checkpoints are excluded from both attrCache & liveRows Gemini turns
  const attrTurns = extractRecentGeminiTurnsFromAttrCache({
    cascadeModelConfigs: [],
    conversations: {
      'conv-1': {
        items: [
          ['cp:100', 'gemini-4-carbon', '2026-12-19', 100000, 0, 5000, 1797610000000],
          ['cp:200', 'devin/claude-opus-5-5', '2026-12-19', 100000, 0, 5000, 1797615000000],
          ['cp:300', 'Devin · Gemini 4 Carbon', '2026-12-19', 100000, 0, 5000, 1797620000000]
        ]
      }
    }
  }, 7, '2026-12-19');
  assert.equal(attrTurns.turns.length, 1);
  assert.equal(attrTurns.turns[0][0], 'conv-1:cp:100');
  assert.equal(attrTurns.turns[0][5], 1797610000000);

  const liveTurns = extractGeminiTurnsFromLiveRows('conv-1', [
    { rid: 'cp:400', rawModel: 'gemini-4-neon-xhigh', input: 100000, cache: 0, output: 5000, dateKey: '2026-12-19', stepTimestampMs: 1797650000000 },
    { rid: 'cp:401', rawModel: 'devin/gemini-4-carbon', input: 100000, cache: 0, output: 5000, dateKey: '2026-12-19', stepTimestampMs: 1797650500000 }
  ], [], '2026-12-19');
  assert.equal(liveTurns.length, 1);
  assert.equal(liveTurns[0][0], 'conv-1:cp:400');
  assert.equal(liveTurns[0][5], 1797650000000);

  // 3) CRITICAL: API-Key pre-anchor guard prevents backfilled historical cp:* turns on the anchor date from falsely deducting balance
  const akStatus = { active: true, savedKeyLength: 39, savedKeySuffix: 'abcd' };
  const anchorAtMs = Date.parse('2026-12-19T12:00:00Z');
  const preAnchorTs = Date.parse('2026-12-19T08:30:00Z');
  const exactAnchorTs = anchorAtMs;
  const postAnchorTs = Date.parse('2026-12-19T12:15:00Z');

  let { store } = anchorApiKeyLedgerSlot(null, {
    slotId: '39:abcd',
    anchorBalanceUSD: 100,
    warnThresholdUSD: 15,
    turns: [['conv-1:resp-existing', '2026-12-19', 2.0, 'gemini-4-carbon', 2.0, preAnchorTs]],
    turnsReady: true,
    isActiveSlot: true,
    todayKey: '2026-12-19',
    nowMs: anchorAtMs
  });

  // Newly backfilled historical checkpoints on anchor date (turnTs <= anchorAt) MUST enter baselineTurnKeys and NOT deduct spentUSD,
  // while a post-anchor checkpoint (turnTs > anchorAt) and a legacy turnTs === 0 turn still bill normally.
  const recRes = reconcileApiKeyLedgerStore(store, {
    apiKeyStatus: akStatus,
    todayKey: '2026-12-19',
    nowMs: postAnchorTs + 1000,
    turnsReady: true,
    snapshotComplete: true,
    turns: [
      ['conv-1:resp-existing', '2026-12-19', 2.0, 'gemini-4-carbon', 2.0, preAnchorTs],
      ['conv-1:cp:115', '2026-12-19', 1.931, 'gemini-4-carbon', 1.931, preAnchorTs],
      ['conv-1:cp:116', '2026-12-19', 0.5, 'gemini-4-carbon', 0.5, exactAnchorTs],
      ['conv-1:cp:500', '2026-12-19', 0.4049, 'gemini-4-neon', 0.4049, postAnchorTs],
      ['conv-1:legacy-no-ts', '2026-12-19', 0.25]
    ]
  });
  store = recRes.store;
  const slot = store.slots['39:abcd'];
  assert.equal(Object.prototype.hasOwnProperty.call(slot.baselineTurnKeys, 'conv-1:cp:115'), true, 'Pre-anchor backfilled cp:* must be recorded in baselineTurnKeys');
  assert.equal(Object.prototype.hasOwnProperty.call(slot.baselineTurnKeys, 'conv-1:cp:116'), true, 'Exact-anchor-ts backfilled cp:* must be recorded in baselineTurnKeys');
  assert.equal(Object.prototype.hasOwnProperty.call(slot.billedTurns, 'conv-1:cp:115'), false, 'Pre-anchor cp:* must NEVER be billed');
  assert.equal(Object.prototype.hasOwnProperty.call(slot.billedTurns, 'conv-1:cp:116'), false, 'Exact-anchor-ts cp:* must NEVER be billed');
  assert.equal(Object.prototype.hasOwnProperty.call(slot.billedTurns, 'conv-1:cp:500'), true, 'Post-anchor cp:* must be billed');
  assert.equal(Object.prototype.hasOwnProperty.call(slot.billedTurns, 'conv-1:legacy-no-ts'), true, 'turnTs === 0 legacy turn compatibility must be preserved');
  assert.ok(Math.abs(slot.spentUSD - 0.6549) < 1e-6, `Expected spentUSD=0.6549, got ${slot.spentUSD}`);

  // 4) Team ledger also isolates pre-cutoff cp:* turns and bills post-cutoff cp:* turns cleanly
  const tp = resolveManagedTeamProfile({
    apiKeyStatus: { active: false },
    quotaSummary: { groups: [{ displayName: 'Gemini Models', description: 'Managed by your administrator', buckets: [] }] },
    userTier: { id: 'ws-gemini-teams-premium', name: 'Gemini Team Premium' },
    accountDomain: 'acme.io'
  });
  let teamStore = reconcileApiKeyLedgerStore(null, {
    apiKeyStatus: { active: false },
    teamProfile: tp,
    turns: [],
    turnsReady: true,
    snapshotComplete: true,
    todayKey: '2026-12-19',
    nowMs: anchorAtMs
  }).store;
  teamStore = reconcileApiKeyLedgerStore(teamStore, {
    apiKeyStatus: { active: false },
    teamProfile: tp,
    turns: [
      ['conv-1:cp:115', '2026-12-19', 1.931, 'gemini-4-carbon', 1.931, preAnchorTs],
      ['conv-1:cp:500', '2026-12-19', 0.4049, 'gemini-4-neon', 0.4049, postAnchorTs]
    ],
    turnsReady: true,
    snapshotComplete: true,
    todayKey: '2026-12-19',
    nowMs: postAnchorTs + 1000
  }).store;
  assert.ok(Math.abs(teamStore.slots[tp.slotId].rawSpentUSD - 0.4049) < 1e-6);
  assert.equal(Object.prototype.hasOwnProperty.call(teamStore.slots[tp.slotId].baselineTurnKeys, 'conv-1:cp:115'), true);

  // 5) P1-A regression: legacy persisted v3 ledger where anchorAt < T1 < windowStartAt preserves already-billed live turn at T1
  const t0 = Date.parse('2026-12-19T10:00:00Z');
  const t1 = Date.parse('2026-12-19T10:30:00Z');
  const t2 = Date.parse('2026-12-19T11:00:00Z');
  const legacyV3Persisted = {
    lastActiveMode: 'apikey:39:abcd',
    slots: {
      '39:abcd': {
        ledgerVersion: 3,
        anchorBalanceUSD: 100,
        warnThresholdUSD: 15,
        carriedSpentUSD: 0,
        settledSpentUSD: 0,
        windowStartDate: '2026-12-19',
        windowStartAt: t2,
        anchorDate: '2026-12-19',
        anchorAt: t0,
        pendingBaseline: false,
        baselineTurnKeys: {},
        billedTurns: {
          'conv-leg:live-1': [3.5, '2026-12-19'],
          'conv-leg:wrong-pre': [2.0, '2026-12-19']
        },
        spentUSD: 5.5,
        billedTurnCount: 2
      }
    }
  };
  const legRes = reconcileApiKeyLedgerStore(legacyV3Persisted, {
    apiKeyStatus: akStatus,
    todayKey: '2026-12-19',
    nowMs: t2 + 5000,
    turnsReady: true,
    snapshotComplete: true,
    turns: [
      ['conv-leg:live-1', '2026-12-19', 3.5, 'gemini-4-carbon', 3.5, t1],
      ['conv-leg:wrong-pre', '2026-12-19', 2.0, 'gemini-4-carbon', 2.0, t0 - 1000],
      ['conv-leg:cp:80', '2026-12-19', 1.25, 'gemini-4-carbon', 1.25, t1]
    ]
  }).store;
  const legSlot = legRes.slots['39:abcd'];
  assert.equal(Object.prototype.hasOwnProperty.call(legSlot.billedTurns, 'conv-leg:live-1'), true, 'Already-billed post-anchorAt turn (anchorAt < T1 < windowStartAt) must NOT be deleted');
  assert.equal(Object.prototype.hasOwnProperty.call(legSlot.baselineTurnKeys, 'conv-leg:live-1'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(legSlot.billedTurns, 'conv-leg:wrong-pre'), false, 'Already-billed turn with turnTs <= anchorAt must be evicted');
  assert.equal(Object.prototype.hasOwnProperty.call(legSlot.baselineTurnKeys, 'conv-leg:wrong-pre'), true);
  assert.equal(Object.prototype.hasOwnProperty.call(legSlot.billedTurns, 'conv-leg:cp:80'), false, 'Unbilled turn with turnTs <= windowStartAt must land in baselineTurnKeys');
  assert.equal(Object.prototype.hasOwnProperty.call(legSlot.baselineTurnKeys, 'conv-leg:cp:80'), true);
  assert.ok(Math.abs(legSlot.spentUSD - 3.5) < 1e-6);

  // 6) P1-B regression: pendingBaseline completing at T2 bills unseen post-anchor turns (turnTs > anchorAt) instead of swallowing them into baseline
  const pendStore = {
    lastActiveMode: 'apikey:39:abcd',
    slots: {
      '39:abcd': {
        ledgerVersion: 3,
        anchorBalanceUSD: 100,
        warnThresholdUSD: 15,
        carriedSpentUSD: 0,
        settledSpentUSD: 0,
        windowStartDate: '2026-12-19',
        anchorDate: '2026-12-19',
        anchorAt: t0,
        pendingBaseline: true,
        baselineTurnKeys: {},
        billedTurns: {},
        spentUSD: 0,
        billedTurnCount: 0
      }
    }
  };
  const pendDone = reconcileApiKeyLedgerStore(pendStore, {
    apiKeyStatus: akStatus,
    todayKey: '2026-12-19',
    nowMs: t2,
    turnsReady: true,
    snapshotComplete: true,
    turns: [
      ['conv-sub:pre-1', '2026-12-19', 4.0, 'gemini-4-carbon', 4.0, t0 - 5000],
      ['conv-sub:cp:90', '2026-12-19', 1.75, 'gemini-4-neon', 1.75, t1]
    ]
  }).store;
  const pendSlot = pendDone.slots['39:abcd'];
  assert.equal(pendSlot.pendingBaseline, false);
  assert.equal(pendSlot.windowStartAt, t0, 'windowStartAt must fall back to anchorAt when missing on pendingBaseline v3 slot');
  assert.equal(Object.prototype.hasOwnProperty.call(pendSlot.baselineTurnKeys, 'conv-sub:pre-1'), true);
  assert.equal(Object.prototype.hasOwnProperty.call(pendSlot.baselineTurnKeys, 'conv-sub:cp:90'), false, 'Post-anchor turn unseen via liveTurns must NOT be swallowed into baseline');
  assert.equal(Object.prototype.hasOwnProperty.call(pendSlot.billedTurns, 'conv-sub:cp:90'), true, 'Post-anchor turn must be billed on baseline completion');
  assert.ok(Math.abs(pendSlot.spentUSD - 1.75) < 1e-6);
});

test('v3.6.0 regression: transient empty GetCascadeTrajectoryGeneratorMetadata never overwrites cached PLANNER_RESPONSE items with checkpoint-only tuples', async () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const http = require('http');
  const { collectTokenHistoryJsonAsync, __test } = require('./meter-collector');

  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-cp-empty-rpc-test-'));
  const convMixed = 'cccccccc-3333-4333-8333-333333333333';
  const convCpOnly = 'dddddddd-4444-4444-8444-444444444444';
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/') {
        res.setHeader('Content-Type', 'text/html');
        res.end('<script>window.__APP_CONFIG__ = {"csrfToken":"tok-empty-test"};</script>');
        return;
      }
      if (req.url.includes('GetUserStatus')) {
        res.end(JSON.stringify({ userStatus: { userTier: { id: 'pro', name: 'Pro' }, cascadeModelConfigData: { clientModelConfigs: [] } } }));
        return;
      }
      if (req.url.includes('GetAllCascadeTrajectories')) {
        res.end(JSON.stringify({ trajectorySummaries: {} }));
        return;
      }
      if (req.url.includes('GetCascadeTrajectoryGeneratorMetadata')) {
        res.end(JSON.stringify({ generatorMetadata: [] }));
        return;
      }
      res.statusCode = 404;
      res.end('{}');
    });
  });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    const agDir = path.join(tmpHome, '.gemini', 'antigravity');
    const logMixed = path.join(agDir, 'brain', convMixed, '.system_generated', 'logs');
    const logCpOnly = path.join(agDir, 'brain', convCpOnly, '.system_generated', 'logs');
    fs.mkdirSync(logMixed, { recursive: true });
    fs.mkdirSync(logCpOnly, { recursive: true });

    const fileMixed = path.join(logMixed, 'transcript.jsonl');
    fs.writeFileSync(fileMixed, [
      JSON.stringify({ step_index: 1, type: 'PLANNER_RESPONSE', model: 'gemini-4-carbon-high', created_at: '2026-12-19T05:00:00Z', input_tokens: 10000, cache_read_tokens: 20000, output_tokens: 1000 }),
      JSON.stringify({ step_index: 2, type: 'CHECKPOINT', created_at: '2026-12-19T05:05:00Z', input_tokens: 50000, cache_read_tokens: 0, output_tokens: 2000 })
    ].join('\n') + '\n', 'utf8');

    const fileCpOnly = path.join(logCpOnly, 'transcript.jsonl');
    fs.writeFileSync(fileCpOnly, [
      JSON.stringify({ step_index: 1, type: 'CHECKPOINT', created_at: '2026-12-19T05:10:00Z', input_tokens: 30000, cache_read_tokens: 0, output_tokens: 1000 })
    ].join('\n') + '\n', 'utf8');

    // Pre-seed cached PLANNER_RESPONSE item on convMixed with stale tSize so live RPC refresh runs
    const attrPath = path.join(agDir, 'model_attribution_cache_v3.json');
    fs.writeFileSync(attrPath, JSON.stringify({
      schemaVersion: 3,
      userTier: null,
      cascadeModelConfigs: [],
      trajectoryMeta: { titles: {}, parentMap: {}, sideQuestions: {} },
      conversations: {
        [convMixed]: {
          tSize: 1,
          tMtime: 1,
          items: [['resp-mixed-1', 'gemini-4-carbon', '2026-12-19', 10000, 20000, 1000, Date.parse('2026-12-19T05:00:00Z')]]
        }
      }
    }), 'utf8');

    __test.resetState();
    const out = await collectTokenHistoryJsonAsync({ homeDir: tmpHome, origin, csrfToken: 'tok-empty-test', force: true, useWorker: false });
    assert.equal(out.attrIncomplete, true, 'Transient empty RPC for mixed conversation must mark attrIncomplete');
    assert.ok(Array.isArray(out.deferredConvIds) && out.deferredConvIds.includes(convMixed), 'Mixed conversation must be deferred');

    const persisted = JSON.parse(fs.readFileSync(attrPath, 'utf8'));
    assert.equal(persisted.conversations[convMixed].tSize, 1, 'Deferred mixed conversation must NOT have stale tSize overwritten');
    assert.equal(persisted.conversations[convMixed].items[0][0], 'resp-mixed-1', 'Cached PLANNER_RESPONSE item must be preserved');
    assert.ok(persisted.conversations[convCpOnly], 'Genuine checkpoint-only conversation should still be persisted');
    assert.equal(persisted.conversations[convCpOnly].cpRev, 1);
    assert.equal(persisted.conversations[convCpOnly].items.length, 1);
    assert.equal(persisted.conversations[convCpOnly].items[0][0], 'cp:1');
  } finally {
    __test.resetState();
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('v3.6.0: cross-account quota snapshots, time-extrapolated 5h/7d recovery, and per-email Team slot isolation & lossless migration', () => {
  const {
    sanitizeAccountEmail,
    buildTeamSlotId,
    resolveManagedTeamProfile,
    normalizeApiKeyLedgerStore,
    configureTeamLedgerSlot,
    migrateLegacyTeamDomainSlot,
    reconcileApiKeyLedgerStore,
    normalizeAccountQuotaStore,
    upsertAccountQuotaSnapshot,
    removeAccountQuotaEntry,
    evaluateStoredAccountQuota
  } = require('./meter-core');

  // 1) sanitizeAccountEmail validation & normalization
  assert.equal(sanitizeAccountEmail('  Admin.User+1@SorrelCraft.Tech  '), 'admin.user+1@sorrelcraft.tech');
  assert.equal(sanitizeAccountEmail('hnsnwq@gmail.com'), 'hnsnwq@gmail.com');
  assert.equal(sanitizeAccountEmail('user_name-2@sub.example.co.uk'), 'user_name-2@sub.example.co.uk');
  assert.equal(sanitizeAccountEmail(''), '');
  assert.equal(sanitizeAccountEmail('   '), '');
  assert.equal(sanitizeAccountEmail('no-at-sign.com'), '');
  assert.equal(sanitizeAccountEmail('a@b@gmail.com'), '');
  assert.equal(sanitizeAccountEmail('a b@gmail.com'), '');
  assert.equal(sanitizeAccountEmail('.leading@gmail.com'), '');
  assert.equal(sanitizeAccountEmail('trailing.@gmail.com'), '');
  assert.equal(sanitizeAccountEmail('bad!char@gmail.com'), '');
  assert.equal(sanitizeAccountEmail('user@nodot'), '');
  assert.equal(sanitizeAccountEmail('user@bad!dom.com'), '');
  assert.equal(sanitizeAccountEmail(`${'a'.repeat(65)}@gmail.com`), '');
  assert.equal(sanitizeAccountEmail(`${'a'.repeat(64)}@${'b'.repeat(90)}.example.com`), '');

  // 2) Per-email buildTeamSlotId & resolveManagedTeamProfile
  assert.equal(buildTeamSlotId('admin@sorrelcraft.tech'), 'team:admin@sorrelcraft.tech');
  assert.equal(buildTeamSlotId('sorrelcraft.tech'), 'team:sorrelcraft.tech');
  assert.equal(buildTeamSlotId(''), '');
  const longEmail = 'very.long.seat.account.identifier@enterprise-sub.sorrelcraft.tech';
  const longSlot = buildTeamSlotId(longEmail);
  assert.equal(longSlot.length, 48);
  assert.match(longSlot, /^team:very\.long\.seat\.account\.identifier@_[0-9a-f]{8}$/);
  assert.equal(buildTeamSlotId(longEmail), longSlot, 'Hashed long email slotId must be deterministic');

  const teamQuotaSummary = {
    groups: [
      { displayName: 'Gemini Models', description: 'Your Gemini usage draws from your quota, managed by your administrator.' }
    ]
  };
  const tpAdmin = resolveManagedTeamProfile({
    apiKeyStatus: { active: false },
    quotaSummary: teamQuotaSummary,
    userTier: { id: 'ws-gemini-teams-standard-tier', name: 'Gemini Teams Standard' },
    accountEmail: 'Admin@SorrelCraft.Tech',
    accountDomain: 'sorrelcraft.tech'
  });
  assert.equal(tpAdmin.active, true);
  assert.equal(tpAdmin.email, 'admin@sorrelcraft.tech');
  assert.equal(tpAdmin.domain, 'sorrelcraft.tech');
  assert.equal(tpAdmin.slotId, 'team:admin@sorrelcraft.tech');
  assert.equal(tpAdmin.legacyDomainSlotId, 'team:sorrelcraft.tech');
  assert.equal(tpAdmin.displayDomain, 'sorrelcraft.tech');
  assert.equal(tpAdmin.displayIdentity, 'admin@sorrelcraft.tech');

  const tpSeat2 = resolveManagedTeamProfile({
    apiKeyStatus: { active: false },
    quotaSummary: teamQuotaSummary,
    userTier: { id: 'ws-gemini-teams-standard-tier', name: 'Gemini Teams Standard' },
    accountEmail: 'seat2@sorrelcraft.tech'
  });
  assert.equal(tpSeat2.slotId, 'team:seat2@sorrelcraft.tech');
  assert.equal(tpSeat2.domain, 'sorrelcraft.tech');
  assert.equal(tpSeat2.legacyDomainSlotId, 'team:sorrelcraft.tech');

  // 3) Lossless migration from legacy team:<domain> -> team:<email> without false isModeSwitch reset
  const tCreate = Date.parse('2026-12-18T00:00:00Z');
  const tTurn1 = Date.parse('2026-12-19T08:00:00Z');
  const tTurn2 = Date.parse('2026-12-19T09:00:00Z');
  const legacyStore = {
    lastActiveMode: 'team:sorrelcraft.tech',
    slots: {
      'team:sorrelcraft.tech': {
        kind: 'team',
        ledgerVersion: 3,
        weeklyCapUSD: 800,
        warnRemainingPct: 25,
        carbonWeight: 3,
        slotCreatedAt: tCreate,
        lastSwitchCutoffAt: tCreate,
        baselineTurnKeys: { 'c_pre:0': '2026-12-18' },
        billedTurns: { 'c_admin:t1': [40, '2026-12-19', 'gemini-4-carbon'] },
        rawSpentUSD: 40,
        carbonSpentUSD: 40,
        neonSpentUSD: 0,
        otherSpentUSD: 0,
        weightedSpentUSD: 120,
        spentUSD: 120,
        billedTurnCount: 1,
        hidden: false
      }
    }
  };

  // Explicit migrateLegacyTeamDomainSlot
  const directMig = migrateLegacyTeamDomainSlot(legacyStore, tpAdmin);
  assert.equal(directMig.mutated, true);
  assert.equal(directMig.store.slots['team:sorrelcraft.tech'], undefined);
  assert.equal(directMig.store.lastActiveMode, 'team:admin@sorrelcraft.tech');
  const migSlot = directMig.store.slots['team:admin@sorrelcraft.tech'];
  assert.equal(migSlot.accountEmail, 'admin@sorrelcraft.tech');
  assert.equal(migSlot.accountDomain, 'sorrelcraft.tech');
  assert.equal(migSlot.tierName, 'Gemini Teams Standard');
  assert.equal(migSlot.weeklyCapUSD, 800);
  assert.equal(migSlot.carbonWeight, 3);
  assert.equal(migSlot.slotCreatedAt, tCreate);
  assert.equal(migSlot.rawSpentUSD, 40);
  assert.equal(migSlot.weightedSpentUSD, 120);
  assert.equal(migSlot.baselineTurnKeys['c_pre:0'], '2026-12-18');
  assert.ok(migSlot.billedTurns['c_admin:t1']);

  // Second call is idempotent; updating tierName stamps metadata
  assert.equal(migrateLegacyTeamDomainSlot(directMig.store, tpAdmin).mutated, false);
  const tierUpdate = migrateLegacyTeamDomainSlot(directMig.store, { ...tpAdmin, tierName: 'Gemini Team Premium' });
  assert.equal(tierUpdate.mutated, true);
  assert.equal(tierUpdate.store.slots['team:admin@sorrelcraft.tech'].tierName, 'Gemini Team Premium');

  // normalizeApiKeyLedgerStore & configureTeamLedgerSlot preserve Team metadata
  const roundTripped = normalizeApiKeyLedgerStore(JSON.parse(JSON.stringify(directMig.store)));
  assert.equal(roundTripped.slots['team:admin@sorrelcraft.tech'].accountEmail, 'admin@sorrelcraft.tech');
  assert.equal(roundTripped.slots['team:admin@sorrelcraft.tech'].accountDomain, 'sorrelcraft.tech');
  assert.equal(roundTripped.slots['team:admin@sorrelcraft.tech'].tierName, 'Gemini Teams Standard');

  const configured = configureTeamLedgerSlot(roundTripped, {
    slotId: 'team:admin@sorrelcraft.tech',
    weeklyCapUSD: 750,
    todayKey: '2026-12-19',
    nowMs: tTurn2
  }).store;
  assert.equal(configured.slots['team:admin@sorrelcraft.tech'].accountEmail, 'admin@sorrelcraft.tech');
  assert.equal(configured.slots['team:admin@sorrelcraft.tech'].accountDomain, 'sorrelcraft.tech');
  assert.equal(configured.slots['team:admin@sorrelcraft.tech'].tierName, 'Gemini Teams Standard');
  assert.equal(configured.slots['team:admin@sorrelcraft.tech'].weeklyCapUSD, 750);

  // Seamless auto-migration inside reconcileApiKeyLedgerStore preserves prior spend + bills new turn without false switch reset
  const autoRec = reconcileApiKeyLedgerStore(legacyStore, {
    apiKeyStatus: { active: false },
    teamProfile: tpAdmin,
    turns: [
      ['c_pre:0', '2026-12-18', 25, 'gemini-4-carbon', 25, tCreate - 1000],
      ['c_admin:t1', '2026-12-19', 40, 'gemini-4-carbon', 40, tTurn1],
      ['c_admin:t2', '2026-12-19', 15, 'gemini-4-neon', 15, tTurn2]
    ],
    turnsReady: true,
    snapshotComplete: true,
    todayKey: '2026-12-19',
    nowMs: tTurn2 + 5000
  });
  assert.equal(autoRec.mutated, true);
  assert.equal(autoRec.store.lastActiveMode, 'team:admin@sorrelcraft.tech');
  assert.equal(autoRec.store.slots['team:sorrelcraft.tech'], undefined);
  assert.equal(autoRec.store.slots['team:admin@sorrelcraft.tech'].rawSpentUSD, 55);
  assert.equal(autoRec.store.slots['team:admin@sorrelcraft.tech'].weightedSpentUSD, 135);
  assert.equal(autoRec.store.slots['team:admin@sorrelcraft.tech'].weeklyCapUSD, 800);
  assert.equal(autoRec.store.slots['team:admin@sorrelcraft.tech'].slotCreatedAt, tCreate);

  // Seat 2 under the same domain gets its own isolated slot without touching admin's slot
  const tSeat2Start = Date.parse('2026-12-19T10:00:00Z');
  const tSeat2Turn = Date.parse('2026-12-19T10:05:00Z');
  let multiSeatStore = reconcileApiKeyLedgerStore(autoRec.store, {
    apiKeyStatus: { active: false },
    teamProfile: tpSeat2,
    turns: [
      ['c_admin:t1', '2026-12-19', 40, 'gemini-4-carbon', 40, tTurn1],
      ['c_admin:t2', '2026-12-19', 15, 'gemini-4-neon', 15, tTurn2]
    ],
    turnsReady: true,
    snapshotComplete: true,
    todayKey: '2026-12-19',
    nowMs: tSeat2Start
  }).store;
  multiSeatStore = reconcileApiKeyLedgerStore(multiSeatStore, {
    apiKeyStatus: { active: false },
    teamProfile: tpSeat2,
    turns: [
      ['c_admin:t1', '2026-12-19', 40, 'gemini-4-carbon', 40, tTurn1],
      ['c_admin:t2', '2026-12-19', 15, 'gemini-4-neon', 15, tTurn2],
      ['c_seat2:s1', '2026-12-19', 12.5, 'gemini-4-neon', 12.5, tSeat2Turn]
    ],
    turnsReady: true,
    snapshotComplete: true,
    todayKey: '2026-12-19',
    nowMs: tSeat2Turn + 1000
  }).store;
  assert.equal(multiSeatStore.slots['team:admin@sorrelcraft.tech'].rawSpentUSD, 55, 'Admin slot must remain untouched');
  assert.equal(multiSeatStore.slots['team:seat2@sorrelcraft.tech'].rawSpentUSD, 12.5, 'Seat 2 must track its own spend independently');
  assert.equal(multiSeatStore.slots['team:seat2@sorrelcraft.tech'].accountEmail, 'seat2@sorrelcraft.tech');
  assert.equal(multiSeatStore.slots['team:seat2@sorrelcraft.tech'].accountDomain, 'sorrelcraft.tech');

  // 4) Multi-account quota registry: upsert, guards, 24-account cap, and remove
  const t0 = Date.parse('2026-12-19T10:00:00Z');
  const reset5hIso = '2026-12-19T12:30:00.000Z'; // +2h30m from t0
  const reset7dIso = '2026-12-23T08:00:00.000Z'; // +3d22h from t0
  const personalQuotaSummary = {
    groups: [
      {
        displayName: 'Claude and GPT models',
        buckets: [
          { bucketId: 'cg-5h', displayName: '5h', window: '5h', remainingFraction: 0.1, resetTime: reset5hIso }
        ]
      },
      {
        displayName: 'Gemini Models',
        buckets: [
          { bucketId: 'gem-5h', displayName: '5h', window: '5h', remainingFraction: 0.4, resetTime: reset5hIso },
          { bucketId: 'gem-7d', displayName: '7d', window: '7d', remainingFraction: 0.62, resetTime: reset7dIso }
        ]
      }
    ]
  };

  // Guards: stale, active API key, statusUnknown, invalid email -> no mutation
  assert.equal(upsertAccountQuotaSnapshot(null, {
    accountEmail: 'hnsnwq@gmail.com',
    quotaSummary: personalQuotaSummary,
    stale: true,
    nowMs: t0
  }).mutated, false);
  assert.equal(upsertAccountQuotaSnapshot(null, {
    accountEmail: 'hnsnwq@gmail.com',
    quotaSummary: personalQuotaSummary,
    apiKeyStatus: { active: true },
    nowMs: t0
  }).mutated, false);
  assert.equal(upsertAccountQuotaSnapshot(null, {
    accountEmail: 'hnsnwq@gmail.com',
    quotaSummary: personalQuotaSummary,
    apiKeyStatus: { active: false, statusUnknown: true },
    nowMs: t0
  }).mutated, false);
  assert.equal(upsertAccountQuotaSnapshot(null, {
    accountEmail: 'not-an-email',
    quotaSummary: personalQuotaSummary,
    nowMs: t0
  }).mutated, false);

  let qStore = upsertAccountQuotaSnapshot(null, {
    accountEmail: 'Hnsnwq@Gmail.com',
    userTier: { id: 'pro', name: 'Google AI Pro' },
    quotaSummary: personalQuotaSummary,
    apiKeyStatus: { active: false },
    nowMs: t0
  }).store;
  assert.equal(qStore.version, 1);
  assert.ok(qStore.accounts['hnsnwq@gmail.com']);
  assert.equal(qStore.accounts['hnsnwq@gmail.com'].kind, 'personal');
  assert.equal(qStore.accounts['hnsnwq@gmail.com'].domain, 'gmail.com');
  assert.equal(qStore.accounts['hnsnwq@gmail.com'].groups.length, 2);

  // Upsert Team account
  const upTeam = upsertAccountQuotaSnapshot(qStore, {
    accountEmail: 'admin@sorrelcraft.tech',
    userTier: { id: 'ws-gemini-teams-standard-tier', name: 'Gemini Teams Standard' },
    quotaSummary: teamQuotaSummary,
    apiKeyStatus: { active: false },
    nowMs: t0 + 1000
  });
  assert.equal(upTeam.mutated, true);
  qStore = upTeam.store;
  assert.equal(qStore.accounts['admin@sorrelcraft.tech'].kind, 'team');
  assert.equal(qStore.accounts['admin@sorrelcraft.tech'].teamSlotId, 'team:admin@sorrelcraft.tech');
  assert.deepEqual(qStore.accounts['admin@sorrelcraft.tech'].groups, []);

  // Upsert 2nd Team seat
  qStore = upsertAccountQuotaSnapshot(qStore, {
    accountEmail: 'seat2@sorrelcraft.tech',
    teamProfile: tpSeat2,
    quotaSummary: teamQuotaSummary,
    apiKeyStatus: { active: false },
    nowMs: t0 + 2000
  }).store;
  assert.equal(qStore.accounts['seat2@sorrelcraft.tech'].teamSlotId, 'team:seat2@sorrelcraft.tech');

  // 5) evaluateStoredAccountQuota: personal pre-reset countdowns & post-reset 5h auto-recovery
  const personalRec = qStore.accounts['hnsnwq@gmail.com'];
  const evalBefore = evaluateStoredAccountQuota(personalRec, { nowMs: t0 });
  assert.equal(evalBefore.kind, 'personal');
  assert.equal(evalBefore.hasQuota, true);
  assert.equal(evalBefore.activeGroup.displayName, 'Gemini Models', 'Must prefer Gemini group over tighter non-Gemini group');
  assert.equal(evalBefore.bottleneck.windowCode, '5h');
  assert.equal(evalBefore.remainingPct, 40);
  assert.equal(evalBefore.tone, 'normal');
  assert.equal(evalBefore.summaryText, '5h 40% (2h30m) · 7d 62% (3d22h)');
  assert.ok(evalBefore.detailText.includes('5h ') && evalBefore.detailText.includes('7d '));

  // Time advances past 5h reset (13:00Z > 12:30Z), while 7d is still 3d19h away
  const tAfter5h = Date.parse('2026-12-19T13:00:00Z');
  const evalAfter5h = evaluateStoredAccountQuota(personalRec, { nowMs: tAfter5h });
  const b5hAfter = evalAfter5h.activeGroup.buckets.find(b => b.windowCode === '5h');
  const b7dAfter = evalAfter5h.activeGroup.buckets.find(b => b.windowCode === '7d');
  assert.equal(b5hAfter.recovered, true);
  assert.equal(b5hAfter.remainingFraction, 1);
  assert.equal(b5hAfter.remainingPct, 100);
  assert.equal(b5hAfter.countdownCompact, '');
  assert.equal(b5hAfter.resetTimeIso, '');
  assert.equal(b7dAfter.recovered, false);
  assert.equal(b7dAfter.remainingPct, 62);
  assert.equal(b7dAfter.countdownCompact, '3d19h');
  assert.equal(evalAfter5h.bottleneck.windowCode, '7d');
  assert.equal(evalAfter5h.remainingPct, 62);
  assert.equal(evalAfter5h.summaryText, '5h 100% (已回满) · 7d 62% (3d19h)');
  assert.ok(evalAfter5h.detailText.includes('已过重置点自动回满'));

  // Time advances past both 5h and 7d resets
  const tAfter7d = Date.parse('2026-12-24T00:00:00Z');
  const evalAfter7d = evaluateStoredAccountQuota(personalRec, { nowMs: tAfter7d });
  assert.equal(evalAfter7d.remainingPct, 100);
  assert.equal(evalAfter7d.summaryText, '5h 100% (已回满) · 7d 100% (已回满)');

  // 6) evaluateStoredAccountQuota: Team account with configured cap vs capCleared
  const evalAdminTeam = evaluateStoredAccountQuota(qStore.accounts['admin@sorrelcraft.tech'], {
    ledgerStore: multiSeatStore,
    nowMs: tCreate + 86400 * 1000 // 6d remaining in 7d cycle
  });
  assert.equal(evalAdminTeam.kind, 'team');
  assert.equal(evalAdminTeam.hasQuota, true);
  assert.equal(evalAdminTeam.teamEval.capUSD, 800);
  assert.equal(evalAdminTeam.teamEval.weightedSpentUSD, 135);
  assert.equal(evalAdminTeam.teamEval.remainingUSD, 665);
  assert.equal(evalAdminTeam.remainingPct, 83);
  assert.equal(evalAdminTeam.summaryText, '7d 83% · 剩 $665 · 6d');
  assert.ok(evalAdminTeam.detailText.startsWith('周基准池 $800 · 6d 后重置 ('));

  // Unanchored (capCleared) Team evaluation
  const clearedStore = configureTeamLedgerSlot(multiSeatStore, {
    slotId: 'team:seat2@sorrelcraft.tech',
    capCleared: true,
    todayKey: '2026-12-19',
    nowMs: tSeat2Start
  }).store;
  const evalClearedSeat2 = evaluateStoredAccountQuota(qStore.accounts['seat2@sorrelcraft.tech'], {
    ledgerStore: clearedStore,
    nowMs: tSeat2Start + 86400 * 1000
  });
  assert.equal(evalClearedSeat2.summaryText, '7d 已用 $12.50 · 6d');
  assert.equal(evalClearedSeat2.detailText, '仅计已用 · 6d 后重置');

  // Legacy domain-slot fallback when per-email slot hasn't been migrated yet
  const evalLegacyFallback = evaluateStoredAccountQuota(qStore.accounts['admin@sorrelcraft.tech'], {
    ledgerStore: legacyStore,
    nowMs: tCreate + 86400 * 1000
  });
  assert.equal(evalLegacyFallback.teamEval.weightedSpentUSD, 120);
  assert.equal(evalLegacyFallback.summaryText, '7d 85% · 剩 $680 · 6d');

  // 7) 24-account cap keeps newest observedAt & removeAccountQuotaEntry
  const bulkAccounts = {};
  for (let i = 1; i <= 26; i++) {
    const em = `user${i}@example.com`;
    bulkAccounts[em] = {
      email: em,
      domain: 'example.com',
      kind: 'team',
      tierId: 'ws-gemini-teams-standard-tier',
      tierName: 'Gemini Team',
      teamSlotId: `team:${em}`,
      observedAt: i * 1000,
      groups: []
    };
  }
  const capped = normalizeAccountQuotaStore({ version: 1, accounts: bulkAccounts });
  assert.equal(Object.keys(capped.accounts).length, 24);
  assert.equal(capped.accounts['user1@example.com'], undefined, 'Oldest account must be evicted');
  assert.equal(capped.accounts['user2@example.com'], undefined, '2nd oldest account must be evicted');
  assert.ok(capped.accounts['user26@example.com'], 'Newest account must be kept');

  const remRes = removeAccountQuotaEntry(qStore, '  HNSNWQ@GMAIL.COM ');
  assert.equal(remRes.mutated, true);
  assert.equal(remRes.removedRecord?.email, 'hnsnwq@gmail.com');
  assert.equal(remRes.store.accounts['hnsnwq@gmail.com'], undefined);
  const remMissing = removeAccountQuotaEntry(remRes.store, 'hnsnwq@gmail.com');
  assert.equal(remMissing.mutated, false);
  assert.equal(remMissing.removedRecord, null);
});
