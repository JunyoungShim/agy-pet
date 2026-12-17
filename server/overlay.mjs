import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export function resolveOverlayBinary(pluginRoot) {
  const ext = process.platform === 'win32' ? '.exe' : '';
  const platformName = `agy-pet-overlay-${process.platform}-${process.arch}${ext}`;
  const candidates = [
    path.join(pluginRoot, 'bin', platformName),
    path.join(pluginRoot, 'bin', `agy-pet-overlay${ext}`),
    path.join(pluginRoot, 'overlay', 'build', 'bin', `agy-pet-overlay${ext}`),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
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

  const binPath = resolveOverlayBinary(pluginRoot);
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
