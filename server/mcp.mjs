import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import {
  addCustomPet,
  computeEffectiveState,
  ensureDir,
  listPets,
  readConfig,
  readState,
  resolveDataDir,
  writeConfig,
} from './store.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function parseArgs(argv) {
  let dataDir = '';
  let pluginRoot = path.resolve(__dirname, '..');
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--data-dir' && argv[i + 1]) {
      dataDir = argv[++i];
    } else if (arg.startsWith('--data-dir=')) {
      dataDir = arg.slice('--data-dir='.length);
    } else if (arg === '--plugin-root' && argv[i + 1]) {
      pluginRoot = path.resolve(argv[++i]);
    } else if (arg.startsWith('--plugin-root=')) {
      pluginRoot = path.resolve(arg.slice('--plugin-root='.length));
    }
  }
  return {
    dataDir: resolveDataDir(dataDir),
    pluginRoot,
  };
}

const { dataDir: DATA_DIR, pluginRoot: PLUGIN_ROOT } = parseArgs(process.argv.slice(2));
ensureDir(DATA_DIR);

function resolveOverlayBinary() {
  const ext = process.platform === 'win32' ? '.exe' : '';
  const platformName = `agy-pet-overlay-${process.platform}-${process.arch}${ext}`;
  const candidates = [
    path.join(PLUGIN_ROOT, 'bin', platformName),
    path.join(PLUGIN_ROOT, 'bin', `agy-pet-overlay${ext}`),
    path.join(PLUGIN_ROOT, 'overlay', 'build', 'bin', `agy-pet-overlay${ext}`),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function readOverlayPid() {
  const pidPath = path.join(DATA_DIR, 'overlay.pid');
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

function launchOverlay() {
  const existingPid = readOverlayPid();
  if (existingPid) {
    return { launched: false, alreadyRunning: true, pid: existingPid };
  }

  const binPath = resolveOverlayBinary();
  if (!binPath) {
    return {
      launched: false,
      alreadyRunning: false,
      error: `Overlay binary not found for ${process.platform}-${process.arch} under ${path.join(PLUGIN_ROOT, 'bin')}.`,
    };
  }

  const assetsDir = path.join(PLUGIN_ROOT, 'assets', 'pets');
  const child = spawn(binPath, ['--data-dir', DATA_DIR, '--assets-dir', assetsDir], {
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
  });
  child.unref();
  return { launched: true, alreadyRunning: false, pid: child.pid, binary: binPath };
}

function stopOverlay() {
  const pid = readOverlayPid();
  const pidPath = path.join(DATA_DIR, 'overlay.pid');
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

const TOOLS = [
  {
    name: 'pet_show',
    description: 'Show the floating desktop pet overlay and enable visibility.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'pet_hide',
    description: 'Hide/close the floating desktop pet overlay.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'pet_status',
    description: 'Get the current pet state, active pet, configuration, and overlay status.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'pet_list',
    description: 'List all built-in and custom pets available.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'pet_select',
    description: 'Switch the active pet by ID (e.g., pixel-bot, pixel-cat, pixel-slime, or custom ID).',
    inputSchema: {
      type: 'object',
      properties: {
        petId: { type: 'string', description: 'ID of the pet to select.' },
      },
      required: ['petId'],
      additionalProperties: false,
    },
  },
  {
    name: 'pet_config',
    description: 'Update pet overlay preferences such as scale, speech bubble, alwaysOnTop, or sleep timeout.',
    inputSchema: {
      type: 'object',
      properties: {
        scale: { type: 'number', enum: [1, 2, 3], description: 'Pixel scale multiplier (1, 2, or 3).' },
        showBubble: { type: 'boolean', description: 'Show status speech bubble above pet.' },
        alwaysOnTop: { type: 'boolean', description: 'Keep floating window above other windows.' },
        sleepAfterSec: { type: 'number', description: 'Seconds of inactivity before pet sleeps.' },
        autoLaunch: { type: 'boolean', description: 'Auto-launch overlay when MCP server starts.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'pet_add_custom',
    description: 'Register a custom pet in PLUGIN_DATA/pets/<id>/ using a single PNG or state spritesheets.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Unique lowercase kebab-case pet ID.' },
        name: { type: 'string', description: 'Display name of the pet.' },
        mode: { type: 'string', enum: ['single', 'spritesheet'], default: 'single' },
        imagePath: { type: 'string', description: 'Absolute path to PNG image (required for mode=single).' },
        frameWidth: { type: 'number', default: 64 },
        frameHeight: { type: 'number', default: 64 },
        states: {
          type: 'object',
          description: 'State-to-sprite map for spritesheet mode.',
        },
        select: { type: 'boolean', default: true, description: 'Switch to this pet immediately.' },
      },
      required: ['id', 'name'],
      additionalProperties: false,
    },
  },
];

function okResult(payload) {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
  };
}

function errResult(message) {
  return {
    isError: true,
    content: [{ type: 'text', text: String(message) }],
  };
}

function handleToolCall(name, args = {}) {
  switch (name) {
    case 'pet_show': {
      writeConfig(DATA_DIR, { visible: true });
      const launch = launchOverlay();
      return okResult({ visible: true, ...launch });
    }

    case 'pet_hide': {
      writeConfig(DATA_DIR, { visible: false });
      const stopped = stopOverlay();
      return okResult({ visible: false, ...stopped });
    }

    case 'pet_status': {
      const config = readConfig(DATA_DIR);
      const state = readState(DATA_DIR);
      const effective = computeEffectiveState(state, config);
      const overlayPid = readOverlayPid();
      return okResult({
        effective,
        config,
        overlayRunning: Boolean(overlayPid),
        overlayPid,
        dataDir: DATA_DIR,
      });
    }

    case 'pet_list': {
      const config = readConfig(DATA_DIR);
      const pets = listPets(PLUGIN_ROOT, DATA_DIR).map((p) => ({
        id: p.id,
        name: p.name,
        mode: p.mode,
        source: p.source,
        active: p.id === config.petId,
      }));
      return okResult({ activePetId: config.petId, pets });
    }

    case 'pet_select': {
      const pets = listPets(PLUGIN_ROOT, DATA_DIR);
      const found = pets.find((p) => p.id === args.petId);
      if (!found) {
        return errResult(`Pet "${args.petId}" not found. Available: ${pets.map((p) => p.id).join(', ')}`);
      }
      const next = writeConfig(DATA_DIR, { petId: found.id });
      return okResult({ selected: found.id, name: found.name, config: next });
    }

    case 'pet_config': {
      const patch = {};
      if (args.scale !== undefined) patch.scale = Number(args.scale);
      if (args.showBubble !== undefined) patch.showBubble = Boolean(args.showBubble);
      if (args.alwaysOnTop !== undefined) patch.alwaysOnTop = Boolean(args.alwaysOnTop);
      if (args.sleepAfterSec !== undefined) patch.sleepAfterSec = Math.max(10, Number(args.sleepAfterSec));
      if (args.autoLaunch !== undefined) patch.autoLaunch = Boolean(args.autoLaunch);
      const next = writeConfig(DATA_DIR, patch);
      return okResult({ config: next });
    }

    case 'pet_add_custom': {
      const created = addCustomPet({
        dataDir: DATA_DIR,
        id: args.id,
        name: args.name,
        mode: args.mode || 'single',
        imagePath: args.imagePath,
        frameWidth: args.frameWidth || 64,
        frameHeight: args.frameHeight || 64,
        states: args.states,
      });
      const shouldSelect = args.select !== false;
      if (shouldSelect) {
        writeConfig(DATA_DIR, { petId: created.id });
      }
      return okResult({ created, selected: shouldSelect });
    }

    default:
      return errResult(`Unknown tool: ${name}`);
  }
}

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

function handleMessage(msg) {
  if (!msg || typeof msg !== 'object') return;
  const { id, method, params } = msg;

  // Notifications have no id
  if (id === undefined || id === null) {
    return;
  }

  switch (method) {
    case 'initialize': {
      // Auto-launch overlay if configured
      const cfg = readConfig(DATA_DIR);
      if (cfg.visible && cfg.autoLaunch) {
        launchOverlay();
      }
      send({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: params?.protocolVersion || '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'agy-pet', version: '0.1.0' },
        },
      });
      break;
    }

    case 'ping':
      send({ jsonrpc: '2.0', id, result: {} });
      break;

    case 'tools/list':
      send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
      break;

    case 'tools/call': {
      try {
        const result = handleToolCall(params?.name, params?.arguments || {});
        send({ jsonrpc: '2.0', id, result });
      } catch (err) {
        send({ jsonrpc: '2.0', id, result: errResult(err?.message || String(err)) });
      }
      break;
    }

    default:
      send({
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${method}` },
      });
  }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  try {
    handleMessage(JSON.parse(trimmed));
  } catch {
    // Ignore malformed lines
  }
});
