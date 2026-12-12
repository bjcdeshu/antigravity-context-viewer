'use strict';
process.noAsar = true;

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { loadAsarEngine, getStateDir } = require('./asar-engine');
const { isRemotePageTarget } = require('./local-api');
const { unpatchAsarEntry, inspectAsarStatus } = require('./asar-patch');

const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

function canRecoverDriftedMeterArchive(installedPath, backupPath) {
  try {
    if (!installedPath || !backupPath || !fs.existsSync(installedPath) || !fs.existsSync(backupPath)) return false;
    const asar = loadAsarEngine();
    const utilsSrc = asar.extractFile(installedPath, 'dist/utils.js').toString('utf8');
    if (!utilsSrc.includes('installContextMeter')) return false;
    const installedPkg = JSON.parse(asar.extractFile(installedPath, 'package.json').toString('utf8'));
    const backupPkg = JSON.parse(asar.extractFile(backupPath, 'package.json').toString('utf8'));
    return Boolean(installedPkg?.version && installedPkg.version === backupPkg?.version);
  } catch {
    return false;
  }
}

async function tryHotDispose() {
  try {
    const appData = process.env.APPDATA || (process.platform === 'darwin'
      ? path.join(os.homedir(), 'Library', 'Application Support')
      : path.join(os.homedir(), '.config'));
    const portFile = path.join(appData, 'Antigravity', 'DevToolsActivePort');
    if (!fs.existsSync(portFile)) return false;
    const port = Number(fs.readFileSync(portFile, 'utf8').split(/\r?\n/)[0]);
    if (!port) return false;
    const pages = await new Promise((resolve, reject) => {
      const req = http.get(`http://127.0.0.1:${port}/json/list`, res => {
        let body = '';
        res.on('data', c => body += c);
        res.on('end', () => { try { resolve(JSON.parse(body)); } catch (e) { reject(e); } });
      });
      req.setTimeout(2500, () => req.destroy(new Error('timeout')));
      req.on('error', reject);
    });
    const targets = pages.filter(
      p => p.type === 'page' && /^https?:\/\/127\.0\.0\.1:\d+\//.test(p.url) && !isRemotePageTarget(p)
    );
    for (const target of targets) {
      const ws = new WebSocket(target.webSocketDebuggerUrl);
      await new Promise((resolve, reject) => {
        ws.addEventListener('open', resolve, { once: true });
        ws.addEventListener('error', reject, { once: true });
      });
      ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: 'window.__AGContextMeter?.dispose()' } }));
      await new Promise(r => setTimeout(r, 100));
      ws.close();
    }
    return targets.length > 0;
  } catch {
    return false;
  }
}

async function restore(options = {}) {
  const stateDir = getStateDir();
  const stateManifest = path.join(stateDir, 'installation.json');
  const localManifest = path.join(__dirname, 'installation.json');
  const manifestPath = fs.existsSync(stateManifest) ? stateManifest : localManifest;
  const configPath = path.join(stateDir, 'config.json');

  const markDisabledInConfig = () => {
    if (!fs.existsSync(configPath)) return;
    try {
      const cfg = JSON.parse(fs.readFileSync(configPath, 'utf8')) || {};
      cfg.disabled = true;
      cfg.updatedAt = new Date().toISOString();
      fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2));
    } catch {}
  };

  if (options.asarPath) {
    const undoFilePath = path.join(stateDir, 'state', 'asar-undo.json');
    const res = unpatchAsarEntry({ asarPath: options.asarPath, undoFilePath });
    markDisabledInConfig();
    await tryHotDispose();
    return { restored: options.asarPath, mode: res.mode, elapsedMs: res.elapsedMs };
  }

  if (!fs.existsSync(manifestPath)) {
    throw new Error('installation.json not found; nothing to restore.');
  }
  const info = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  // v3.2+ single-line hook restore (byte-exact undo in <5ms, or semantic hook strip)
  if (info.patchArchitecture === 'v3.2-hook' || (!info.backup && info.installed)) {
    const undoFilePath = info.undoFilePath || path.join(stateDir, 'state', 'asar-undo.json');
    const res = unpatchAsarEntry({ asarPath: info.installed, undoFilePath });
    markDisabledInConfig();
    await tryHotDispose();
    return { restored: info.installed, mode: res.mode, elapsedMs: res.elapsedMs };
  }

  // Legacy <= v3.1 full-ASAR backup restore
  // First check if the installed archive was subsequently upgraded to v3.2 hook without legacy utils patch
  try {
    const st = inspectAsarStatus(info.installed);
    if (st.hooked && !st.hasLegacyUtilsPatch) {
      const undoFilePath = path.join(stateDir, 'state', 'asar-undo.json');
      const res = unpatchAsarEntry({ asarPath: info.installed, undoFilePath });
      markDisabledInConfig();
      await tryHotDispose();
      return { restored: info.installed, mode: res.mode, elapsedMs: res.elapsedMs };
    }
  } catch {}

  const previous = process.argv.includes('--previous');
  const backup = previous ? info.previousInstalledBackup : info.backup;
  const expected = previous ? info.previousInstalledSha256 : info.originalSha256;
  if (!backup || !fs.existsSync(backup) || sha(backup) !== expected) {
    throw new Error('Backup checksum mismatch; refusing restore');
  }
  if (sha(info.installed) !== info.patchedSha256 && !canRecoverDriftedMeterArchive(info.installed, backup)) {
    throw new Error('Installed app has changed (possibly updated); refusing to overwrite');
  }
  try {
    fs.copyFileSync(backup, info.installed);
  } catch (err) {
    if (err.code === 'EBUSY' || err.code === 'EPERM') {
      throw new Error(`无法还原目标文件 (${info.installed})：文件正被运行中的 Antigravity 锁定。请先完全退出 Antigravity 客户端后再运行！`);
    }
    throw err;
  }
  markDisabledInConfig();
  await tryHotDispose();
  return { restored: info.installed, fromBackup: backup };
}

if (require.main === module) {
  restore()
    .then(() => console.log('Restored the exact pre-meter archive. Fully restart Antigravity for the change to take effect.'))
    .catch(error => {
      console.error(error.message);
      process.exitCode = 1;
    });
}

module.exports = { restore, tryHotDispose, canRecoverDriftedMeterArchive };
