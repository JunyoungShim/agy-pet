import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';

export const DEFAULT_RELEASE_BASE_URL =
  'https://github.com/JunyoungShim/agy-pet/releases/latest/download';

export const MAX_BINARY_BYTES = 100 * 1024 * 1024;

function isLoopbackHost(hostname) {
  const h = String(hostname || '').toLowerCase();
  return h === '127.0.0.1' || h === 'localhost' || h === '::1' || h === '[::1]';
}

const PREBUILT_BINARIES = new Map([
  ['win32-x64', 'agy-pet-overlay-win32-x64.exe'],
  ['darwin-arm64', 'agy-pet-overlay-darwin-arm64'],
  ['darwin-x64', 'agy-pet-overlay-darwin-x64'],
  ['linux-x64', 'agy-pet-overlay-linux-x64'],
]);

const inFlightDownloads = new Map();

export function getPrebuiltBinaryName(platform = process.platform, arch = process.arch) {
  return PREBUILT_BINARIES.get(`${platform}-${arch}`) || null;
}

export function getReleaseDownloadUrl(
  platform = process.platform,
  arch = process.arch,
  baseUrl = process.env.AGY_PET_RELEASE_BASE_URL || DEFAULT_RELEASE_BASE_URL
) {
  const name = getPrebuiltBinaryName(platform, arch);
  if (!name) return null;
  const normalizedBase = String(baseUrl || DEFAULT_RELEASE_BASE_URL).replace(/\/+$/, '');
  return `${normalizedBase}/${name}`;
}

