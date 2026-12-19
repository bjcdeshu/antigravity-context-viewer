'use strict';
const fs = require('fs');
const path = require('path');

let ipcMain = null;
let app = null;
let electronSession = null;
let electronWebContents = null;
try {
  ({
    ipcMain,
    app,
    session: electronSession,
    webContents: electronWebContents
  } = require('electron'));
} catch {}

const {
  collectJsonAsync,
  collectTokenHistoryJsonAsync,
  collectQuotaStatusJsonAsync,
  setGeminiApiKeyAsync,
  extractGeminiTurnsFromLiveRows,
  pollGeneratorMetadataJsonAsync
} = require('./meter-collector');
const meterCore = require('./meter-core');
const {
  resolveApiKeySlotId,
  buildTeamSlotId,
  isTeamSlotId,
  resolveManagedTeamProfile,
  normalizeApiKeyLedgerStore,
  anchorApiKeyLedgerSlot,
  configureTeamLedgerSlot,
  recordTeamExhaustionInStore,
  reconcileApiKeyLedgerStore,
  sanitizeAccountEmail,
  migrateLegacyTeamDomainSlot,
  normalizeAccountQuotaStore,
  upsertAccountQuotaSnapshot,
  removeAccountQuotaEntry
} = meterCore;
const {
  createApiKeyVault,
  resolveUniqueMatchedVaultItem
} = require('./apikey-vault');
const {
  isRemoteWebContents,
  isHostAuxOrRemoteWindow,
  resolveOwningWindowForWebContents,
  getCachedHostModule
} = require('./host-adapter');
const { resolveLsAuth, getActiveLsOrigin } = require('./auth-provider');

let activeStateDir = null;
let activeRuntimeRoot = __dirname;
let onHealthyCallback = null;
let preloadMode = 'none';
let lastAuthSource = 'none';

function getEffectiveStateDir() {
  if (activeStateDir) return activeStateDir;
  if (process.env.AG_METER_STATE_DIR) return process.env.AG_METER_STATE_DIR;
  const os = require('os');
  if (process.platform === 'win32') {
    return path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'AntigravityContextMeter');
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'AntigravityContextMeter');
  }
  return path.join(process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state'), 'AntigravityContextMeter');
}

let cachedProxyConfig = undefined;
function ensureProxyEnvironment(targetEnv = process.env) {
  try {
    if (cachedProxyConfig === undefined) {
      const cfgPath = path.join(getEffectiveStateDir(), 'proxy.json');
      cachedProxyConfig = fs.existsSync(cfgPath) ? JSON.parse(fs.readFileSync(cfgPath, 'utf8')) : null;
    }
    const cfg = cachedProxyConfig;
    if (!cfg || !cfg.httpProxy) return;
    const noProxy = cfg.noProxy || 'localhost,127.0.0.1,::1,127.0.0.0/8,10.0.0.0/8,192.168.0.0/16,172.16.0.0/12,<-loopback>';
    for (const k of ['HTTP_PROXY', 'http_proxy', 'HTTPS_PROXY', 'https_proxy']) {
      if (!targetEnv[k]) targetEnv[k] = cfg.httpProxy;
    }
    if (cfg.allProxy) {
      for (const k of ['ALL_PROXY', 'all_proxy']) {
        if (!targetEnv[k]) targetEnv[k] = cfg.allProxy;
      }
    }
    for (const k of ['NO_PROXY', 'no_proxy']) {
      if (!targetEnv[k]) targetEnv[k] = noProxy;
    }
  } catch {}
}
ensureProxyEnvironment(process.env);
exports.ensureProxyEnvironment = ensureProxyEnvironment;

let cachedMeterSource = '';
let cachedMeterMtimeKey = '';
let cachedMeterVersion = '3.6.0';
function getMeterSource(forceReload = false) {
  try {
    const corePath = path.join(activeRuntimeRoot, 'meter-core.js');
    const rendererPath = path.join(activeRuntimeRoot, 'meter-renderer.js');
    const mtimeKey = `${fs.statSync(corePath).mtimeMs}:${fs.statSync(rendererPath).mtimeMs}`;
    if (cachedMeterSource && !forceReload && mtimeKey === cachedMeterMtimeKey) return cachedMeterSource;
    const coreCode = fs.readFileSync(corePath, 'utf8');
    const rendererCode = fs.readFileSync(rendererPath, 'utf8');
    const vm = rendererCode.match(/(?:METER_VERSION\s*=\s*|version:\s*)['"]([^'"]+)['"]/);
    if (vm && vm[1]) cachedMeterVersion = vm[1];
    cachedMeterMtimeKey = mtimeKey;
    cachedMeterSource = `${coreCode}\n${rendererCode}\ntrue;`;
    return cachedMeterSource;
  } catch {
    return cachedMeterSource || '';
  }
}

function getApiKeyLedgersFilePath() {
  return path.join(getEffectiveStateDir(), 'state', 'apikey-ledgers.json');
}

function readPersistedApiKeyLedgers() {
  try {
    const fp = getApiKeyLedgersFilePath();
    if (!fs.existsSync(fp)) return normalizeApiKeyLedgerStore(null);
    const parsed = JSON.parse(fs.readFileSync(fp, 'utf8'));
    return normalizeApiKeyLedgerStore(parsed);
  } catch {
    return normalizeApiKeyLedgerStore(null);
  }
}

function writePersistedApiKeyLedgers(nextStore, opts = {}) {
  const safeStore = normalizeApiKeyLedgerStore(nextStore);
  try {
    const fp = getApiKeyLedgersFilePath();
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    const tmp = `${fp}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(tmp, JSON.stringify(safeStore, null, 2), 'utf8');
    fs.renameSync(tmp, fp);
  } catch (err) {
    if (opts && opts.throwOnError) throw err;
  }
  return safeStore;
}

function safeNormalizeAccountQuotaStore(raw) {
  if (typeof normalizeAccountQuotaStore === 'function') {
    return normalizeAccountQuotaStore(raw);
  }
  return {
    version: 1,
    accounts: (raw && typeof raw === 'object' && raw.accounts && typeof raw.accounts === 'object') ? { ...raw.accounts } : {}
  };
}

function getAccountQuotasFilePath() {
  return path.join(getEffectiveStateDir(), 'state', 'account-quotas.json');
}

function readPersistedAccountQuotas() {
  try {
    const fp = getAccountQuotasFilePath();
    if (!fs.existsSync(fp)) return safeNormalizeAccountQuotaStore(null);
    const parsed = JSON.parse(fs.readFileSync(fp, 'utf8'));
    return safeNormalizeAccountQuotaStore(parsed);
  } catch {
    return safeNormalizeAccountQuotaStore(null);
  }
}

function writePersistedAccountQuotas(nextStore, opts = {}) {
  const safeStore = safeNormalizeAccountQuotaStore(nextStore);
  try {
    const fp = getAccountQuotasFilePath();
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    const tmp = `${fp}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(tmp, JSON.stringify(safeStore, null, 2), 'utf8');
    fs.renameSync(tmp, fp);
  } catch (err) {
    if (opts && opts.throwOnError) throw err;
  }
  return safeStore;
}

function toPublicApiKeyLedgers(store) {
  const norm = normalizeApiKeyLedgerStore(store);
  const publicSlots = {};
  for (const [k, v] of Object.entries(norm.slots || {})) {
    if (!v || typeof v !== 'object') continue;
    if (v.kind === 'team' || isTeamSlotId(k)) {
      publicSlots[k] = {
        kind: 'team',
        ledgerVersion: v.ledgerVersion || 3,
        summaryOnly: true,
        ...(v.weeklyCapUSD != null ? { weeklyCapUSD: v.weeklyCapUSD } : {}),
        ...(v.capCleared === true ? { capCleared: true } : {}),
        warnRemainingPct: v.warnRemainingPct != null ? v.warnRemainingPct : 20,
        carbonWeight: Number(v.carbonWeight) === 3 ? 3 : 1,
        ...(v.slotCreatedAt ? { slotCreatedAt: v.slotCreatedAt } : {}),
        ...(v.cycleResetDate ? { cycleResetDate: v.cycleResetDate } : {}),
        ...(v.cycleResetAt ? { cycleResetAt: v.cycleResetAt } : {}),
        ...(v.lastSwitchCutoffAt ? { lastSwitchCutoffAt: v.lastSwitchCutoffAt } : {}),
        ...((v.pendingBaseline === true || v.pendingSwitchBaseline === true) ? { pendingBaseline: true } : {}),
        ...(v.lastExhaustion ? { lastExhaustion: v.lastExhaustion } : {}),
        ...(v.accountEmail ? { accountEmail: v.accountEmail } : {}),
        ...(v.accountDomain ? { accountDomain: v.accountDomain } : {}),
        ...(v.tierName ? { tierName: v.tierName } : {}),
        rawSpentUSD: Number(v.rawSpentUSD) || 0,
        carbonSpentUSD: Number(v.carbonSpentUSD) || 0,
        neonSpentUSD: Number(v.neonSpentUSD) || 0,
        otherSpentUSD: Number(v.otherSpentUSD) || 0,
        weightedSpentUSD: Number(v.weightedSpentUSD) || 0,
        spentUSD: Number(v.spentUSD) || 0,
        billedTurnCount: Number(v.billedTurnCount) || 0,
        hidden: Boolean(v.hidden)
      };
      continue;
    }
    publicSlots[k] = {
      ...(v.ledgerVersion ? { ledgerVersion: v.ledgerVersion, summaryOnly: true } : {}),
      ...(v.anchorBalanceUSD != null ? { anchorBalanceUSD: v.anchorBalanceUSD } : {}),
      ...(v.warnThresholdUSD != null ? { warnThresholdUSD: v.warnThresholdUSD } : {}),
      ...(typeof v.spentUSD === 'number' ? { spentUSD: v.spentUSD } : {}),
      ...(typeof v.billedTurnCount === 'number' ? { billedTurnCount: v.billedTurnCount } : {}),
      ...(v.pendingBaseline === true ? { pendingBaseline: true } : {}),
      ...(v.anchorDate ? { anchorDate: v.anchorDate } : {}),
      ...(v.anchorAt ? { anchorAt: v.anchorAt } : {}),
      hidden: Boolean(v.hidden)
    };
  }
  return {
    lastActiveMode: norm.lastActiveMode || '',
    slots: publicSlots
  };
}

