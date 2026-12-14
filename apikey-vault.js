'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const VAULT_SCHEMA_VERSION = 1;
const MAX_VAULT_ITEMS = 16;
const MAX_LABEL_LENGTH = 32;

function getDefaultCryptoAdapter() {
  try {
    const electron = require('electron');
    const safeStorage = electron && electron.safeStorage;
    if (safeStorage && typeof safeStorage.isEncryptionAvailable === 'function') {
      return {
        isAvailable: () => {
          try {
            if (!safeStorage.isEncryptionAvailable()) return false;
            // Reject Electron's unprotected Linux basic_text backend (hardcoded password).
            if (typeof safeStorage.getSelectedStorageBackend === 'function') {
              const backend = String(safeStorage.getSelectedStorageBackend() || '').toLowerCase();
              if (backend === 'basic_text' || backend === 'unknown') return false;
            }
            return true;
          } catch {
            return false;
          }
        },
        encryptString: plain => safeStorage.encryptString(String(plain)),
        decryptString: buf => safeStorage.decryptString(Buffer.isBuffer(buf) ? buf : Buffer.from(buf))
      };
    }
  } catch {}
  return {
    isAvailable: () => false,
    encryptString: () => { throw new Error('当前环境不支持系统级加密存储'); },
    decryptString: () => { throw new Error('当前环境不支持系统级加密存储'); }
  };
}

function getVaultFilePath(stateDir) {
  return path.join(stateDir, 'state', 'apikey-vault.json');
}

function sanitizeLabel(label) {
  const clean = String(label ?? '').replace(/[\r\n\t]+/g, ' ').trim();
  return clean.slice(0, MAX_LABEL_LENGTH);
}

function validateRawApiKey(rawKey) {
  if (typeof rawKey !== 'string') return { ok: false, error: '请输入有效的 API Key' };
  const trimmed = rawKey.trim();
  if (!trimmed) return { ok: false, error: 'API Key 不能为空' };
  if (trimmed.length < 12 || trimmed.length > 256) {
    return { ok: false, error: 'API Key 长度异常（需 12–256 位非空字符）' };
  }
  if (/[\s\x00-\x1f\x7f]/.test(trimmed)) {
    return { ok: false, error: 'API Key 不能包含空白或控制字符' };
  }
  if (/[^\x21-\x7e]/.test(trimmed)) {
    return { ok: false, error: 'API Key 仅支持可见 ASCII 字符' };
  }
  return { ok: true, key: trimmed };
}

function computeVaultItemId(key) {
  return 'vk_' + crypto.createHash('sha256').update(String(key), 'utf8').digest('hex').slice(0, 12);
}

function extractTail4(key) {
  const safe = String(key || '').replace(/[^a-zA-Z0-9_-]/g, '');
  return safe.slice(-4) || String(key || '').slice(-4);
}

function formatDisplayMask(tail4, suffixHint = '') {
  const tail = String(suffixHint || tail4 || '').trim();
  return tail ? `•••${tail}` : '已存 Key';
}

function normalizeStoredItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = typeof raw.id === 'string' && /^vk_[a-f0-9]{12}$/.test(raw.id) ? raw.id : '';
  const cipherBase64 = typeof raw.cipherBase64 === 'string' && raw.cipherBase64.length > 0 ? raw.cipherBase64 : '';
  if (!id || !cipherBase64) return null;
  const keyLength = Math.max(0, Number(raw.keyLength) || 0);
  const tail4 = typeof raw.tail4 === 'string' ? raw.tail4.replace(/[^a-zA-Z0-9_-]/g, '').slice(-8) : '';
  const hostSlotId = typeof raw.hostSlotId === 'string' ? raw.hostSlotId.slice(0, 48) : '';
  return {
    id,
    label: sanitizeLabel(raw.label),
    keyLength,
    tail4,
    hostSlotId,
    cipherBase64,
    createdAt: Number.isFinite(Number(raw.createdAt)) ? Number(raw.createdAt) : 0,
    updatedAt: Number.isFinite(Number(raw.updatedAt)) ? Number(raw.updatedAt) : 0,
    lastUsedAt: Number.isFinite(Number(raw.lastUsedAt)) ? Number(raw.lastUsedAt) : 0
  };
}