export function resolveOverlayBinary(pluginRoot, dataDir = '') {
  const ext = process.platform === 'win32' ? '.exe' : '';
  const platformName = `agy-pet-overlay-${process.platform}-${process.arch}${ext}`;
  const candidates = [
    path.join(pluginRoot, 'bin', platformName),
    path.join(pluginRoot, 'bin', `agy-pet-overlay${ext}`),
    ...(dataDir
      ? [
          path.join(dataDir, 'bin', platformName),
          path.join(dataDir, 'bin', `agy-pet-overlay${ext}`),
        ]
      : []),
    path.join(pluginRoot, 'overlay', 'build', 'bin', `agy-pet-overlay${ext}`),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function isWritableDir(dirPath) {
  try {
    fs.mkdirSync(dirPath, { recursive: true });
    fs.accessSync(dirPath, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

function resolveDownloadTargetPath(pluginRoot, dataDir, binaryName) {
  const pluginBinDir = path.join(pluginRoot, 'bin');
  if (isWritableDir(pluginBinDir)) {
    return path.join(pluginBinDir, binaryName);
  }
  if (dataDir) {
    const dataBinDir = path.join(dataDir, 'bin');
    if (isWritableDir(dataBinDir)) {
      return path.join(dataBinDir, binaryName);
    }
  }
  return null;
}

function downloadFile(urlString, destPath, options = {}) {
  const maxRedirects = Number.isInteger(options.maxRedirects) ? options.maxRedirects : 5;
  const timeoutMs = Number.isInteger(options.timeoutMs) ? options.timeoutMs : 30_000;
  const maxBytes = Number.isInteger(options.maxBytes) && options.maxBytes > 0 ? options.maxBytes : MAX_BINARY_BYTES;

  return new Promise((resolve, reject) => {
    const tmpPath = `${destPath}.tmp.${process.pid}.${Date.now()}`;
    let settled = false;
    const cleanupTmp = () => {
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {
        // ignore
      }
    };
    const fail = (err) => {
      if (settled) return;
      settled = true;
      cleanupTmp();
      reject(err);
    };
    const succeed = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const requestUrl = (currentUrl, redirectsLeft, wasHttps) => {
      let parsed;
      try {
        parsed = new URL(currentUrl);
      } catch (err) {
        fail(new Error(`Invalid download URL: ${currentUrl} (${err.message})`));
        return;
      }

      if (parsed.protocol === 'http:') {
        if (wasHttps) {
          fail(new Error(`Refusing insecure HTTPS-to-HTTP redirect: ${currentUrl}`));
          return;
        }
        if (!isLoopbackHost(parsed.hostname)) {
          fail(new Error(`Refusing plaintext HTTP download from non-loopback host: ${parsed.hostname}`));
          return;
        }
      } else if (parsed.protocol !== 'https:') {
        fail(new Error(`Unsupported URL protocol: ${parsed.protocol}`));
        return;
      }

      const client = parsed.protocol === 'http:' ? http : https;
      const currentIsHttps = parsed.protocol === 'https:';

      const req = client.get(
        parsed,
        {
          headers: {
            'User-Agent': 'agy-pet-plugin/0.1.0',
            Accept: 'application/octet-stream',
          },
        },
        (res) => {
          const status = res.statusCode || 0;
          if (status >= 300 && status < 400 && res.headers.location) {
            res.resume();
            if (redirectsLeft <= 0) {
              fail(new Error(`Too many redirects while downloading ${urlString}`));
              return;
            }
            const nextUrl = new URL(res.headers.location, parsed).toString();
            requestUrl(nextUrl, redirectsLeft - 1, currentIsHttps);
            return;
          }

          if (status !== 200) {
            res.resume();
            fail(new Error(`Failed to download overlay binary (HTTP ${status}) from ${currentUrl}`));
            return;
          }

          let bytesWritten = 0;
          let activeStream = null;
          const fileStream = fs.createWriteStream(tmpPath);
          activeStream = fileStream;
          const abortStream = (err) => {
            if (settled) return;
            res.unpipe(fileStream);
            res.destroy();
            if (activeStream && !activeStream.closed) {
              activeStream.once('close', () => fail(err));
              activeStream.destroy();
            } else {
              fail(err);
            }
          };
          res.on('data', (chunk) => {
            if (settled) return;
            bytesWritten += chunk.length;
            if (bytesWritten > maxBytes) {
              abortStream(
                new Error(`Overlay binary exceeded size limit (${maxBytes} bytes) from ${currentUrl}`)
              );
            }
          });
          res.on('error', (err) => {
            abortStream(err);
          });
          fileStream.on('error', (err) => {
            abortStream(err);
          });
          fileStream.on('finish', () => {
            if (settled) return;
            fileStream.close((closeErr) => {
              if (closeErr) {
                fail(closeErr);
                return;
              }
              if (bytesWritten === 0) {
                fail(new Error(`Downloaded overlay binary from ${currentUrl} was empty.`));
                return;
              }
              try {
                fs.renameSync(tmpPath, destPath);
                if (process.platform !== 'win32') {
                  fs.chmodSync(destPath, 0o755);
                }
                if (process.platform === 'darwin') {
                  try {
                    spawnSync('xattr', ['-d', 'com.apple.quarantine', destPath], { stdio: 'ignore' });
                  } catch {
                    // ignore if xattr unavailable
                  }
                }
                succeed({ destPath, bytesWritten });
              } catch (moveErr) {
                fail(moveErr);
              }
            });
          });
          res.pipe(fileStream);
        }
      );

      req.setTimeout(timeoutMs, () => {
        req.destroy(new Error(`Timed out after ${timeoutMs}ms downloading ${currentUrl}`));
      });
      req.on('error', (err) => {
        fail(err);
      });
    };

    requestUrl(urlString, maxRedirects, false);
  });
}

export async function ensureOverlayBinary(pluginRoot, dataDir = '', options = {}) {
  const existing = resolveOverlayBinary(pluginRoot, dataDir);
  if (existing) {
    return { ok: true, binary: existing, downloaded: false };
  }

  if (options.autoDownload === false || process.env.AGY_PET_NO_DOWNLOAD === '1') {
    return {
      ok: false,
      downloaded: false,
      error: `Overlay binary not found for ${process.platform}-${process.arch} under ${path.join(pluginRoot, 'bin')} (auto-download disabled).`,
    };
  }

  const platform = options.platform || process.platform;
  const arch = options.arch || process.arch;
  const binaryName = getPrebuiltBinaryName(platform, arch);
  const downloadUrl = getReleaseDownloadUrl(platform, arch, options.releaseBaseUrl);
  if (!binaryName || !downloadUrl) {
    return {
      ok: false,
      downloaded: false,
      error: `No prebuilt overlay binary is available for ${platform}-${arch}. Build from source using Wails v2.`,
    };
  }

  const destPath = resolveDownloadTargetPath(pluginRoot, dataDir, binaryName);
  if (!destPath) {
    return {
      ok: false,
      downloaded: false,
      error: `Cannot write overlay binary to ${path.join(pluginRoot, 'bin')} or ${dataDir ? path.join(dataDir, 'bin') : 'dataDir'}.`,
    };
  }

  let pending = inFlightDownloads.get(destPath);
  if (!pending) {
    pending = downloadFile(downloadUrl, destPath, options)
      .then(() => ({ ok: true, binary: destPath, downloaded: true }))
      .catch((err) => ({ ok: false, downloaded: false, error: err?.message || String(err) }))
      .finally(() => {
        inFlightDownloads.delete(destPath);
      });
    inFlightDownloads.set(destPath, pending);
  }

  return pending;
}

export function readOverlayPid(dataDir) {
  const pidPath = path.join(dataDir, 'overlay.pid');
  try {
    const raw = fs.readFileSync(pidPath, 'utf8').trim();
    const pid = Number(raw);
    if (!Number.isInteger(pid) || pid <= 0) return null;
    process.kill(pid, 0);
    return pid;
  } catch {
    return null;
  }
}

export function launchOverlay(pluginRoot, dataDir, options = {}) {
  const existingPid = readOverlayPid(dataDir);
  if (existingPid) {
    return { launched: false, alreadyRunning: true, pid: existingPid };
  }

  const binPath = options.binaryPath || resolveOverlayBinary(pluginRoot, dataDir);
  if (!binPath) {
    return {
      launched: false,
      alreadyRunning: false,
      error: `Overlay binary not found for ${process.platform}-${process.arch} under ${path.join(pluginRoot, 'bin')}.`,
    };
  }

  const assetsDir = path.join(pluginRoot, 'assets', 'pets');
  const args = ['--data-dir', dataDir, '--assets-dir', assetsDir];
  if (Number(options.parentPid) > 0) {
    args.push('--parent-pid', String(options.parentPid));
  }
  const child = spawn(binPath, args, {
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
  });
  child.unref();
  return { launched: true, alreadyRunning: false, pid: child.pid, binary: binPath };
}

export async function launchOverlayWithFallback(pluginRoot, dataDir, options = {}) {
  const existingPid = readOverlayPid(dataDir);
  if (existingPid) {
    return { launched: false, alreadyRunning: true, downloaded: false, pid: existingPid };
  }

  const ensured = await ensureOverlayBinary(pluginRoot, dataDir, options);
  if (!ensured.ok) {
    return {
      launched: false,
      alreadyRunning: false,
      downloaded: false,
      error: ensured.error,
    };
  }

  if (typeof options.shouldLaunch === 'function' && !options.shouldLaunch()) {
    return {
      launched: false,
      alreadyRunning: false,
      downloaded: ensured.downloaded,
      binary: ensured.binary,
      aborted: true,
    };
  }

  const res = launchOverlay(pluginRoot, dataDir, { ...options, binaryPath: ensured.binary });
  return { ...res, downloaded: ensured.downloaded };
}

export function stopOverlay(dataDir) {
  const pid = readOverlayPid(dataDir);
  const pidPath = path.join(dataDir, 'overlay.pid');
  if (!pid) {
    try {
      if (fs.existsSync(pidPath)) fs.unlinkSync(pidPath);
    } catch {
      // ignore
    }
    return { stopped: false, reason: 'not_running' };
  }
  try {
    process.kill(pid, 'SIGTERM');
  } catch {
    // ignore
  }
  try {
    if (fs.existsSync(pidPath)) fs.unlinkSync(pidPath);
  } catch {
    // ignore
  }
  return { stopped: true, pid };
}