const apiKeyVault = createApiKeyVault({ getStateDir: getEffectiveStateDir });
let lastKnownApiKeyStatus = null;
let lastKnownTeamProfile = null;
let lastKnownQuotaModeResolved = false;
let lastKnownAccountIdentity = '';
let lastKnownActiveEmail = '';
let quotaRequestSeq = 0;
let committedQuotaSeq = 0;
// Immutable for the running language_server process lifetime: tracks which key (if any) actually bills requests right now,
// even after SetGeminiApiKey queues a different key or subscription pending restart.
let runningApiKeyIdentity = null;
let lastRecentGeminiTurns = null;
let lastRecentGeminiTurnsComplete = false;
let lastRecentDeferredConvIds = null;
let lastCascadeModelConfigs = [];
let historyScanSeq = 0;
let appliedHistorySeq = 0;
let minRequiredHistorySeq = 0;

function invalidateSharedRecentTurnsCache() {
  minRequiredHistorySeq = historyScanSeq + 1;
  lastRecentGeminiTurns = null;
  lastRecentGeminiTurnsComplete = false;
  lastRecentDeferredConvIds = null;
}
let ledgerReconcileChain = Promise.resolve();

function formatLocalDateKeyMain(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function normalizeLiveTurnRowForMain(row) {
  if (!row || typeof row !== 'object') return null;
  const rid = String(row.rid || '').trim();
  const rawModel = String(row.rawModel ?? row.model ?? '').trim();
  if (!rid || !rawModel) return null;
  const input = Math.max(0, Number(row.input ?? row.inputTokens) || 0);
  const cache = Math.max(0, Number(row.cache ?? row.cacheReadTokens) || 0);
  const output = Math.max(0, Number(row.output ?? row.outputTokens) || 0);
  if (input + cache + output <= 0) return null;
  const rawTs = Number(row.stepTimestampMs ?? row.createdAtMs);
  const stepTimestampMs = Number.isFinite(rawTs) && rawTs > 0 ? Math.round(rawTs) : 0;
  let dateKey = /^\d{4}-\d{2}-\d{2}$/.test(String(row.dateKey || '')) ? String(row.dateKey) : '';
  if (!dateKey && stepTimestampMs > 0) {
    const dt = new Date(stepTimestampMs);
    if (!Number.isNaN(dt.getTime())) dateKey = formatLocalDateKeyMain(dt);
  }
  return {
    rid,
    rawModel,
    input,
    cache,
    output,
    ...(dateKey ? { dateKey } : {}),
    ...(stepTimestampMs > 0 ? { stepTimestampMs } : {})
  };
}
exports.normalizeLiveTurnRowForMain = normalizeLiveTurnRowForMain;

function parseSlotIdToStatusFields(slotId) {
  const s = String(slotId || '');
  const m = s.match(/^(\d+):([a-zA-Z0-9_-]+)$/);
  if (m) return { savedKeyLength: Number(m[1]) || 0, savedKeySuffix: m[2] };
  const m2 = s.match(/^suffix:([a-zA-Z0-9_-]+)$/);
  if (m2) return { savedKeyLength: 0, savedKeySuffix: m2[1] };
  return { savedKeyLength: 0, savedKeySuffix: '' };
}

function observeRunningApiKeyStatus(akStatus, persistedStore = null) {
  if (!akStatus || typeof akStatus !== 'object' || akStatus.statusUnknown) return;
  lastKnownApiKeyStatus = akStatus;
  const hasPendingRestart = Boolean(akStatus.restartMessage);
  if (!runningApiKeyIdentity) {
    if (!akStatus.active) {
      runningApiKeyIdentity = {
        active: false,
        slotId: '',
        savedKeyLength: 0,
        savedKeySuffix: '',
        displayMask: ''
      };
    } else if (!hasPendingRestart) {
      const slot = resolveApiKeySlotId(akStatus);
      runningApiKeyIdentity = {
        active: true,
        slotId: slot.slotId,
        savedKeyLength: Math.max(0, Number(akStatus.savedKeyLength) || 0),
        savedKeySuffix: String(akStatus.savedKeySuffix || ''),
        displayMask: slot.displayMask
      };
    } else {
      // Process already had a pending switch before our first poll: recover running slot from persisted lastActiveMode if known.
      const store = persistedStore || readPersistedApiKeyLedgers();
      const prevMode = String(store?.lastActiveMode || '');
      if (prevMode.startsWith('apikey:')) {
        const prevSlotId = prevMode.slice('apikey:'.length);
        const parsed = parseSlotIdToStatusFields(prevSlotId);
        runningApiKeyIdentity = {
          active: true,
          slotId: prevSlotId,
          savedKeyLength: parsed.savedKeyLength,
          savedKeySuffix: parsed.savedKeySuffix,
          displayMask: parsed.savedKeySuffix ? `•••${parsed.savedKeySuffix}` : '当前 Key'
        };
      }
    }
  } else if (!hasPendingRestart && runningApiKeyIdentity.active && akStatus.active && akStatus.hasSavedKey) {
    // Re-sync if restart cleared (e.g. user reverted back to original key without restarting)
    const slot = resolveApiKeySlotId(akStatus);
    runningApiKeyIdentity = {
      active: true,
      slotId: slot.slotId,
      savedKeyLength: Math.max(0, Number(akStatus.savedKeyLength) || 0),
      savedKeySuffix: String(akStatus.savedKeySuffix || ''),
      displayMask: slot.displayMask
    };
  }
}

function getEffectiveRunningApiKeyStatus(fallbackStatus = null) {
  const base = fallbackStatus || lastKnownApiKeyStatus;
  if (!base || base.statusUnknown) return base;
  if (runningApiKeyIdentity) {
    return {
      ...base,
      active: Boolean(runningApiKeyIdentity.active),
      savedKeyLength: runningApiKeyIdentity.savedKeyLength,
      savedKeySuffix: runningApiKeyIdentity.savedKeySuffix
    };
  }
  // If a switch is pending and we never saw the original running key identity, avoid charging the queued target or 'default'.
  if (base.active && base.restartMessage) {
    return { ...base, statusUnknown: true };
  }
  return base;
}

function getPublicRunningSlot() {
  if (runningApiKeyIdentity) {
    return {
      active: Boolean(runningApiKeyIdentity.active),
      slotId: runningApiKeyIdentity.slotId || '',
      savedKeyLength: runningApiKeyIdentity.savedKeyLength || 0,
      savedKeySuffix: runningApiKeyIdentity.savedKeySuffix || '',
      displayMask: runningApiKeyIdentity.displayMask || ''
    };
  }
  if (lastKnownApiKeyStatus && !lastKnownApiKeyStatus.statusUnknown && !lastKnownApiKeyStatus.restartMessage) {
    const slot = lastKnownApiKeyStatus.active ? resolveApiKeySlotId(lastKnownApiKeyStatus) : { slotId: '', displayMask: '' };
    return {
      active: Boolean(lastKnownApiKeyStatus.active),
      slotId: slot.slotId || '',
      savedKeyLength: lastKnownApiKeyStatus.active ? (Number(lastKnownApiKeyStatus.savedKeyLength) || 0) : 0,
      savedKeySuffix: lastKnownApiKeyStatus.active ? String(lastKnownApiKeyStatus.savedKeySuffix || '') : '',
      displayMask: slot.displayMask || ''
    };
  }
  return null;
}

function runLedgerExclusive(fn) {
  const next = ledgerReconcileChain.then(fn, fn);
  ledgerReconcileChain = next.catch(() => {});
  return next;
}

function hasConflictingVaultSuffixForSlot(vaultId, hostSlotId) {
  if (!hostSlotId) return false;
  const m = String(hostSlotId).match(/^(\d+):([a-zA-Z0-9_-]+)$/);
  if (!m) return false;
  const targetLen = Number(m[1]);
  const targetSuffix = m[2];
  try {
    const listed = apiKeyVault.listPublicItems();
    const matches = (listed.items || []).filter(it =>
      it &&
      it.id !== vaultId &&
      ((it.hostSlotId && it.hostSlotId === hostSlotId) ||
        (it.keyLength === targetLen && it.tail4 && (it.tail4.endsWith(targetSuffix) || targetSuffix.endsWith(it.tail4))))
    );
    return matches.length > 0;
  } catch {
    return false;
  }
}

function syncVaultHostSlotBinding(apiKeyStatus, preferredVaultId = '') {
  if (!apiKeyStatus || !apiKeyStatus.hasSavedKey) return { matchedVaultId: '', hostSlotId: '', ambiguous: false };
  const slot = resolveApiKeySlotId(apiKeyStatus);
  if (!slot || !slot.slotId || slot.slotId === 'default') return { matchedVaultId: '', hostSlotId: '', ambiguous: false };
  try {
    if (preferredVaultId) {
      const hasConflict = hasConflictingVaultSuffixForSlot(preferredVaultId, slot.slotId);
      // Still mark selectedVaultId + lastUsedAt, but only write hostSlotId when unambiguous so colliding keys stay isolated.
      apiKeyVault.bindHostSlot(preferredVaultId, hasConflict ? '' : slot.slotId, true);
      return { matchedVaultId: preferredVaultId, hostSlotId: hasConflict ? '' : slot.slotId, ambiguous: hasConflict };
    }
    const listed = apiKeyVault.listPublicItems();
    const match = resolveUniqueMatchedVaultItem(listed.items || [], apiKeyStatus, listed.selectedVaultId || '');
    if (match.item && !match.ambiguous) {
      const hasConflict = hasConflictingVaultSuffixForSlot(match.item.id, slot.slotId);
      if (!hasConflict && match.item.hostSlotId !== slot.slotId) {
        apiKeyVault.bindHostSlot(match.item.id, slot.slotId, false);
      }
      return { matchedVaultId: match.item.id, hostSlotId: hasConflict ? '' : slot.slotId, ambiguous: hasConflict };
    }
    return { matchedVaultId: '', hostSlotId: '', ambiguous: Boolean(match.ambiguous) };
  } catch {}
  return { matchedVaultId: '', hostSlotId: '', ambiguous: false };
}

async function migratePendingVaultLedgerSlot(vaultId, hostSlotId, akStatus = null) {
  if (!vaultId || !hostSlotId || vaultId === hostSlotId || hostSlotId === 'default') return;
  // Never overwrite the currently running key's ledger before a pending switch takes effect, or when another vault key collides on hostSlotId.
  if (akStatus && akStatus.restartMessage) return;
  if (hasConflictingVaultSuffixForSlot(vaultId, hostSlotId)) return;
  await runLedgerExclusive(() => {
    const store = readPersistedApiKeyLedgers();
    const pending = store.slots[vaultId];
    if (!pending) return;
    const existing = store.slots[hostSlotId];
    const shouldAdopt = !existing ||
      existing.anchorBalanceUSD == null ||
      (pending.anchorAt && pending.anchorAt > (existing.anchorAt || 0));
    if (shouldAdopt) {
      store.slots[hostSlotId] = { ...pending };
    }
    delete store.slots[vaultId];
    writePersistedApiKeyLedgers(store);
  });
}

function doesRunningSlotNeedFreshBaseline(runningStatus, teamProfile = null) {
  if (!runningStatus || runningStatus.statusUnknown) return false;
  const store = readPersistedApiKeyLedgers();
  if (!runningStatus.active) {
    if (teamProfile && teamProfile.active && teamProfile.slotId) {
      const tEntry = store.slots[teamProfile.slotId];
      if (!tEntry || tEntry.kind !== 'team' || tEntry.summaryOnly === true) return true;
      const isTeamSwitch = Boolean(store.lastActiveMode && store.lastActiveMode !== teamProfile.slotId);
      return isTeamSwitch || Boolean(tEntry.pendingBaseline) || Boolean(tEntry.pendingSwitchBaseline);
    }
    return false;
  }
  const slot = resolveApiKeySlotId(runningStatus);
  const modeTag = `apikey:${slot.slotId}`;
  const entry = store.slots[slot.slotId];
  if (!entry || entry.anchorBalanceUSD == null) return false;
  const isV3 = Number(entry.ledgerVersion) >= 3 && entry.summaryOnly !== true;
  const isModeSwitch = Boolean(store.lastActiveMode && store.lastActiveMode !== modeTag);
  return !isV3 || isModeSwitch || Boolean(entry.pendingBaseline);
}

async function reconcileLedgersInMain(options = {}) {
  return runLedgerExclusive(() => {
    const current = readPersistedApiKeyLedgers();
    const runningStatus = getEffectiveRunningApiKeyStatus(options.apiKeyStatus);
    const teamProfile = options.teamProfile !== undefined ? options.teamProfile : lastKnownTeamProfile;
    const quotaModeUnknown = options.quotaModeUnknown !== undefined ? Boolean(options.quotaModeUnknown) : !lastKnownQuotaModeResolved;
    const turnsReady = Boolean(options.turnsReady);
    const snapshotComplete = options.snapshotComplete !== undefined
      ? Boolean(options.snapshotComplete)
      : (turnsReady && lastRecentGeminiTurnsComplete);
    const res = reconcileApiKeyLedgerStore(current, {
      apiKeyStatus: runningStatus,
      teamProfile,
      quotaModeUnknown,
      cascadeModelConfigs: lastCascadeModelConfigs,
      turns: turnsReady ? (options.turns || lastRecentGeminiTurns || []) : [],
      turnsReady,
      snapshotComplete,
      deferredConvIds: options.deferredConvIds !== undefined ? options.deferredConvIds : lastRecentDeferredConvIds,
      ...(options.nowMs !== undefined ? { nowMs: options.nowMs } : {}),
      liveTurns: Array.isArray(options.liveTurns) ? options.liveTurns : []
    });
    if (res.mutated) {
      writePersistedApiKeyLedgers(res.store, options.throwOnPersistError ? { throwOnError: true } : undefined);
    }
    return toPublicApiKeyLedgers(res.store);
  });
}

async function ensureRecentTurnsSnapshotForOrigin(origin, sender, force = false) {
  if (!force && Array.isArray(lastRecentGeminiTurns) && lastRecentGeminiTurnsComplete) {
    return { turns: lastRecentGeminiTurns, complete: true, liveRescanCompleted: true, deferredConvIds: null };
  }
  const myScanSeq = ++historyScanSeq;
  try {
    const out = await callWithAuthRetry(origin, sender, csrfToken =>
      collectTokenHistoryJsonAsync({ origin, force: force === true || !lastRecentGeminiTurnsComplete, csrfToken })
    );
    const canAdoptCache = myScanSeq >= minRequiredHistorySeq && myScanSeq >= appliedHistorySeq;
    if (canAdoptCache) {
      appliedHistorySeq = myScanSeq;
      if (Array.isArray(out.recentGeminiTurns)) {
        lastRecentGeminiTurns = out.recentGeminiTurns;
        lastRecentGeminiTurnsComplete = !out.attrIncomplete;
        lastRecentDeferredConvIds = Array.isArray(out.deferredConvIds) ? out.deferredConvIds : null;
      } else {
        lastRecentGeminiTurnsComplete = false;
        lastRecentDeferredConvIds = null;
      }
      if (Array.isArray(out.cascadeModelConfigs) && out.cascadeModelConfigs.length > 0) {
        lastCascadeModelConfigs = out.cascadeModelConfigs;
      }
    }
    const ownTurns = Array.isArray(out.recentGeminiTurns) ? out.recentGeminiTurns : null;
    const ownComplete = Boolean(ownTurns && !out.attrIncomplete);
    return {
      turns: canAdoptCache ? (Array.isArray(lastRecentGeminiTurns) ? lastRecentGeminiTurns : null) : ownTurns,
      complete: canAdoptCache ? Boolean(Array.isArray(lastRecentGeminiTurns) && lastRecentGeminiTurnsComplete) : ownComplete,
      liveRescanCompleted: Boolean(out.liveRescanCompleted),
      deferredConvIds: canAdoptCache ? lastRecentDeferredConvIds : (Array.isArray(out.deferredConvIds) ? out.deferredConvIds : null),
      staleEpoch: !canAdoptCache
    };
  } catch {
    if (force && myScanSeq >= minRequiredHistorySeq && myScanSeq >= appliedHistorySeq) {
      lastRecentGeminiTurnsComplete = false;
      lastRecentDeferredConvIds = null;
    }
    return {
      turns: Array.isArray(lastRecentGeminiTurns) ? lastRecentGeminiTurns : null,
      complete: false,
      liveRescanCompleted: false,
      deferredConvIds: null,
      staleEpoch: myScanSeq < minRequiredHistorySeq
    };
  }
}

let lastRuntimeStampKey = '';
function recordRuntimeHeartbeat(origin, extra = {}) {
  try {
    if (!origin) return;
    if (extra.authSource) lastAuthSource = extra.authSource;
    const stateDir = getEffectiveStateDir();
    const key = `${process.pid}:${origin}:${cachedMeterVersion}:${preloadMode}:${lastAuthSource}`;
    if (key === lastRuntimeStampKey && !extra.force) return;
    lastRuntimeStampKey = key;
    fs.mkdirSync(stateDir, { recursive: true });
    const stampPath = path.join(stateDir, 'runtime-status.json');
    const tmpPath = `${stampPath}.tmp-${process.pid}`;
    fs.writeFileSync(tmpPath, JSON.stringify({
      meterVersion: cachedMeterVersion,
      hookVersion: 1,
      preloadMode,
      authSource: lastAuthSource,
      appVersion: typeof app?.getVersion === 'function' ? app.getVersion() : null,
      pid: process.pid,
      origin,
      updatedAt: new Date().toISOString()
    }));
    fs.renameSync(tmpPath, stampPath);
  } catch {}
}

function isAuxiliaryInternalUrl(rawUrl) {
  const s = String(rawUrl || '');
  if (!s) return false;
  return (
    s.startsWith('data:') ||
    s.startsWith('plugin:') ||
    s.startsWith('devtools:') ||
    s.startsWith('agy-browser-stream:') ||
    s.startsWith('chrome-extension:')
  );
}

function isLocalHubOriginUrl(rawUrl) {
  return /^https?:\/\/127\.0\.0\.1:\d+\//.test(String(rawUrl || ''));
}

function isLocalWebContentsTarget(wc, opts = {}) {
  if (!wc || wc.isDestroyed?.()) return false;
  try {
    if (typeof wc.getType === 'function' && wc.getType() === 'webview') {
      return false;
    }
  } catch {}
  if (isRemoteWebContents(wc, opts)) return false;
  try {
    const defaultSes = opts.defaultSession !== undefined ? opts.defaultSession : electronSession?.defaultSession;
    if (defaultSes && wc.session && wc.session !== defaultSes) {
      return false;
    }
  } catch {}
  return true;
}

function isLocalWindowTarget(win, opts = {}) {
  if (!win || win.isDestroyed?.()) return false;
  if (isHostAuxOrRemoteWindow(win, opts)) return false;
  try {
    const directWc = win.webContents;
    if (directWc && !isLocalWebContentsTarget(directWc, opts)) {
      return false;
    }
  } catch {}
  return true;
}

exports.isLocalWebContentsTarget = isLocalWebContentsTarget;
exports.isLocalWindowTarget = isLocalWindowTarget;

function isLocalMainFrameSender(event, opts = {}) {
  try {
    if (event?.sender && !isLocalWebContentsTarget(event.sender, opts)) return null;
    if (event?.sender) {
      const owningWin = resolveOwningWindowForWebContents(event.sender, opts);
      if (owningWin && isHostAuxOrRemoteWindow(owningWin, opts)) return null;
    }
    const rawUrl = event?.senderFrame?.url || event?.sender?.getURL?.() || '';
    const url = new URL(rawUrl);
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.hostname !== '127.0.0.1' || !url.port) return null;
    if (event.senderFrame && event.sender?.mainFrame && event.senderFrame !== event.sender.mainFrame) return null;
    const activeLsOrigin = getActiveLsOrigin(opts);
    if (activeLsOrigin && url.origin !== activeLsOrigin) return null;
    return url;
  } catch {
    return null;
  }
}