function toPublicItem(item) {
  return {
    id: item.id,
    label: item.label || '',
    keyLength: item.keyLength,
    tail4: item.tail4,
    hostSlotId: item.hostSlotId || '',
    displayMask: formatDisplayMask(item.tail4),
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    lastUsedAt: item.lastUsedAt
  };
}

function doesVaultItemMatchHostStatus(item, apiKeyStatus) {
  if (!item || !apiKeyStatus || !apiKeyStatus.hasSavedKey) return false;
  const hostLen = Math.max(0, Number(apiKeyStatus.savedKeyLength) || 0);
  const hostSuffix = typeof apiKeyStatus.savedKeySuffix === 'string' ? apiKeyStatus.savedKeySuffix.trim() : '';
  if (hostLen > 0 && item.keyLength > 0 && item.keyLength !== hostLen) return false;
  if (hostSuffix && item.tail4) {
    return item.tail4.endsWith(hostSuffix) || hostSuffix.endsWith(item.tail4);
  }
  return false;
}

function resolveUniqueMatchedVaultItem(items, apiKeyStatus, selectedVaultId = '') {
  if (!Array.isArray(items) || items.length === 0 || !apiKeyStatus?.hasSavedKey) {
    return { item: null, ambiguous: false };
  }
  const matches = items.filter(it => doesVaultItemMatchHostStatus(it, apiKeyStatus));
  if (matches.length === 0) return { item: null, ambiguous: false };
  if (selectedVaultId) {
    const exact = matches.find(it => it.id === selectedVaultId);
    if (exact) return { item: exact, ambiguous: false };
  }
  if (matches.length === 1) return { item: matches[0], ambiguous: false };
  return { item: null, ambiguous: true };
}

