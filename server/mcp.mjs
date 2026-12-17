import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { launchOverlay, readOverlayPid, stopOverlay } from './overlay.mjs';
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

let ownsOverlay = false;
let reloadWatcher = null;
let reloadDebounce = null;

function startReloadWatcher() {
  if (reloadWatcher) return;
  try {
    reloadWatcher = fs.watch(DATA_DIR, (_ev, filename) => {
      if (filename !== 'reload.signal') return;
      clearTimeout(reloadDebounce);
      reloadDebounce = setTimeout(() => {
        if (ownsOverlay) {
          launchOverlay(PLUGIN_ROOT, DATA_DIR, { parentPid: process.pid });
        }
      }, 200);
    });
  } catch {
    // ignore
  }
}

function stopReloadWatcher() {
  clearTimeout(reloadDebounce);
  if (reloadWatcher) {
    try {
      reloadWatcher.close();
    } catch {
      // ignore
    }
    reloadWatcher = null;
  }
}

function writeMcpPid() {
  try {
    fs.writeFileSync(path.join(DATA_DIR, 'mcp.pid'), String(process.pid), 'utf8');
  } catch {
    // ignore
  }
}

function removeMcpPid() {
  const pidFile = path.join(DATA_DIR, 'mcp.pid');
  try {
    if (fs.existsSync(pidFile) && fs.readFileSync(pidFile, 'utf8').trim() === String(process.pid)) {
      fs.unlinkSync(pidFile);
    }
  } catch {
    // ignore
  }
}

function shutdownOverlay() {
  stopReloadWatcher();
  removeMcpPid();
  if (ownsOverlay) {
    ownsOverlay = false;
    stopOverlay(DATA_DIR);
  }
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
        scale: { type: 'number', minimum: 0.5, maximum: 3.0, description: 'Pixel scale ratio (0.5 to 3.0).' },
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
      const launch = launchOverlay(PLUGIN_ROOT, DATA_DIR, { parentPid: process.pid });
      ownsOverlay = true;
      return okResult({ visible: true, ...launch });
    }

    case 'pet_hide': {
      writeConfig(DATA_DIR, { visible: false });
      ownsOverlay = false;
      const stopped = stopOverlay(DATA_DIR);
      return okResult({ visible: false, ...stopped });
    }

    case 'pet_status': {
      const config = readConfig(DATA_DIR);
      const state = readState(DATA_DIR);
      const effective = computeEffectiveState(state, config);
      const overlayPid = readOverlayPid(DATA_DIR);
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
      if (args.scale !== undefined) {
        const s = Math.min(3.0, Math.max(0.5, Number(args.scale) || 2.0));
        patch.scale = Math.round(s * 100) / 100;
      }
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
      // Tie overlay lifecycle to plugin enablement (MCP server start/stop)
      const cfg = readConfig(DATA_DIR);
      if (cfg.autoLaunch !== false && process.env.AGY_PET_NO_AUTOLAUNCH !== '1') {
        writeMcpPid();
        startReloadWatcher();
        writeConfig(DATA_DIR, { visible: true });
        launchOverlay(PLUGIN_ROOT, DATA_DIR, { parentPid: process.pid });
        ownsOverlay = true;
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

rl.on('close', shutdownOverlay);
process.on('SIGTERM', () => {
  shutdownOverlay();
  process.exit(0);
});
process.on('SIGINT', () => {
  shutdownOverlay();
  process.exit(0);
});
process.on('exit', shutdownOverlay);