exports.isLocalMainFrameSender = isLocalMainFrameSender;

function getWindowWebContents(win, opts = {}) {
  if (!isLocalWindowTarget(win, opts)) return null;
  try {
    const direct = win.webContents;
    if (direct && isLocalWebContentsTarget(direct, opts) && !isAuxiliaryInternalUrl(direct.getURL?.())) {
      return direct;
    }
  } catch {}
  try {
    const utils = opts.utils ?? getCachedHostModule('utils', opts);
    if (utils && typeof utils.getHubWebContents === 'function') {
      const hubWc = utils.getHubWebContents(win);
      if (hubWc && isLocalWebContentsTarget(hubWc, opts) && !isAuxiliaryInternalUrl(hubWc.getURL?.())) {
        return hubWc;
      }
    }
  } catch {}
  try {
    const children = win.contentView?.children;
    if (Array.isArray(children)) {
      for (const view of children) {
        const wc = view?.webContents;
        if (wc && isLocalWebContentsTarget(wc, opts) && isLocalHubOriginUrl(wc.getURL?.())) {
          return wc;
        }
      }
      for (const view of children) {
        const wc = view?.webContents;
        if (wc && isLocalWebContentsTarget(wc, opts) && !isAuxiliaryInternalUrl(wc.getURL?.())) {
          return wc;
        }
      }
    }
  } catch {}
  return null;
}

