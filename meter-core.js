(function (root) {
  'use strict';
  const number = value => value !== undefined && value !== null && Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : null;
  function parseDurationSec(value) {
    if (value === undefined || value === null) return null;
    if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : null;
    const match = String(value).trim().match(/^([\d.]+)\s*s?$/i);
    if (!match) return null;
    const num = parseFloat(match[1]);
    return Number.isFinite(num) && num >= 0 ? num : null;
  }

  const PLACEHOLDER_MODEL_MAP = {
    MODEL_PLACEHOLDER_M427: { family: 'gemini-4-carbon', label: 'Gemini 4 Carbon (High)' },
    MODEL_PLACEHOLDER_M437: { family: 'gemini-4-carbon', label: 'Gemini 4 Carbon (Medium)' },
    MODEL_PLACEHOLDER_M438: { family: 'gemini-4-carbon', label: 'Gemini 4 Carbon (Low)' },
    MODEL_PLACEHOLDER_M417: { family: 'gemini-4-argon', label: 'Gemini 4 Argon (High)' },
    MODEL_PLACEHOLDER_M418: { family: 'gemini-4-argon', label: 'Gemini 4 Argon (Medium)' },
    MODEL_PLACEHOLDER_M419: { family: 'gemini-4-argon', label: 'Gemini 4 Argon (Low)' },
    MODEL_PLACEHOLDER_M318: { family: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash (High)' },
    MODEL_PLACEHOLDER_M319: { family: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash (Medium)' },
    MODEL_PLACEHOLDER_M320: { family: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash (Low)' },
    MODEL_PLACEHOLDER_M322: { family: 'gemini-3.1-pro', label: 'Gemini 3.1 Pro' },
    MODEL_PLACEHOLDER_M298: { family: 'gemini-3.8-flash', label: 'Gemini Flash' },
    MODEL_PLACEHOLDER_M47: { family: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
    MODEL_PLACEHOLDER_M400: { family: 'claude-opus-5-5', label: 'Claude Opus 5.5 (Low)' },
    MODEL_PLACEHOLDER_M401: { family: 'claude-opus-5-5', label: 'Claude Opus 5.5 (Medium)' },
    MODEL_PLACEHOLDER_M402: { family: 'claude-opus-5-5', label: 'Claude Opus 5.5 (High)' },
    MODEL_PLACEHOLDER_M403: { family: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 (Low)' },
    MODEL_PLACEHOLDER_M404: { family: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 (Medium)' },
    MODEL_PLACEHOLDER_M405: { family: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 (High)' },
    MODEL_OPENAI_GPT_OSS_120B_MEDIUM: { family: 'gpt-oss-120b', label: 'GPT-OSS 120B (Medium)' },
    MODEL_PLACEHOLDER_M525: { family: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (High)' },
    MODEL_PLACEHOLDER_M528: { family: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (XHigh)' },
    MODEL_PLACEHOLDER_M526: { family: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (Medium)' },
    MODEL_PLACEHOLDER_M527: { family: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (Low)' },
    MODEL_PLACEHOLDER_M532: { family: 'gemini-4-neon', label: 'Gemini 4 Neon (High)' },
    MODEL_PLACEHOLDER_M533: { family: 'gemini-4-neon', label: 'Gemini 4 Neon (Medium)' },
    MODEL_PLACEHOLDER_M534: { family: 'gemini-4-neon', label: 'Gemini 4 Neon (Low)' },
    MODEL_PLACEHOLDER_M535: { family: 'gemini-4-neon', label: 'Gemini 4 Neon (XHigh)' },
    MODEL_PLACEHOLDER_M556: { family: 'gemini-helium', label: 'Gemini Helium (High)' },
    MODEL_PLACEHOLDER_M557: { family: 'gemini-helium', label: 'Gemini Helium (Medium)' },
    MODEL_PLACEHOLDER_M558: { family: 'gemini-helium', label: 'Gemini Helium (Low)' },
    MODEL_PLACEHOLDER_M559: { family: 'gemini-helium', label: 'Gemini Helium (XHigh)' },
    MODEL_PLACEHOLDER_M537: { family: 'gemini-pro-orchestrator-neon', label: 'Orchestrator (Neon)' },
    MODEL_PLACEHOLDER_M667: { family: 'gemini-pro-orchestrator', label: 'Orchestrator (Carbon)' },
    MODEL_PLACEHOLDER_M681: { family: 'gemini-pro-orchestrator-argon', label: 'Orchestrator (Argon)' }
  };

  // 官方公开 Developer API 费率目录（USD / 百万 Token；核对日期：2026-12）
  const API_PRICING_CATALOG = {
    'gemini-4-argon': {
      label: 'Gemini 4 Argon',
      shortLabel: 'Argon',
      color: '#d97757',
      promo: { effectiveTo: '2026-11-30', input: 2.00, cacheRead: 0.10, output: 10.00 },
      standard: { input: 4.00, cacheRead: 0.20, output: 20.00 }
    },
    'gemini-4-carbon': {
      label: 'Gemini 4 Carbon',
      shortLabel: 'Carbon',
      color: '#e09f5a',
      promo: { effectiveTo: '2026-11-30', input: 2.00, cacheRead: 0.10, output: 10.00 },
      standard: { input: 4.00, cacheRead: 0.20, output: 20.00 }
    },
    'gemini-4-neon': {
      label: 'Gemini 4 Neon',
      shortLabel: 'Neon',
      color: '#2dd4bf',
      standard: { input: 3.00, cacheRead: 0.15, output: 15.00 }
    },
    'gemini-4-hydrogen': {
      label: 'Gemini 4 Hydrogen',
      shortLabel: 'Hydrogen',
      color: '#38bdf8',
      standard: { input: 1.50, cacheRead: 0.075, output: 7.50 }
    },
    'gemini-helium': {
      label: 'Gemini Helium',
      shortLabel: 'Helium',
      color: '#67e8f9',
      standard: { input: 1.50, cacheRead: 0.075, output: 7.50 }
    },
    'gemini-pro-orchestrator': {
      label: 'Orchestrator (Carbon)',
      shortLabel: 'Orch-Carbon',
      color: '#d4a373',
      promo: { effectiveTo: '2026-11-30', input: 2.00, cacheRead: 0.10, output: 10.00 },
      standard: { input: 4.00, cacheRead: 0.20, output: 20.00 }
    },
    'gemini-pro-orchestrator-argon': {
      label: 'Orchestrator (Argon)',
      shortLabel: 'Orch-Argon',
      color: '#c87d55',
      promo: { effectiveTo: '2026-11-30', input: 2.00, cacheRead: 0.10, output: 10.00 },
      standard: { input: 4.00, cacheRead: 0.20, output: 20.00 }
    },
    'gemini-pro-orchestrator-neon': {
      label: 'Orchestrator (Neon)',
      shortLabel: 'Orch-Neon',
      color: '#14b8a6',
      standard: { input: 3.00, cacheRead: 0.15, output: 15.00 }
    },
    'gemini-3.8-flash': {
      label: 'Gemini 3.8 Flash',
      shortLabel: '3.8 Flash',
      color: '#34d399',
      promo: { effectiveTo: '2026-12-31', input: 0.75, cacheRead: 0.075, output: 3.75 },
      standard: { input: 1.50, cacheRead: 0.15, output: 7.50 }
    },
    'gemini-3.1-pro': {
      label: 'Gemini 3.1 Pro',
      shortLabel: '3.1 Pro',
      color: '#60a5fa',
      standard: { input: 2.00, cacheRead: 0.20, output: 12.00 },
      longContext: { minPromptTokens: 200001, input: 4.00, cacheRead: 0.40, output: 18.00 }
    },
    'gemini-2.5-pro': {
      label: 'Gemini 2.5 Pro',
      shortLabel: '2.5 Pro',
      color: '#818cf8',
      standard: { input: 1.25, cacheRead: 0.125, output: 10.00 },
      longContext: { minPromptTokens: 200001, input: 2.50, cacheRead: 0.25, output: 15.00 }
    },
    'gemini-3.5-flash-lite': {
      label: 'Gemini 3.5 Flash-Lite',
      shortLabel: 'Flash-Lite',
      color: '#6ee7b7',
      standard: { input: 0.30, cacheRead: 0.03, output: 2.50 }
    },
    'claude-opus-5-5': {
      label: 'Claude Opus 5.5',
      shortLabel: 'Opus 5.5',
      color: '#a78bfa',
      standard: { input: 4.00, cacheRead: 0.20, output: 20.00 }
    },
    'claude-opus-4-6': {
      label: 'Claude Opus 4.6',
      shortLabel: 'Opus 4.6',
      color: '#a78bfa',
      standard: { input: 5.00, cacheRead: 0.50, output: 25.00 }
    },
    'claude-sonnet-5-5': {
      label: 'Claude Sonnet 5.5',
      shortLabel: 'Sonnet 5.5',
      color: '#c084fc',
      standard: { input: 2.00, cacheRead: 0.10, output: 10.00 }
    },
    'claude-sonnet-4-6': {
      label: 'Claude Sonnet 4.6',
      shortLabel: 'Sonnet 4.6',
      color: '#c084fc',
      standard: { input: 3.00, cacheRead: 0.30, output: 15.00 }
    },
    'gpt-oss-120b': {
      label: 'GPT-OSS 120B',
      shortLabel: 'GPT-OSS',
      color: '#94a3b8',
      standard: { input: 0.15, cacheRead: 0.04, output: 0.60 }
    },
    unattributed: {
      label: '参考基准',
      shortLabel: '参考基准',
      color: '#71717a',
      promo: { effectiveTo: '2026-12-31', input: 0.75, cacheRead: 0.075, output: 3.75 },
      standard: { input: 1.50, cacheRead: 0.15, output: 7.50 }
    }
  };

  function resolveModelDisplayLabel(rawModel, cascadeModelConfigs) {
    if (!rawModel) return '';
    const trimmed = String(rawModel).trim();
    if (!trimmed) return '';
    const upper = trimmed.toUpperCase();
    const lower = trimmed.toLowerCase();
    if (Array.isArray(cascadeModelConfigs) && cascadeModelConfigs.length) {
      const matched = cascadeModelConfigs.find(c => {
        const mId = String(c?.modelId || '').trim();
        const phId = String(c?.placeholder || c?.modelOrAlias?.model || '').trim();
        const alias = String(c?.alias || c?.modelOrAlias?.alias || '').trim();
        const lbl = String(c?.label || '').trim();
        return (mId && mId.toLowerCase() === lower) ||
          (phId && phId.toUpperCase() === upper) ||
          (alias && alias.toLowerCase() === lower) ||
          (lbl && lbl.toLowerCase() === lower);
      });
      if (matched?.label) return String(matched.label);
    }
    const ph = PLACEHOLDER_MODEL_MAP[upper];
    if (ph) return ph.label;
    const cat = API_PRICING_CATALOG[lower];
    if (cat && lower !== 'unattributed') return cat.label;
    return trimmed;
  }

  function normalizeModelFamily(rawModel, cascadeModelConfigs) {
    if (!rawModel) return null;
    const trimmed = String(rawModel).trim();
    if (!trimmed) return null;
    const lowerTrimmed = trimmed.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(API_PRICING_CATALOG, lowerTrimmed)) return lowerTrimmed;

    const resolved = resolveModelDisplayLabel(trimmed, cascadeModelConfigs);
    const s = `${resolved} ${trimmed}`.toLowerCase();
    const upper = trimmed.toUpperCase();
    const ph = PLACEHOLDER_MODEL_MAP[upper];

    if (s.includes('orchestrator-neon') || s.includes('orchestrator (neon)') || s.includes('orch-neon') || s.includes('orch (neon)') || upper === 'MODEL_PLACEHOLDER_M537') {
      return 'gemini-pro-orchestrator-neon';
    }
    if (s.includes('orchestrator-argon') || s.includes('orchestrator (argon)') || s.includes('orch-argon') || s.includes('orch (argon)') || upper === 'MODEL_PLACEHOLDER_M681') {
      return 'gemini-pro-orchestrator-argon';
    }
    if (s.includes('orchestrator') || s.includes('orch-carbon') || s.includes('orch (carbon)') || upper === 'MODEL_PLACEHOLDER_M667') {
      return 'gemini-pro-orchestrator';
    }
    if (s.includes('neon') || s.includes('gemini-4-neon')) return 'gemini-4-neon';
    if (s.includes('helium') || s.includes('gemini-helium')) return 'gemini-helium';
    if (s.includes('hydrogen') || s.includes('gemini-4-hydrogen')) return 'gemini-4-hydrogen';
    if (s.includes('carbon') || s.includes('gemini-4-carbon')) return 'gemini-4-carbon';
    if (s.includes('argon') || s.includes('gemini-4-argon')) return 'gemini-4-argon';
    if (s.includes('flash-lite') || s.includes('3.5-flash-lite') || s.includes('3.5 flash-lite')) return 'gemini-3.5-flash-lite';
    if (s.includes('flash') || s.includes('gemini-3.8-flash') || s.includes('gemini-3-flash')) return 'gemini-3.8-flash';
    if (s.includes('3.1-pro') || s.includes('3.1 pro')) return 'gemini-3.1-pro';
    if (s.includes('2.5-pro') || s.includes('2.5 pro')) return 'gemini-2.5-pro';
    if (s.includes('opus')) {
      if (s.includes('4.6') || s.includes('4-6') || s.includes('4.5') || s.includes('4-5')) return 'claude-opus-4-6';
      return 'claude-opus-5-5';
    }
    if (s.includes('sonnet')) {
      if (s.includes('4.6') || s.includes('4-6') || s.includes('4.5') || s.includes('4-5')) return 'claude-sonnet-4-6';
      return 'claude-sonnet-5-5';
    }
    if (s.includes('gpt-oss')) return 'gpt-oss-120b';
    if (ph) return ph.family;
    return null;
  }

  function getModelPoolKey(raw) {
    if (!raw) return 'unknown';
    const fam = normalizeModelFamily(raw);
    if (fam === 'claude-opus-4-6') return 'claude-opus-5-5';
    if (fam === 'claude-sonnet-4-6') return 'claude-sonnet-5-5';
    if (fam) return fam;
    return String(raw).toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'unknown';
  }

  function formatResetTimeZh(isoStr) {
    if (!isoStr) return '';
    try {
      const d = new Date(isoStr);
      if (Number.isNaN(d.getTime())) return String(isoStr);
      const m = d.getMonth() + 1;
      const day = d.getDate();
      const h = String(d.getHours()).padStart(2, '0');
      const min = String(d.getMinutes()).padStart(2, '0');
      return `${m}月${day}日 ${h}:${min}`;
    } catch {
      return String(isoStr);
    }
  }

  function resolveModelQuota(modelIdOrName, cascadeModelConfigs) {
    if (!Array.isArray(cascadeModelConfigs) || !cascadeModelConfigs.length || !modelIdOrName) {
      return null;
    }
    const poolKey = getModelPoolKey(modelIdOrName);
    const targetStr = String(modelIdOrName).toLowerCase();

    let matched = cascadeModelConfigs.find(c => {
      const mId = String(c.modelId || '').toLowerCase();
      const phId = String(c.placeholder || c.modelOrAlias?.model || '').toLowerCase();
      const alias = String(c.alias || c.modelOrAlias?.alias || '').toLowerCase();
      const lbl = String(c.label || '').toLowerCase();
      return (mId && mId === targetStr) || (phId && phId === targetStr) || (alias && alias === targetStr) || (lbl && lbl === targetStr);
    });

    if (!matched && poolKey !== 'unknown') {
      matched = cascadeModelConfigs.find(c => {
        const cPool = getModelPoolKey(c.modelId || c.placeholder || c.modelOrAlias?.model || c.label);
        return cPool === poolKey;
      });
    }

    if (!matched) return null;

    const qi = matched.quotaInfo || {};
    const poolNames = {
      'gemini-4-carbon': 'Gemini 4 Carbon 配额',
      'gemini-4-argon': 'Gemini 4 Argon 配额',
      'gemini-4-neon': 'Gemini 4 Neon 配额',
      'gemini-helium': 'Gemini Helium 配额',
      'gemini-4-hydrogen': 'Gemini 4 Hydrogen 配额',
      'gemini-pro-orchestrator': 'Orchestrator (Carbon) 配额',
      'gemini-pro-orchestrator-argon': 'Orchestrator (Argon) 配额',
      'gemini-pro-orchestrator-neon': 'Orchestrator (Neon) 配额',
      'gemini-3.8-flash': 'Gemini 3.8 Flash 配额',
      'claude-opus-5-5': 'Claude Opus 5.5 配额',
      'claude-sonnet-5-5': 'Claude Sonnet 5.5 配额',
      'gpt-oss-120b': 'GPT-OSS 120B 配额'
    };

    return {
      modelId: matched.modelId || matched.placeholder || matched.modelOrAlias?.model || '',
      label: matched.label || modelIdOrName,
      poolKey,
      poolName: poolNames[poolKey] || (matched.label ? `${matched.label} 配额` : '专属模型配额'),
      remainingFraction: typeof qi.remainingFraction === 'number' ? qi.remainingFraction : null,
      resetTime: qi.resetTime || null
    };
  }

  function parseProtoTimestampIso(ts) {
    if (!ts) return '';
    if (typeof ts === 'string') {
      const d = new Date(ts);
      return Number.isNaN(d.getTime()) ? '' : d.toISOString();
    }
    if (typeof ts === 'object') {
      const sec = Number(ts.seconds ?? ts.secs);
      const nanos = Number(ts.nanos ?? 0) || 0;
      if (Number.isFinite(sec) && sec > 0) {
        return new Date(sec * 1000 + Math.floor(nanos / 1e6)).toISOString();
      }
    }
    return '';
  }

  function formatCountdownCompact(resetTimeInput, nowMs = Date.now()) {
    const iso = parseProtoTimestampIso(resetTimeInput);
    if (!iso) return { compact: '', spaced: '', resetAtIso: '', expired: false, diffMs: null };
    const targetMs = new Date(iso).getTime();
    if (!Number.isFinite(targetMs)) return { compact: '', spaced: '', resetAtIso: '', expired: false, diffMs: null };
    const diffMs = targetMs - nowMs;
    if (diffMs <= 0) {
      return { compact: '<1m', spaced: '<1m', resetAtIso: iso, expired: true, diffMs };
    }
    const totalMins = Math.floor(diffMs / 60000);
    const days = Math.floor(totalMins / 1440);
    const hours = Math.floor((totalMins % 1440) / 60);
    const mins = totalMins % 60;
    let compact = '<1m';
    let spaced = '<1m';
    if (days > 0) {
      compact = hours > 0 ? `${days}d${hours}h` : `${days}d`;
      spaced = hours > 0 ? `${days}d ${hours}h` : `${days}d`;
    } else if (hours > 0) {
      compact = mins > 0 ? `${hours}h${mins}m` : `${hours}h`;
      spaced = mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
    } else if (mins > 0) {
      compact = `${mins}m`;
      spaced = `${mins}m`;
    }
    return { compact, spaced, resetAtIso: iso, expired: false, diffMs };
  }

  function normalizeQuotaWindowKind(rawWindow, fallbackLabel = '') {
    const s = String(rawWindow || '').trim().toLowerCase();
    const fb = String(fallbackLabel || '').trim().toLowerCase();
    const probe = s || fb;
    if (s === '5h' || /\b5\s*h(?:ours?|rs?)?\b/.test(probe)) {
      return { code: '5h', shortLabel: '5h', fullLabel: '5 小时窗口', sortOrder: 1 };
    }
    if (s === 'weekly' || s === '7d' || s === '1w' || s === '168h' || /\b(?:weekly|7\s*d(?:ays?)?)\b/.test(probe)) {
      return { code: '7d', shortLabel: '7d', fullLabel: '7 天周配额', sortOrder: 2 };
    }
    if (s === 'daily' || s === '1d' || s === '24h' || /\b(?:daily|24\s*h)\b/.test(probe)) {
      return { code: '1d', shortLabel: '1d', fullLabel: '每日配额', sortOrder: 1.5 };
    }
    const m = s.match(/^(\d+)\s*([smhdw])$/);
    if (m) {
      const code = `${m[1]}${m[2]}`;
      const unitMap = { s: '秒', m: '分钟', h: '小时', d: '天', w: '周' };
      return { code, shortLabel: code, fullLabel: `${m[1]} ${unitMap[m[2]] || m[2]}窗口`, sortOrder: m[2] === 'h' ? 1.2 : 2.5 };
    }
    return { code: '', shortLabel: '', fullLabel: fallbackLabel || '配额窗口', sortOrder: 3 };
  }

  function extractBucketRemainingFraction(bucket) {
    if (!bucket || typeof bucket !== 'object') return null;
    let frac = null;
    if (typeof bucket.remainingFraction === 'number' && Number.isFinite(bucket.remainingFraction)) {
      frac = bucket.remainingFraction;
    } else if (typeof bucket.remaining_fraction === 'number' && Number.isFinite(bucket.remaining_fraction)) {
      frac = bucket.remaining_fraction;
    } else if (bucket.remaining && typeof bucket.remaining === 'object') {
      if (bucket.remaining.case === 'remainingFraction' && typeof bucket.remaining.value === 'number') {
        frac = bucket.remaining.value;
      } else if (typeof bucket.remaining.remainingFraction === 'number') {
        frac = bucket.remaining.remainingFraction;
      }
    }
    if (frac === null || !Number.isFinite(frac)) return null;
    return Math.max(0, Math.min(1, frac));
  }

  function normalizeQuotaSummary(rawQuotaSummary, options = {}) {
    const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
    const currentModel = String(options.currentModel || '').trim();
    const cascadeConfigs = Array.isArray(options.cascadeModelConfigs) ? options.cascadeModelConfigs : [];
    const unwrapped = (rawQuotaSummary && typeof rawQuotaSummary === 'object' && rawQuotaSummary.response && typeof rawQuotaSummary.response === 'object')
      ? rawQuotaSummary.response
      : rawQuotaSummary;

    const rawGroups = [];
    if (unwrapped && typeof unwrapped === 'object') {
      if (Array.isArray(unwrapped.groups) && unwrapped.groups.length > 0) {
        for (const g of unwrapped.groups) {
          if (g && Array.isArray(g.buckets) && g.buckets.length > 0) rawGroups.push(g);
        }
      }
      if (rawGroups.length === 0 && Array.isArray(unwrapped.buckets) && unwrapped.buckets.length > 0) {
        rawGroups.push({ displayName: unwrapped.description || '订阅模型配额', buckets: unwrapped.buckets });
      }
    }

    // 兼容旧版宿主：若 RetrieveUserQuotaSummary 未返回分组，但 GetUserStatus 的 cascadeModelConfigs 带有 quotaInfo，则自动聚合降级展示
    if (rawGroups.length === 0 && cascadeConfigs.length > 0) {
      const seenPools = new Map();
      for (const cfg of cascadeConfigs) {
        const qi = cfg?.quotaInfo;
        if (!qi || typeof qi.remainingFraction !== 'number') continue;
        const pKey = getModelPoolKey(cfg.modelId || cfg.placeholder || cfg.label || '');
        const groupKey = pKey !== 'unknown' ? pKey : (cfg.label || cfg.modelId || 'default');
        if (!seenPools.has(groupKey)) {
          seenPools.set(groupKey, {
            displayName: cfg.label || groupKey,
            buckets: [{
              bucketId: groupKey,
              displayName: cfg.label || groupKey,
              window: qi.window || qi.refreshWindowLabel || '',
              remainingFraction: qi.remainingFraction,
              resetTime: qi.resetTime || ''
            }]
          });
        }
      }
      for (const g of seenPools.values()) rawGroups.push(g);
    }

    const groups = [];
    for (let gi = 0; gi < rawGroups.length; gi++) {
      const rg = rawGroups[gi];
      const buckets = [];
      for (let bi = 0; bi < (rg.buckets || []).length; bi++) {
        const rb = rg.buckets[bi];
        if (!rb || rb.disabled === true) continue;
        const frac = extractBucketRemainingFraction(rb);
        if (frac === null) continue;
        const win = normalizeQuotaWindowKind(
          rb.window || rb.refreshWindowLabel || rb.refresh_window_label || '',
          rb.displayName || rb.description || ''
        );
        const pct = Math.round(frac * 100);
        const cd = formatCountdownCompact(rb.resetTime || rb.reset_time, nowMs);
        const tone = (pct <= 5 || frac === 0) ? 'danger' : (pct <= 20 ? 'warn' : 'normal');
        buckets.push({
          bucketId: String(rb.bucketId || rb.bucket_id || `${gi}-${bi}`),
          displayName: String(rb.displayName || rb.display_name || win.fullLabel || ''),
          description: String(rb.description || ''),
          windowCode: win.code,
          shortLabel: win.shortLabel,
          fullLabel: win.fullLabel,
          sortOrder: win.sortOrder,
          remainingFraction: frac,
          remainingPct: pct,
          tone,
          resetTimeIso: cd.resetAtIso,
          resetTimeZh: cd.resetAtIso ? formatResetTimeZh(cd.resetAtIso) : '',
          countdownCompact: cd.compact,
          countdownSpaced: cd.spaced
        });
      }
      if (buckets.length === 0) continue;
      buckets.sort((a, b) => a.sortOrder - b.sortOrder || a.remainingFraction - b.remainingFraction);
      let bottleneck = buckets[0];
      for (const b of buckets) {
        if (
          b.remainingFraction < bottleneck.remainingFraction - 1e-6 ||
          (Math.abs(b.remainingFraction - bottleneck.remainingFraction) <= 1e-6 && b.sortOrder < bottleneck.sortOrder)
        ) {
          bottleneck = b;
        }
      }
      const groupTitle = String(rg.displayName || rg.display_name || buckets[0]?.displayName || `模型池 ${gi + 1}`).trim();
      groups.push({
        groupId: `group-${gi}`,
        displayName: groupTitle,
        description: String(rg.description || ''),
        poolKey: getModelPoolKey(groupTitle),
        buckets,
        bottleneck
      });
    }

    if (groups.length === 0) {
      return {
        hasQuota: false,
        groups: [],
        activeGroup: null,
        bottleneck: null,
        pillText: '',
        compactPillText: '',
        tone: 'normal'
      };
    }

    const ORCHESTRATOR_BASE_POOL = {
      'gemini-pro-orchestrator': 'gemini-4-carbon',
      'gemini-pro-orchestrator-argon': 'gemini-4-argon',
      'gemini-pro-orchestrator-neon': 'gemini-4-neon'
    };
    const rawTargetPool = currentModel ? getModelPoolKey(currentModel) : 'unknown';
    const targetPool = ORCHESTRATOR_BASE_POOL[rawTargetPool] || rawTargetPool;
    const targetLower = currentModel.toLowerCase();
    let activeGroup = null;
    if (currentModel) {
      activeGroup = groups.find(g => {
        const gBasePool = ORCHESTRATOR_BASE_POOL[g.poolKey] || g.poolKey;
        if (targetPool !== 'unknown' && (g.poolKey === rawTargetPool || gBasePool === targetPool)) return true;
        if (g.displayName.toLowerCase().includes(targetLower) || targetLower.includes(g.displayName.toLowerCase())) return true;
        return g.buckets.some(b => {
          const bpRaw = getModelPoolKey(`${b.displayName} ${b.bucketId}`);
          const bp = ORCHESTRATOR_BASE_POOL[bpRaw] || bpRaw;
          return (targetPool !== 'unknown' && (bpRaw === rawTargetPool || bp === targetPool)) || (b.displayName && targetLower.includes(b.displayName.toLowerCase()));
        });
      }) || null;

      // 适配 v2.39.0 线上粗粒度大类分组（如 "Gemini Models" 与 "Claude and GPT models"）
      if (!activeGroup) {
        const isTargetGemini = targetPool.startsWith('gemini-') || /\b(?:gemini|orchestrator)\b/i.test(targetLower);
        const isTargetClaudeOrGpt = targetPool.startsWith('claude-') || targetPool.startsWith('gpt-') || /\b(?:claude|opus|sonnet|fable|haiku|gpt)\b/i.test(targetLower);
        if (isTargetGemini) {
          activeGroup = groups.find(g => /\bgemini\b/i.test(g.displayName) && !/\b(?:claude|gpt)\b/i.test(g.displayName))
            || groups.find(g => g.buckets.some(b => /\bgemini\b/i.test(`${b.displayName} ${b.bucketId}`)))
            || null;
        } else if (isTargetClaudeOrGpt) {
          activeGroup = groups.find(g => /\b(?:claude|gpt|anthropic|openai)\b/i.test(g.displayName))
            || groups.find(g => g.buckets.some(b => /\b(?:claude|gpt|anthropic|openai)\b/i.test(`${b.displayName} ${b.bucketId}`)))
            || null;
        }
      }
    }
    if (!activeGroup) {
      // 未进入具体会话或未命中专属分组时，优先展示当前余量最紧的分组
      activeGroup = groups.slice().sort((a, b) => a.bottleneck.remainingFraction - b.bottleneck.remainingFraction)[0] || groups[0];
    }

    const bn = activeGroup.bottleneck;
    const prefix = bn.shortLabel ? `${bn.shortLabel} ` : '';
    const baseText = `${prefix}${bn.remainingPct}%`;
    const showCountdownOnPill = bn.remainingPct <= 20 && Boolean(bn.countdownCompact);
    const pillText = showCountdownOnPill ? `${baseText} · ${bn.countdownCompact}` : baseText;

    return {
      hasQuota: true,
      groups,
      activeGroup,
      bottleneck: bn,
      remainingFraction: bn.remainingFraction,
      remainingPct: bn.remainingPct,
      tone: bn.tone,
      pillText,
      compactPillText: baseText
    };
  }

  function isExternalProviderModel(rawModel, cascadeModelConfigs) {
    const raw = String(rawModel || '').trim();
    if (!raw) return false;
    const resolved = resolveModelDisplayLabel(raw, cascadeModelConfigs);
    const probe = resolved && resolved !== raw ? `${raw} ${resolved}` : raw;
    return /(?:^|[·/\s(])(?:devin|workbuddy|mumo|anyrouter|openrouter)(?:$|[·/\s):])/i.test(probe);
  }

  function isGeminiApiKeyModel(modelOrKey, cascadeModelConfigs) {
    if (isExternalProviderModel(modelOrKey, cascadeModelConfigs)) return false;
    const fam = normalizeModelFamily(modelOrKey, cascadeModelConfigs);
    if (!fam) return false;
    return fam.startsWith('gemini-');
  }

  function classifyGeminiPoolBucket(modelOrKey, cascadeModelConfigs) {
    const fam = normalizeModelFamily(modelOrKey, cascadeModelConfigs) || '';
    if (
      fam === 'gemini-4-carbon' ||
      fam === 'gemini-pro-orchestrator' ||
      fam === 'gemini-4-argon' ||
      fam === 'gemini-pro-orchestrator-argon'
    ) {
      return 'carbon';
    }
    if (fam === 'gemini-4-neon' || fam === 'gemini-pro-orchestrator-neon') {
      return 'neon';
    }
    return 'other';
  }

  function sanitizeAccountDomain(emailOrDomain) {
    const raw = String(emailOrDomain || '').trim().toLowerCase();
    if (!raw) return '';
    const atIdx = raw.lastIndexOf('@');
    const domPart = atIdx >= 0 ? raw.slice(atIdx + 1) : raw;
    const cleaned = domPart.replace(/[^a-z0-9.-]/g, '').replace(/^[.-]+|[.-]+$/g, '');
    if (!cleaned || !cleaned.includes('.')) return '';
    return cleaned.slice(0, 120);
  }

  function sanitizeAccountEmail(rawEmail) {
    const raw = String(rawEmail || '').trim().toLowerCase();
    if (!raw || raw.length > 160 || /\s/.test(raw)) return '';
    const firstAt = raw.indexOf('@');
    if (firstAt <= 0 || firstAt !== raw.lastIndexOf('@')) return '';
    const localPart = raw.slice(0, firstAt);
    const domPart = raw.slice(firstAt + 1);
    if (localPart.length < 1 || localPart.length > 64) return '';
    if (!/^[a-z0-9._+-]+$/.test(localPart)) return '';
    if (localPart.startsWith('.') || localPart.endsWith('.')) return '';
    const cleanDom = sanitizeAccountDomain(domPart);
    if (!cleanDom || cleanDom !== domPart) return '';
    return `${localPart}@${cleanDom}`;
  }

  function fnv1aHex(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, '0');
  }

  function buildTeamSlotId(emailOrDomain) {
    const email = sanitizeAccountEmail(emailOrDomain);
    const clean = email || sanitizeAccountDomain(emailOrDomain);
    if (!clean) return '';
    const candidate = `team:${clean}`;
    if (candidate.length <= 48) return candidate;
    return `team:${clean.slice(0, 34)}_${fnv1aHex(clean)}`;
  }

  function isTeamSlotId(slotId) {
    return String(slotId || '').startsWith('team:');
  }

  function resolveManagedTeamProfile(options = {}) {
    const ak = options.apiKeyStatus;
    if (ak && (ak.active || ak.statusUnknown)) {
      return { active: false };
    }
    const normQuota = normalizeQuotaSummary(options.quotaSummary, {
      currentModel: options.currentModel || '',
      cascadeModelConfigs: options.cascadeModelConfigs,
      nowMs: options.nowMs
    });
    if (normQuota.hasQuota) {
      return { active: false };
    }
    const tierId = String(options.userTier?.id || '').trim();
    const tierName = String(options.userTier?.name || '').trim();
    const tierProbe = `${tierId} ${tierName}`.toLowerCase();
    const rawGroups = Array.isArray(options.quotaSummary?.groups) ? options.quotaSummary.groups : [];
    const hasManagedGroupCopy = rawGroups.some(g =>
      /draws from your quota|managed by your administrator|contact your administrator|shared quota|prepaid credits/i.test(String(g?.description || ''))
    );
    const isManagedTier = /\b(?:teams?|enterprise|workspace|business)\b|ws-gemini-teams/i.test(tierProbe);
    const email = sanitizeAccountEmail(options.accountEmail || '');
    const domain = sanitizeAccountDomain(email || options.accountDomain || '');
    const isCustomDomain = Boolean(domain && domain !== 'gmail.com' && domain !== 'googlemail.com');
    if (!isManagedTier && !hasManagedGroupCopy && !(isCustomDomain && rawGroups.length > 0)) {
      return { active: false };
    }
    const isPremium = /premium/i.test(tierProbe);
    const defaultCapUSD = 600;
    const slotId = buildTeamSlotId(email || domain);
    const legacyDomainSlotId = (email && domain) ? buildTeamSlotId(domain) : '';
    const identityPending = !slotId;
    return {
      active: true,
      identityPending,
      slotId,
      legacyDomainSlotId,
      email,
      domain,
      displayDomain: domain || tierName || 'Team',
      displayIdentity: email || domain || tierName || 'Team',
      tierId,
      tierName: tierName || (isPremium ? 'Gemini Team Premium' : 'Gemini Team'),
      isPremium,
      defaultCapUSD
    };
  }

  const LEDGER_SCHEMA_VERSION = 3;

  function shiftLocalYmd(ymd, deltaDays) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(ymd || ''))) return '';
    const [y, m, d] = String(ymd).split('-').map(Number);
    const dt = new Date(y, m - 1, d + (Number(deltaDays) || 0));
    if (Number.isNaN(dt.getTime())) return '';
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  }

  function sumBilledTurnsMap(billedTurns) {
    if (!billedTurns || typeof billedTurns !== 'object') return 0;
    let sum = 0;
    for (const val of Object.values(billedTurns)) {
      const c = Array.isArray(val) ? Number(val[0]) : Number(val);
      if (Number.isFinite(c) && c > 0) sum += c;
    }
    return sum;
  }

  function computeTeamSlotTotals(entry, cascadeModelConfigs) {
    if (!entry || typeof entry !== 'object') {
      return {
        rawSpentUSD: 0,
        carbonSpentUSD: 0,
        neonSpentUSD: 0,
        otherSpentUSD: 0,
        weightedSpentUSD: 0,
        billedTurnCount: 0
      };
    }
    const cw = Number(entry.carbonWeight) === 3 ? 3 : 1;
    if (entry.summaryOnly === true || entry.billedTurns == null) {
      const carbon = Math.max(0, Number(entry.carbonSpentUSD) || 0);
      const neon = Math.max(0, Number(entry.neonSpentUSD) || 0);
      const other = Math.max(0, Number(entry.otherSpentUSD) || 0);
      const rawFallback = Math.max(0, Number(entry.rawSpentUSD ?? entry.spentUSD) || 0);
      const hasSplit = (carbon + neon + other) > 0 || entry.carbonSpentUSD !== undefined;
      const rawSpentUSD = hasSplit ? Number((carbon + neon + other).toFixed(6)) : Number(rawFallback.toFixed(6));
      const weightedSpentUSD = hasSplit
        ? Number((carbon * cw + neon + other).toFixed(6))
        : Number(Math.max(0, Number(entry.weightedSpentUSD ?? rawSpentUSD) || 0).toFixed(6));
      return {
        rawSpentUSD,
        carbonSpentUSD: Number(carbon.toFixed(6)),
        neonSpentUSD: Number(neon.toFixed(6)),
        otherSpentUSD: Number(other.toFixed(6)),
        weightedSpentUSD,
        billedTurnCount: Math.max(0, Number(entry.billedTurnCount) || 0)
      };
    }
    let carbon = 0;
    let neon = 0;
    let other = 0;
    let count = 0;
    for (const val of Object.values(entry.billedTurns)) {
      const c = Array.isArray(val) ? Number(val[0]) : Number(val);
      if (!Number.isFinite(c) || c < 0) continue;
      count += 1;
      const fam = Array.isArray(val) && typeof val[2] === 'string' ? val[2] : '';
      const bucket = classifyGeminiPoolBucket(fam, cascadeModelConfigs);
      if (bucket === 'carbon') carbon += c;
      else if (bucket === 'neon') neon += c;
      else other += c;
    }
    const rawSpentUSD = Number((carbon + neon + other).toFixed(6));
    const weightedSpentUSD = Number((carbon * cw + neon + other).toFixed(6));
    return {
      rawSpentUSD,
      carbonSpentUSD: Number(carbon.toFixed(6)),
      neonSpentUSD: Number(neon.toFixed(6)),
      otherSpentUSD: Number(other.toFixed(6)),
      weightedSpentUSD,
      billedTurnCount: count
    };
  }

  function normalizeExhaustionSnapshot(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const capturedAt = Number(raw.capturedAt);
    if (!Number.isFinite(capturedAt) || capturedAt <= 0) return null;
    return {
      capturedAt,
      dateKey: /^\d{4}-\d{2}-\d{2}$/.test(String(raw.dateKey || '')) ? String(raw.dateKey) : '',
      rawSpentUSD: Math.max(0, Number(Number(raw.rawSpentUSD || 0).toFixed(4))),
      weightedSpentUSD: Math.max(0, Number(Number(raw.weightedSpentUSD || 0).toFixed(4))),
      carbonSpentUSD: Math.max(0, Number(Number(raw.carbonSpentUSD || 0).toFixed(4))),
      neonSpentUSD: Math.max(0, Number(Number(raw.neonSpentUSD || 0).toFixed(4))),
      otherSpentUSD: Math.max(0, Number(Number(raw.otherSpentUSD || 0).toFixed(4))),
      carbonWeight: Number(raw.carbonWeight) === 3 ? 3 : 1,
      billedTurnCount: Math.max(0, Math.floor(Number(raw.billedTurnCount) || 0)),
      model: String(raw.model || '').slice(0, 64)
    };
  }

  function computeSlotSpentUSD(entry) {
    if (!entry || typeof entry !== 'object') return 0;
    if (entry.kind === 'team') {
      return computeTeamSlotTotals(entry).weightedSpentUSD;
    }
    if (Number(entry.ledgerVersion) >= LEDGER_SCHEMA_VERSION) {
      if (entry.summaryOnly === true || (entry.billedTurns == null && entry.carriedSpentUSD == null && typeof entry.spentUSD === 'number' && Number.isFinite(entry.spentUSD))) {
        return Math.max(0, Number(entry.spentUSD) || 0);
      }
      const carried = Math.max(0, Number(entry.carriedSpentUSD) || 0);
      const settled = Math.max(0, Number(entry.settledSpentUSD) || 0);
      const live = sumBilledTurnsMap(entry.billedTurns);
      return Number((carried + settled + live).toFixed(6));
    }
    return Math.max(0, Number(entry.spentUSD) || 0);
  }

  function normalizeApiKeyLedgerSlot(v, slotKeyHint = '') {
    if (!v || typeof v !== 'object') return null;
    const isTeam = v.kind === 'team' || isTeamSlotId(slotKeyHint);
    const isV3 = isTeam || Number(v.ledgerVersion) >= LEDGER_SCHEMA_VERSION;
    const isSummaryOnly = isV3 && (
      v.summaryOnly === true ||
      (v.billedTurns === undefined && v.carriedSpentUSD === undefined && (
        (typeof v.spentUSD === 'number' && Number.isFinite(v.spentUSD)) ||
        (typeof v.rawSpentUSD === 'number' && Number.isFinite(v.rawSpentUSD))
      ))
    );
    const billedTurns = {};
    if (v.billedTurns && typeof v.billedTurns === 'object') {
      for (const [tk, val] of Object.entries(v.billedTurns)) {
        if (!tk || tk.length > 160) continue;
        const c = Array.isArray(val) ? Number(val[0]) : Number(val);
        const dk = Array.isArray(val) && /^\d{4}-\d{2}-\d{2}$/.test(String(val[1] || '')) ? String(val[1]) : '';
        const fam = Array.isArray(val) && typeof val[2] === 'string' ? val[2].slice(0, 48) : '';
        const minValidTs = isTeam && Array.isArray(val) && Number.isFinite(Number(val[3])) && Number(val[3]) > 0
          ? Math.round(Number(val[3]))
          : 0;
        if (Number.isFinite(c) && c >= 0) {
          if (minValidTs > 0) {
            billedTurns[tk] = [Number(c.toFixed(6)), dk, fam, minValidTs];
          } else {
            billedTurns[tk] = fam ? [Number(c.toFixed(6)), dk, fam] : [Number(c.toFixed(6)), dk];
          }
        }
      }
    }
    const baselineTurnKeys = {};
    if (v.baselineTurnKeys && typeof v.baselineTurnKeys === 'object') {
      for (const [tk, dk] of Object.entries(v.baselineTurnKeys)) {
        if (!tk || tk.length > 160) continue;
        baselineTurnKeys[tk] = /^\d{4}-\d{2}-\d{2}$/.test(String(dk || '')) ? String(dk) : '';
      }
    }

    if (isTeam) {
      const capCleared = Boolean(v.capCleared);
      const hasCap = !capCleared && v.weeklyCapUSD != null && v.weeklyCapUSD !== '' && Number.isFinite(Number(v.weeklyCapUSD)) && Number(v.weeklyCapUSD) > 0;
      const warnPct = (v.warnRemainingPct != null && v.warnRemainingPct !== '' && Number.isFinite(Number(v.warnRemainingPct)))
        ? Math.max(0, Math.min(99, Math.round(Number(v.warnRemainingPct))))
        : 20;
      const carbonWeight = Number(v.carbonWeight) === 3 ? 3 : 1;
      const lastExhaustion = normalizeExhaustionSnapshot(v.lastExhaustion);
      const accountEmail = sanitizeAccountEmail(v.accountEmail || '');
      const accountDomain = sanitizeAccountDomain(v.accountDomain || accountEmail || '');
      const tierName = v.tierName != null ? String(v.tierName).trim().slice(0, 80) : '';
      const teamSlot = {
        kind: 'team',
        ledgerVersion: LEDGER_SCHEMA_VERSION,
        ...(accountEmail ? { accountEmail } : {}),
        ...(accountDomain ? { accountDomain } : {}),
        ...(tierName ? { tierName } : {}),
        ...(hasCap ? { weeklyCapUSD: Number(Number(v.weeklyCapUSD).toFixed(2)) } : {}),
        ...(capCleared ? { capCleared: true } : {}),
        warnRemainingPct: warnPct,
        carbonWeight,
        ...(typeof v.slotCreatedAt === 'number' && Number.isFinite(v.slotCreatedAt) ? { slotCreatedAt: v.slotCreatedAt } : {}),
        ...(typeof v.cycleResetDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.cycleResetDate) ? { cycleResetDate: v.cycleResetDate } : {}),
        ...(typeof v.cycleResetAt === 'number' && Number.isFinite(v.cycleResetAt) ? { cycleResetAt: v.cycleResetAt } : {}),
        ...(v.pendingBaseline === true ? { pendingBaseline: true } : {}),
        ...(v.pendingSwitchBaseline === true ? { pendingSwitchBaseline: true } : {}),
        ...(typeof v.switchReturnedAt === 'number' && Number.isFinite(v.switchReturnedAt) ? { switchReturnedAt: v.switchReturnedAt } : {}),
        ...(typeof v.switchReturnedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.switchReturnedDate) ? { switchReturnedDate: v.switchReturnedDate } : {}),
        ...(typeof v.lastSwitchCutoffAt === 'number' && Number.isFinite(v.lastSwitchCutoffAt) ? { lastSwitchCutoffAt: v.lastSwitchCutoffAt } : {}),
        ...(Array.isArray(v.pendingDeferredConvIds) ? { pendingDeferredConvIds: v.pendingDeferredConvIds.slice(0, 4096).map(String) } : {}),
        ...(!isSummaryOnly && v.partialReturnTurnKeys && typeof v.partialReturnTurnKeys === 'object' ? {
          partialReturnTurnKeys: Object.fromEntries(
            Object.entries(v.partialReturnTurnKeys)
              .filter(([tk]) => tk && tk.length <= 160)
              .map(([tk, dk]) => [tk, /^\d{4}-\d{2}-\d{2}$/.test(String(dk || '')) ? String(dk) : ''])
          )
        } : {}),
        ...(lastExhaustion ? { lastExhaustion } : {}),
        hidden: Boolean(v.hidden)
      };
      if (isSummaryOnly) {
        teamSlot.summaryOnly = true;
        teamSlot.carbonSpentUSD = Math.max(0, Number(v.carbonSpentUSD) || 0);
        teamSlot.neonSpentUSD = Math.max(0, Number(v.neonSpentUSD) || 0);
        teamSlot.otherSpentUSD = Math.max(0, Number(v.otherSpentUSD) || 0);
        teamSlot.rawSpentUSD = Math.max(0, Number(v.rawSpentUSD ?? (teamSlot.carbonSpentUSD + teamSlot.neonSpentUSD + teamSlot.otherSpentUSD)) || 0);
        const totals = computeTeamSlotTotals(teamSlot);
        teamSlot.weightedSpentUSD = totals.weightedSpentUSD;
        teamSlot.spentUSD = totals.weightedSpentUSD;
        teamSlot.billedTurnCount = Math.max(0, Number(v.billedTurnCount) || 0);
      } else {
        teamSlot.baselineTurnKeys = baselineTurnKeys;
        teamSlot.billedTurns = billedTurns;
        const totals = computeTeamSlotTotals(teamSlot);
        teamSlot.rawSpentUSD = totals.rawSpentUSD;
        teamSlot.carbonSpentUSD = totals.carbonSpentUSD;
        teamSlot.neonSpentUSD = totals.neonSpentUSD;
        teamSlot.otherSpentUSD = totals.otherSpentUSD;
        teamSlot.weightedSpentUSD = totals.weightedSpentUSD;
        teamSlot.spentUSD = totals.weightedSpentUSD;
        teamSlot.billedTurnCount = totals.billedTurnCount;
      }
      return teamSlot;
    }
    const slot = {
      ...(isV3 ? { ledgerVersion: LEDGER_SCHEMA_VERSION } : {}),
      ...(v.anchorBalanceUSD != null && Number.isFinite(Number(v.anchorBalanceUSD)) ? { anchorBalanceUSD: Number(v.anchorBalanceUSD) } : {}),
      ...(v.warnThresholdUSD != null && Number.isFinite(Number(v.warnThresholdUSD)) ? { warnThresholdUSD: Math.max(0, Number(v.warnThresholdUSD)) } : {}),
      ...(typeof v.anchorDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.anchorDate) ? { anchorDate: v.anchorDate } : {}),
      ...(typeof v.anchorAt === 'number' && Number.isFinite(v.anchorAt) ? { anchorAt: v.anchorAt } : {}),
      ...(v.pendingBaseline === true ? { pendingBaseline: true } : {}),
      hidden: Boolean(v.hidden)
    };
    if (isSummaryOnly) {
      slot.summaryOnly = true;
      slot.spentUSD = Math.max(0, Number(v.spentUSD) || 0);
      slot.billedTurnCount = Math.max(0, Number(v.billedTurnCount) || 0);
    } else if (isV3) {
      slot.carriedSpentUSD = Math.max(0, Number(v.carriedSpentUSD) || 0);
      slot.settledSpentUSD = Math.max(0, Number(v.settledSpentUSD) || 0);
      if (typeof v.settledBeforeDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.settledBeforeDate)) {
        slot.settledBeforeDate = v.settledBeforeDate;
      }
      if (typeof v.windowStartDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.windowStartDate)) {
        slot.windowStartDate = v.windowStartDate;
      }
      if (typeof v.windowStartAt === 'number' && Number.isFinite(v.windowStartAt)) {
        slot.windowStartAt = v.windowStartAt;
      }
      slot.baselineTurnKeys = baselineTurnKeys;
      slot.billedTurns = billedTurns;
      slot.spentUSD = computeSlotSpentUSD(slot);
      slot.billedTurnCount = Object.keys(billedTurns).length;
    } else {
      if (typeof v.spentUSD === 'number' && Number.isFinite(v.spentUSD)) {
        slot.spentUSD = Math.max(0, v.spentUSD);
      }
      if (typeof v.cursorDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.cursorDate)) {
        slot.cursorDate = v.cursorDate;
      }
      if (typeof v.cursorCostUSD === 'number' && Number.isFinite(v.cursorCostUSD)) {
        slot.cursorCostUSD = Math.max(0, v.cursorCostUSD);
      }
      if (typeof v.legacyGeminiCursorDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.legacyGeminiCursorDate)) {
        slot.legacyGeminiCursorDate = v.legacyGeminiCursorDate;
      }
      if (typeof v.legacyGeminiCursorCostUSD === 'number' && Number.isFinite(v.legacyGeminiCursorCostUSD)) {
        slot.legacyGeminiCursorCostUSD = Math.max(0, v.legacyGeminiCursorCostUSD);
      }
      if (typeof v.baselineCostUSD === 'number' && Number.isFinite(v.baselineCostUSD)) {
        slot.baselineCostUSD = Math.max(0, v.baselineCostUSD);
      }
    }
    return slot;
  }

  function normalizeApiKeyLedgerStore(rawObj) {
    const out = { lastActiveMode: '', slots: {} };
    if (!rawObj || typeof rawObj !== 'object') return out;
    const rawSlots = (rawObj.slots && typeof rawObj.slots === 'object') ? rawObj.slots : rawObj;
    out.lastActiveMode = typeof rawObj.lastActiveMode === 'string' ? rawObj.lastActiveMode.slice(0, 64) : '';
    const entries = Object.entries(rawSlots).slice(0, 32);
    for (const [k, v] of entries) {
      if (!k || k === 'lastActiveMode' || k === 'slots') continue;
      const safeKey = String(k).slice(0, 48);
      const norm = normalizeApiKeyLedgerSlot(v, safeKey);
      if (norm) out.slots[safeKey] = norm;
    }
    return out;
  }

  function buildBaselineMapFromTurns(turns, minDate, maxBaselineTs = 0) {
    const map = {};
    if (!Array.isArray(turns)) return map;
    const cutoff = Number.isFinite(Number(maxBaselineTs)) && Number(maxBaselineTs) > 0 ? Number(maxBaselineTs) : 0;
    for (let i = 0; i < turns.length; i++) {
      const it = turns[i];
      if (!Array.isArray(it) || it.length < 3) continue;
      const tk = String(it[0] || '');
      const dk = String(it[1] || '');
      if (!tk || (minDate && dk && dk < minDate)) continue;
      const turnTs = Number(it[5]);
      if (cutoff > 0 && Number.isFinite(turnTs) && turnTs > 0 && turnTs > cutoff) continue;
      map[tk] = dk;
    }
    return map;
  }

  function anchorApiKeyLedgerSlot(rawStore, options = {}) {
    const store = normalizeApiKeyLedgerStore(rawStore);
    const slotId = String(options.slotId || '').slice(0, 48);
    const bal = Number(options.anchorBalanceUSD);
    if (!slotId || !Number.isFinite(bal)) {
      return { store, mutated: false };
    }
    const rawWarn = options.warnThresholdUSD;
    const warnThresholdUSD = (rawWarn !== null && rawWarn !== undefined && rawWarn !== '' && Number.isFinite(Number(rawWarn)))
      ? Math.max(0, Number(Number(rawWarn).toFixed(2)))
      : 15;
    const todayKey = /^\d{4}-\d{2}-\d{2}$/.test(String(options.todayKey || '')) ? String(options.todayKey) : getLocalTodayKey();
    const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
    const turnsReady = options.turnsReady === true;
    const isActiveSlot = options.isActiveSlot === true;
    const baselineTurnKeys = turnsReady ? buildBaselineMapFromTurns(options.turns, todayKey, nowMs) : {};
    if (Array.isArray(options.extraBaselineTurnKeys)) {
      for (const tk of options.extraBaselineTurnKeys) {
        const cleanTk = String(tk || '').trim();
        if (cleanTk && cleanTk.length <= 160) baselineTurnKeys[cleanTk] = todayKey;
      }
    }

    store.slots[slotId] = {
      ledgerVersion: LEDGER_SCHEMA_VERSION,
      anchorBalanceUSD: Number(bal.toFixed(4)),
      warnThresholdUSD,
      carriedSpentUSD: 0,
      settledSpentUSD: 0,
      windowStartDate: todayKey,
      windowStartAt: nowMs,
      baselineTurnKeys,
      billedTurns: {},
      spentUSD: 0,
      billedTurnCount: 0,
      pendingBaseline: !turnsReady,
      anchorDate: todayKey,
      anchorAt: nowMs,
      hidden: Boolean(options.hidden)
    };
    if (isActiveSlot) {
      store.lastActiveMode = `apikey:${slotId}`;
    }
    return { store, mutated: true };
  }

  function syncTeamSlotComputedFields(entry, cascadeModelConfigs) {
    const totals = computeTeamSlotTotals(entry, cascadeModelConfigs);
    let changed = false;
    const checkNum = (field, val) => {
      if (Math.abs((Number(entry[field]) || 0) - val) > 1e-6) {
        entry[field] = val;
        changed = true;
      }
    };
    checkNum('rawSpentUSD', totals.rawSpentUSD);
    checkNum('carbonSpentUSD', totals.carbonSpentUSD);
    checkNum('neonSpentUSD', totals.neonSpentUSD);
    checkNum('otherSpentUSD', totals.otherSpentUSD);
    checkNum('weightedSpentUSD', totals.weightedSpentUSD);
    checkNum('spentUSD', totals.weightedSpentUSD);
    if (entry.billedTurnCount !== totals.billedTurnCount) {
      entry.billedTurnCount = totals.billedTurnCount;
      changed = true;
    }
    return changed;
  }

  function configureTeamLedgerSlot(rawStore, options = {}) {
    const store = normalizeApiKeyLedgerStore(rawStore);
    const rawSlotId = String(options.slotId || '').slice(0, 48);
    const slotId = isTeamSlotId(rawSlotId) ? rawSlotId : (rawSlotId ? buildTeamSlotId(rawSlotId) : '');
    if (!slotId) return { store, mutated: false };

    const todayKey = /^\d{4}-\d{2}-\d{2}$/.test(String(options.todayKey || '')) ? String(options.todayKey) : getLocalTodayKey();
    const rollingMinDate = shiftLocalYmd(todayKey, -6) || todayKey;
    const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
    const existing = (store.slots[slotId] && store.slots[slotId].kind === 'team' && store.slots[slotId].summaryOnly !== true)
      ? store.slots[slotId]
      : null;

    const entry = existing ? {
      ...existing,
      baselineTurnKeys: { ...(existing.baselineTurnKeys || {}) },
      billedTurns: { ...(existing.billedTurns || {}) }
    } : {
      kind: 'team',
      ledgerVersion: LEDGER_SCHEMA_VERSION,
      warnRemainingPct: 20,
      carbonWeight: 1,
      slotCreatedAt: nowMs,
      pendingBaseline: !(options.turnsReady === true),
      baselineTurnKeys: options.turnsReady === true ? buildBaselineMapFromTurns(options.turns, rollingMinDate) : {},
      billedTurns: {},
      rawSpentUSD: 0,
      carbonSpentUSD: 0,
      neonSpentUSD: 0,
      otherSpentUSD: 0,
      weightedSpentUSD: 0,
      spentUSD: 0,
      billedTurnCount: 0,
      hidden: Boolean(options.hidden)
    };
    if (!entry.slotCreatedAt && !entry.cycleResetAt) {
      entry.slotCreatedAt = Number(entry.lastSwitchCutoffAt) || nowMs;
    }

    if (options.capCleared === true || options.weeklyCapUSD === null || options.weeklyCapUSD === '') {
      delete entry.weeklyCapUSD;
      entry.capCleared = true;
    } else if (options.weeklyCapUSD !== undefined && Number.isFinite(Number(options.weeklyCapUSD)) && Number(options.weeklyCapUSD) > 0) {
      entry.weeklyCapUSD = Number(Number(options.weeklyCapUSD).toFixed(2));
      delete entry.capCleared;
    }

    if (options.warnRemainingPct !== undefined && options.warnRemainingPct !== null && options.warnRemainingPct !== '' && Number.isFinite(Number(options.warnRemainingPct))) {
      entry.warnRemainingPct = Math.max(0, Math.min(99, Math.round(Number(options.warnRemainingPct))));
    }

    if (options.carbonWeight !== undefined) {
      entry.carbonWeight = Number(options.carbonWeight) === 3 ? 3 : 1;
    }

    if (options.hidden !== undefined) {
      entry.hidden = Boolean(options.hidden);
    }

    const optEmail = sanitizeAccountEmail(options.accountEmail || '');
    const optDomain = sanitizeAccountDomain(options.accountDomain || optEmail || '');
    const optTierName = options.tierName != null ? String(options.tierName).trim().slice(0, 80) : '';
    if (optEmail) entry.accountEmail = optEmail;
    if (optDomain) entry.accountDomain = optDomain;
    if (optTierName) entry.tierName = optTierName;

    if (options.resetCycle === true) {
      if (options.turnsReady !== true) {
        return { store, mutated: false, deferred: true };
      }
      const nextBaseline = buildBaselineMapFromTurns(options.turns, rollingMinDate);
      if (Array.isArray(options.extraBaselineTurnKeys)) {
        for (const tk of options.extraBaselineTurnKeys) {
          const cleanTk = String(tk || '').trim();
          if (cleanTk && cleanTk.length <= 160) nextBaseline[cleanTk] = todayKey;
        }
      }
      entry.cycleResetDate = todayKey;
      entry.cycleResetAt = nowMs;
      entry.baselineTurnKeys = nextBaseline;
      entry.billedTurns = {};
      entry.pendingBaseline = false;
      delete entry.pendingSwitchBaseline;
      delete entry.switchReturnedAt;
      delete entry.switchReturnedDate;
      delete entry.lastSwitchCutoffAt;
      delete entry.pendingDeferredConvIds;
      delete entry.partialReturnTurnKeys;
      delete entry.lastExhaustion;
    }

    syncTeamSlotComputedFields(entry, options.cascadeModelConfigs);
    store.slots[slotId] = entry;
    // Only update `lastActiveMode` when initializing a brand-new slot or completing an explicit `resetCycle`.
    // Settings-only edits (cap, warning, weight, hidden) must never overwrite a pending switch marker.
    if (options.isActiveSlot === true && (options.resetCycle === true || (!existing && !store.lastActiveMode))) {
      store.lastActiveMode = slotId;
    }
    return { store, mutated: true };
  }

  function recordTeamExhaustionInStore(rawStore, options = {}) {
    const store = normalizeApiKeyLedgerStore(rawStore);
    const slotId = String(options.slotId || '').slice(0, 48);
    if (!isTeamSlotId(slotId)) return { store, mutated: false };
    const entry = store.slots[slotId];
    if (!entry || entry.kind !== 'team') return { store, mutated: false };
    // Freeze the FIRST exhaustion snapshot of the cycle until `resetCycle` clears it,
    // and require evidence that the failing model actually belongs to the tracked Google Gemini pool.
    if (entry.lastExhaustion && entry.lastExhaustion.capturedAt) {
      return { store, mutated: false };
    }
    const modelStr = String(options.model || '').trim();
    if (!modelStr || !isGeminiApiKeyModel(modelStr, options.cascadeModelConfigs)) {
      return { store, mutated: false };
    }
    const stepTsMs = options.stepTimestampMs != null && Number.isFinite(Number(options.stepTimestampMs))
      ? Number(options.stepTimestampMs)
      : null;
    const observedAtMs = options.observedAt != null && Number.isFinite(Number(options.observedAt))
      ? Number(options.observedAt)
      : null;
    if (entry.cycleResetAt) {
      const resetAt = Number(entry.cycleResetAt);
      if (stepTsMs !== null && stepTsMs <= resetAt) {
        return { store, mutated: false };
      }
      if (stepTsMs === null && observedAtMs !== null && observedAtMs <= resetAt) {
        return { store, mutated: false };
      }
    }
    const todayKey = /^\d{4}-\d{2}-\d{2}$/.test(String(options.todayKey || '')) ? String(options.todayKey) : getLocalTodayKey();
    const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
    const totals = computeTeamSlotTotals(entry, options.cascadeModelConfigs);
    entry.lastExhaustion = {
      capturedAt: nowMs,
      dateKey: todayKey,
      rawSpentUSD: Number(totals.rawSpentUSD.toFixed(4)),
      weightedSpentUSD: Number(totals.weightedSpentUSD.toFixed(4)),
      carbonSpentUSD: Number(totals.carbonSpentUSD.toFixed(4)),
      neonSpentUSD: Number(totals.neonSpentUSD.toFixed(4)),
      otherSpentUSD: Number(totals.otherSpentUSD.toFixed(4)),
      carbonWeight: Number(entry.carbonWeight) === 3 ? 3 : 1,
      billedTurnCount: totals.billedTurnCount,
      model: modelStr.slice(0, 64)
    };
    return { store, mutated: true };
  }

  function migrateLegacyTeamDomainSlot(rawStore, teamProfile) {
    const store = normalizeApiKeyLedgerStore(rawStore);
    if (!teamProfile || !teamProfile.active) {
      return { store, mutated: false };
    }
    const email = sanitizeAccountEmail(teamProfile.email || teamProfile.accountEmail || '');
    const domain = sanitizeAccountDomain(teamProfile.domain || teamProfile.accountDomain || email || '');
    const slotId = String(teamProfile.slotId || (email ? buildTeamSlotId(email) : '')).slice(0, 48);
    const legacyDomainSlotId = String(
      teamProfile.legacyDomainSlotId || ((email && domain) ? buildTeamSlotId(domain) : '')
    ).slice(0, 48);
    const tierName = teamProfile.tierName != null ? String(teamProfile.tierName).trim().slice(0, 80) : '';

    if (email && slotId && legacyDomainSlotId && slotId !== legacyDomainSlotId) {
      const currentSlot = store.slots[slotId];
      const legacySlot = store.slots[legacyDomainSlotId];
      if (!currentSlot && legacySlot && legacySlot.kind === 'team') {
        store.slots[slotId] = {
          ...legacySlot,
          accountEmail: email,
          ...(domain ? { accountDomain: domain } : {}),
          ...(tierName ? { tierName } : {})
        };
        delete store.slots[legacyDomainSlotId];
        if (store.lastActiveMode === legacyDomainSlotId) {
          store.lastActiveMode = slotId;
        }
        return { store, mutated: true };
      }
      if (currentSlot && currentSlot.kind === 'team') {
        let stamped = false;
        if (currentSlot.accountEmail !== email) {
          currentSlot.accountEmail = email;
          stamped = true;
        }
        if (domain && currentSlot.accountDomain !== domain) {
          currentSlot.accountDomain = domain;
          stamped = true;
        }
        if (tierName && currentSlot.tierName !== tierName) {
          currentSlot.tierName = tierName;
          stamped = true;
        }
        if (stamped) return { store, mutated: true };
      }
    }
    return { store, mutated: false };
  }

  function reconcileTeamLedgerSlot(store, teamProfile, context = {}) {
    const slotId = String(teamProfile?.slotId || '').slice(0, 48);
    if (!isTeamSlotId(slotId)) return { store, mutated: false };

    const mig = migrateLegacyTeamDomainSlot(store, teamProfile);
    store = mig.store;

    const todayKey = /^\d{4}-\d{2}-\d{2}$/.test(String(context.todayKey || '')) ? String(context.todayKey) : getLocalTodayKey();
    const rollingMinDate = shiftLocalYmd(todayKey, -6) || todayKey;
    const nowMs = Number.isFinite(Number(context.nowMs)) ? Number(context.nowMs) : Date.now();
    const turnsReady = context.turnsReady === true;
    const snapshotComplete = context.snapshotComplete !== undefined ? Boolean(context.snapshotComplete) : turnsReady;
    const turns = Array.isArray(context.turns) ? context.turns : [];
    const liveTurns = Array.isArray(context.liveTurns) ? context.liveTurns : [];
    const configs = context.cascadeModelConfigs;

    const tpEmail = sanitizeAccountEmail(teamProfile?.email || teamProfile?.accountEmail || '');
    const tpDomain = sanitizeAccountDomain(teamProfile?.domain || teamProfile?.accountDomain || tpEmail || '');
    const tpTierName = teamProfile?.tierName != null ? String(teamProfile.tierName).trim().slice(0, 80) : '';

    let entry = store.slots[slotId];
    let mutated = mig.mutated;

    const getEffectiveMinDate = ent =>
      (ent?.cycleResetDate && ent.cycleResetDate > rollingMinDate) ? ent.cycleResetDate : rollingMinDate;

    const getActiveReturnCutoff = ent =>
      Math.max(Number(ent?.cycleResetAt) || 0, Number(ent?.switchReturnedAt) || 0, Number(ent?.lastSwitchCutoffAt) || 0);

    const ingestTeamBatch = (ent, batch) => {
      if (!Array.isArray(batch) || batch.length === 0) return false;
      const minDate = getEffectiveMinDate(ent);
      const resetAt = Number(ent.cycleResetAt) || 0;
      const activeCutoff = getActiveReturnCutoff(ent);
      let batchMutated = false;
      for (let i = 0; i < batch.length; i++) {
        const it = batch[i];
        if (!Array.isArray(it) || it.length < 3) continue;
        const tk = String(it[0] || '');
        const dk = String(it[1] || '');
        const rawCost = Number.isFinite(Number(it[4])) ? Number(it[4]) : Number(it[2]);
        const rawFam = typeof it[3] === 'string' ? it[3].slice(0, 48) : '';
        const turnTs = Number(it[5]);
        const hasTurnTs = Number.isFinite(turnTs) && turnTs > 0;
        if (!tk || !/^\d{4}-\d{2}-\d{2}$/.test(dk) || !Number.isFinite(rawCost) || rawCost < 0) continue;

        const prev = ent.billedTurns[tk];
        const hasPrev = Array.isArray(prev);
        const prevMinTs = hasPrev && Number.isFinite(Number(prev[3])) && Number(prev[3]) > 0 ? Math.round(Number(prev[3])) : 0;
        // Confirmed turns from an earlier Team visit (`hasPrev && prevMinTs === 0`) are only invalidated by an explicit `cycleResetAt`.
        // Unconfirmed turns (`prevMinTs > 0`) carry the exact cutoff of the Team visit in which they were first seen.
        // Brand-new turns (`!hasPrev`) must strictly exceed the current Team visit's `activeCutoff`.
        const requiredCutoff = hasPrev
          ? (prevMinTs > 0 ? Math.max(resetAt, prevMinTs) : resetAt)
          : activeCutoff;

        if (hasTurnTs && requiredCutoff > 0 && turnTs <= requiredCutoff) {
          ent.baselineTurnKeys[tk] = dk;
          if (hasPrev) delete ent.billedTurns[tk];
          batchMutated = true;
          continue;
        }

        if (dk < minDate) continue;
        if (Object.prototype.hasOwnProperty.call(ent.baselineTurnKeys, tk)) {
          if (hasPrev) {
            delete ent.billedTurns[tk];
            batchMutated = true;
          }
          continue;
        }

        const cost = Number(rawCost.toFixed(6));
        const prevFam = hasPrev && typeof prev[2] === 'string' ? prev[2] : '';
        const outFam = rawFam || prevFam;
        const nextMinTs = hasTurnTs ? 0 : (hasPrev ? prevMinTs : activeCutoff);
        const nextTuple = nextMinTs > 0
          ? [cost, dk, outFam, nextMinTs]
          : (outFam ? [cost, dk, outFam] : [cost, dk]);
        const unchanged = hasPrev &&
          Math.abs(prev[0] - cost) <= 1e-6 &&
          prev[1] === dk &&
          prevFam === outFam &&
          prevMinTs === nextMinTs;
        if (!unchanged) {
          ent.billedTurns[tk] = nextTuple;
          batchMutated = true;
        }
      }
      return batchMutated;
    };

    const recordPartialReturnSnapshot = ent => {
      if (!turnsReady || !Array.isArray(context.deferredConvIds)) {
        delete ent.pendingDeferredConvIds;
        delete ent.partialReturnTurnKeys;
        return;
      }
      const partialKeys = { ...(ent.partialReturnTurnKeys || {}) };
      for (let i = 0; i < turns.length; i++) {
        const it = turns[i];
        if (!Array.isArray(it) || it.length < 3) continue;
        const tk = String(it[0] || '');
        const dk = String(it[1] || '');
        const turnTs = Number(it[5]);
        if (!tk || (dk && dk < rollingMinDate)) continue;
        if (Object.prototype.hasOwnProperty.call(ent.billedTurns, tk)) continue;
        if (Number.isFinite(turnTs) && turnTs > 0 && ent.switchReturnedAt && turnTs > ent.switchReturnedAt) continue;
        partialKeys[tk] = dk;
      }
      ent.partialReturnTurnKeys = partialKeys;
      ent.pendingDeferredConvIds = context.deferredConvIds.slice(0, 4096).map(String);
    };

    if (!entry || entry.kind !== 'team' || entry.summaryOnly === true) {
      const readyNow = Boolean(turnsReady && snapshotComplete);
      const nextBaseline = {};
      if (readyNow) {
        for (let i = 0; i < turns.length; i++) {
          const it = turns[i];
          if (!Array.isArray(it) || it.length < 3) continue;
          const tk = String(it[0] || '');
          const dk = String(it[1] || '');
          const turnTs = Number(it[5]);
          if (!tk || (dk && dk < rollingMinDate)) continue;
          if (Number.isFinite(turnTs) && turnTs > 0 && turnTs > nowMs) continue;
          if (dk && dk > todayKey) continue;
          nextBaseline[tk] = dk;
        }
      }
      entry = {
        kind: 'team',
        ledgerVersion: LEDGER_SCHEMA_VERSION,
        ...(tpEmail ? { accountEmail: tpEmail } : {}),
        ...(tpDomain ? { accountDomain: tpDomain } : {}),
        ...(tpTierName ? { tierName: tpTierName } : {}),
        warnRemainingPct: 20,
        carbonWeight: 1,
        slotCreatedAt: nowMs,
        lastSwitchCutoffAt: nowMs,
        pendingBaseline: !readyNow,
        ...(!readyNow ? { switchReturnedAt: nowMs, switchReturnedDate: todayKey } : {}),
        baselineTurnKeys: nextBaseline,
        billedTurns: {},
        rawSpentUSD: 0,
        carbonSpentUSD: 0,
        neonSpentUSD: 0,
        otherSpentUSD: 0,
        weightedSpentUSD: 0,
        spentUSD: 0,
        billedTurnCount: 0,
        hidden: Boolean(entry?.hidden)
      };
      if (!readyNow) {
        recordPartialReturnSnapshot(entry);
      } else if (turnsReady) {
        ingestTeamBatch(entry, turns);
      }
      if (liveTurns.length > 0) {
        ingestTeamBatch(entry, liveTurns);
      }
      syncTeamSlotComputedFields(entry, configs);
      store.slots[slotId] = entry;
      store.lastActiveMode = slotId;
      return { store, mutated: true };
    }

    if (!entry.baselineTurnKeys || typeof entry.baselineTurnKeys !== 'object') entry.baselineTurnKeys = {};
    if (!entry.billedTurns || typeof entry.billedTurns !== 'object') entry.billedTurns = {};
    if (tpEmail && entry.accountEmail !== tpEmail) {
      entry.accountEmail = tpEmail;
      mutated = true;
    }
    if (tpDomain && entry.accountDomain !== tpDomain) {
      entry.accountDomain = tpDomain;
      mutated = true;
    }
    if (tpTierName && entry.tierName !== tpTierName) {
      entry.tierName = tpTierName;
      mutated = true;
    }
    if (!entry.slotCreatedAt && !entry.cycleResetAt) {
      entry.slotCreatedAt = Number(entry.lastSwitchCutoffAt) || nowMs;
      mutated = true;
    }

    const isModeSwitch = Boolean(store.lastActiveMode && store.lastActiveMode !== slotId);
    const needsSwitchBaseline = Boolean(entry.pendingSwitchBaseline);
    const needsBaseline = Boolean(entry.pendingBaseline);

    if (isModeSwitch || needsSwitchBaseline || needsBaseline) {
      if (!turnsReady || !snapshotComplete) {
        if (isModeSwitch) {
          store.lastActiveMode = slotId;
          entry.pendingSwitchBaseline = true;
          entry.switchReturnedAt = nowMs;
          entry.switchReturnedDate = todayKey;
          entry.lastSwitchCutoffAt = nowMs;
          delete entry.partialReturnTurnKeys;
          recordPartialReturnSnapshot(entry);
          mutated = true;
        } else {
          if (!entry.switchReturnedAt) {
            entry.switchReturnedAt = nowMs;
            entry.switchReturnedDate = todayKey;
            entry.lastSwitchCutoffAt = nowMs;
            mutated = true;
          }
          if (turnsReady && Array.isArray(context.deferredConvIds) && !Array.isArray(entry.pendingDeferredConvIds)) {
            recordPartialReturnSnapshot(entry);
            mutated = true;
          }
        }
        if (liveTurns.length > 0 && ingestTeamBatch(entry, liveTurns)) {
          syncTeamSlotComputedFields(entry, configs);
          mutated = true;
        }
        return { store, mutated };
      }
      const effMin = getEffectiveMinDate(entry);
      const resetAt = Number(entry.cycleResetAt) || 0;
      const wasDelayed = Boolean((needsSwitchBaseline || needsBaseline) && !isModeSwitch && entry.switchReturnedAt);
      const cutoffAt = wasDelayed ? (Number(entry.switchReturnedAt) || nowMs) : nowMs;
      const cutoffDate = wasDelayed ? String(entry.switchReturnedDate || todayKey) : todayKey;
      const turnTsByKey = new Map();
      for (let i = 0; i < turns.length; i++) {
        const it = turns[i];
        if (!Array.isArray(it) || it.length < 6) continue;
        const tk = String(it[0] || '');
        const ts = Number(it[5]);
        if (tk && Number.isFinite(ts) && ts > 0) turnTsByKey.set(tk, ts);
      }
      const preservedBilled = {};
      for (const [tk, val] of Object.entries(entry.billedTurns)) {
        const dk = Array.isArray(val) ? String(val[1] || '') : '';
        if (dk && dk < effMin) continue;
        const knownTs = turnTsByKey.get(tk) || 0;
        const itemMinTs = Number.isFinite(Number(val[3])) && Number(val[3]) > 0 ? Math.round(Number(val[3])) : 0;
        const reqCutoff = itemMinTs > 0 ? Math.max(resetAt, itemMinTs) : resetAt;
        if (knownTs > 0 && reqCutoff > 0 && knownTs <= reqCutoff) continue;
        if (knownTs > 0 && itemMinTs > 0) {
          preservedBilled[tk] = val[2] ? [val[0], val[1], val[2]] : [val[0], val[1]];
        } else {
          preservedBilled[tk] = val;
        }
      }
      const deferredSet = (wasDelayed && Array.isArray(entry.pendingDeferredConvIds))
        ? new Set(entry.pendingDeferredConvIds)
        : null;
      const partialKeys = (wasDelayed && entry.partialReturnTurnKeys && typeof entry.partialReturnTurnKeys === 'object')
        ? entry.partialReturnTurnKeys
        : null;
      const shouldExcludeTurnAsPreReturn = (tk, dk, turnTs) => {
        if (Object.prototype.hasOwnProperty.call(preservedBilled, tk)) return false;
        if (resetAt > 0 && Number.isFinite(turnTs) && turnTs > 0 && turnTs <= resetAt) return true;
        if (Object.prototype.hasOwnProperty.call(entry.baselineTurnKeys, tk)) return true;
        if (Number.isFinite(turnTs) && turnTs > 0 && cutoffAt > 0) {
          return turnTs <= cutoffAt;
        }
        if (cutoffDate && dk && dk > cutoffDate) {
          return false;
        }
        if (partialKeys && Object.prototype.hasOwnProperty.call(partialKeys, tk)) {
          return true;
        }
        if (wasDelayed && deferredSet) {
          const colon = tk.indexOf(':');
          const cid = colon > 0 ? tk.slice(0, colon) : '';
          return deferredSet.has(cid);
        }
        return true;
      };
      const minBaselineDate = (needsBaseline && !isModeSwitch && !needsSwitchBaseline) ? effMin : rollingMinDate;
      const nextBaseline = {};
      for (const [oldTk, oldDk] of Object.entries(entry.baselineTurnKeys)) {
        if (!oldDk || oldDk >= rollingMinDate) nextBaseline[oldTk] = oldDk;
      }
      for (let i = 0; i < turns.length; i++) {
        const it = turns[i];
        if (!Array.isArray(it) || it.length < 3) continue;
        const tk = String(it[0] || '');
        const dk = String(it[1] || '');
        const turnTs = Number(it[5]);
        if (!tk || (dk && dk < minBaselineDate)) continue;
        if (shouldExcludeTurnAsPreReturn(tk, dk, turnTs)) {
          nextBaseline[tk] = dk;
        }
      }
      for (const billedTk of Object.keys(preservedBilled)) {
        delete nextBaseline[billedTk];
      }
      entry.billedTurns = preservedBilled;
      entry.baselineTurnKeys = nextBaseline;
      entry.pendingBaseline = false;
      entry.lastSwitchCutoffAt = cutoffAt;
      delete entry.partialReturnTurnKeys;
      delete entry.pendingSwitchBaseline;
      delete entry.switchReturnedAt;
      delete entry.switchReturnedDate;
      delete entry.pendingDeferredConvIds;
      store.lastActiveMode = slotId;
      mutated = true;
    } else if (store.lastActiveMode !== slotId) {
      store.lastActiveMode = slotId;
      mutated = true;
    }

    if (turnsReady && ingestTeamBatch(entry, turns)) mutated = true;
    if (liveTurns.length > 0 && ingestTeamBatch(entry, liveTurns)) mutated = true;

    const effMin = getEffectiveMinDate(entry);
    for (const [tk, val] of Object.entries(entry.billedTurns)) {
      const dk = Array.isArray(val) ? String(val[1] || '') : '';
      if (dk && dk < effMin) {
        delete entry.billedTurns[tk];
        mutated = true;
      }
    }
    if (turnsReady && snapshotComplete) {
      for (const [tk, dk] of Object.entries(entry.baselineTurnKeys)) {
        if (dk && dk < rollingMinDate) {
          delete entry.baselineTurnKeys[tk];
          mutated = true;
        }
      }
    }

    if (syncTeamSlotComputedFields(entry, configs)) {
      mutated = true;
    }
    return { store, mutated };
  }

  function reconcileApiKeyLedgerStore(rawStore, context = {}) {
    const store = normalizeApiKeyLedgerStore(rawStore);
    const apiKeyStatus = context.apiKeyStatus;
    if (!apiKeyStatus || typeof apiKeyStatus !== 'object' || apiKeyStatus.statusUnknown) {
      return { store, mutated: false };
    }
    if (!apiKeyStatus.active) {
      if (context.quotaModeUnknown === true) {
        return { store, mutated: false };
      }
      if (context.teamProfile && context.teamProfile.active) {
        if (context.teamProfile.identityPending || !context.teamProfile.slotId) {
          if (store.lastActiveMode !== 'team:pending') {
            store.lastActiveMode = 'team:pending';
            return { store, mutated: true };
          }
          return { store, mutated: false };
        }
        return reconcileTeamLedgerSlot(store, context.teamProfile, context);
      }
      if (store.lastActiveMode !== 'subscription') {
        store.lastActiveMode = 'subscription';
        return { store, mutated: true };
      }
      return { store, mutated: false };
    }

    const slot = resolveApiKeySlotId(apiKeyStatus);
    const modeTag = `apikey:${slot.slotId}`;
    const todayKey = /^\d{4}-\d{2}-\d{2}$/.test(String(context.todayKey || '')) ? String(context.todayKey) : getLocalTodayKey();
    const nowMs = Number.isFinite(Number(context.nowMs)) ? Number(context.nowMs) : Date.now();
    const turnsReady = context.turnsReady === true;
    const snapshotComplete = context.snapshotComplete !== undefined ? Boolean(context.snapshotComplete) : turnsReady;
    const turns = Array.isArray(context.turns) ? context.turns : [];
    const liveTurns = Array.isArray(context.liveTurns) ? context.liveTurns : [];

    let entry = store.slots[slot.slotId];
    let mutated = false;

    if (!entry || entry.anchorBalanceUSD == null || !Number.isFinite(Number(entry.anchorBalanceUSD))) {
      if (store.lastActiveMode !== modeTag) {
        store.lastActiveMode = modeTag;
        mutated = true;
      }
      return { store, mutated };
    }

    const isV3Record = Number(entry.ledgerVersion) >= LEDGER_SCHEMA_VERSION && entry.summaryOnly !== true;
    const needsV3Upgrade = !isV3Record;
    const isModeSwitch = Boolean(store.lastActiveMode && store.lastActiveMode !== modeTag);
    const needsBaseline = Boolean(entry.pendingBaseline);

    if (needsV3Upgrade || isModeSwitch || needsBaseline) {
      if (!turnsReady || !snapshotComplete) {
        // While waiting for a complete baseline after an explicit anchor (pendingBaseline on v3),
        // still preserve newly arrived liveTurns so post-anchor spend is never lost or later excluded.
        if (needsBaseline && isV3Record && !isModeSwitch && liveTurns.length > 0) {
          if (!entry.baselineTurnKeys || typeof entry.baselineTurnKeys !== 'object') entry.baselineTurnKeys = {};
          if (!entry.billedTurns || typeof entry.billedTurns !== 'object') entry.billedTurns = {};
          const wDate = entry.windowStartDate || entry.anchorDate || todayKey;
          const pendingCutoffAt = Number(entry.windowStartAt) > 0
            ? Number(entry.windowStartAt)
            : (Number(entry.anchorAt) > 0 ? Number(entry.anchorAt) : 0);
          for (let i = 0; i < liveTurns.length; i++) {
            const it = liveTurns[i];
            if (!Array.isArray(it) || it.length < 3) continue;
            const tk = String(it[0] || '');
            const dk = String(it[1] || '');
            const rawCost = Number(it[2]);
            const turnTs = Number(it[5]);
            const hasTurnTs = Number.isFinite(turnTs) && turnTs > 0;
            if (!tk || !/^\d{4}-\d{2}-\d{2}$/.test(dk) || !Number.isFinite(rawCost) || rawCost < 0) continue;
            if (hasTurnTs && pendingCutoffAt > 0 && turnTs <= pendingCutoffAt) {
              if (dk >= wDate && !Object.prototype.hasOwnProperty.call(entry.baselineTurnKeys, tk)) {
                entry.baselineTurnKeys[tk] = dk;
                mutated = true;
              }
              continue;
            }
            if (dk < wDate) continue;
            if (Object.prototype.hasOwnProperty.call(entry.baselineTurnKeys, tk)) continue;
            const cost = Number(rawCost.toFixed(6));
            const prev = entry.billedTurns[tk];
            if (!prev || Math.abs(prev[0] - cost) > 1e-6 || prev[1] !== dk) {
              entry.billedTurns[tk] = [cost, dk];
              mutated = true;
            }
          }
          if (mutated) {
            entry.spentUSD = computeSlotSpentUSD(entry);
            entry.billedTurnCount = Object.keys(entry.billedTurns).length;
          }
          return { store, mutated };
        }
        return { store, mutated: false };
      }
      const preserveBilled = needsBaseline && isV3Record && !isModeSwitch && entry.billedTurns && typeof entry.billedTurns === 'object'
        ? { ...entry.billedTurns }
        : {};
      const carried = needsBaseline && isV3Record
        ? Math.max(0, Number(entry.carriedSpentUSD) || 0)
        : computeSlotSpentUSD(entry);
      const startDate = (needsBaseline && !isModeSwitch && entry.windowStartDate) ? entry.windowStartDate : todayKey;
      const preservedWindowStartAt = (needsBaseline && isV3Record && !isModeSwitch)
        ? (Number(entry.windowStartAt) > 0
          ? Number(entry.windowStartAt)
          : (Number(entry.anchorAt) > 0 ? Number(entry.anchorAt) : nowMs))
        : nowMs;
      const nextBaseline = buildBaselineMapFromTurns(turns, startDate, preservedWindowStartAt);
      // Never exclude turns that were already recorded live after anchoring while baseline was pending.
      for (const billedTk of Object.keys(preserveBilled)) {
        delete nextBaseline[billedTk];
      }
      if (needsBaseline && isV3Record && !isModeSwitch && entry.baselineTurnKeys && typeof entry.baselineTurnKeys === 'object') {
        for (const [extraTk, extraDk] of Object.entries(entry.baselineTurnKeys)) {
          if (!Object.prototype.hasOwnProperty.call(preserveBilled, extraTk)) {
            nextBaseline[extraTk] = extraDk;
          }
        }
      }
      entry = {
        ledgerVersion: LEDGER_SCHEMA_VERSION,
        anchorBalanceUSD: Number(entry.anchorBalanceUSD),
        warnThresholdUSD: entry.warnThresholdUSD != null ? Math.max(0, Number(entry.warnThresholdUSD)) : 15,
        carriedSpentUSD: Number(carried.toFixed(6)),
        settledSpentUSD: 0,
        windowStartDate: startDate,
        windowStartAt: preservedWindowStartAt,
        baselineTurnKeys: nextBaseline,
        billedTurns: preserveBilled,
        spentUSD: 0,
        billedTurnCount: Object.keys(preserveBilled).length,
        pendingBaseline: false,
        anchorDate: entry.anchorDate || todayKey,
        anchorAt: Number(entry.anchorAt) || nowMs,
        hidden: Boolean(entry.hidden)
      };
      entry.spentUSD = computeSlotSpentUSD(entry);
      store.slots[slot.slotId] = entry;
      store.lastActiveMode = modeTag;
      mutated = true;
    } else if (store.lastActiveMode !== modeTag) {
      store.lastActiveMode = modeTag;
      mutated = true;
    }

    if (!entry.baselineTurnKeys || typeof entry.baselineTurnKeys !== 'object') entry.baselineTurnKeys = {};
    if (!entry.billedTurns || typeof entry.billedTurns !== 'object') entry.billedTurns = {};

    const windowDate = entry.windowStartDate || entry.anchorDate || todayKey;
    const minDate = (entry.settledBeforeDate && entry.settledBeforeDate > windowDate)
      ? entry.settledBeforeDate
      : windowDate;
    const anchorCutoffAt = Number(entry.windowStartAt) > 0
      ? Number(entry.windowStartAt)
      : (Number(entry.anchorAt) > 0 ? Number(entry.anchorAt) : 0);
    const existingBilledCutoffAt = Number(entry.anchorAt) > 0 ? Number(entry.anchorAt) : 0;

    const ingestBatch = batch => {
      if (!Array.isArray(batch) || batch.length === 0) return;
      for (let i = 0; i < batch.length; i++) {
        const it = batch[i];
        if (!Array.isArray(it) || it.length < 3) continue;
        const tk = String(it[0] || '');
        const dk = String(it[1] || '');
        const rawCost = Number(it[2]);
        const turnTs = Number(it[5]);
        const hasTurnTs = Number.isFinite(turnTs) && turnTs > 0;
        if (!tk || !/^\d{4}-\d{2}-\d{2}$/.test(dk) || !Number.isFinite(rawCost) || rawCost < 0) continue;
        const alreadyBilled = Object.prototype.hasOwnProperty.call(entry.billedTurns, tk);
        if (hasTurnTs) {
          if (alreadyBilled) {
            if (existingBilledCutoffAt > 0 && turnTs <= existingBilledCutoffAt) {
              delete entry.billedTurns[tk];
              mutated = true;
              if (dk >= minDate && !Object.prototype.hasOwnProperty.call(entry.baselineTurnKeys, tk)) {
                entry.baselineTurnKeys[tk] = dk;
              }
              continue;
            }
          } else if (anchorCutoffAt > 0 && turnTs <= anchorCutoffAt) {
            if (dk >= minDate && !Object.prototype.hasOwnProperty.call(entry.baselineTurnKeys, tk)) {
              entry.baselineTurnKeys[tk] = dk;
              mutated = true;
            }
            continue;
          }
        }
        if (dk < minDate) continue;
        if (Object.prototype.hasOwnProperty.call(entry.baselineTurnKeys, tk)) continue;
        const cost = Number(rawCost.toFixed(6));
        const prev = entry.billedTurns[tk];
        if (!prev || Math.abs(prev[0] - cost) > 1e-6 || prev[1] !== dk) {
          entry.billedTurns[tk] = [cost, dk];
          mutated = true;
        }
      }
    };

    if (turnsReady) ingestBatch(turns);
    if (liveTurns.length > 0) ingestBatch(liveTurns);

    if (turnsReady && snapshotComplete) {
      const cutoffDate = shiftLocalYmd(todayKey, -2);
      if (cutoffDate) {
        let settledDelta = 0;
        for (const [tk, val] of Object.entries(entry.billedTurns)) {
          const dk = Array.isArray(val) ? String(val[1] || '') : '';
          const c = Array.isArray(val) ? Number(val[0]) : 0;
          if (dk && dk < cutoffDate) {
            if (Number.isFinite(c) && c > 0) settledDelta += c;
            delete entry.billedTurns[tk];
            mutated = true;
          }
        }
        if (settledDelta > 0) {
          entry.settledSpentUSD = Number(((entry.settledSpentUSD || 0) + settledDelta).toFixed(6));
        }
        for (const [tk, dk] of Object.entries(entry.baselineTurnKeys)) {
          if (dk && dk < cutoffDate) {
            delete entry.baselineTurnKeys[tk];
            mutated = true;
          }
        }
        if (!entry.settledBeforeDate || cutoffDate > entry.settledBeforeDate) {
          entry.settledBeforeDate = cutoffDate;
          mutated = true;
        }
      }
    }

    const nextSpent = computeSlotSpentUSD(entry);
    const nextCount = Object.keys(entry.billedTurns).length;
    if (Math.abs((entry.spentUSD || 0) - nextSpent) > 1e-6) {
      entry.spentUSD = nextSpent;
      mutated = true;
    }
    if (entry.billedTurnCount !== nextCount) {
      entry.billedTurnCount = nextCount;
      mutated = true;
    }

    return { store, mutated };
  }

  function resolveApiKeySlotId(apiKeyStatus) {
    const rawSuffix = typeof apiKeyStatus?.savedKeySuffix === 'string' ? apiKeyStatus.savedKeySuffix.trim() : '';
    const safeSuffix = rawSuffix.replace(/[^a-zA-Z0-9_-]/g, '').slice(-8);
    const len = Math.max(0, Number(apiKeyStatus?.savedKeyLength) || 0);
    if (safeSuffix) {
      return {
        slotId: len > 0 ? `${len}:${safeSuffix}` : `suffix:${safeSuffix}`,
        suffix: safeSuffix,
        displayMask: `•••${safeSuffix}`
      };
    }
    return {
      slotId: 'default',
      suffix: '',
      displayMask: '当前 Key'
    };
  }

  function computeGeminiActualCostSinceDate(dailyMap, sinceDate = '', options = {}) {
    if (!dailyMap || typeof dailyMap !== 'object') return 0;
    const cleanSince = /^\d{4}-\d{2}-\d{2}$/.test(String(sinceDate || '')) ? String(sinceDate) : '';
    let sumUSD = 0;
    for (const [dKey, rec] of Object.entries(dailyMap)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dKey) || !rec) continue;
      if (cleanSince && dKey < cleanSince) continue;
      const rawModels = (rec.models && typeof rec.models === 'object') ? rec.models : null;
      if (!rawModels) continue;
      for (const [mKey, mVal] of Object.entries(rawModels)) {
        if (!mVal || !isGeminiApiKeyModel(mKey, options.cascadeModelConfigs)) continue;
        const mInp = Math.max(0, Number(mVal.input) || 0);
        const mCac = Math.max(0, Number(mVal.cache) || 0);
        const mOut = Math.max(0, Number(mVal.output) || 0);
        const mTot = Math.max(0, Number(mVal.total) || (mInp + mCac + mOut));
        if (mTot <= 0) continue;
        const rates = getModelRates(mKey, {
          pricingMode: 'actual',
          dateKey: dKey,
          cascadeModelConfigs: options.cascadeModelConfigs
        });
        const c = computeBucketRawCost(mInp, mCac, mOut, mTot, rates);
        sumUSD += Number(c.costUSD) || 0;
      }
    }
    return sumUSD;
  }

  function computeStandardCostSinceDate(dailyMap, sinceDate = '', options = {}) {
    if (!dailyMap || typeof dailyMap !== 'object') return 0;
    const cleanSince = /^\d{4}-\d{2}-\d{2}$/.test(String(sinceDate || '')) ? String(sinceDate) : '';
    let sumUSD = 0;
    for (const [dKey, rec] of Object.entries(dailyMap)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dKey) || !rec) continue;
      if (cleanSince && dKey < cleanSince) continue;
      const dayCost = getDailyReferenceCost(rec, {
        pricingMode: 'standard',
        dateKey: dKey,
        cascadeModelConfigs: options.cascadeModelConfigs
      });
      sumUSD += Number(dayCost.rawCostUSD ?? dayCost.costUSD) || 0;
    }
    return sumUSD;
  }

  function evaluateApiKeyBalance(slotEntry, currentCostSinceAnchorUSD = 0) {
    const hidden = Boolean(slotEntry?.hidden);
    const rawAnchor = slotEntry?.anchorBalanceUSD;
    const hasAnchor = rawAnchor !== null && rawAnchor !== undefined && rawAnchor !== '' && Number.isFinite(Number(rawAnchor));
    const rawWarn = slotEntry?.warnThresholdUSD;
    const warnUSD = (rawWarn !== null && rawWarn !== undefined && rawWarn !== '' && Number.isFinite(Number(rawWarn)))
      ? Math.max(0, Number(rawWarn))
      : 15;
    if (!hasAnchor) {
      return {
        configured: false,
        hidden,
        anchorUSD: null,
        warnUSD,
        spentUSD: 0,
        remainingUSD: null,
        remainingFraction: null,
        remainingPct: null,
        tone: 'muted',
        pillText: 'KEY',
        compactPillText: 'KEY',
        anchorDate: '',
        anchorAt: 0
      };
    }
    const anchorUSD = Number(rawAnchor);
    let spentUSD = 0;
    if (typeof slotEntry?.spentUSD === 'number' && Number.isFinite(slotEntry.spentUSD)) {
      spentUSD = Math.max(0, slotEntry.spentUSD);
    } else {
      const baselineUSD = Math.max(0, Number(slotEntry?.baselineCostUSD) || 0);
      const curCost = Math.max(0, Number(currentCostSinceAnchorUSD) || 0);
      spentUSD = Math.max(0, curCost - baselineUSD);
    }
    const remainingUSD = anchorUSD - spentUSD;
    const remainingFraction = anchorUSD > 0 ? Math.max(0, Math.min(1, remainingUSD / anchorUSD)) : 0;
    const remainingPct = Math.round(remainingFraction * 100);
    const tone = remainingUSD <= 0 ? 'danger' : (remainingUSD <= warnUSD ? 'warn' : 'normal');
    const absVal = Math.abs(remainingUSD);
    const formatted = absVal >= 1000 ? `$${absVal.toFixed(0)}` : `$${absVal.toFixed(2)}`;
    const signedText = remainingUSD < 0 ? `-${formatted}` : formatted;
    return {
      configured: true,
      hidden,
      anchorUSD,
      warnUSD,
      spentUSD: Number(spentUSD.toFixed(4)),
      remainingUSD: Number(remainingUSD.toFixed(4)),
      remainingFraction: Number(remainingFraction.toFixed(4)),
      remainingPct,
      tone,
      pillText: signedText,
      compactPillText: signedText,
      anchorDate: String(slotEntry?.anchorDate || ''),
      anchorAt: Number(slotEntry?.anchorAt) || 0
    };
  }

  function evaluateTeamQuotaPool(slotEntry, teamProfile = null, nowMs = Date.now()) {
    const hidden = Boolean(slotEntry?.hidden);
    const defaultCap = Math.max(1, Number(teamProfile?.defaultCapUSD) || 600);
    const capCleared = Boolean(slotEntry?.capCleared);
    const hasCustomCap = !capCleared && slotEntry?.weeklyCapUSD != null && slotEntry?.weeklyCapUSD !== '' && Number.isFinite(Number(slotEntry.weeklyCapUSD)) && Number(slotEntry.weeklyCapUSD) > 0;
    const capUSD = capCleared ? null : (hasCustomCap ? Number(slotEntry.weeklyCapUSD) : defaultCap);
    const warnPct = (slotEntry?.warnRemainingPct != null && Number.isFinite(Number(slotEntry.warnRemainingPct)))
      ? Math.max(0, Math.min(99, Math.round(Number(slotEntry.warnRemainingPct))))
      : 20;
    const carbonWeight = Number(slotEntry?.carbonWeight) === 3 ? 3 : 1;
    const totals = computeTeamSlotTotals(slotEntry);
    const rawSpentUSD = Number(totals.rawSpentUSD.toFixed(4));
    const weightedSpentUSD = Number(totals.weightedSpentUSD.toFixed(4));
    const carbonSpentUSD = Number(totals.carbonSpentUSD.toFixed(4));
    const neonSpentUSD = Number(totals.neonSpentUSD.toFixed(4));
    const otherSpentUSD = Number(totals.otherSpentUSD.toFixed(4));
    const lastExhaustion = normalizeExhaustionSnapshot(slotEntry?.lastExhaustion);

    const TEAM_CYCLE_MS = 7 * 86400 * 1000;
    const evalNowMs = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
    const rawAnchorAt = Number(slotEntry?.cycleResetAt || slotEntry?.slotCreatedAt || slotEntry?.lastSwitchCutoffAt) || 0;
    let cycleStartAt = rawAnchorAt;
    let nextResetAt = 0;
    let resetTimeIso = '';
    let resetTimeZh = '';
    let countdownCompact = '';
    let countdownSpaced = '';
    if (rawAnchorAt > 0) {
      const periods = evalNowMs > rawAnchorAt ? Math.floor((evalNowMs - rawAnchorAt) / TEAM_CYCLE_MS) : 0;
      cycleStartAt = rawAnchorAt + periods * TEAM_CYCLE_MS;
      nextResetAt = cycleStartAt + TEAM_CYCLE_MS;
      resetTimeIso = new Date(nextResetAt).toISOString();
      resetTimeZh = formatResetTimeZh(resetTimeIso);
      const cd = formatCountdownCompact(resetTimeIso, evalNowMs);
      countdownCompact = cd.compact;
      countdownSpaced = cd.spaced;
    }

    if (capCleared || capUSD == null) {
      const usedText = rawSpentUSD >= 100 ? `$${rawSpentUSD.toFixed(0)}` : `$${rawSpentUSD.toFixed(2)}`;
      const refFill = Math.max(0.04, Math.min(1, rawSpentUSD / defaultCap));
      return {
        configured: false,
        capCleared: true,
        isDefaultCap: false,
        hidden,
        capUSD: null,
        warnPct,
        carbonWeight,
        rawSpentUSD,
        weightedSpentUSD,
        carbonSpentUSD,
        neonSpentUSD,
        otherSpentUSD,
        billedTurnCount: totals.billedTurnCount,
        remainingUSD: null,
        remainingFraction: Number((rawSpentUSD > 0 ? refFill : 0).toFixed(4)),
        remainingPct: null,
        tone: 'normal',
        pillText: `7d ${usedText}`,
        compactPillText: usedText,
        cycleResetDate: String(slotEntry?.cycleResetDate || ''),
        cycleResetAt: cycleStartAt,
        nextResetAt,
        resetTimeIso,
        resetTimeZh,
        countdownCompact,
        countdownSpaced,
        lastExhaustion
      };
    }

    const remainingUSD = capUSD - weightedSpentUSD;
    const remainingFraction = Math.max(0, Math.min(1, remainingUSD / capUSD));
    const remainingPct = Math.round(remainingFraction * 100);
    const tone = (remainingUSD <= 0 || remainingPct <= 5)
      ? 'danger'
      : (remainingPct <= warnPct ? 'warn' : 'normal');
    const baseText = `7d ${remainingPct}%`;
    const showCountdownOnPill = remainingPct <= warnPct && Boolean(countdownCompact);
    const pillText = showCountdownOnPill ? `${baseText} · ${countdownCompact}` : baseText;
    return {
      configured: true,
      capCleared: false,
      isDefaultCap: !hasCustomCap,
      hidden,
      capUSD: Number(capUSD.toFixed(2)),
      warnPct,
      carbonWeight,
      rawSpentUSD,
      weightedSpentUSD,
      carbonSpentUSD,
      neonSpentUSD,
      otherSpentUSD,
      billedTurnCount: totals.billedTurnCount,
      remainingUSD: Number(remainingUSD.toFixed(4)),
      remainingFraction: Number(remainingFraction.toFixed(4)),
      remainingPct,
      tone,
      pillText,
      compactPillText: `${remainingPct}%`,
      cycleResetDate: String(slotEntry?.cycleResetDate || ''),
      cycleResetAt: cycleStartAt,
      nextResetAt,
      resetTimeIso,
      resetTimeZh,
      countdownCompact,
      countdownSpaced,
      lastExhaustion
    };
  }

  function normalizeAccountQuotaStore(rawObj) {
    const out = { version: 1, accounts: {} };
    if (!rawObj || typeof rawObj !== 'object') return out;
    const rawAccounts = (rawObj.accounts && typeof rawObj.accounts === 'object') ? rawObj.accounts : null;
    if (!rawAccounts) return out;

    const byEmail = new Map();
    for (const [k, rawRec] of Object.entries(rawAccounts)) {
      if (!rawRec || typeof rawRec !== 'object') continue;
      const email = sanitizeAccountEmail(rawRec.email || k);
      if (!email) continue;
      const kind = rawRec.kind === 'team' ? 'team' : (rawRec.kind === 'personal' ? 'personal' : '');
      if (!kind) continue;
      const domain = sanitizeAccountDomain(rawRec.domain || email);
      const tierId = typeof rawRec.tierId === 'string' ? rawRec.tierId.trim().slice(0, 80) : '';
      const tierName = typeof rawRec.tierName === 'string' ? rawRec.tierName.trim().slice(0, 80) : '';
      const teamSlotId = kind === 'team'
        ? (isTeamSlotId(rawRec.teamSlotId) ? String(rawRec.teamSlotId).slice(0, 48) : buildTeamSlotId(email || domain))
        : '';
      const observedAt = Number.isFinite(Number(rawRec.observedAt)) && Number(rawRec.observedAt) > 0
        ? Math.round(Number(rawRec.observedAt))
        : 0;

      const groups = [];
      if (kind === 'personal' && Array.isArray(rawRec.groups)) {
        for (let gi = 0; gi < rawRec.groups.length && groups.length < 6; gi++) {
          const rg = rawRec.groups[gi];
          if (!rg || typeof rg !== 'object' || !Array.isArray(rg.buckets)) continue;
          const buckets = [];
          for (let bi = 0; bi < rg.buckets.length && buckets.length < 12; bi++) {
            const rb = rg.buckets[bi];
            if (!rb || typeof rb !== 'object') continue;
            const frac = extractBucketRemainingFraction(rb);
            if (frac === null) continue;
            const win = normalizeQuotaWindowKind(
              rb.windowCode || rb.shortLabel || rb.window || '',
              rb.displayName || rb.fullLabel || ''
            );
            const windowCode = (typeof rb.windowCode === 'string' && rb.windowCode.trim())
              ? rb.windowCode.trim().slice(0, 16)
              : win.code;
            const shortLabel = (typeof rb.shortLabel === 'string' && rb.shortLabel.trim())
              ? rb.shortLabel.trim().slice(0, 16)
              : win.shortLabel;
            const fullLabel = (typeof rb.fullLabel === 'string' && rb.fullLabel.trim())
              ? rb.fullLabel.trim().slice(0, 48)
              : win.fullLabel;
            const sortOrder = Number.isFinite(Number(rb.sortOrder)) ? Number(rb.sortOrder) : win.sortOrder;
            const resetTimeIso = parseProtoTimestampIso(rb.resetTimeIso || rb.resetTime || '');
            buckets.push({
              bucketId: String(rb.bucketId || `${gi}-${bi}`).slice(0, 80),
              displayName: String(rb.displayName || fullLabel || '').trim().slice(0, 80),
              windowCode,
              shortLabel,
              fullLabel,
              sortOrder,
              remainingFraction: Number(frac.toFixed(6)),
              resetTimeIso
            });
          }
          if (buckets.length === 0) continue;
          const displayName = String(rg.displayName || buckets[0]?.displayName || `模型池 ${gi + 1}`).trim().slice(0, 80);
          const poolKey = (typeof rg.poolKey === 'string' && rg.poolKey.trim())
            ? rg.poolKey.trim().slice(0, 64)
            : getModelPoolKey(displayName);
          groups.push({ displayName, poolKey, buckets });
        }
      }

      const normRec = {
        email,
        domain,
        kind,
        tierId,
        tierName,
        teamSlotId,
        observedAt,
        groups
      };
      const prev = byEmail.get(email);
      if (!prev || normRec.observedAt >= prev.observedAt) {
        byEmail.set(email, normRec);
      }
    }

    const sorted = Array.from(byEmail.values())
      .sort((a, b) => b.observedAt - a.observedAt)
      .slice(0, 24);
    for (const rec of sorted) {
      out.accounts[rec.email] = rec;
    }
    return out;
  }

  function upsertAccountQuotaSnapshot(rawStore, options = {}) {
    const store = normalizeAccountQuotaStore(rawStore);
    if (options.stale === true || options.apiKeyStatus?.active || options.apiKeyStatus?.statusUnknown) {
      return { store, mutated: false };
    }
    const email = sanitizeAccountEmail(options.accountEmail || '');
    if (!email) {
      return { store, mutated: false };
    }
    const nowMs = Number.isFinite(Number(options.nowMs)) && Number(options.nowMs) > 0
      ? Math.round(Number(options.nowMs))
      : Date.now();
    const normQuota = normalizeQuotaSummary(options.quotaSummary, {
      cascadeModelConfigs: options.cascadeModelConfigs,
      nowMs
    });

    let nextRecord = null;
    if (normQuota.hasQuota) {
      const domain = sanitizeAccountDomain(email || options.accountDomain || '');
      const tierId = String(options.userTier?.id || '').trim().slice(0, 80);
      const tierName = String(options.userTier?.name || '').trim().slice(0, 80);
      const groups = normQuota.groups.slice(0, 6).map(g => ({
        displayName: String(g.displayName || '').trim().slice(0, 80),
        poolKey: String(g.poolKey || '').trim().slice(0, 64),
        buckets: (g.buckets || []).slice(0, 12).map(b => ({
          bucketId: String(b.bucketId || '').slice(0, 80),
          displayName: String(b.displayName || '').trim().slice(0, 80),
          windowCode: String(b.windowCode || '').slice(0, 16),
          shortLabel: String(b.shortLabel || '').slice(0, 16),
          fullLabel: String(b.fullLabel || '').slice(0, 48),
          sortOrder: Number.isFinite(Number(b.sortOrder)) ? Number(b.sortOrder) : 3,
          remainingFraction: Number(Math.max(0, Math.min(1, Number(b.remainingFraction) || 0)).toFixed(6)),
          resetTimeIso: String(b.resetTimeIso || '')
        }))
      }));
      nextRecord = {
        email,
        domain,
        kind: 'personal',
        tierId,
        tierName,
        teamSlotId: '',
        observedAt: nowMs,
        groups
      };
    } else {
      const tp = options.teamProfile || resolveManagedTeamProfile({
        apiKeyStatus: { active: false },
        quotaSummary: options.quotaSummary,
        userTier: options.userTier,
        accountEmail: email,
        accountDomain: options.accountDomain,
        cascadeModelConfigs: options.cascadeModelConfigs,
        nowMs
      });
      if (!tp || !tp.active) {
        return { store, mutated: false };
      }
      const domain = sanitizeAccountDomain(email || tp.domain || options.accountDomain || '');
      const tierId = String(tp.tierId || options.userTier?.id || '').trim().slice(0, 80);
      const tierName = String(tp.tierName || options.userTier?.name || '').trim().slice(0, 80);
      const teamSlotId = isTeamSlotId(tp.slotId) ? String(tp.slotId).slice(0, 48) : buildTeamSlotId(email);
      nextRecord = {
        email,
        domain,
        kind: 'team',
        tierId,
        tierName,
        teamSlotId,
        observedAt: nowMs,
        groups: []
      };
    }

    const prev = store.accounts[email];
    const unchanged = Boolean(prev && JSON.stringify(prev) === JSON.stringify(nextRecord));
    if (unchanged) {
      return { store, mutated: false };
    }
    store.accounts[email] = nextRecord;
    const finalStore = Object.keys(store.accounts).length > 24 ? normalizeAccountQuotaStore(store) : store;
    return { store: finalStore, mutated: true };
  }

  function removeAccountQuotaEntry(rawStore, email) {
    const store = normalizeAccountQuotaStore(rawStore);
    const clean = sanitizeAccountEmail(email || '');
    if (!clean || !Object.prototype.hasOwnProperty.call(store.accounts, clean)) {
      return { store, mutated: false, removedRecord: null };
    }
    const removedRecord = store.accounts[clean];
    delete store.accounts[clean];
    return { store, mutated: true, removedRecord };
  }

  function evaluateStoredAccountQuota(record, options = {}) {
    const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
    if (!record || typeof record !== 'object') {
      return {
        kind: 'unknown',
        hasQuota: false,
        tone: 'normal',
        remainingPct: null,
        remainingFraction: null,
        groups: [],
        activeGroup: null,
        bottleneck: null,
        summaryText: '',
        detailText: ''
      };
    }

    if (record.kind === 'team') {
      const slots = (options.ledgerStore && typeof options.ledgerStore === 'object' && options.ledgerStore.slots && typeof options.ledgerStore.slots === 'object')
        ? options.ledgerStore.slots
        : null;
      const cleanEmail = sanitizeAccountEmail(record.email || '');
      const cleanDomain = sanitizeAccountDomain(record.domain || cleanEmail || '');
      const emailSlotId = cleanEmail ? buildTeamSlotId(cleanEmail) : '';
      const domainSlotId = cleanDomain ? buildTeamSlotId(cleanDomain) : '';
      const teamSlotId = isTeamSlotId(record.teamSlotId) ? String(record.teamSlotId).slice(0, 48) : (emailSlotId || domainSlotId);
      const slotEntry = slots
        ? (slots[teamSlotId] || (emailSlotId ? slots[emailSlotId] : null) || (domainSlotId ? slots[domainSlotId] : null) || null)
        : null;

      const evalTeam = evaluateTeamQuotaPool(slotEntry, {
        active: true,
        slotId: teamSlotId,
        domain: cleanDomain || record.domain || '',
        tierName: record.tierName || '',
        defaultCapUSD: 600
      }, nowMs);

      let summaryText = '';
      let detailText = '';
      if (evalTeam.configured && evalTeam.capUSD != null) {
        const remAbs = Math.abs(evalTeam.remainingUSD);
        const remFmt = remAbs >= 100 ? remAbs.toFixed(0) : remAbs.toFixed(2);
        const remStr = (evalTeam.remainingUSD < 0 ? '-$' : '$') + remFmt;
        summaryText = `7d ${evalTeam.remainingPct}% · 剩 ${remStr}${evalTeam.countdownCompact ? ` · ${evalTeam.countdownCompact}` : ''}`;
        detailText = `周基准池 $${evalTeam.capUSD.toFixed(0)}${evalTeam.countdownSpaced ? ` · ${evalTeam.countdownSpaced} 后重置` : ''}${evalTeam.resetTimeZh ? ` (${evalTeam.resetTimeZh})` : ''}`;
      } else {
        summaryText = `7d 已用 $${evalTeam.rawSpentUSD.toFixed(2)}${evalTeam.countdownCompact ? ` · ${evalTeam.countdownCompact}` : ''}`;
        detailText = `仅计已用${evalTeam.countdownSpaced ? ` · ${evalTeam.countdownSpaced} 后重置` : ''}`;
      }

      return {
        kind: 'team',
        hasQuota: true,
        tone: evalTeam.tone || 'normal',
        remainingPct: evalTeam.remainingPct,
        remainingFraction: evalTeam.remainingFraction,
        summaryText,
        detailText,
        teamEval: evalTeam
      };
    }

    if (record.kind === 'personal') {
      const rawGroups = Array.isArray(record.groups) ? record.groups : [];
      const groups = [];
      for (let gi = 0; gi < rawGroups.length; gi++) {
        const rg = rawGroups[gi];
        if (!rg || typeof rg !== 'object' || !Array.isArray(rg.buckets)) continue;
        const buckets = [];
        for (let bi = 0; bi < rg.buckets.length; bi++) {
          const b = rg.buckets[bi];
          if (!b || typeof b !== 'object') continue;
          const win = normalizeQuotaWindowKind(
            b.windowCode || b.shortLabel || b.window || '',
            b.displayName || b.fullLabel || ''
          );
          const windowCode = (typeof b.windowCode === 'string' && b.windowCode.trim()) ? b.windowCode.trim() : win.code;
          const shortLabel = (typeof b.shortLabel === 'string' && b.shortLabel.trim()) ? b.shortLabel.trim() : win.shortLabel;
          const fullLabel = (typeof b.fullLabel === 'string' && b.fullLabel.trim()) ? b.fullLabel.trim() : win.fullLabel;
          const sortOrder = Number.isFinite(Number(b.sortOrder)) ? Number(b.sortOrder) : win.sortOrder;

          const resetMs = b.resetTimeIso ? Date.parse(b.resetTimeIso) : NaN;
          if (Number.isFinite(resetMs) && nowMs >= resetMs) {
            buckets.push({
              bucketId: String(b.bucketId || `${gi}-${bi}`),
              displayName: String(b.displayName || fullLabel || ''),
              windowCode,
              shortLabel,
              fullLabel,
              sortOrder,
              remainingFraction: 1,
              remainingPct: 100,
              recovered: true,
              tone: 'normal',
              countdownCompact: '',
              countdownSpaced: '',
              resetTimeIso: '',
              resetTimeZh: ''
            });
          } else {
            const frac = Math.max(0, Math.min(1, Number(b.remainingFraction) || 0));
            const pct = Math.round(frac * 100);
            const tone = (pct <= 5 || frac === 0) ? 'danger' : (pct <= 20 ? 'warn' : 'normal');
            const cd = formatCountdownCompact(b.resetTimeIso, nowMs);
            const resetTimeZh = cd.resetAtIso ? formatResetTimeZh(cd.resetAtIso) : '';
            buckets.push({
              bucketId: String(b.bucketId || `${gi}-${bi}`),
              displayName: String(b.displayName || fullLabel || ''),
              windowCode,
              shortLabel,
              fullLabel,
              sortOrder,
              remainingFraction: frac,
              remainingPct: pct,
              recovered: false,
              tone,
              countdownCompact: cd.compact,
              countdownSpaced: cd.spaced,
              resetTimeIso: cd.resetAtIso,
              resetTimeZh
            });
          }
        }
        if (buckets.length === 0) continue;
        buckets.sort((a, b) => a.sortOrder - b.sortOrder || a.remainingFraction - b.remainingFraction);
        let bottleneck = buckets[0];
        for (const b of buckets) {
          if (
            b.remainingFraction < bottleneck.remainingFraction - 1e-6 ||
            (Math.abs(b.remainingFraction - bottleneck.remainingFraction) <= 1e-6 && b.sortOrder < bottleneck.sortOrder)
          ) {
            bottleneck = b;
          }
        }
        const displayName = String(rg.displayName || buckets[0]?.displayName || `模型池 ${gi + 1}`).trim();
        const poolKey = (typeof rg.poolKey === 'string' && rg.poolKey.trim()) ? rg.poolKey.trim() : getModelPoolKey(displayName);
        groups.push({ displayName, poolKey, buckets, bottleneck });
      }

      const activeGroup = groups.find(g =>
        (/\bgemini\b/i.test(g.displayName) && !/\b(?:claude|gpt)\b/i.test(g.displayName)) ||
        String(g.poolKey || '').startsWith('gemini-')
      ) || groups.slice().sort((a, b) => a.bottleneck.remainingFraction - b.bottleneck.remainingFraction)[0] || null;

      const b5h = activeGroup?.buckets.find(b => b.windowCode === '5h') || null;
      const b7d = activeGroup?.buckets.find(b => b.windowCode === '7d') || null;
      const bottleneck = activeGroup?.bottleneck || null;

      const fmtBucket = (b, fallbackLbl) => {
        const lbl = fallbackLbl || b.shortLabel || b.windowCode || b.displayName || '配额';
        if (b.recovered) return `${lbl} 100% (已回满)`;
        if (b.remainingPct < 100 && b.countdownCompact) return `${lbl} ${b.remainingPct}% (${b.countdownCompact})`;
        if (b.countdownCompact && b.remainingPct <= 20) return `${lbl} ${b.remainingPct}% (${b.countdownCompact})`;
        return `${lbl} ${b.remainingPct}%`;
      };

      const summaryParts = [
        b5h ? fmtBucket(b5h, '5h') : '',
        b7d ? fmtBucket(b7d, '7d') : ''
      ].filter(Boolean);
      const summaryText = summaryParts.length > 0
        ? summaryParts.join(' · ')
        : (bottleneck ? fmtBucket(bottleneck, bottleneck.shortLabel || bottleneck.windowCode || '') : '');

      const detailParts = [];
      if (activeGroup && Array.isArray(activeGroup.buckets)) {
        for (const b of activeGroup.buckets) {
          const lbl = b.shortLabel || b.windowCode || b.fullLabel || b.displayName || '配额';
          if (b.recovered) {
            detailParts.push(`${lbl} 已过重置点自动回满`);
          } else if (b.resetTimeZh) {
            detailParts.push(`${lbl} ${b.resetTimeZh} 重置`);
          }
        }
      }
      const detailText = detailParts.join(' · ');

      return {
        kind: 'personal',
        hasQuota: groups.length > 0,
        tone: bottleneck?.tone || 'normal',
        remainingPct: bottleneck?.remainingPct ?? 100,
        remainingFraction: bottleneck?.remainingFraction ?? 1,
        groups,
        activeGroup,
        bottleneck,
        summaryText,
        detailText
      };
    }

    return {
      kind: 'unknown',
      hasQuota: false,
      tone: 'normal',
      remainingPct: null,
      remainingFraction: null,
      groups: [],
      activeGroup: null,
      bottleneck: null,
      summaryText: '',
      detailText: ''
    };
  }

  function classifyRequestError(input, options = {}) {
    const error = typeof input === 'string' ? input : String(input?.error || input?.message || '');
    const currentModel = options.currentModel || '';
    const cascadeConfigs = options.cascadeModelConfigs || [];
    const modelQuota = resolveModelQuota(currentModel, cascadeConfigs);

    if (!error) {
      return {
        kind: 'none',
        title: '正常',
        badgeText: '正常',
        detail: '',
        serviceLimit: null,
        retryAfterSec: null,
        resetTime: null,
        modelOrPool: modelQuota?.poolName || currentModel || null,
        diagnostic: ''
      };
    }

    let diagnostic = error.replace(/https?:\/\/[^\s"']+/g, '<API>').trim();
    if (diagnostic.length > 120) diagnostic = diagnostic.slice(0, 117) + '...';

    // 1. 上下文容量超限 (Context Overflow) — 明确排除 Go context.DeadlineExceeded 网络超时
    const isDeadlineTimeout = /context deadline exceeded|deadline exceeded|stream idle timeout/i.test(error);
    const overflowMatch = !isDeadlineTimeout && error.match(/input token count exceeds|context\s*(?:window|length|tokens?|limit|size|capacity)?.{0,35}(?:exceed|too long)|maximum context length|prompt exceeds maximum context length|max_tokens exceeded/i);
    if (overflowMatch) {
      const serviceLimit = number(error.match(/(?:allowed|limit(?:\s+of)?|length(?:\s+is|\s+of)?)\s*[:=]?\s*([\d,]+)/i)?.[1]?.replaceAll(',', ''));
      return {
        kind: 'context_overflow',
        title: '超限告警',
        headline: '超限告警',
        badgeText: '超限',
        shortBadge: '超限',
        detail: `输入超出模型容量上限${serviceLimit ? `（${serviceLimit} tokens）` : ''}，请精简上下文或新建会话`,
        serviceLimit,
        retryAfterSec: null,
        resetTime: null,
        modelOrPool: currentModel || null,
        diagnostic
      };
    }

    // 2. 模型或额度池耗尽 (Quota Exhausted)
    const explicitQuotaMatch = /(?:quota\s*(?:exceeded|reached|limit|exhausted|reset)|out\s+of\s+quota|exhausted.*(?:capacity|quota)|MODEL_CAPACITY_EXHAUSTED|resource_exhausted.*(?:quota|capacity|billing)|free\s+tier\s+quota|daily\s+quota|weekly\s+quota)/i.test(error);
    const quotaZeroEvidence = Boolean(modelQuota && typeof modelQuota.remainingFraction === 'number' && modelQuota.remainingFraction <= 0.0001);

    if (explicitQuotaMatch || quotaZeroEvidence) {
      let resetTimeZh = modelQuota?.resetTime ? formatResetTimeZh(modelQuota.resetTime) : null;
      if (!resetTimeZh) {
        const inlineReset = error.match(/reset\s+(?:after|in)\s+(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?/i);
        if (inlineReset && (inlineReset[1] || inlineReset[2] || inlineReset[3])) {
          const h = Number(inlineReset[1] || 0);
          const m = Number(inlineReset[2] || 0);
          const s = Math.round(Number(inlineReset[3] || 0));
          resetTimeZh = h > 0 ? `${h} 小时${m > 0 ? ` ${m} 分钟` : ''}` : (m > 0 ? `${m} 分钟` : `${s} 秒`);
        }
      }
      const poolName = modelQuota?.poolName || (currentModel ? `${currentModel} 专属配额` : '模型配额');
      return {
        kind: 'quota_exhausted',
        title: '额度耗尽',
        headline: '额度耗尽',
        badgeText: '额度耗尽',
        shortBadge: '额度耗尽',
        detail: `${poolName}额度已用尽${resetTimeZh ? `，预计 ${resetTimeZh} 重置` : ''}。可手动切换其他可用模型`,
        serviceLimit: null,
        retryAfterSec: null,
        resetTime: modelQuota?.resetTime || null,
        resetTimeZh,
        resetDurationZh: resetTimeZh,
        modelOrPool: poolName,
        diagnostic
      };
    }

    // 3. 请求频率限制 (Rate Limited)
    const rateLimitMatch = /(?:rate\s*limit|too\s*many\s*requests|\b429\b|RateLimitError|RESOURCE_EXHAUSTED.*rate)/i.test(error);
    if (rateLimitMatch) {
      const retryMatch = error.match(/(?:retry\s+in|retry-after|wait)\s*[:=]?\s*([\d.]+)\s*(?:s|sec|seconds)?/i);
      const retryAfterSec = retryMatch ? parseFloat(retryMatch[1]) : null;
      return {
        kind: 'rate_limited',
        title: '请求限流',
        headline: '请求限流',
        badgeText: '限流',
        shortBadge: '限流',
        detail: `请求过于频繁，触发服务端频率限制（429）${retryAfterSec ? `，建议等待 ${retryAfterSec} 秒后重试` : '，请稍候重试'}`,
        serviceLimit: null,
        retryAfterSec,
        resetTime: null,
        modelOrPool: currentModel || null,
        diagnostic
      };
    }

    // 4. 用户主动取消或请求中断 (Canceled)
    const canceledMatch = /(?:context canceled by user|user cancelled|request was aborted|AbortError)/i.test(error);
    if (canceledMatch) {
      return {
        kind: 'canceled',
        title: '已取消',
        headline: '已取消',
        badgeText: '已取消',
        shortBadge: '已取消',
        detail: '本次生成请求已由用户或系统主动取消',
        serviceLimit: null,
        retryAfterSec: null,
        resetTime: null,
        modelOrPool: currentModel || null,
        diagnostic
      };
    }

    // 5. 身份认证与权限错误 (Auth / Permission)
    const authMatch = /(?:UNAUTHENTICATED|PERMISSION_DENIED|\b401\b|\b403\b|invalid api key|credentials expired|permission denied)/i.test(error);
    if (authMatch) {
      return {
        kind: 'auth_error',
        title: '认证异常',
        headline: '认证异常',
        badgeText: '认证',
        shortBadge: '认证异常',
        detail: '身份认证失败或缺少访问权限，请检查账号登录状态或订阅权限',
        serviceLimit: null,
        retryAfterSec: null,
        resetTime: null,
        modelOrPool: currentModel || null,
        diagnostic
      };
    }

    // 6. 服务暂不可用 (Service Unavailable)
    const unavailMatch = /(?:UNAVAILABLE|\b503\b|\b502\b|\b504\b|server overloaded|high demand|Bad Gateway|Service Unavailable)/i.test(error);
    if (unavailMatch) {
      return {
        kind: 'service_unavailable',
        title: '服务受限',
        headline: '服务受限',
        badgeText: '服务异常',
        shortBadge: '服务异常',
        detail: '模型服务暂时过载或不可用，请稍后重试',
        serviceLimit: null,
        retryAfterSec: null,
        resetTime: null,
        modelOrPool: currentModel || null,
        diagnostic
      };
    }

    // 7. 网络连接失败或超时 (Network Error)
    const netMatch = /(?:\bEOF\b|idle timeout|deadline exceeded|ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|socket hang up|fetch failed|Failed to fetch|NetworkError)/i.test(error);
    if (netMatch) {
      let cleanNet = '连接失败或超时';
      if (/deadline exceeded|timeout/i.test(error)) cleanNet = '连接或读取超时';
      else if (/ECONNRESET|socket hang up/i.test(error)) cleanNet = '连接被对端重置';
      else if (/ECONNREFUSED/i.test(error)) cleanNet = '连接被拒绝';
      else if (/ENOTFOUND/i.test(error)) cleanNet = 'DNS 域名解析失败';
      else if (/\bEOF\b/i.test(error)) cleanNet = '服务端过早关闭连接 (EOF)';

      return {
        kind: 'network_error',
        title: '网络故障',
        headline: '网络故障',
        badgeText: '网络',
        shortBadge: '网络故障',
        detail: `网络连接异常（${cleanNet}），请检查网络代理及本地连接`,
        serviceLimit: null,
        retryAfterSec: null,
        resetTime: null,
        modelOrPool: currentModel || null,
        diagnostic
      };
    }

    // 8. 兜底：原因待确认 (Unknown)
    return {
      kind: 'unknown',
      title: '原因待确认',
      headline: '原因待确认',
      badgeText: '待确认',
      shortBadge: '待确认',
      detail: `请求失败，当前无法确认具体原因（${diagnostic}）`,
      serviceLimit: null,
      retryAfterSec: null,
      resetTime: null,
      modelOrPool: currentModel || null,
      diagnostic
    };
  }

  function parseNativeTokenBreakdown(rawTb) {
    if (!rawTb || typeof rawTb !== 'object' || !Array.isArray(rawTb.groups) || !rawTb.groups.length) {
      return null;
    }
    let system = 0, tools = 0, messages = 0;
    for (const g of rawTb.groups) {
      if (!g || typeof g !== 'object') continue;
      const n = Math.max(0, number(g.numTokens) || 0);
      if (n <= 0) continue;
      const t = String(g.type || g.name || '');
      if (t === 'TOKEN_TYPE_SYSTEM_PROMPT' || /system[_\s-]*prompt/i.test(t)) {
        system += n;
      } else if (t === 'TOKEN_TYPE_TOOLS' || /^tools$/i.test(t)) {
        tools += n;
      } else {
        messages += n;
      }
    }
    const sum = system + tools + messages;
    const total = Math.max(sum, number(rawTb.totalTokens) || 0);
    if (total <= 0) return null;
    return { system, tools, messages, total, source: 'native' };
  }

  function summarize(metadata, options = {}) {
    const m = metadata?.chatModel;
    if (!m) return null;
    const lastRetry = (m.retryInfos || []).at(-1);
    const error = String(lastRetry?.error || m.error || '');
    const prevContext = options.previousValidContext || null;
    const ownRawModelStr = String(m.modelDisplayName || m.responseModel || m.usage?.responseModel || m.usage?.model || m.model || options.currentModel || '');
    const rawModelStr = ownRawModelStr || String(prevContext?.rawModel || '');
    const model = resolveModelDisplayLabel(rawModelStr, options.cascadeModelConfigs);

    const classification = error ? classifyRequestError(error, {
      currentModel: model,
      cascadeModelConfigs: options.cascadeModelConfigs || [],
      userStatus: options.userStatus || null
    }) : { kind: 'none' };

    const exceeded = classification.kind === 'context_overflow';
    const network = classification.kind === 'network_error';
    const serviceLimit = classification.serviceLimit || null;

    const usage = lastRetry ? lastRetry.usage : m.usage;
    const input = number(usage?.inputTokens), cached = number(usage?.cacheReadTokens), output = number(usage?.outputTokens);
    const thinking = number(usage?.thinkingOutputTokens), responseTokens = number(usage?.responseOutputTokens);
    const hasInput = (input || 0) + (cached || 0) > 0;

    let actual = hasInput && !error ? (input || 0) + (cached || 0) + (output || 0) : null;
    if (actual === null && prevContext && prevContext.actual != null && !exceeded) {
      actual = prevContext.actual;
    }

    const context = m.chatStartMetadata?.contextWindowMetadata;
    const rawEstimate = number(context?.estimatedTokensUsed);
    const rawBudget = number(context?.maxContextTokens);
    const estimate = (rawEstimate > 0 ? rawEstimate : null) ?? prevContext?.estimate ?? null;
    const budget = (rawBudget > 0 ? rawBudget : null) ?? prevContext?.budget ?? null;
    const parsedTb = parseNativeTokenBreakdown(context?.tokenBreakdown);
    const tokenBreakdown = parsedTb || (!exceeded && prevContext?.tokenBreakdown ? prevContext.tokenBreakdown : null);

    // 计算生成耗时与输出速度 (Tokens Per Second)
    const ttft = parseDurationSec(m.timeToFirstToken);
    const streamingSec = parseDurationSec(m.streamingDuration);
    const duration = (ttft !== null && streamingSec !== null) ? (ttft + streamingSec) : (ttft ?? streamingSec ?? null);
    let tps = null;
    if (output && duration && duration > 0) {
      tps = Number((output / duration).toFixed(1));
    }
    let streamingTps = null;
    if (output && streamingSec && streamingSec > 0.05) {
      streamingTps = Number((output / streamingSec).toFixed(1));
    }
    const speed = (tps !== null || duration !== null || output !== null) ? {
      tps,
      streamingTps,
      duration: duration !== null ? Number(duration.toFixed(2)) : null,
      ttft: ttft !== null ? Number(ttft.toFixed(2)) : null,
      streamingSec: streamingSec !== null ? Number(streamingSec.toFixed(2)) : null,
      outputTokens: output ?? 0,
      thinkingTokens: thinking ?? 0,
      responseTokens: responseTokens ?? (output ?? 0)
    } : null;

    let status = 'pending';
    if (exceeded) status = 'exceeded';
    else if (network) status = 'network';
    else if (classification.kind === 'quota_exhausted') status = 'quota_exhausted';
    else if (classification.kind === 'rate_limited') status = 'rate_limited';
    else if (classification.kind === 'auth_error') status = 'auth_error';
    else if (classification.kind === 'service_unavailable') status = 'service_unavailable';
    else if (classification.kind === 'canceled') status = 'canceled';
    else if (error) status = 'failed';
    else if (actual !== null) status = 'reported';
    else if (estimate > 0) status = 'estimated';

    const stepIndices = Array.isArray(metadata?.stepIndices)
      ? metadata.stepIndices.map(Number).filter(Number.isFinite)
      : [];
    const lastStepIndex = stepIndices.length > 0
      ? Math.max(...stepIndices)
      : number(m.chatStartMetadata?.startStepIndex);

    const rawStepTs = lastRetry?.createdAt || m.createdAt || m.chatStartMetadata?.createdAt || metadata?.createdAt || metadata?.timestamp || null;
    const stepTsIso = parseProtoTimestampIso(rawStepTs);
    const stepTimestampMs = stepTsIso ? new Date(stepTsIso).getTime() : null;

    return {
      used: actual ?? (estimate > 0 ? estimate : null), actual, estimate: estimate > 0 ? estimate : null,
      budget: budget > 0 ? budget : null, serviceLimit, exceeded, network, error,
      errorClassification: classification,
      estimated: actual === null, input: hasInput ? (input || 0) + (cached || 0) : (prevContext?.input ?? null),
      cached: hasInput ? (cached || 0) : (prevContext?.cached ?? 0),
      output: output ?? null,
      percent: actual !== null && budget > 0 && !exceeded ? actual / budget * 100 : null,
      model,
      rawModel: rawModelStr,
      ownRawModel: ownRawModelStr,
      stepTimestampMs: Number.isFinite(stepTimestampMs) ? stepTimestampMs : null,
      tokenBreakdown,
      lastStepIndex,
      status,
      speed
    };
  }

  function getLvlForRange(tokens, rangeType = 'day', maxTokens = 0) {
    const t = Number(tokens) || 0;
    if (t <= 0) return 0;
    if (maxTokens > 0 && (rangeType === 'week' || rangeType === 'month' || rangeType === 'year')) {
      const r = t / maxTokens;
      if (r < 0.18) return 1;
      if (r < 0.42) return 2;
      if (r < 0.72) return 3;
      return 4;
    }
    if (rangeType === 'week') {
      if (t < 1e7) return 1;
      if (t < 5e7) return 2;
      if (t < 1.5e8) return 3;
      return 4;
    }
    if (rangeType === 'month') {
      if (t < 3e7) return 1;
      if (t < 1.5e8) return 2;
      if (t < 5e8) return 3;
      return 4;
    }
    if (t < 3e6) return 1;
    if (t < 15e6) return 2;
    if (t < 60e6) return 3;
    return 4;
  }

  function getLocalTodayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function getModelRates(modelOrKey, options = {}) {
    const pricingMode = options.pricingMode === 'standard' ? 'standard' : 'actual';
    const dateKey = (options.dateKey && /^\d{4}-\d{2}-\d{2}$/.test(String(options.dateKey)))
      ? String(options.dateKey)
      : getLocalTodayKey();
    const normKey = normalizeModelFamily(modelOrKey, options.cascadeModelConfigs) || 'unattributed';
    const spec = API_PRICING_CATALOG[normKey] || API_PRICING_CATALOG.unattributed;

    let tier = spec.standard;
    let isPromoActive = false;
    if (pricingMode === 'actual' && spec.promo && dateKey <= spec.promo.effectiveTo) {
      tier = spec.promo;
      isPromoActive = true;
    } else if (spec.longContext && Number(options.promptTokens) >= spec.longContext.minPromptTokens) {
      tier = spec.longContext;
    }

    return {
      modelKey: normKey,
      label: spec.label,
      shortLabel: spec.shortLabel,
      color: spec.color,
      input: tier.input,
      cacheRead: tier.cacheRead,
      output: tier.output,
      isPromoActive,
      pricingMode
    };
  }

  function computeBucketRawCost(inp, cac, out, tot, rates) {
    if (inp + cac + out > 0) {
      const inputCost = (inp / 1e6) * rates.input;
      const cacheCost = (cac / 1e6) * rates.cacheRead;
      const outputCost = (out / 1e6) * rates.output;
      const cacheSaved = Math.max(0, (cac / 1e6) * (rates.input - rates.cacheRead));
      return {
        costUSD: inputCost + cacheCost + outputCost,
        inputCostUSD: inputCost,
        cacheCostUSD: cacheCost,
        outputCostUSD: outputCost,
        cacheSavedUSD: cacheSaved
      };
    }
    if (tot > 0) {
      const blendedPerM = rates.input * 0.12 + rates.cacheRead * 0.85 + rates.output * 0.03;
      const fallbackCost = (tot / 1e6) * blendedPerM;
      return {
        costUSD: fallbackCost,
        inputCostUSD: fallbackCost * 0.4,
        cacheCostUSD: fallbackCost * 0.4,
        outputCostUSD: fallbackCost * 0.2,
        cacheSavedUSD: 0
      };
    }
    return { costUSD: 0, inputCostUSD: 0, cacheCostUSD: 0, outputCostUSD: 0, cacheSavedUSD: 0 };
  }

  function calculateTurnCost(turn, options = {}) {
    if (!turn || typeof turn !== 'object') {
      return {
        modelKey: 'unattributed', label: '参考基准', shortLabel: '参考基准', color: '#71717a',
        costUSD: 0, inputCostUSD: 0, cacheCostUSD: 0, outputCostUSD: 0, cacheSavedUSD: 0,
        input: 0, cache: 0, output: 0, total: 0
      };
    }
    const inp = Math.max(0, Number(turn.input ?? turn.inputTokens) || 0);
    const cac = Math.max(0, Number(turn.cache ?? turn.cacheReadTokens) || 0);
    const out = Math.max(0, Number(turn.output ?? turn.outputTokens) || 0);
    const tot = inp + cac + out;
    const rawModel = turn.rawModel || turn.model || turn.modelKey || '';
    const rates = getModelRates(rawModel, {
      pricingMode: options.pricingMode,
      dateKey: turn.dateKey || options.dateKey,
      promptTokens: inp + cac,
      cascadeModelConfigs: options.cascadeModelConfigs
    });
    const c = computeBucketRawCost(inp, cac, out, tot, rates);
    return {
      modelKey: rates.modelKey,
      label: rates.label,
      shortLabel: rates.shortLabel,
      color: rates.color,
      input: inp,
      cache: cac,
      output: out,
      total: tot,
      costUSD: Number(c.costUSD.toFixed(6)),
      inputCostUSD: Number(c.inputCostUSD.toFixed(6)),
      cacheCostUSD: Number(c.cacheCostUSD.toFixed(6)),
      outputCostUSD: Number(c.outputCostUSD.toFixed(6)),
      cacheSavedUSD: Number(c.cacheSavedUSD.toFixed(6))
    };
  }

  function calculateSessionCost(turns = [], options = {}) {
    if (!Array.isArray(turns) || !turns.length) {
      return {
        turnsCount: 0,
        totalTokens: 0,
        totalCostUSD: 0,
        lastTurnCostUSD: 0,
        lastTurnModelShort: '',
        inputCostUSD: 0,
        cacheCostUSD: 0,
        outputCostUSD: 0,
        cacheSavedUSD: 0,
        models: []
      };
    }
    let totalTokens = 0, totalCost = 0, inputCost = 0, cacheCost = 0, outputCost = 0, cacheSaved = 0;
    let lastTurnCost = 0, lastTurnModelShort = '';
    let maxIdx = -Infinity;
    const byModel = new Map();

    for (let i = 0; i < turns.length; i++) {
      const t = turns[i];
      const tc = calculateTurnCost(t, options);
      if (tc.total <= 0) continue;
      totalTokens += tc.total;
      totalCost += tc.costUSD;
      inputCost += tc.inputCostUSD;
      cacheCost += tc.cacheCostUSD;
      outputCost += tc.outputCostUSD;
      cacheSaved += tc.cacheSavedUSD;

      const ord = Number.isFinite(Number(t.absIdx)) ? Number(t.absIdx) : i;
      if (ord >= maxIdx) {
        maxIdx = ord;
        lastTurnCost = tc.costUSD;
        lastTurnModelShort = tc.shortLabel;
      }

      let bucket = byModel.get(tc.modelKey);
      if (!bucket) {
        bucket = {
          modelKey: tc.modelKey,
          label: tc.label,
          shortLabel: tc.shortLabel,
          color: tc.color,
          tokens: 0,
          turns: 0,
          costUSD: 0,
          cacheSavedUSD: 0
        };
        byModel.set(tc.modelKey, bucket);
      }
      bucket.tokens += tc.total;
      bucket.turns += 1;
      bucket.costUSD += tc.costUSD;
      bucket.cacheSavedUSD += tc.cacheSavedUSD;
    }

    const models = Array.from(byModel.values())
      .sort((a, b) => b.costUSD - a.costUSD || b.tokens - a.tokens)
      .map(m => ({
        ...m,
        costUSD: Number(m.costUSD.toFixed(4)),
        cacheSavedUSD: Number(m.cacheSavedUSD.toFixed(4)),
        sharePct: totalCost > 0 ? Math.round((m.costUSD / totalCost) * 100) : (totalTokens > 0 ? Math.round((m.tokens / totalTokens) * 100) : 0)
      }));

    return {
      turnsCount: turns.length,
      totalTokens,
      totalCostUSD: Number(totalCost.toFixed(4)),
      lastTurnCostUSD: Number(lastTurnCost.toFixed(6)),
      lastTurnModelShort,
      inputCostUSD: Number(inputCost.toFixed(4)),
      cacheCostUSD: Number(cacheCost.toFixed(4)),
      outputCostUSD: Number(outputCost.toFixed(4)),
      cacheSavedUSD: Number(cacheSaved.toFixed(4)),
      models
    };
  }

  // API 等值成本估算（优先使用 rec.models 真实按模型分项归因；未归因残差按参考基准折算）
  function getDailyReferenceCost(rec, options = {}) {
    if (!rec || typeof rec !== 'object') {
      return {
        costUSD: 0, inputCostUSD: 0, cacheCostUSD: 0, outputCostUSD: 0, cacheSavedUSD: 0,
        attributedTokens: 0, attributedRatio: 0, models: []
      };
    }
    const inp = Math.max(0, Number(rec.input) || 0);
    const cac = Math.max(0, Number(rec.cache) || 0);
    const out = Math.max(0, Number(rec.output) || 0);
    const tot = Math.max(0, Number(rec.total) || (inp + cac + out));
    if (tot <= 0) {
      return {
        costUSD: 0, inputCostUSD: 0, cacheCostUSD: 0, outputCostUSD: 0, cacheSavedUSD: 0,
        attributedTokens: 0, attributedRatio: 0, models: []
      };
    }

    const pricingMode = options.pricingMode === 'standard' ? 'standard' : 'actual';
    const dateKey = options.dateKey || rec.dateKey || '2026-11-11';
    const rawModels = (rec.models && typeof rec.models === 'object') ? rec.models : null;

    let costUSD = 0, inputCostUSD = 0, cacheCostUSD = 0, outputCostUSD = 0, cacheSavedUSD = 0;
    let attrInp = 0, attrCac = 0, attrOut = 0, attrTot = 0;
    const modelMap = new Map();

    const addModelEntry = (mKey, mInp, mCac, mOut, mTot) => {
      const rates = getModelRates(mKey, { pricingMode, dateKey, cascadeModelConfigs: options.cascadeModelConfigs });
      const c = computeBucketRawCost(mInp, mCac, mOut, mTot, rates);
      costUSD += c.costUSD;
      inputCostUSD += c.inputCostUSD;
      cacheCostUSD += c.cacheCostUSD;
      outputCostUSD += c.outputCostUSD;
      cacheSavedUSD += c.cacheSavedUSD;

      let prev = modelMap.get(rates.modelKey);
      if (!prev) {
        prev = {
          modelKey: rates.modelKey,
          label: rates.label,
          shortLabel: rates.shortLabel,
          color: rates.color,
          input: 0, cache: 0, output: 0, tokens: 0,
          costUSD: 0, inputCostUSD: 0, cacheCostUSD: 0, outputCostUSD: 0, cacheSavedUSD: 0
        };
        modelMap.set(rates.modelKey, prev);
      }
      prev.input += mInp;
      prev.cache += mCac;
      prev.output += mOut;
      prev.tokens += mTot;
      prev.costUSD += c.costUSD;
      prev.inputCostUSD += c.inputCostUSD;
      prev.cacheCostUSD += c.cacheCostUSD;
      prev.outputCostUSD += c.outputCostUSD;
      prev.cacheSavedUSD += c.cacheSavedUSD;
    };

    if (rawModels) {
      for (const [mKey, mRec] of Object.entries(rawModels)) {
        if (!mRec || typeof mRec !== 'object') continue;
        const mInp = Math.max(0, Number(mRec.input) || 0);
        const mCac = Math.max(0, Number(mRec.cache) || 0);
        const mOut = Math.max(0, Number(mRec.output) || 0);
        const mTot = Math.max(0, Number(mRec.total) || (mInp + mCac + mOut));
        if (mTot <= 0) continue;
        const norm = normalizeModelFamily(mKey, options.cascadeModelConfigs) || 'unattributed';
        if (norm !== 'unattributed') {
          attrInp += mInp;
          attrCac += mCac;
          attrOut += mOut;
          attrTot += mTot;
        }
        addModelEntry(norm, mInp, mCac, mOut, mTot);
      }
    }

    const usedInp = Array.from(modelMap.values()).reduce((s, x) => s + x.input, 0);
    const usedCac = Array.from(modelMap.values()).reduce((s, x) => s + x.cache, 0);
    const usedOut = Array.from(modelMap.values()).reduce((s, x) => s + x.output, 0);
    const usedTot = Array.from(modelMap.values()).reduce((s, x) => s + x.tokens, 0);

    if (tot > usedTot) {
      const remInp = Math.max(0, inp - usedInp);
      const remCac = Math.max(0, cac - usedCac);
      const remOut = Math.max(0, out - usedOut);
      const remTot = Math.max(tot - usedTot, remInp + remCac + remOut);
      addModelEntry('unattributed', remInp, remCac, remOut, remTot);
    }

    const models = Array.from(modelMap.values())
      .sort((a, b) => b.costUSD - a.costUSD || b.tokens - a.tokens)
      .map(m => ({
        ...m,
        costUSD: Number(m.costUSD.toFixed(4)),
        inputCostUSD: Number(m.inputCostUSD.toFixed(4)),
        cacheCostUSD: Number(m.cacheCostUSD.toFixed(4)),
        outputCostUSD: Number(m.outputCostUSD.toFixed(4)),
        cacheSavedUSD: Number(m.cacheSavedUSD.toFixed(4)),
        sharePct: costUSD > 0 ? Math.round((m.costUSD / costUSD) * 100) : (tot > 0 ? Math.round((m.tokens / tot) * 100) : 0),
        tokenSharePct: tot > 0 ? Math.round((m.tokens / tot) * 100) : 0
      }));

    return {
      costUSD: Number(costUSD.toFixed(4)),
      inputCostUSD: Number(inputCostUSD.toFixed(4)),
      cacheCostUSD: Number(cacheCostUSD.toFixed(4)),
      outputCostUSD: Number(outputCostUSD.toFixed(4)),
      cacheSavedUSD: Number(cacheSavedUSD.toFixed(4)),
      attributedTokens: Math.min(tot, attrTot),
      attributedRatio: tot > 0 ? Number(((Math.min(tot, attrTot) / tot) * 100).toFixed(1)) : 0,
      models,
      rawCostUSD: costUSD,
      rawInputCostUSD: inputCostUSD,
      rawCacheCostUSD: cacheCostUSD,
      rawOutputCostUSD: outputCostUSD,
      rawCacheSavedUSD: cacheSavedUSD
    };
  }

  function calculateIntervalCost(dailyMap, dateKeys = [], options = {}) {
    const map = (dailyMap && typeof dailyMap === 'object') ? dailyMap : {};
    const keys = Array.isArray(dateKeys) ? dateKeys : Object.keys(map);
    const todayStr = options.todayStr || '';
    const pricingMode = options.pricingMode === 'standard' ? 'standard' : 'actual';

    let totalTokens = 0;
    let inputTokens = 0;
    let cacheTokens = 0;
    let outputTokens = 0;
    let attributedTokens = 0;
    let totalCostUSD = 0;
    let inputCostUSD = 0;
    let cacheCostUSD = 0;
    let outputCostUSD = 0;
    let cacheSavedUSD = 0;
    let pastDays = 0;
    let activeDays = 0;
    const modelAgg = new Map();

    for (const key of keys) {
      if (todayStr && key > todayStr) continue;
      pastDays++;
      const rec = map[key];
      if (rec && rec.total > 0) {
        activeDays++;
        totalTokens += Number(rec.total) || 0;
        inputTokens += Number(rec.input) || 0;
        cacheTokens += Number(rec.cache) || 0;
        outputTokens += Number(rec.output) || 0;
        const c = getDailyReferenceCost(rec, {
          dateKey: key,
          pricingMode,
          cascadeModelConfigs: options.cascadeModelConfigs
        });
        totalCostUSD += c.rawCostUSD ?? c.costUSD;
        inputCostUSD += c.rawInputCostUSD ?? c.inputCostUSD;
        cacheCostUSD += c.rawCacheCostUSD ?? c.cacheCostUSD;
        outputCostUSD += c.rawOutputCostUSD ?? c.outputCostUSD;
        cacheSavedUSD += c.rawCacheSavedUSD ?? c.cacheSavedUSD;
        attributedTokens += c.attributedTokens || 0;

        for (const m of (c.models || [])) {
          let agg = modelAgg.get(m.modelKey);
          if (!agg) {
            agg = {
              modelKey: m.modelKey,
              label: m.label,
              shortLabel: m.shortLabel,
              color: m.color,
              tokens: 0,
              input: 0,
              cache: 0,
              output: 0,
              costUSD: 0,
              cacheSavedUSD: 0
            };
            modelAgg.set(m.modelKey, agg);
          }
          agg.tokens += m.tokens;
          agg.input += m.input;
          agg.cache += m.cache;
          agg.output += m.output;
          agg.costUSD += m.costUSD;
          agg.cacheSavedUSD += m.cacheSavedUSD;
        }
      }
    }

    const netTokens = inputTokens + outputTokens;
    const cacheRatio = totalTokens > 0 ? Number(((cacheTokens / totalTokens) * 100).toFixed(1)) : 0;
    const safePastDays = Math.max(1, pastDays);
    const dailyAverageUSD = Number((totalCostUSD / safePastDays).toFixed(4));
    const activeDailyAverageUSD = activeDays > 0 ? Number((totalCostUSD / activeDays).toFixed(4)) : 0;
    const activeDailyAverageTokens = activeDays > 0 ? Math.round(totalTokens / activeDays) : 0;

    const models = Array.from(modelAgg.values())
      .sort((a, b) => b.costUSD - a.costUSD || b.tokens - a.tokens)
      .map(m => ({
        ...m,
        costUSD: Number(m.costUSD.toFixed(4)),
        cacheSavedUSD: Number(m.cacheSavedUSD.toFixed(4)),
        sharePct: totalCostUSD > 0 ? Math.round((m.costUSD / totalCostUSD) * 100) : (totalTokens > 0 ? Math.round((m.tokens / totalTokens) * 100) : 0),
        tokenSharePct: totalTokens > 0 ? Math.round((m.tokens / totalTokens) * 100) : 0
      }));

    return {
      totalTokens,
      inputTokens,
      cacheTokens,
      outputTokens,
      netTokens,
      cacheRatio,
      attributedTokens,
      attributedRatio: totalTokens > 0 ? Number(((attributedTokens / totalTokens) * 100).toFixed(1)) : 0,
      totalCostUSD: Number(totalCostUSD.toFixed(4)),
      inputCostUSD: Number(inputCostUSD.toFixed(4)),
      cacheCostUSD: Number(cacheCostUSD.toFixed(4)),
      outputCostUSD: Number(outputCostUSD.toFixed(4)),
      cacheSavedUSD: Number(cacheSavedUSD.toFixed(4)),
      models,
      pricingMode,
      pastDays,
      activeDays,
      dailyAverageUSD,
      activeDailyAverageUSD,
      activeDailyAverageTokens
    };
  }

  function measure(text) {
    text = String(text || '');
    let chars = 0, bytes = 0, cjk = 0;
    for (const char of text) { const c = char.codePointAt(0); chars++; bytes += c <= 127 ? 1 : c <= 2047 ? 2 : c <= 65535 ? 3 : 4; if (c >= 0x2e80 && c <= 0x9fff || c >= 0xf900 && c <= 0xfaff) cjk++; }
    const middle = (chars - cjk) / 4 + cjk * 1.2;
    return { chars, bytes, low: Math.ceil(middle * .7), high: Math.ceil(Math.max(middle * 1.6, bytes / 2)) };
  }
  function add(a, b) { for (const k of ['chars', 'bytes', 'low', 'high']) a[k] += b[k] || 0; return a; }
  const empty = () => ({ chars: 0, bytes: 0, low: 0, high: 0 });
  function extractStepDateKey(input) {
    if (!input) return null;
    let raw = null;
    if (typeof input === 'string' || typeof input === 'number' || input instanceof Date) {
      raw = input;
    } else if (typeof input === 'object') {
      raw = input.metadata?.createdAt || input.metadata?.created_at ||
        input.createdAt || input.created_at || input.timestamp ||
        input.metadata?.completedAt || input.metadata?.startedAt ||
        input.chatModel?.chatStartMetadata?.createdAt || null;
    }
    if (!raw) return null;
    if (typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
    try {
      const d = raw instanceof Date ? raw : new Date(raw);
      if (Number.isNaN(d.getTime())) return null;
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    } catch {
      return null;
    }
  }

  function extractStepUsageObj(s) {
    if (!s || typeof s !== 'object') return null;
    const retries = s.metadata?.retryInfos || s.metadata?.chatModel?.retryInfos || s.chatModel?.retryInfos;
    if (Array.isArray(retries) && retries.length > 0 && retries[retries.length - 1]?.usage) {
      return retries[retries.length - 1].usage;
    }
    return s.metadata?.chatModel?.usage || s.chatModel?.usage ||
      s.metadata?.modelUsage || s.metadata?.tokenUsage || s.metadata?.token_usage ||
      s.modelUsage || s.tokenUsage || s.token_usage || s.usage || null;
  }

  function extractStepPromptTokens(s) {
    const u = extractStepUsageObj(s);
    if (!u || typeof u !== 'object') return 0;
    const inp = Math.max(0, number(u.inputTokens ?? u.input_tokens) || 0);
    const cac = Math.max(0, number(u.cacheReadTokens ?? u.cache_read_tokens) || 0);
    return inp + cac;
  }

  function midEstimateTokens(g) {
    if (!g || typeof g !== 'object') return 0;
    return Math.round(((Number(g.low) || 0) + (Number(g.high) || 0)) / 2);
  }

  function utf8ByteLength(str) {
    if (!str || typeof str !== 'string') return 0;
    if (typeof Buffer !== 'undefined' && typeof Buffer.byteLength === 'function') {
      return Buffer.byteLength(str, 'utf8');
    }
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(str).length;
    }
    return measure(str).bytes;
  }

  function isCheckpointStep(s) {
    if (!s || typeof s !== 'object') return false;
    return Boolean(s.checkpoint) || s.type === 'CHECKPOINT' || s.type === 'CORTEX_STEP_TYPE_CHECKPOINT';
  }

  function isCheckpointDone(s) {
    if (!isCheckpointStep(s)) return false;
    if (s.checkpoint && s.checkpoint.intentOnly === true) return false;
    const raw = s.status;
    if (raw === undefined || raw === null || raw === '') return true;
    const st = String(raw).trim().toUpperCase();
    return st === '3' || st === 'DONE' || st === 'CORTEX_STEP_STATUS_DONE';
  }

  function estimateCheckpointTokens(step) {
    if (!isCheckpointDone(step)) return 0;
    const cp = (step.checkpoint && typeof step.checkpoint === 'object') ? step.checkpoint : {};

    // 1) SummaryTokens（对齐官方 compaction.SummaryTokens -> RequestTokens）
    let summaryTokens = 0;
    const u = extractStepUsageObj(step);
    if (u && typeof u === 'object') {
      const respOut = number(u.responseOutputTokens ?? u.response_output_tokens);
      const out = number(u.outputTokens ?? u.output_tokens);
      const think = number(u.thinkingOutputTokens ?? u.thinking_output_tokens);
      if (respOut > 0) {
        summaryTokens = Math.round(respOut);
      } else if (out > 0 && think !== null && out >= think) {
        summaryTokens = Math.round(out - think);
      } else if (out > 0) {
        summaryTokens = Math.round(out);
      }
    }
    if (summaryTokens <= 0) {
      const sumBytes =
        utf8ByteLength(cp.userIntent) +
        utf8ByteLength(cp.sessionSummary) +
        utf8ByteLength(cp.codeChangeSummary);
      summaryTokens = Math.floor(sumBytes / 4);
    }

    // 2) CarriedTokens（对齐官方 compaction.CarriedTokens：结转用户请求、产物/子代理/运行任务快照及累积段）
    let carriedBytes = 0;
    const addText = v => {
      if (typeof v === 'string' && v) carriedBytes += utf8ByteLength(v);
    };
    const addRequestList = arr => {
      if (!Array.isArray(arr)) return;
      for (const item of arr) {
        if (typeof item === 'string') addText(item);
        else if (item && typeof item === 'object') {
          addText(item.text || item.request || item.content || item.userResponse || '');
        }
      }
    };
    if (Array.isArray(cp.capturedUserRequests) && cp.capturedUserRequests.length > 0) {
      addRequestList(cp.capturedUserRequests);
    } else if (Array.isArray(cp.userRequests) && cp.userRequests.length > 0) {
      addRequestList(cp.userRequests);
    }
    addRequestList(cp.capturedParentMessages);

    if (Array.isArray(cp.artifactSnapshots)) {
      for (const a of cp.artifactSnapshots) {
        if (!a || typeof a !== 'object') continue;
        addText(a.name);
        addText(a.path || a.uri);
        addText(a.summary || a.description);
      }
    }
    if (Array.isArray(cp.subagentSnapshots)) {
      for (const sa of cp.subagentSnapshots) {
        if (!sa || typeof sa !== 'object') continue;
        addText(sa.conversationId || sa.id);
        addText(sa.role || sa.typeName || sa.title);
        addText(sa.summary || sa.status);
        addText(sa.logAbsoluteUri || sa.logUri);
      }
    }
    if (Array.isArray(cp.runningTaskSnapshots)) {
      for (const rt of cp.runningTaskSnapshots) {
        if (!rt || typeof rt !== 'object') continue;
        addText(rt.id || rt.taskId);
        addText(rt.command || rt.title || rt.summary || rt.status);
      }
    }
    if (Array.isArray(cp.accumulatedSections)) {
      for (const sec of cp.accumulatedSections) {
        if (!sec || typeof sec !== 'object') continue;
        addText(sec.key);
        addText(sec.title);
        if (Array.isArray(sec.entries)) {
          for (const e of sec.entries) {
            if (typeof e === 'string') addText(e);
            else if (e && typeof e === 'object') {
              addText(e.content || e.text || e.summary || e.path || '');
            }
          }
        }
      }
    }

    return summaryTokens + Math.floor(carriedBytes / 4);
  }

  function applyPostCompactionContext(latest, session) {
    if (!latest || typeof latest !== 'object' || !session || typeof session !== 'object') return latest;
    if (latest.exceeded || latest.error) return latest;
    if (session.lastCheckpointDone === false) return latest;

    const cpStep = number(session.lastCheckpointStepIdx);
    const hasCp = session.lastCheckpointDone === true || (Number(session.compactionCount) > 0 && cpStep !== null);
    if (!hasCp) return latest;

    const genStep = number(latest.lastStepIndex);
    let compactedSinceLastCall = false;
    if (cpStep !== null && genStep !== null) {
      compactedSinceLastCall = cpStep > genStep;
    } else if (session.lastCheckpointDone === true && genStep === null && session.hasPostCheckpointPlannerTurn === false) {
      compactedSinceLastCall = true;
    }
    if (!compactedSinceLastCall) return latest;

    // 1) 系统指令与工具定义在压缩前后保持不变
    let sysTokens = 0;
    let toolDefTokens = 0;
    const tb = latest.tokenBreakdown;
    if (tb && typeof tb === 'object' && ((Number(tb.system) || 0) + (Number(tb.tools) || 0)) > 0) {
      sysTokens = Math.max(0, Math.round(Number(tb.system) || 0));
      toolDefTokens = Math.max(0, Math.round(Number(tb.tools) || 0));
    } else if (session.activeBreakdown && ((Number(session.activeBreakdown.systemTokens) || 0) + (Number(session.activeBreakdown.toolDefTokens) || 0)) > 0) {
      sysTokens = Math.max(0, Math.round(Number(session.activeBreakdown.systemTokens) || 0));
      toolDefTokens = Math.max(0, Math.round(Number(session.activeBreakdown.toolDefTokens) || 0));
    } else {
      sysTokens = midEstimateTokens(session.groups?.system);
      toolDefTokens = midEstimateTokens(session.groups?.definitions);
    }

    // 2) 压缩摘要 + 结转快照 + 压缩后新增活动消息
    let cpTokens = Math.max(0, Math.round(number(session.lastCheckpointTokens) || 0));
    if (cpTokens <= 0 && Array.isArray(session.turns) && cpStep !== null) {
      // 兼容免重启热重载（旧主进程未输出 lastCheckpointTokens 时从 turns 读取该 CHECKPOINT 步的产出）
      for (let i = session.turns.length - 1; i >= 0; i--) {
        const t = session.turns[i];
        if (t && number(t.stepIndex) === cpStep && (Number(t.output) || 0) > 0) {
          cpTokens = Math.round(Number(t.output));
          break;
        }
      }
    }
    if (cpTokens <= 0) {
      cpTokens = midEstimateTokens(session.groups?.summaries);
    }
    const postActive = Math.max(0, Math.round(number(session.postCheckpointActiveTokens) || 0));
    const convTokens = cpTokens + postActive;
    const postCompactUsed = sysTokens + toolDefTokens + convTokens;
    if (postCompactUsed <= 0) return latest;

    const preCompactionActual = number(latest.actual);
    const budget = number(latest.budget);
    const percent = budget > 0 ? (postCompactUsed / budget) * 100 : null;
    const compactionFreedTokens = preCompactionActual !== null && preCompactionActual > postCompactUsed
      ? preCompactionActual - postCompactUsed
      : 0;

    return {
      ...latest,
      used: postCompactUsed,
      actual: postCompactUsed,
      estimate: postCompactUsed,
      estimated: false,
      compactedSinceLastCall: true,
      preCompactionActual,
      compactionFreedTokens,
      percent,
      tokenBreakdown: {
        system: sysTokens,
        tools: toolDefTokens,
        messages: convTokens,
        total: postCompactUsed,
        source: 'compacted'
      },
      status: 'compacted'
    };
  }

  function analyzeSteps(steps = [], options = {}) {
    const list = Array.isArray(steps) ? steps : [];
    const groups = { user: empty(), assistant: empty(), thinking: empty(), tools: empty(), summaries: empty() };
    const activeGroups = { user: empty(), assistant: empty(), thinking: empty(), tools: empty() };
    const media = new Map();
    let userMessages = 0, assistantMessages = 0, latestStepError = null, lastUserAt = -1, lastAssistantAt = -1;
    const skip = new Set(['metadata', 'userConfig', 'lastUserConfig', 'userAgentSpec', 'activeUserState', 'thinkingSignature', 'thumbnail', 'inlineData', 'media', 'modelUsage', 'tokenUsage', 'mendelExperimentIds']);

    let compactionCount = 0;
    let lastCheckpointIdx = -1;
    let lastCheckpointStepIdx = -1;
    let lastCheckpointDone = false;
    let lastCheckpointTokens = 0;
    let preCheckpointMetadataIdx = -1;
    let cutStepIdx = -1;
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (!s || typeof s !== 'object') continue;
      const sIdx = number(s.metadata?.sourceTrajectoryStepInfo?.stepIndex ?? s.stepIndex ?? s.step_index) ?? i;
      const isCp = isCheckpointDone(s);
      if (isCp) {
        compactionCount++;
        lastCheckpointIdx = i;
        lastCheckpointDone = true;
        const incEnd = number(s.checkpoint?.includedStepIndexEnd);
        lastCheckpointStepIdx = incEnd !== null ? Math.max(sIdx, incEnd) : sIdx;
        cutStepIdx = Math.max(cutStepIdx, i, incEnd !== null ? incEnd : i);
      }
    }
    let hasPostCheckpointPlannerTurn = false;
    if (lastCheckpointIdx >= 0) {
      lastCheckpointTokens = estimateCheckpointTokens(list[lastCheckpointIdx]);
      for (let j = lastCheckpointIdx + 1; j < list.length; j++) {
        const s = list[j];
        if (!s || typeof s !== 'object' || isCheckpointStep(s)) continue;
        const sType = String(s.type || '');
        if (s.plannerResponse || sType === 'PLANNER_RESPONSE' || sType === 'CORTEX_STEP_TYPE_PLANNER_RESPONSE' || extractStepPromptTokens(s) > 0) {
          hasPostCheckpointPlannerTurn = true;
          break;
        }
      }
    }
    if (lastCheckpointIdx > 0) {
      for (let j = lastCheckpointIdx - 1; j >= 0; j--) {
        const mIdx = number(list[j]?.metadata?.sourceTrajectoryStepInfo?.metadataIndex);
        if (mIdx !== null) {
          preCheckpointMetadataIdx = mIdx;
          break;
        }
      }
    }

    let lastCompactionFreedTokens = 0;
    if (lastCheckpointIdx >= 0) {
      let beforePrompt = 0;
      for (let j = lastCheckpointIdx - 1; j >= 0; j--) {
        const pt = extractStepPromptTokens(list[j]);
        if (pt > 0) { beforePrompt = pt; break; }
      }
      if (beforePrompt <= 0) {
        beforePrompt = extractStepPromptTokens(list[lastCheckpointIdx]);
      }
      let afterPrompt = 0;
      for (let j = lastCheckpointIdx + 1; j < list.length; j++) {
        const pt = extractStepPromptTokens(list[j]);
        if (pt > 0) { afterPrompt = pt; break; }
      }
      if ((beforePrompt <= 0 || afterPrompt <= 0) && Array.isArray(options.generatorMetadata) && options.generatorMetadata.length > 0) {
        for (const gm of options.generatorMetadata) {
          const cm = gm?.chatModel;
          if (!cm) continue;
          const u = (Array.isArray(cm.retryInfos) && cm.retryInfos.length > 0 && cm.retryInfos[cm.retryInfos.length - 1]?.usage)
            ? cm.retryInfos[cm.retryInfos.length - 1].usage
            : cm.usage;
          const pt = (Math.max(0, number(u?.inputTokens) || 0)) + (Math.max(0, number(u?.cacheReadTokens) || 0));
          if (pt <= 0) continue;
          const indices = Array.isArray(gm.stepIndices) && gm.stepIndices.length > 0
            ? gm.stepIndices.map(Number).filter(Number.isFinite)
            : [];
          const refStep = indices.length > 0 ? Math.max(...indices) : number(cm.chatStartMetadata?.startStepIndex);
          if (refStep === null) continue;
          if (refStep <= lastCheckpointStepIdx) {
            beforePrompt = pt;
          } else if (afterPrompt <= 0 && refStep > lastCheckpointStepIdx) {
            afterPrompt = pt;
            break;
          }
        }
      }
      if (beforePrompt > 0 && afterPrompt > 0 && beforePrompt > afterPrompt) {
        lastCompactionFreedTokens = beforePrompt - afterPrompt;
      }
    }

    function content(value) {
      if (typeof value === 'string') return value;
      if (typeof value === 'number' || typeof value === 'boolean') return String(value);
      if (!value) return '';
      if (Array.isArray(value)) return value.map(content).join('\n');
      return Object.entries(value).filter(([key]) => !skip.has(key)).map(([key, v]) => `${key}: ${content(v)}`).join('\n');
    }
    function attachments(value, source, withinStep = new Set()) {
      if (!value || typeof value !== 'object') return;
      if (Array.isArray(value)) { for (const v of value) attachments(v, source, withinStep); return; }
      if (value.uri && (value.mimeType || value.inlineData !== undefined)) {
        const key = String(value.uri);
        if (!withinStep.has(key)) { withinStep.add(key); const prior = media.get(key); if (prior) prior.references++; else media.set(key, { uri: key, name: String(value.description || key.split(/[\\/]/).pop()), mime: String(value.mimeType || ''), references: 1, source }); }
      } else if (value.inlineData && !value.uri) {
        const key = `inline-${media.size}`;
        const rawData = typeof value.inlineData === 'string' ? value.inlineData : (value.inlineData.data || '');
        const mime = String(value.mimeType || value.inlineData.mimeType || '');
        if (!withinStep.has(key)) {
          withinStep.add(key);
          media.set(key, {
            uri: `inline:${key}`,
            inlineData: rawData,
            name: String(value.description || (mime.startsWith('image/') ? '内嵌图像' : '内嵌附件')),
            mime,
            references: 1,
            source
          });
        }
      }
      for (const [key, v] of Object.entries(value)) if (!skip.has(key) || key === 'media') attachments(v, source, withinStep);
    }

    const stepDates = [];
    const turns = [];
    const turnDateByKey = {};

    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (!s || typeof s !== 'object') continue;
      const inActiveWindow = i > cutStepIdx;
      const stepIdx = number(s.metadata?.sourceTrajectoryStepInfo?.stepIndex ?? s.stepIndex ?? s.step_index) ?? i;
      const metaIdx = number(s.metadata?.sourceTrajectoryStepInfo?.metadataIndex);
      const dateKey = extractStepDateKey(s);
      if (dateKey) {
        stepDates.push({ stepIndex: stepIdx, metadataIndex: metaIdx, dateKey });
        turnDateByKey[`step:${stepIdx}`] = dateKey;
        if (metaIdx !== null) turnDateByKey[`meta:${metaIdx}`] = dateKey;
      }

      const uObj = extractStepUsageObj(s);
      if (uObj || s.plannerResponse) {
        const inp = Math.max(0, number(uObj?.inputTokens ?? uObj?.input_tokens) || 0);
        const cac = Math.max(0, number(uObj?.cacheReadTokens ?? uObj?.cache_read_tokens) || 0);
        const out = Math.max(0, number(uObj?.outputTokens ?? uObj?.output_tokens) || 0);
        const responseId = String(uObj?.responseId || '');
        const messageId = String(uObj?.messageId || '');
        const rawModel = String(s.metadata?.generatorModel || uObj?.responseModel || uObj?.model || '');
        if (dateKey) {
          if (responseId) turnDateByKey[responseId] = dateKey;
          if (messageId) turnDateByKey[messageId] = dateKey;
        }
        turns.push({
          stepIndex: stepIdx,
          metadataIndex: metaIdx,
          responseId,
          messageId,
          rawModel,
          input: inp,
          cache: cac,
          output: out,
          dateKey: dateKey || null
        });
      }

      const isCp = Boolean(s.checkpoint) || s.type === 'CHECKPOINT' || s.type === 'CORTEX_STEP_TYPE_CHECKPOINT';
      if (s.userInput) {
        userMessages++; lastUserAt = i;
        const u = s.userInput;
        const m = measure(u.userResponse || (u.items || []).map(item => item.text || '').join('\n'));
        add(groups.user, m);
        if (inActiveWindow) add(activeGroups.user, m);
        // Canonical media and item inline previews represent the same upload.
        attachments(u.media?.length ? u.media : u.items, 'user');
      } else if (s.plannerResponse) {
        assistantMessages++; lastAssistantAt = i;
        const mResp = measure(s.plannerResponse.modifiedResponse || s.plannerResponse.response || '');
        const mThink = measure(s.plannerResponse.thinking || '');
        add(groups.assistant, mResp);
        add(groups.thinking, mThink);
        if (inActiveWindow) {
          add(activeGroups.assistant, mResp);
          add(activeGroups.thinking, mThink);
        }
        attachments(s.plannerResponse, 'assistant');
      } else if (s.errorMessage) {
        const e = s.errorMessage.error || {};
        latestStepError = { index: i, text: e.modelErrorMessage || e.shortError || e.fullError || '', id: e.errorId || '' };
      } else if (isCp) {
        add(groups.summaries, measure(s.checkpoint?.sessionSummary || ''));
      } else {
        const payload = Object.fromEntries(Object.entries(s).filter(([k]) => !['type', 'status', 'metadata', 'error'].includes(k)));
        const mTool = measure(content(payload));
        add(groups.tools, mTool);
        if (inActiveWindow) add(activeGroups.tools, mTool);
        attachments(payload, 'assistant');
      }
    }
    const total = Object.values(groups).reduce(add, empty());
    const currentError = latestStepError && latestStepError.index > Math.max(lastUserAt, lastAssistantAt) ? latestStepError : null;
    const activeBreakdown = {
      systemTokens: Math.max(0, number(options.systemTokens) || 0),
      toolDefTokens: Math.max(0, number(options.toolDefTokens) || 0),
      userTokens: midEstimateTokens(activeGroups.user),
      assistantTokens: midEstimateTokens(activeGroups.assistant),
      toolResultTokens: midEstimateTokens(activeGroups.tools),
      thinkingTokens: midEstimateTokens(activeGroups.thinking)
    };
    const postCheckpointActiveTokens = lastCheckpointIdx >= 0
      ? (activeBreakdown.userTokens + activeBreakdown.assistantTokens + activeBreakdown.toolResultTokens + activeBreakdown.thinkingTokens)
      : 0;
    return {
      groups,
      total,
      media: [...media.values()],
      steps: list.length,
      userMessages,
      assistantMessages,
      currentError,
      compactionCount,
      lastCompactionFreedTokens,
      lastCheckpointStepIdx,
      lastCheckpointDone,
      lastCheckpointTokens,
      postCheckpointActiveTokens,
      hasPostCheckpointPlannerTurn,
      preCheckpointMetadataIdx,
      activeBreakdown,
      turns,
      stepDates,
      turnDateByKey
    };
  }
  const api = {
    API_PRICING_CATALOG,
    PLACEHOLDER_MODEL_MAP,
    normalizeModelFamily,
    resolveModelDisplayLabel,
    getModelRates,
    calculateTurnCost,
    calculateSessionCost,
    summarize,
    classifyRequestError,
    resolveModelQuota,
    formatResetTimeZh,
    parseProtoTimestampIso,
    formatCountdownCompact,
    normalizeQuotaWindowKind,
    normalizeQuotaSummary,
    resolveApiKeySlotId,
    isExternalProviderModel,
    isGeminiApiKeyModel,
    classifyGeminiPoolBucket,
    sanitizeAccountDomain,
    sanitizeAccountEmail,
    buildTeamSlotId,
    isTeamSlotId,
    resolveManagedTeamProfile,
    LEDGER_SCHEMA_VERSION,
    shiftLocalYmd,
    computeTeamSlotTotals,
    normalizeApiKeyLedgerStore,
    anchorApiKeyLedgerSlot,
    configureTeamLedgerSlot,
    migrateLegacyTeamDomainSlot,
    recordTeamExhaustionInStore,
    reconcileApiKeyLedgerStore,
    computeGeminiActualCostSinceDate,
    computeStandardCostSinceDate,
    evaluateApiKeyBalance,
    evaluateTeamQuotaPool,
    normalizeAccountQuotaStore,
    upsertAccountQuotaSnapshot,
    removeAccountQuotaEntry,
    evaluateStoredAccountQuota,
    getLvlForRange,
    getDailyReferenceCost,
    calculateIntervalCost,
    measure,
    add,
    empty,
    analyzeSteps,
    estimateCheckpointTokens,
    applyPostCompactionContext,
    extractStepDateKey,
    parseDurationSec
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.__AGContextMeterCore = api;
})(globalThis);