function createApiKeyVault(options = {}) {
  const getStateDir = typeof options.getStateDir === 'function'
    ? options.getStateDir
    : () => String(options.stateDir || '');
  const cryptoAdapter = options.cryptoAdapter || getDefaultCryptoAdapter();

  function isEncryptionAvailable() {
    try { return Boolean(cryptoAdapter.isAvailable()); } catch { return false; }
  }

  function readRawStore() {
    const dir = getStateDir();
    if (!dir) {
      return { ok: false, error: '无法定位本地状态目录', store: { version: VAULT_SCHEMA_VERSION, selectedVaultId: '', items: [] } };
    }
    const fp = getVaultFilePath(dir);
    if (!fs.existsSync(fp)) {
      return { ok: true, store: { version: VAULT_SCHEMA_VERSION, selectedVaultId: '', items: [] } };
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(fp, 'utf8'));
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.items)) {
        return {
          ok: false,
          error: '本地 Key 保险箱格式损坏，为避免数据丢失已暂停写入',
          store: { version: VAULT_SCHEMA_VERSION, selectedVaultId: '', items: [] }
        };
      }
      const items = [];
      const seen = new Set();
      for (const entry of parsed.items) {
        const norm = normalizeStoredItem(entry);
        if (!norm || seen.has(norm.id)) continue;
        seen.add(norm.id);
        items.push(norm);
        if (items.length >= MAX_VAULT_ITEMS) break;
      }
      const rawSel = typeof parsed.selectedVaultId === 'string' ? parsed.selectedVaultId : '';
      const selectedVaultId = items.some(it => it.id === rawSel) ? rawSel : '';
      return { ok: true, store: { version: VAULT_SCHEMA_VERSION, selectedVaultId, items } };
    } catch {
      return {
        ok: false,
        error: '本地 Key 保险箱读取或解析失败，为避免覆盖原数据已暂停写入',
        store: { version: VAULT_SCHEMA_VERSION, selectedVaultId: '', items: [] }
      };
    }
  }

  function writeRawStore(store) {
    const dir = getStateDir();
    if (!dir) throw new Error('无法定位本地状态目录');
    const fp = getVaultFilePath(dir);
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    const tmp = `${fp}.tmp-${process.pid}-${Date.now()}`;
    const items = (store.items || []).slice(0, MAX_VAULT_ITEMS);
    const sel = items.some(it => it.id === store.selectedVaultId) ? store.selectedVaultId : '';
    const payload = JSON.stringify({
      version: VAULT_SCHEMA_VERSION,
      selectedVaultId: sel,
      items
    }, null, 2);
    fs.writeFileSync(tmp, payload, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, fp);
  }

  function listPublicItems() {
    const loaded = readRawStore();
    return {
      encryptionAvailable: isEncryptionAvailable(),
      selectedVaultId: loaded.ok ? (loaded.store.selectedVaultId || '') : '',
      items: loaded.ok ? loaded.store.items.map(toPublicItem) : [],
      ...(loaded.ok ? {} : { readError: loaded.error })
    };
  }

  function saveKey({ apiKey, label = '', hostSlotId = '' } = {}) {
    if (!isEncryptionAvailable()) {
      return {
        ok: false,
        error: '当前系统不支持受保护的本地加密存储（DPAPI/Keychain/SecretService），已拒绝明文落盘'
      };
    }
    const loaded = readRawStore();
    if (!loaded.ok) return { ok: false, error: loaded.error };
    const valid = validateRawApiKey(apiKey);
    if (!valid.ok) return { ok: false, error: valid.error };

    let encrypted;
    try {
      encrypted = cryptoAdapter.encryptString(valid.key);
    } catch {
      return { ok: false, error: '系统加密接口调用失败，未保存 Key' };
    }
    const cipherBuf = Buffer.isBuffer(encrypted) ? encrypted : Buffer.from(encrypted);
    if (!cipherBuf.length) {
      return { ok: false, error: '加密结果为空，未保存 Key' };
    }

    const store = loaded.store;
    const id = computeVaultItemId(valid.key);
    const now = Date.now();
    const tail4 = extractTail4(valid.key);
    const cleanLabel = sanitizeLabel(label);
    const cleanHostSlot = typeof hostSlotId === 'string' ? hostSlotId.slice(0, 48) : '';

    const idx = store.items.findIndex(it => it.id === id);
    let saved;
    if (idx >= 0) {
      const prev = store.items[idx];
      saved = {
        ...prev,
        label: cleanLabel || prev.label,
        keyLength: valid.key.length,
        tail4,
        hostSlotId: cleanHostSlot || prev.hostSlotId || '',
        cipherBase64: cipherBuf.toString('base64'),
        updatedAt: now
      };
      store.items[idx] = saved;
    } else {
      if (store.items.length >= MAX_VAULT_ITEMS) {
        return { ok: false, error: `本地 Key 保险箱最多保存 ${MAX_VAULT_ITEMS} 把 Key` };
      }
      saved = {
        id,
        label: cleanLabel,
        keyLength: valid.key.length,
        tail4,
        hostSlotId: cleanHostSlot,
        cipherBase64: cipherBuf.toString('base64'),
        createdAt: now,
        updatedAt: now,
        lastUsedAt: 0
      };
      store.items.push(saved);
    }
    writeRawStore(store);
    return {
      ok: true,
      item: toPublicItem(saved),
      selectedVaultId: store.selectedVaultId || '',
      items: store.items.map(toPublicItem),
      encryptionAvailable: true
    };
  }

  function renameKey(id, label) {
    const loaded = readRawStore();
    if (!loaded.ok) return { ok: false, error: loaded.error };
    const store = loaded.store;
    const idx = store.items.findIndex(it => it.id === id);
    if (idx < 0) return { ok: false, error: '未找到指定 Key 条目' };
    store.items[idx] = {
      ...store.items[idx],
      label: sanitizeLabel(label),
      updatedAt: Date.now()
    };
    writeRawStore(store);
    return {
      ok: true,
      item: toPublicItem(store.items[idx]),
      selectedVaultId: store.selectedVaultId || '',
      items: store.items.map(toPublicItem),
      encryptionAvailable: isEncryptionAvailable()
    };
  }

  function removeKey(id) {
    const loaded = readRawStore();
    if (!loaded.ok) return { ok: false, error: loaded.error };
    const store = loaded.store;
    const next = store.items.filter(it => it.id !== id);
    if (next.length === store.items.length) {
      return { ok: false, error: '未找到指定 Key 条目' };
    }
    store.items = next;
    if (store.selectedVaultId === id) store.selectedVaultId = '';
    writeRawStore(store);
    return {
      ok: true,
      selectedVaultId: store.selectedVaultId || '',
      items: store.items.map(toPublicItem),
      encryptionAvailable: isEncryptionAvailable()
    };
  }

  function setSelectedVaultId(id) {
    const loaded = readRawStore();
    if (!loaded.ok) return false;
    const store = loaded.store;
    const nextSel = (typeof id === 'string' && store.items.some(it => it.id === id)) ? id : '';
    if (store.selectedVaultId === nextSel) return false;
    store.selectedVaultId = nextSel;
    writeRawStore(store);
    return true;
  }

  function bindHostSlot(id, hostSlotId, touchLastUsed = false) {
    if (!id) return null;
    const loaded = readRawStore();
    if (!loaded.ok) return null;
    const store = loaded.store;
    const idx = store.items.findIndex(it => it.id === id);
    if (idx < 0) return null;
    const now = Date.now();
    const next = { ...store.items[idx] };
    let mutated = false;
    if (typeof hostSlotId === 'string' && hostSlotId && next.hostSlotId !== hostSlotId) {
      next.hostSlotId = hostSlotId.slice(0, 48);
      mutated = true;
    }
    if (touchLastUsed) {
      next.lastUsedAt = now;
      if (store.selectedVaultId !== id) store.selectedVaultId = id;
      mutated = true;
    }
    if (mutated) {
      next.updatedAt = now;
      store.items[idx] = next;
      writeRawStore(store);
    }
    return toPublicItem(next);
  }

  function decryptKeyForMainProcess(id) {
    if (!isEncryptionAvailable()) {
      return { ok: false, error: '当前系统不支持解密本地加密 Key' };
    }
    const loaded = readRawStore();
    if (!loaded.ok) return { ok: false, error: loaded.error };
    const item = loaded.store.items.find(it => it.id === id);
    if (!item) return { ok: false, error: '未找到指定 Key 条目' };
    try {
      const buf = Buffer.from(item.cipherBase64, 'base64');
      const plain = String(cryptoAdapter.decryptString(buf) || '').trim();
      if (!plain) return { ok: false, error: '解密结果为空，请重新录入该 Key' };
      return { ok: true, key: plain, item: toPublicItem(item) };
    } catch {
      return { ok: false, error: '本地密文解密失败（可能系统账户变更），请重新录入该 Key' };
    }
  }

  return {
    isEncryptionAvailable,
    listPublicItems,
    saveKey,
    renameKey,
    removeKey,
    setSelectedVaultId,
    bindHostSlot,
    decryptKeyForMainProcess
  };
}

module.exports = {
  VAULT_SCHEMA_VERSION,
  MAX_VAULT_ITEMS,
  validateRawApiKey,
  computeVaultItemId,
  doesVaultItemMatchHostStatus,
  resolveUniqueMatchedVaultItem,
  createApiKeyVault
};