exports.getWindowWebContents = getWindowWebContents;

function applyWindowsMenuBarFix(win) {
  if (process.platform !== 'win32' || !win || win.isDestroyed?.()) return;
  try {
    if (typeof win.setMenuBarVisibility === 'function') win.setMenuBarVisibility(false);
    win.autoHideMenuBar = true;
  } catch {}
}

let registeredIpc = false;
let registeredPreload = false;
const boundWindows = new WeakSet();
const boundWebContents = new WeakSet();
const activeLocalWebContents = new Set();
const injectionTimers = new WeakMap();
const wcProbeTimers = new WeakMap();
const inflightInjections = new WeakMap();

function clearTargetTimers(keyObj) {
  const inj = injectionTimers.get(keyObj);
  if (inj) {
    clearTimeout(inj);
    injectionTimers.delete(keyObj);
  }
  const probe = wcProbeTimers.get(keyObj);
  if (probe) {
    clearInterval(probe);
    wcProbeTimers.delete(keyObj);
  }
}

async function callWithAuthRetry(origin, senderWc, fn) {
  let auth = await resolveLsAuth(origin, senderWc);
  if (auth?.source) recordRuntimeHeartbeat(origin, { authSource: auth.source });
  try {
    return await fn(auth?.csrfToken || '');
  } catch (err) {
    if (err && err.code === 'AUTH') {
      auth = await resolveLsAuth(origin, senderWc);
      if (auth?.csrfToken) {
        recordRuntimeHeartbeat(origin, { authSource: auth.source });
        return await fn(auth.csrfToken);
      }
    }
    throw err;
  }
}

