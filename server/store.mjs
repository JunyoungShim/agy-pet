import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DEFAULT_CONFIG = {
  petId: 'agy-arch',
  visible: true,
  autoLaunch: true,
  alwaysOnTop: true,
  scale: 2,
  showBubble: true,
  followCursor: true,
  petPickerCollapsed: false,
  language: 'auto',
  sleepAfterSec: 180,
  position: { x: -1, y: -1 },
};

const STATE_PRIORITY = {
  needs_input: 1,
  error: 2,
  working: 3,
  success: 4,
  idle: 5,
  sleeping: 6,
};

const SUCCESS_EXPIRE_MS = 30_000;
const ACTIVE_WINDOW_MS = 30 * 60_000;

/**
 * Resolve the persistent plugin data directory.
 */
export function resolveDataDir(explicitDir) {
  if (explicitDir && explicitDir.trim()) {
    return path.resolve(explicitDir.trim());
  }
  if (process.env.AGY_PET_DATA_DIR && process.env.AGY_PET_DATA_DIR.trim()) {
    return path.resolve(process.env.AGY_PET_DATA_DIR.trim());
  }
  return path.join(os.homedir(), '.gemini', 'config', 'plugin-data', 'agy-pet');
}

/**
 * Ensure directory exists.
 */
export function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

const ALLOWED_IMAGE_EXTS = new Set(['.png', '.webp', '.gif', '.jpg', '.jpeg']);
const STATE_NAME_RE = /^[a-z0-9_]+$/;
const SLEEP_BUFFER = new Int32Array(new SharedArrayBuffer(4));

function sleepSyncMs(ms) {
  try {
    Atomics.wait(SLEEP_BUFFER, 0, 0, ms);
  } catch {
    const start = Date.now();
    while (Date.now() - start < ms) {
      // fallback wait
    }
  }
}

/**
 * Atomically write JSON to disk with brief Windows file-lock retry.
 */
