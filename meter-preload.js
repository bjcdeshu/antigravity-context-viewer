'use strict';
// External preload registered on `session.defaultSession` via `registerPreloadScript({ type: 'frame' })`.
// Sandbox-safe: imports ONLY `electron` and exposes narrow read-only Context Meter IPC strictly in local Hub main frames.

try {
  const { contextBridge, ipcRenderer } = require('electron');
  const argv = Array.isArray(process.argv) ? process.argv : [];
  const isSshWindow = argv.some(a => a === '--agy-backend=ssh' || String(a).startsWith('--agy-backend=ssh'));
  const isMainFrame = process.isMainFrame !== false;
  const loc = typeof globalThis.location === 'object' && globalThis.location ? globalThis.location : null;
  const isLocalHubOrigin = Boolean(
    loc &&
    (loc.protocol === 'https:' || loc.protocol === 'http:') &&
    loc.hostname === '127.0.0.1' &&
    Boolean(loc.port)
  );

  if (isMainFrame && !isSshWindow && isLocalHubOrigin && contextBridge && ipcRenderer) {
    try {
      contextBridge.exposeInMainWorld('contextMeterAPI', {
        scan: (id, force) => ipcRenderer.invoke('context-meter:scan', id, force === true),
        getTokenHistory: force => ipcRenderer.invoke('context-meter:token-history', force === true),
        getQuotaStatus: force => ipcRenderer.invoke('context-meter:quota-status', force === true),
        listAccountQuotas: () => ipcRenderer.invoke('context-meter:account-quotas', 'list'),
        removeAccountQuota: payload => ipcRenderer.invoke('context-meter:account-quotas', 'remove', typeof payload === 'string' ? { email: payload } : (payload || {})),
        getApiKeyLedgers: () => ipcRenderer.invoke('context-meter:apikey-ledger', 'get'),
        saveApiKeyLedgers: store => ipcRenderer.invoke('context-meter:apikey-ledger', 'set', store),
        anchorApiKeyLedger: payload => ipcRenderer.invoke('context-meter:apikey-ledger', 'anchor', payload),
        configureTeamLedger: payload => ipcRenderer.invoke('context-meter:apikey-ledger', 'configure-team', payload),
        recordTeamExhausted: payload => ipcRenderer.invoke('context-meter:apikey-ledger', 'record-team-exhausted', payload),
        clearApiKeyLedger: slotId => ipcRenderer.invoke('context-meter:apikey-ledger', 'clear', { slotId }),
        setApiKeyLedgerHidden: (slotId, hidden) => ipcRenderer.invoke('context-meter:apikey-ledger', 'set-hidden', { slotId, hidden: Boolean(hidden) }),
        reportLiveGeminiTurns: (convId, rows) => ipcRenderer.invoke('context-meter:apikey-ledger', 'report-live-turns', { convId, rows }),
        listApiKeyVault: () => ipcRenderer.invoke('context-meter:apikey-vault', 'list'),
        addApiKeyToVault: payload => ipcRenderer.invoke('context-meter:apikey-vault', 'add', payload),
        renameApiKeyInVault: (id, label) => ipcRenderer.invoke('context-meter:apikey-vault', 'rename', { id, label }),
        removeApiKeyFromVault: id => ipcRenderer.invoke('context-meter:apikey-vault', 'remove', { id }),
        activateVaultApiKey: id => ipcRenderer.invoke('context-meter:apikey-vault', 'activate', { id }),
        switchToSubscription: () => ipcRenderer.invoke('context-meter:apikey-vault', 'switch-subscription'),
        relaunchApp: () => ipcRenderer.invoke('app:relaunch'),
        pollMetadata: (id, offset) => ipcRenderer.invoke('context-meter:poll-metadata', id, Number(offset) || 0),
        syncOverlay: opts => ipcRenderer.invoke('context-meter:sync-overlay', opts)
      });
    } catch {
      // Ignore duplicate exposeInMainWorld if legacy preload patch was also present.
    }
  }
} catch {}