function registerIpcOnce() {
  if (registeredIpc || !ipcMain || typeof ipcMain.handle !== 'function') return;
  registeredIpc = true;

  ipcMain.handle('context-meter:scan', async (event, id, force) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    recordRuntimeHeartbeat(url.origin);
    try {
      const out = await callWithAuthRetry(url.origin, event.sender, csrfToken =>
        collectJsonAsync(url.origin, id, { force: force === true, csrfToken })
      );
      return { ok: true, json: out.json, stats: out.stats };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:token-history', async (event, force) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    recordRuntimeHeartbeat(url.origin);
    const myScanSeq = ++historyScanSeq;
    try {
      const out = await callWithAuthRetry(url.origin, event.sender, csrfToken =>
        collectTokenHistoryJsonAsync({ origin: url.origin, force: force === true, csrfToken })
      );
      let ledgerStore = null;
      const canAdoptCache = myScanSeq >= minRequiredHistorySeq && myScanSeq >= appliedHistorySeq;
      if (canAdoptCache) {
        appliedHistorySeq = myScanSeq;
        if (Array.isArray(out.recentGeminiTurns)) {
          lastRecentGeminiTurns = out.recentGeminiTurns;
          lastRecentGeminiTurnsComplete = !out.attrIncomplete;
          lastRecentDeferredConvIds = Array.isArray(out.deferredConvIds) ? out.deferredConvIds : null;
        }
        if (Array.isArray(out.cascadeModelConfigs) && out.cascadeModelConfigs.length > 0) {
          lastCascadeModelConfigs = out.cascadeModelConfigs;
        }
        if (lastKnownApiKeyStatus) {
          ledgerStore = await reconcileLedgersInMain({
            turns: lastRecentGeminiTurns || [],
            turnsReady: Boolean(Array.isArray(lastRecentGeminiTurns) && (out.liveRescanCompleted || lastRecentGeminiTurnsComplete)),
            snapshotComplete: lastRecentGeminiTurnsComplete,
            deferredConvIds: lastRecentDeferredConvIds
          });
        }
      }
      return { ok: true, json: out.json, stats: out.stats, ...(ledgerStore ? { ledgerStore } : {}) };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:poll-metadata', async (event, id, offset) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      const out = await callWithAuthRetry(url.origin, event.sender, csrfToken =>
        pollGeneratorMetadataJsonAsync(url.origin, id, offset, { csrfToken })
      );
      return { ok: true, json: out.json };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('context-meter:quota-status', async (event, force) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    recordRuntimeHeartbeat(url.origin);
    const reqSeq = ++quotaRequestSeq;
    try {
      const out = await callWithAuthRetry(url.origin, event.sender, csrfToken =>
        collectQuotaStatusJsonAsync(url.origin, { force: force === true, csrfToken })
      );
      if (reqSeq < committedQuotaSeq) {
        return {
          ok: true,
          teamLedgerSupported: true,
          json: out.json,
          ledgerStore: toPublicApiKeyLedgers(readPersistedApiKeyLedgers()),
          accountQuotas: readPersistedAccountQuotas(),
          runningSlot: getPublicRunningSlot(),
          vault: apiKeyVault.listPublicItems()
        };
      }
      committedQuotaSeq = reqSeq;
      const akStatus = out.payload?.apiKeyStatus || null;
      if (akStatus && !akStatus.statusUnknown) {
        observeRunningApiKeyStatus(akStatus);
        const bound = syncVaultHostSlotBinding(akStatus);
        if (bound.matchedVaultId && bound.hostSlotId && !akStatus.restartMessage) {
          await migratePendingVaultLedgerSlot(bound.matchedVaultId, bound.hostSlotId, akStatus);
        }
      }
      const quotaObservedAt = Date.now();
      const runningStatus = getEffectiveRunningApiKeyStatus(akStatus);
      const curAccountIdentity = `${out.payload?.accountEmail || ''}|${out.payload?.accountDomain || ''}|${out.payload?.userTier?.id || ''}`;
      const prevAccountIdentity = lastKnownAccountIdentity;
      const incomingConfigs = Array.isArray(out.payload?.cascadeModelConfigs) ? out.payload.cascadeModelConfigs : [];
      if (incomingConfigs.length > 0) {
        lastCascadeModelConfigs = incomingConfigs;
      } else if (!out.payload?.stale && prevAccountIdentity && curAccountIdentity !== prevAccountIdentity) {
        lastCascadeModelConfigs = [];
      }
      const teamProfile = resolveManagedTeamProfile({
        apiKeyStatus: runningStatus,
        quotaSummary: out.payload?.quotaSummary,
        userTier: out.payload?.userTier,
        accountEmail: out.payload?.accountEmail,
        accountDomain: out.payload?.accountDomain,
        cascadeModelConfigs: lastCascadeModelConfigs
      });
      let enteredUnverifiedQuotaInterval = false;
      if (!out.payload?.stale) {
        if (prevAccountIdentity && curAccountIdentity !== prevAccountIdentity) {
          invalidateSharedRecentTurnsCache();
        }
        lastKnownTeamProfile = teamProfile;
        lastKnownQuotaModeResolved = true;
        lastKnownAccountIdentity = curAccountIdentity;
        lastKnownActiveEmail = typeof sanitizeAccountEmail === 'function'
          ? sanitizeAccountEmail(out.payload?.accountEmail || '')
          : String(out.payload?.accountEmail || '').trim().toLowerCase();
      } else {
        const hasFreshIdentity = Boolean(out.payload?.accountEmail || out.payload?.accountDomain || out.payload?.userTier?.id);
        const sameVerifiedIdentity = Boolean(
          hasFreshIdentity &&
          lastKnownAccountIdentity &&
          lastKnownAccountIdentity !== '||' &&
          curAccountIdentity === lastKnownAccountIdentity
        );
        if (!sameVerifiedIdentity) {
          lastKnownTeamProfile = null;
          lastKnownQuotaModeResolved = false;
          lastKnownAccountIdentity = hasFreshIdentity ? curAccountIdentity : '';
          if (incomingConfigs.length === 0) {
            lastCascadeModelConfigs = [];
          }
          enteredUnverifiedQuotaInterval = true;
          invalidateSharedRecentTurnsCache();
        }
      }
      const hasUnknownGap = Boolean(enteredUnverifiedQuotaInterval || akStatus?.statusUnknown);
      if (hasUnknownGap && !runningApiKeyIdentity?.active) {
        // Mark `lastActiveMode = 'quota:unverified'` even when API-key status is also unknown so if the previous
        // Team organization is re-verified later, reconciliation runs a fresh switch baseline and excludes the gap.
        await runLedgerExclusive(() => {
          const cur = readPersistedApiKeyLedgers();
          if (cur.lastActiveMode && cur.lastActiveMode !== 'quota:unverified') {
            cur.lastActiveMode = 'quota:unverified';
            writePersistedApiKeyLedgers(cur);
          }
        });
      }
      const effectiveTeam = lastKnownQuotaModeResolved ? lastKnownTeamProfile : null;
      const observedActiveEmail = lastKnownActiveEmail;
      const isStalePendingOrg = Boolean(out.payload?.stale && effectiveTeam?.active && effectiveTeam.identityPending);
      if (reqSeq === committedQuotaSeq && !out.payload?.stale && !runningStatus?.active && effectiveTeam?.active && effectiveTeam.email && typeof migrateLegacyTeamDomainSlot === 'function') {
        await runLedgerExclusive(() => {
          if (reqSeq !== committedQuotaSeq) return;
          const cur = readPersistedApiKeyLedgers();
          const mig = migrateLegacyTeamDomainSlot(cur, effectiveTeam);
          if (mig.mutated) writePersistedApiKeyLedgers(mig.store);
        });
      }
      if (
        reqSeq === committedQuotaSeq &&
        !out.payload?.stale &&
        !runningStatus?.active &&
        !runningStatus?.statusUnknown &&
        observedActiveEmail &&
        typeof upsertAccountQuotaSnapshot === 'function'
      ) {
        await runLedgerExclusive(() => {
          if (reqSeq !== committedQuotaSeq) return;
          const curQuotas = readPersistedAccountQuotas();
          const up = upsertAccountQuotaSnapshot(curQuotas, {
            accountEmail: observedActiveEmail,
            accountDomain: out.payload?.accountDomain,
            userTier: out.payload?.userTier,
            quotaSummary: out.payload?.quotaSummary,
            teamProfile: effectiveTeam,
            apiKeyStatus: runningStatus,
            cascadeModelConfigs: lastCascadeModelConfigs,
            stale: false,
            nowMs: quotaObservedAt
          });
          if (up && up.mutated) writePersistedAccountQuotas(up.store);
        });
      }
      const needsBaseline = doesRunningSlotNeedFreshBaseline(runningStatus, effectiveTeam);
      if (needsBaseline) {
        invalidateSharedRecentTurnsCache();
      }
      if (reqSeq === committedQuotaSeq && needsBaseline && !runningStatus?.active && effectiveTeam?.active && !effectiveTeam.identityPending && !isStalePendingOrg) {
        // Persist `switchReturnedAt = quotaObservedAt` BEFORE awaiting the async history scan so any concurrent
        // `token-history` handler uses the exact moment Team mode was recognized rather than its own finish time.
        await reconcileLedgersInMain({
          apiKeyStatus: akStatus,
          teamProfile: effectiveTeam,
          quotaModeUnknown: false,
          turns: [],
          turnsReady: false,
          snapshotComplete: false,
          nowMs: quotaObservedAt
        });
      }
      let snapComplete = Boolean(Array.isArray(lastRecentGeminiTurns) && lastRecentGeminiTurnsComplete);
      let snapTurns = Array.isArray(lastRecentGeminiTurns) ? lastRecentGeminiTurns : [];
      let snapTurnsReady = Boolean(Array.isArray(lastRecentGeminiTurns) && (lastRecentGeminiTurnsComplete || Array.isArray(lastRecentDeferredConvIds)));
      let snapDeferred = lastRecentDeferredConvIds;
      if ((runningStatus?.active || effectiveTeam?.active) && (needsBaseline || !Array.isArray(lastRecentGeminiTurns))) {
        const snap = await ensureRecentTurnsSnapshotForOrigin(url.origin, event.sender, needsBaseline);
        snapComplete = Boolean(snap.complete && Array.isArray(snap.turns));
        snapTurns = Array.isArray(snap.turns) ? snap.turns : [];
        snapTurnsReady = Boolean(Array.isArray(snap.turns) && (snap.complete || snap.liveRescanCompleted));
        snapDeferred = snap.deferredConvIds;
      }
      if (reqSeq !== committedQuotaSeq) {
        return {
          ok: true,
          teamLedgerSupported: true,
          json: out.json,
          ledgerStore: toPublicApiKeyLedgers(readPersistedApiKeyLedgers()),
          accountQuotas: readPersistedAccountQuotas(),
          runningSlot: getPublicRunningSlot(),
          vault: apiKeyVault.listPublicItems()
        };
      }
      const ledgerStore = await reconcileLedgersInMain({
        apiKeyStatus: akStatus,
        teamProfile: effectiveTeam,
        quotaModeUnknown: !lastKnownQuotaModeResolved || isStalePendingOrg,
        turns: snapTurns,
        turnsReady: snapTurnsReady,
        snapshotComplete: snapComplete,
        deferredConvIds: snapDeferred,
        nowMs: quotaObservedAt
      });
      return {
        ok: true,
        teamLedgerSupported: true,
        json: out.json,
        ledgerStore,
        accountQuotas: readPersistedAccountQuotas(),
        runningSlot: getPublicRunningSlot(),
        vault: apiKeyVault.listPublicItems()
      };
    } catch (e) {
      return {
        ok: false,
        teamLedgerSupported: true,
        error: e.message,
        ledgerStore: toPublicApiKeyLedgers(readPersistedApiKeyLedgers()),
        accountQuotas: readPersistedAccountQuotas(),
        runningSlot: getPublicRunningSlot(),
        vault: apiKeyVault.listPublicItems()
      };
    }
  });

  ipcMain.handle('context-meter:account-quotas', async (event, action, payload) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      if (action === 'list') {
        return {
          ok: true,
          accountQuotas: readPersistedAccountQuotas(),
          ledgerStore: toPublicApiKeyLedgers(readPersistedApiKeyLedgers())
        };
      }
      if (action === 'remove' && payload && typeof payload === 'object') {
        const rawEmail = String(payload.email || '').trim();
        const cleanEmail = typeof sanitizeAccountEmail === 'function'
          ? sanitizeAccountEmail(rawEmail)
          : rawEmail.toLowerCase();
        const explicitTeamSlotId = String(payload.teamSlotId || '').trim().slice(0, 48);
        const runningStatus = getEffectiveRunningApiKeyStatus();
        const isSubActive = !runningStatus?.active;
        if (isSubActive && cleanEmail && lastKnownActiveEmail && cleanEmail === lastKnownActiveEmail) {
          return { ok: false, error: '当前正在登录使用的账号不可移除' };
        }
        if (
          isSubActive &&
          explicitTeamSlotId &&
          isTeamSlotId(explicitTeamSlotId) &&
          lastKnownTeamProfile?.active &&
          lastKnownTeamProfile.slotId === explicitTeamSlotId
        ) {
          return { ok: false, error: '当前正在登录使用的账号不可移除' };
        }
        return await runLedgerExclusive(() => {
          let removedRecord = null;
          let nextQuotas = readPersistedAccountQuotas();
          if (cleanEmail && typeof removeAccountQuotaEntry === 'function') {
            const rem = removeAccountQuotaEntry(nextQuotas, cleanEmail);
            removedRecord = rem.removedRecord || null;
            if (rem.mutated) {
              nextQuotas = writePersistedAccountQuotas(rem.store, { throwOnError: true });
            } else {
              nextQuotas = rem.store;
            }
          }
          const candidateTeamSlots = new Set(
            [
              explicitTeamSlotId,
              removedRecord?.teamSlotId,
              cleanEmail && typeof buildTeamSlotId === 'function' ? buildTeamSlotId(cleanEmail) : ''
            ].filter(s => s && isTeamSlotId(s))
          );
          const curLedgers = readPersistedApiKeyLedgers();
          let ledgersMutated = false;
          for (const tsId of candidateTeamSlots) {
            if (
              curLedgers.slots[tsId] &&
              !(isSubActive && lastKnownTeamProfile?.active && lastKnownTeamProfile.slotId === tsId)
            ) {
              delete curLedgers.slots[tsId];
              if (curLedgers.lastActiveMode === tsId) {
                curLedgers.lastActiveMode = '';
              }
              ledgersMutated = true;
            }
          }
          if (ledgersMutated) {
            writePersistedApiKeyLedgers(curLedgers, { throwOnError: true });
          }
          return {
            ok: true,
            accountQuotas: nextQuotas,
            ledgerStore: toPublicApiKeyLedgers(curLedgers)
          };
        });
      }
      return { ok: false, error: '不支持的账号余量操作' };
    } catch (e) {
      return { ok: false, error: e?.message || '账号余量操作失败' };
    }
  });

  ipcMain.handle('context-meter:apikey-ledger', async (event, action, payload) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    const runningStatus = getEffectiveRunningApiKeyStatus();
    try {
    if (action === 'anchor' && payload && typeof payload === 'object') {
      const runningSlotId = runningStatus?.active && !runningStatus.statusUnknown
        ? resolveApiKeySlotId(runningStatus).slotId
        : '';
      const slotId = String(payload.slotId || runningSlotId).slice(0, 48);
      if (!slotId) return { ok: false, error: '未识别当前 API Key 槽位' };
      const snap = await ensureRecentTurnsSnapshotForOrigin(url.origin, event.sender, true);
      const isActiveSlot = Boolean(runningSlotId && runningSlotId === slotId);
      const store = await runLedgerExclusive(() => {
        const cur = readPersistedApiKeyLedgers();
        const res = anchorApiKeyLedgerSlot(cur, {
          slotId,
          anchorBalanceUSD: payload.anchorBalanceUSD,
          warnThresholdUSD: payload.warnThresholdUSD,
          turns: Array.isArray(snap.turns) ? snap.turns : [],
          turnsReady: Boolean(snap.complete && Array.isArray(snap.turns)),
          extraBaselineTurnKeys: Array.isArray(payload.extraBaselineTurnKeys) ? payload.extraBaselineTurnKeys : [],
          isActiveSlot,
          hidden: false
        });
        if (res.mutated) writePersistedApiKeyLedgers(res.store, { throwOnError: true });
        return toPublicApiKeyLedgers(res.store);
      });
      return { ok: true, store };
    }
    if (action === 'clear' && payload && typeof payload === 'object') {
      const slotId = String(payload.slotId || '').slice(0, 48);
      const store = await runLedgerExclusive(() => {
        const cur = readPersistedApiKeyLedgers();
        if (slotId && cur.slots[slotId]) {
          if (cur.slots[slotId].hidden) {
            cur.slots[slotId] = { hidden: true };
          } else {
            delete cur.slots[slotId];
          }
          writePersistedApiKeyLedgers(cur, { throwOnError: true });
        }
        return toPublicApiKeyLedgers(cur);
      });
      return { ok: true, store };
    }
    if (action === 'set-hidden' && payload && typeof payload === 'object') {
      const slotId = String(payload.slotId || '').slice(0, 48);
      const store = await runLedgerExclusive(() => {
        const cur = readPersistedApiKeyLedgers();
        if (slotId) {
          cur.slots[slotId] = { ...(cur.slots[slotId] || {}), hidden: Boolean(payload.hidden) };
          writePersistedApiKeyLedgers(cur, { throwOnError: true });
        }
        return toPublicApiKeyLedgers(cur);
      });
      return { ok: true, store };
    }
    if (action === 'configure-team' && payload && typeof payload === 'object') {
      const activeTeamSlotId = (!runningStatus?.active && lastKnownTeamProfile?.active && !lastKnownTeamProfile.identityPending)
        ? lastKnownTeamProfile.slotId
        : '';
      const rawSlotId = String(payload.slotId || activeTeamSlotId).slice(0, 48);
      if (!rawSlotId || !isTeamSlotId(rawSlotId)) return { ok: false, error: '未识别当前团队配额槽位' };
      const wantsReset = payload.resetCycle === true;
      const snap = wantsReset
        ? await ensureRecentTurnsSnapshotForOrigin(url.origin, event.sender, true)
        : { turns: lastRecentGeminiTurns || [], complete: Boolean(Array.isArray(lastRecentGeminiTurns) && lastRecentGeminiTurnsComplete) };
      if (wantsReset && (!snap.complete || !Array.isArray(snap.turns))) {
        return { ok: false, error: '宿主正在同步模型归因，请稍候再试重置' };
      }
      const isActiveSlot = Boolean(activeTeamSlotId && activeTeamSlotId === rawSlotId);
      const outRes = await runLedgerExclusive(() => {
        const cur = readPersistedApiKeyLedgers();
        const res = configureTeamLedgerSlot(cur, {
          slotId: rawSlotId,
          weeklyCapUSD: payload.weeklyCapUSD,
          capCleared: payload.capCleared,
          warnRemainingPct: payload.warnRemainingPct,
          carbonWeight: payload.carbonWeight,
          resetCycle: wantsReset,
          turns: Array.isArray(snap.turns) ? snap.turns : [],
          turnsReady: Boolean(snap.complete && Array.isArray(snap.turns)),
          extraBaselineTurnKeys: Array.isArray(payload.extraBaselineTurnKeys) ? payload.extraBaselineTurnKeys : [],
          isActiveSlot,
          cascadeModelConfigs: lastCascadeModelConfigs
        });
        if (res.deferred) {
          return { deferred: true, store: toPublicApiKeyLedgers(cur) };
        }
        if (res.mutated) writePersistedApiKeyLedgers(res.store, { throwOnError: true });
        return { deferred: false, store: toPublicApiKeyLedgers(res.store) };
      });
      if (outRes.deferred) {
        return { ok: false, error: '宿主正在同步模型归因，请稍候再试重置', store: outRes.store };
      }
      return { ok: true, store: outRes.store };
    }
    if (action === 'record-team-exhausted' && payload && typeof payload === 'object') {
      if (runningStatus?.active || !lastKnownQuotaModeResolved || !lastKnownTeamProfile?.active || lastKnownTeamProfile.identityPending) {
        return { ok: true, store: toPublicApiKeyLedgers(readPersistedApiKeyLedgers()) };
      }
      const targetSlotId = String(payload.slotId || lastKnownTeamProfile.slotId).slice(0, 48);
      if (targetSlotId !== lastKnownTeamProfile.slotId) {
        return { ok: true, store: toPublicApiKeyLedgers(readPersistedApiKeyLedgers()) };
      }
      const store = await runLedgerExclusive(() => {
        const cur = readPersistedApiKeyLedgers();
        const res = recordTeamExhaustionInStore(cur, {
          slotId: targetSlotId,
          model: payload.model,
          stepTimestampMs: payload.stepTimestampMs,
          observedAt: payload.observedAt,
          cascadeModelConfigs: lastCascadeModelConfigs
        });
        if (res.mutated) writePersistedApiKeyLedgers(res.store, { throwOnError: true });
        return toPublicApiKeyLedgers(res.store);
      });
      return { ok: true, store };
    }
    if (action === 'report-live-turns' && payload && typeof payload === 'object') {
      const canBillApiKey = Boolean(runningStatus?.active && !runningStatus.statusUnknown);
      const canBillTeam = Boolean(!runningStatus?.active && !runningStatus?.statusUnknown && lastKnownQuotaModeResolved && lastKnownTeamProfile?.active && !lastKnownTeamProfile.identityPending);
      if (!canBillApiKey && !canBillTeam) {
        return { ok: true, store: toPublicApiKeyLedgers(readPersistedApiKeyLedgers()) };
      }
      const rawRows = Array.isArray(payload.rows) ? payload.rows : [];
      const normalizedRows = rawRows.map(normalizeLiveTurnRowForMain).filter(Boolean);
      const liveTurns = extractGeminiTurnsFromLiveRows(
        String(payload.convId || ''),
        normalizedRows,
        lastCascadeModelConfigs
      );
      if (liveTurns.length === 0) {
        return { ok: true, store: toPublicApiKeyLedgers(readPersistedApiKeyLedgers()) };
      }
      const store = await reconcileLedgersInMain({
        apiKeyStatus: runningStatus,
        teamProfile: lastKnownTeamProfile,
        quotaModeUnknown: !lastKnownQuotaModeResolved,
        liveTurns,
        turnsReady: false,
        throwOnPersistError: true
      });
      return { ok: true, store };
    }
    if (action === 'set' && payload && typeof payload === 'object') {
      const store = await runLedgerExclusive(() => toPublicApiKeyLedgers(writePersistedApiKeyLedgers(payload, { throwOnError: true })));
      return { ok: true, store };
    }
    return { ok: true, store: toPublicApiKeyLedgers(readPersistedApiKeyLedgers()) };
    } catch (e) {
      return { ok: false, error: e?.message || '账本保存失败' };
    }
  });

  ipcMain.handle('context-meter:apikey-vault', async (event, action, payload) => {
    const url = isLocalMainFrameSender(event);
    if (!url) throw new Error('仅允许本机主聊天窗口');
    try {
      if (action === 'list') {
        return { ok: true, ...apiKeyVault.listPublicItems(), runningSlot: getPublicRunningSlot() };
      }
      if (action === 'add' && payload && typeof payload === 'object') {
        const saved = apiKeyVault.saveKey({
          apiKey: payload.apiKey,
          label: payload.label
        });
        if (!saved.ok) return saved;
        let quotaJson = '';
        let hostSlotId = saved.item.hostSlotId || '';
        let pendingSwitchRestart = false;
        if (payload.activate === true) {
          const switched = await callWithAuthRetry(url.origin, event.sender, csrfToken =>
            setGeminiApiKeyAsync(url.origin, payload.apiKey, { csrfToken })
          );
          quotaJson = switched.json;
          const akStatus = switched.payload?.apiKeyStatus || null;
          if (akStatus && !akStatus.statusUnknown) {
            observeRunningApiKeyStatus(akStatus);
            pendingSwitchRestart = Boolean(akStatus.restartMessage);
            const bound = syncVaultHostSlotBinding(akStatus, saved.item.id);
            hostSlotId = bound.hostSlotId || '';
          }
        }
        // Keep pre-set balance under vault ID whenever restart is pending or suffix collides so it never overwrites a running key.
        const targetLedgerSlot = (!pendingSwitchRestart && hostSlotId) ? hostSlotId : saved.item.id;
        let ledgerStore = toPublicApiKeyLedgers(readPersistedApiKeyLedgers());
        if (
          payload.initialBalanceUSD !== undefined &&
          payload.initialBalanceUSD !== null &&
          String(payload.initialBalanceUSD).trim() !== '' &&
          Number.isFinite(Number(payload.initialBalanceUSD))
        ) {
          const runningStatus = getEffectiveRunningApiKeyStatus();
          const runningSlotId = runningStatus?.active && !runningStatus.statusUnknown
            ? resolveApiKeySlotId(runningStatus).slotId
            : '';
          const isActiveSlot = Boolean(runningSlotId && hostSlotId && runningSlotId === hostSlotId && !lastKnownApiKeyStatus?.restartMessage);
          const snap = isActiveSlot ? await ensureRecentTurnsSnapshotForOrigin(url.origin, event.sender, true) : { turns: [], complete: false };
          ledgerStore = await runLedgerExclusive(() => {
            const cur = readPersistedApiKeyLedgers();
            const res = anchorApiKeyLedgerSlot(cur, {
              slotId: targetLedgerSlot,
              anchorBalanceUSD: Number(payload.initialBalanceUSD),
              warnThresholdUSD: payload.warnThresholdUSD,
              turns: Array.isArray(snap.turns) ? snap.turns : [],
              turnsReady: Boolean(isActiveSlot && snap.complete && Array.isArray(snap.turns)),
              isActiveSlot,
              hidden: false
            });
            if (res.mutated) writePersistedApiKeyLedgers(res.store);
            return toPublicApiKeyLedgers(res.store);
          });
        }
        return {
          ok: true,
          item: saved.item,
          ...apiKeyVault.listPublicItems(),
          runningSlot: getPublicRunningSlot(),
          ...(quotaJson ? { quotaJson } : {}),
          ledgerStore
        };
      }
      if (action === 'rename' && payload && typeof payload === 'object') {
        return apiKeyVault.renameKey(String(payload.id || ''), payload.label);
      }
      if (action === 'remove' && payload && typeof payload === 'object') {
        return apiKeyVault.removeKey(String(payload.id || ''));
      }
      if (action === 'activate' && payload && typeof payload === 'object') {
        const id = String(payload.id || '');
        const dec = apiKeyVault.decryptKeyForMainProcess(id);
        if (!dec.ok) return { ok: false, error: dec.error };
        const switched = await callWithAuthRetry(url.origin, event.sender, csrfToken =>
          setGeminiApiKeyAsync(url.origin, dec.key, { csrfToken })
        );
        const akStatus = switched.payload?.apiKeyStatus || null;
        let hostSlotId = '';
        if (akStatus && !akStatus.statusUnknown) {
          observeRunningApiKeyStatus(akStatus);
          const bound = syncVaultHostSlotBinding(akStatus, id);
          hostSlotId = bound.hostSlotId;
        }
        if (hostSlotId && !akStatus?.restartMessage) {
          await migratePendingVaultLedgerSlot(id, hostSlotId, akStatus);
        }
        // Keep billing the currently running key (not the newly queued key) until restart completes.
        const ledgerStore = toPublicApiKeyLedgers(readPersistedApiKeyLedgers());
        return {
          ok: true,
          ...apiKeyVault.listPublicItems(),
          runningSlot: getPublicRunningSlot(),
          quotaJson: switched.json,
          ledgerStore
        };
      }
      if (action === 'switch-subscription') {
        const switched = await callWithAuthRetry(url.origin, event.sender, csrfToken =>
          setGeminiApiKeyAsync(url.origin, '', { csrfToken })
        );
        apiKeyVault.setSelectedVaultId('');
        const akStatus = switched.payload?.apiKeyStatus || null;
        if (akStatus && !akStatus.statusUnknown) {
          observeRunningApiKeyStatus(akStatus);
        }
        // Keep billing the currently running key (if active) until Antigravity actually restarts into subscription mode.
        const ledgerStore = toPublicApiKeyLedgers(readPersistedApiKeyLedgers());
        return {
          ok: true,
          ...apiKeyVault.listPublicItems(),
          runningSlot: getPublicRunningSlot(),
          quotaJson: switched.json,
          ledgerStore
        };
      }
      return { ok: false, error: '不支持的 Key 保险箱操作' };
    } catch (e) {
      return { ok: false, error: e?.message || '操作失败' };
    }
  });

  ipcMain.handle('context-meter:sync-overlay', async (event, options) => {
    try {
      if (!isLocalMainFrameSender(event)) return { ok: false };
      const targetWin = resolveOwningWindowForWebContents(event.sender);
      if (!targetWin || targetWin.isDestroyed?.() || isHostAuxOrRemoteWindow(targetWin)) return { ok: false };
      applyWindowsMenuBarFix(targetWin);
      if (typeof targetWin.setTitleBarOverlay !== 'function') return { ok: true };
      const hostUtils = getCachedHostModule('utils');
      if (hostUtils && typeof hostUtils.hasCustomWindowControls === 'function' && hostUtils.hasCustomWindowControls(targetWin)) {
        return { ok: true, skippedCustomControls: true };
      }
      const patch = {};
      if (options && typeof options.color === 'string') patch.color = options.color;
      if (options && typeof options.symbolColor === 'string') patch.symbolColor = options.symbolColor;
      const rawHeight = options && Number.isFinite(Number(options.height))
        ? Number(options.height)
        : (options && Number.isFinite(Number(options.heightCssPx)) ? Number(options.heightCssPx) : null);
      if (rawHeight !== null && rawHeight >= 24 && rawHeight <= 64) {
        const zf = typeof event.sender?.getZoomFactor === 'function' ? event.sender.getZoomFactor() : 1;
        const scaled = options && Number.isFinite(Number(options.heightCssPx))
          ? Math.round(rawHeight * (Number.isFinite(zf) && zf > 0 ? zf : 1))
          : Math.round(rawHeight);
        patch.height = Math.max(24, Math.min(64, scaled));
      }
      if (Object.keys(patch).length > 0) {
        targetWin.setTitleBarOverlay(patch);
      }
      return { ok: true, patch };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });
}