export function atomicWriteJson(filePath, data) {
  ensureDir(path.dirname(filePath));
  const tmpPath = `${filePath}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  const content = JSON.stringify(data, null, 2) + '\n';
  fs.writeFileSync(tmpPath, content, 'utf8');

  let lastErr = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      fs.renameSync(tmpPath, filePath);
      return;
    } catch (err) {
      lastErr = err;
      sleepSyncMs(15);
    }
  }
  try {
    fs.unlinkSync(tmpPath);
  } catch {
    // ignore cleanup error
  }
  throw lastErr;
}

/**
 * Safely read and parse a JSON file, returning fallback on missing or invalid JSON.
 */
export function readJsonSafe(filePath, fallback) {
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch {
    return fallback;
  }
}

export function readState(dataDir) {
  const statePath = path.join(dataDir, 'state.json');
  const data = readJsonSafe(statePath, null);
  if (!data || typeof data.conversations !== 'object') {
    return { version: 1, updatedAt: 0, conversations: {} };
  }
  return {
    version: data.version ?? 1,
    updatedAt: Number(data.updatedAt) || 0,
    conversations: data.conversations || {},
  };
}

export function writeState(dataDir, state) {
  const statePath = path.join(dataDir, 'state.json');
  atomicWriteJson(statePath, state);
}

export function localDateKey(nowMs = Date.now()) {
  const d = new Date(nowMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function readStats(dataDir) {
  const statsPath = path.join(dataDir, 'stats.json');
  const data = readJsonSafe(statsPath, null);
  if (!data || typeof data.days !== 'object') {
    return { version: 1, days: {} };
  }
  return {
    version: data.version ?? 1,
    days: data.days || {},
  };
}

export function writeStats(dataDir, stats) {
  const statsPath = path.join(dataDir, 'stats.json');
  atomicWriteJson(statsPath, stats);
}

export function recordHookStats(dataDir, payload, nowMs = Date.now()) {
  const stats = readStats(dataDir);
  const today = localDateKey(nowMs);
  const cutoffMs = nowMs - 14 * 24 * 60 * 60_000;
  const nextDays = {};

  for (const [key, val] of Object.entries(stats.days || {})) {
    const parsed = Date.parse(`${key}T00:00:00`);
    if (!Number.isNaN(parsed) && parsed >= cutoffMs - 24 * 60 * 60_000) {
      nextDays[key] = val;
    }
  }

  const day = nextDays[today] || {
    turns: 0,
    toolCalls: 0,
    errors: 0,
    activeMs: 0,
    lastActiveAt: 0,
    sessions: [],
    tools: {},
  };

  const convId = payload?.conversationId || 'default';
  const sessions = Array.isArray(day.sessions) ? day.sessions : [];
  if (!sessions.includes(convId)) {
    sessions.push(convId);
  }

  const event = payload?.hookEventName || '';
  if (event === 'PreInvocation' && Number(payload?.invocationNum) === 0) {
    day.turns = (Number(day.turns) || 0) + 1;
  } else if (event === 'PreToolUse') {
    day.toolCalls = (Number(day.toolCalls) || 0) + 1;
    const toolName = payload?.toolCall?.name || 'unknown';
    day.tools = day.tools && typeof day.tools === 'object' ? day.tools : {};
    day.tools[toolName] = (Number(day.tools[toolName]) || 0) + 1;
  } else if (event === 'PostToolUse' && payload?.error) {
    day.errors = (Number(day.errors) || 0) + 1;
  }

  const lastAt = Number(day.lastActiveAt) || 0;
  if (lastAt > 0 && nowMs > lastAt && nowMs - lastAt <= 120_000) {
    day.activeMs = (Number(day.activeMs) || 0) + (nowMs - lastAt);
  }
  day.lastActiveAt = nowMs;
  day.sessions = sessions;

  nextDays[today] = day;
  writeStats(dataDir, { version: 1, days: nextDays });
}

export function readConfig(dataDir) {
  const configPath = path.join(dataDir, 'config.json');
  const raw = readJsonSafe(configPath, {});
  return {
    ...DEFAULT_CONFIG,
    ...raw,
    position: {
      ...DEFAULT_CONFIG.position,
      ...(raw.position && typeof raw.position === 'object' ? raw.position : {}),
    },
  };
}

export function writeConfig(dataDir, patch) {
  const current = readConfig(dataDir);
  const next = {
    ...current,
    ...patch,
    position: {
      ...current.position,
      ...(patch.position && typeof patch.position === 'object' ? patch.position : {}),
    },
  };
  const configPath = path.join(dataDir, 'config.json');
  atomicWriteJson(configPath, next);
  return next;
}

/**
 * Compute effective pet state across recent conversations.
 * Priority: needs_input > error > working > success > idle > sleeping.
 */
export function computeEffectiveState(state, config, nowMs = Date.now()) {
  const sleepAfterMs = (Number(config?.sleepAfterSec) || DEFAULT_CONFIG.sleepAfterSec) * 1000;
  const conversations = state?.conversations || {};
  const candidates = [];

  for (const [convId, entry] of Object.entries(conversations)) {
    if (!entry || typeof entry !== 'object') continue;
    const updatedAt = Number(entry.updatedAt) || 0;
    const ageMs = nowMs - updatedAt;
    if (ageMs > ACTIVE_WINDOW_MS) continue;

    let effective = entry.state || 'idle';
    let detail = entry.detail || '';

    if (effective === 'success' && ageMs > SUCCESS_EXPIRE_MS) {
      effective = 'idle';
      detail = 'idle';
    }
    if (effective === 'idle' && ageMs > sleepAfterMs) {
      effective = 'sleeping';
      detail = 'sleeping';
    }

    candidates.push({
      conversationId: convId,
      state: effective,
      detail,
      lastTool: entry.lastTool || '',
      summary: effective === 'working' || effective === 'needs_input' ? entry.summary || '' : '',
      updatedAt,
      priority: STATE_PRIORITY[effective] ?? 99,
    });
  }

  if (candidates.length === 0) {
    const lastUpdated = Number(state?.updatedAt) || 0;
    const isSleeping = lastUpdated === 0 || nowMs - lastUpdated > sleepAfterMs;
    return {
      state: isSleeping ? 'sleeping' : 'idle',
      detail: isSleeping ? 'sleeping' : 'idle',
      lastTool: '',
      summary: '',
      activeCount: 0,
      updatedAt: lastUpdated,
    };
  }

  candidates.sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    return b.updatedAt - a.updatedAt;
  });

  const top = candidates[0];
  const activeCount = candidates.filter(
    (c) => c.state === 'working' || c.state === 'needs_input' || c.state === 'error'
  ).length;

  return {
    state: top.state,
    detail: top.detail,
    lastTool: top.lastTool,
    summary: top.summary,
    activeCount,
    updatedAt: top.updatedAt,
  };
}

function scanPetsDir(dirPath, source) {
  if (!fs.existsSync(dirPath)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const petDir = path.join(dirPath, entry.name);
    const manifestPath = path.join(petDir, 'pet.json');
    if (!fs.existsSync(manifestPath)) continue;
    const manifest = readJsonSafe(manifestPath, null);
    if (!manifest) continue;
    results.push({
      ...manifest,
      id: manifest.id || entry.name,
      name: manifest.name || entry.name,
      mode: manifest.mode || (manifest.states ? 'spritesheet' : 'single'),
      source,
      dir: petDir,
    });
  }
  return results;
}

/**
 * List built-in and custom pets. Custom pets override built-ins if IDs match.
 */
export function listPets(pluginRoot, dataDir) {
  const builtinDir = path.join(pluginRoot, 'assets', 'pets');
  const customDir = path.join(dataDir, 'pets');

  const map = new Map();
  for (const pet of scanPetsDir(builtinDir, 'builtin')) {
    map.set(pet.id, pet);
  }
  for (const pet of scanPetsDir(customDir, 'custom')) {
    map.set(pet.id, pet);
  }
  return Array.from(map.values());
}

/**
 * Sanitize pet ID to lowercase kebab-case.
 */
export function sanitizePetId(rawId) {
  const cleaned = String(rawId || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!cleaned) {
    throw new Error('Pet ID must contain at least one alphanumeric character.');
  }
  return cleaned;
}

/**
 * Add a custom pet to ${dataDir}/pets/<id>/.
 */
export function addCustomPet({
  dataDir,
  id,
  name,
  imagePath,
  mode = 'single',
  frameWidth = 64,
  frameHeight = 64,
  states,
}) {
  const safeId = sanitizePetId(id);
  const petDir = path.join(dataDir, 'pets', safeId);
  ensureDir(petDir);

  const manifest = {
    id: safeId,
    name: (name && String(name).trim()) || safeId,
    mode,
    frameWidth: Number(frameWidth) || 64,
    frameHeight: Number(frameHeight) || 64,
  };

  if (mode === 'single') {
    if (!imagePath || !fs.existsSync(imagePath)) {
      throw new Error(`Image file not found: ${imagePath}`);
    }
    const ext = (path.extname(imagePath) || '.png').toLowerCase();
    if (!ALLOWED_IMAGE_EXTS.has(ext)) {
      throw new Error(`Unsupported image extension: ${ext}`);
    }
    const targetName = `pet${ext}`;
    fs.copyFileSync(imagePath, path.join(petDir, targetName));
    manifest.image = targetName;
  } else if (mode === 'spritesheet') {
    if (!states || typeof states !== 'object') {
      throw new Error('spritesheet mode requires a states object.');
    }
    const copiedStates = {};
    for (const [stateName, spec] of Object.entries(states)) {
      if (!STATE_NAME_RE.test(stateName)) {
        throw new Error(`Invalid state name: ${stateName}`);
      }
      if (!spec || !spec.sprite || !fs.existsSync(spec.sprite)) {
        throw new Error(`Sprite file not found for state "${stateName}": ${spec?.sprite}`);
      }
      const ext = (path.extname(spec.sprite) || '.png').toLowerCase();
      if (!ALLOWED_IMAGE_EXTS.has(ext)) {
        throw new Error(`Unsupported image extension for state "${stateName}": ${ext}`);
      }
      const targetName = `${stateName}${ext}`;
      fs.copyFileSync(spec.sprite, path.join(petDir, targetName));
      copiedStates[stateName] = {
        sprite: targetName,
        frames: Number(spec.frames) || 1,
        fps: Number(spec.fps) || 4,
      };
    }
    manifest.states = copiedStates;
  } else {
    throw new Error(`Unsupported pet mode: ${mode}`);
  }

  atomicWriteJson(path.join(petDir, 'pet.json'), manifest);
  return {
    ...manifest,
    source: 'custom',
    dir: petDir,
  };
}