function registerSessionPreloadOnce() {
  if (registeredPreload || !electronSession?.defaultSession) return;
  const preloadFile = path.join(activeRuntimeRoot, 'meter-preload.js');
  if (!fs.existsSync(preloadFile)) return;
  const ses = electronSession.defaultSession;
  try {
    if (typeof ses.registerPreloadScript === 'function') {
      ses.registerPreloadScript({ type: 'frame', filePath: preloadFile });
      preloadMode = 'registerPreloadScript';
      registeredPreload = true;
      return;
    }
  } catch {}
  try {
    if (typeof ses.setPreloads === 'function' && typeof ses.getPreloads === 'function') {
      const existing = ses.getPreloads() || [];
      if (!existing.includes(preloadFile)) {
        ses.setPreloads([...existing, preloadFile]);
      }
      preloadMode = 'setPreloads';
      registeredPreload = true;
    }
  } catch {}
}

async function injectIntoWebContents(wc, options = {}) {
  if (!wc || wc.isDestroyed?.() || !isLocalWebContentsTarget(wc)) return false;
  const earlyWin = resolveOwningWindowForWebContents(wc);
  if (earlyWin && isHostAuxOrRemoteWindow(earlyWin)) return false;
  const url = String(wc.getURL?.() || '');
  if (!isLocalHubOriginUrl(url)) {
    const attempt = Number(options.attempt || 0);
    const delays = [300, 600, 1000, 1500, 2500];
    if (attempt < delays.length && !wc.isDestroyed?.()) {
      const prev = injectionTimers.get(wc);
      if (prev) clearTimeout(prev);
      const t = setTimeout(() => {
        injectionTimers.delete(wc);
        void injectIntoWebContents(wc, { ...options, attempt: attempt + 1 });
      }, delays[attempt]);
      t.unref?.();
      injectionTimers.set(wc, t);
    }
    return false;
  }

  try {
    const owningWin = resolveOwningWindowForWebContents(wc);
    if (owningWin) applyWindowsMenuBarFix(owningWin);

    const existing = inflightInjections.get(wc);
    if (existing && !options.force && !options.reloadSource) return await existing;

    const runInject = (async () => {
      if (existing) {
        try { await existing; } catch {}
      }
      if (wc.isDestroyed?.()) return false;
      if (!options.force && !options.reloadSource) {
        try {
          const alive = await wc.executeJavaScript(
            'Boolean(window.__AGContextMeter && document.getElementById("ag-context-meter") && (window.__AGContextMeter.ensureAlive ? window.__AGContextMeter.ensureAlive() : true))'
          );
          if (alive === true) {
            try { onHealthyCallback?.(); } catch {}
            return true;
          }
        } catch {}
      }
      const runtimeSource = getMeterSource(Boolean(options.reloadSource));
      if (!runtimeSource) return false;
      await wc.executeJavaScript(runtimeSource);
      try {
        const origin = new URL(url).origin;
        const auth = await resolveLsAuth(origin, wc);
        recordRuntimeHeartbeat(origin, { authSource: auth?.source || 'none', force: Boolean(options.reloadSource) });
      } catch {}
      try { onHealthyCallback?.(); } catch {}
      return true;
    })();

    inflightInjections.set(wc, runInject);
    try {
      return await runInject;
    } finally {
      if (inflightInjections.get(wc) === runInject) inflightInjections.delete(wc);
    }
  } catch (error) {
    const attempt = Number(options.attempt || 0);
    const delays = [350, 1000, 2500];
    if (attempt < delays.length && !wc.isDestroyed?.()) {
      const prev = injectionTimers.get(wc);
      if (prev) clearTimeout(prev);
      const t = setTimeout(() => {
        injectionTimers.delete(wc);
        void injectIntoWebContents(wc, { ...options, attempt: attempt + 1 });
      }, delays[attempt]);
      t.unref?.();
      injectionTimers.set(wc, t);
    } else {
      console.warn('[Context Meter]', error?.message || String(error));
    }
    return false;
  }
}

async function ensureMeterInjected(win, options = {}) {
  if (!isLocalWindowTarget(win)) return false;
  applyWindowsMenuBarFix(win);
  const wc = getWindowWebContents(win);
  if (!wc || wc.isDestroyed?.()) {
    const attempt = Number(options.attempt || 0);
    const delays = [300, 600, 1000, 1500, 2500];
    if (attempt < delays.length && win && !win.isDestroyed?.()) {
      const prevTimer = injectionTimers.get(win);
      if (prevTimer) clearTimeout(prevTimer);
      const t = setTimeout(() => {
        injectionTimers.delete(win);
        void ensureMeterInjected(win, { ...options, attempt: attempt + 1 });
      }, delays[attempt]);
      t.unref?.();
      injectionTimers.set(win, t);
    }
    return false;
  }
  bindWebContentsTarget(wc);
  return injectIntoWebContents(wc, options);
}

exports.ensureMeterInjected = ensureMeterInjected;

function bindWebContentsTarget(wc) {
  if (!wc || wc.isDestroyed?.() || !isLocalWebContentsTarget(wc)) return false;
  const initialWin = resolveOwningWindowForWebContents(wc);
  if (initialWin && isHostAuxOrRemoteWindow(initialWin)) return false;
  if (boundWebContents.has(wc)) return true;
  boundWebContents.add(wc);
  activeLocalWebContents.add(wc);

  setImmediate(() => {
    const owningWin = resolveOwningWindowForWebContents(wc);
    if (owningWin && !isHostAuxOrRemoteWindow(owningWin)) applyWindowsMenuBarFix(owningWin);
  });

  wc.on?.('did-finish-load', () => {
    void injectIntoWebContents(wc, { force: true });
  });
  wc.on?.('dom-ready', () => {
    const owningWin = resolveOwningWindowForWebContents(wc);
    if (owningWin && !isHostAuxOrRemoteWindow(owningWin)) applyWindowsMenuBarFix(owningWin);
    void injectIntoWebContents(wc, { force: false });
  });
  wc.on?.('did-navigate', () => {
    void injectIntoWebContents(wc, { force: false });
  });
  wc.on?.('did-navigate-in-page', () => {
    void injectIntoWebContents(wc, { force: false });
  });
  wc.on?.('zoom-changed', () => {
    try {
      Promise.resolve(wc.executeJavaScript('window.__AGContextMeter?.ensureAlive?.()')).catch(() => {});
    } catch {}
  });
  wc.once?.('destroyed', () => {
    activeLocalWebContents.delete(wc);
    clearTargetTimers(wc);
  });
  return true;
}

function bindWindowWebContents(win) {
  const wc = getWindowWebContents(win);
  if (!wc || wc.isDestroyed?.()) return false;
  const probe = wcProbeTimers.get(win);
  if (probe) {
    clearInterval(probe);
    wcProbeTimers.delete(win);
  }
  return bindWebContentsTarget(wc);
}

exports.installContextMeter = function installContextMeter(win) {
  registerIpcOnce();
  registerSessionPreloadOnce();
  if (!isLocalWindowTarget(win)) return;

  if (!boundWindows.has(win)) {
    boundWindows.add(win);
    applyWindowsMenuBarFix(win);
    const onWinVisibleOrActive = () => {
      applyWindowsMenuBarFix(win);
      bindWindowWebContents(win);
      void ensureMeterInjected(win, { force: false });
    };
    win.on?.('show', onWinVisibleOrActive);
    win.on?.('restore', onWinVisibleOrActive);
    win.on?.('focus', onWinVisibleOrActive);
    win.on?.('closed', () => clearTargetTimers(win));
  }

  const boundNow = bindWindowWebContents(win);
  if (!boundNow && !wcProbeTimers.has(win)) {
    let attempts = 0;
    const maxAttempts = 40;
    const probe = setInterval(() => {
      attempts += 1;
      if (!win || win.isDestroyed?.() || attempts > maxAttempts) {
        clearInterval(probe);
        wcProbeTimers.delete(win);
        return;
      }
      if (bindWindowWebContents(win)) {
        void ensureMeterInjected(win, { force: false });
      }
    }, 150);
    probe.unref?.();
    wcProbeTimers.set(win, probe);
  }
};

let reloadWatcher = null;
let lastReloadSignalText = '';
function startReloadSignalWatcher() {
  if (reloadWatcher) return;
  try {
    const stateSubDir = path.join(getEffectiveStateDir(), 'state');
    fs.mkdirSync(stateSubDir, { recursive: true });
    const sigFile = path.join(stateSubDir, 'reload.signal');
    if (fs.existsSync(sigFile)) {
      try { lastReloadSignalText = fs.readFileSync(sigFile, 'utf8'); } catch {}
    }
    reloadWatcher = fs.watch(stateSubDir, (_eventType, filename) => {
      if (filename && filename !== 'reload.signal') return;
      try {
        if (!fs.existsSync(sigFile)) return;
        const txt = fs.readFileSync(sigFile, 'utf8');
        if (!txt || txt === lastReloadSignalText) return;
        lastReloadSignalText = txt;
        getMeterSource(true);
        for (const wc of Array.from(activeLocalWebContents)) {
          if (!wc.isDestroyed?.() && isLocalHubOriginUrl(wc.getURL?.())) {
            void injectIntoWebContents(wc, { force: true, reloadSource: true });
          }
        }
      } catch {}
    });
    reloadWatcher.on?.('error', () => {
      try { reloadWatcher.close(); } catch {}
      reloadWatcher = null;
    });
    reloadWatcher.unref?.();
  } catch {}
}

let started = false;
exports.start = function start(options = {}) {
  if (options.stateDir) activeStateDir = options.stateDir;
  if (options.runtimeRoot && fs.existsSync(options.runtimeRoot)) {
    activeRuntimeRoot = options.runtimeRoot;
  }
  if (typeof options.onHealthy === 'function') {
    onHealthyCallback = options.onHealthy;
  }
  getMeterSource(true);
  registerIpcOnce();
  registerSessionPreloadOnce();
  startReloadSignalWatcher();

  if (started) return;
  started = true;

  try {
    if (app && typeof app.on === 'function') {
      app.on('web-contents-created', (_event, contents) => {
        try {
          if (bindWebContentsTarget(contents)) {
            void injectIntoWebContents(contents, { force: false });
          }
        } catch {}
      });
      app.on('browser-window-created', (_event, win) => {
        try {
          exports.installContextMeter(win);
        } catch {}
      });
    }
    if (electronWebContents && typeof electronWebContents.getAllWebContents === 'function') {
      for (const wc of electronWebContents.getAllWebContents()) {
        if (bindWebContentsTarget(wc)) {
          void injectIntoWebContents(wc, { force: true });
        }
      }
    }
  } catch {}
};

// Legacy direct-require fallback (if required directly without calling start())
try {
  if (app && typeof app.on === 'function' && !globalThis.__agcmLoaderBootstrapped) {
    if (typeof app.isReady === 'function' && app.isReady()) {
      exports.start();
    } else if (typeof app.once === 'function') {
      app.once('ready', () => exports.start());
    }
  }
} catch {}
