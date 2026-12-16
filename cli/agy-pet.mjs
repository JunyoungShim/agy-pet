#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchOverlay, readOverlayPid, stopOverlay } from '../server/overlay.mjs';
import {
  computeEffectiveState,
  ensureDir,
  listPets,
  readConfig,
  readState,
  resolveDataDir,
  writeConfig,
} from '../server/store.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = path.resolve(__dirname, '..');
const DATA_DIR = resolveDataDir();
ensureDir(DATA_DIR);

function printHelp() {
  console.log(`Usage: agy-pet <command> [args]

Commands:
  on | show            Show the floating desktop pet
  off | hide           Hide/close the floating desktop pet
  toggle               Toggle pet visibility
  list                 List built-in and custom pets
  select <petId>       Switch active pet (e.g., pixel-bot, pixel-cat, pixel-slime)
  scale <1|2|3>        Set pixel scale multiplier
  status               Show current pet state and overlay status
  help                 Show this help message`);
}

function cmdOn() {
  writeConfig(DATA_DIR, { visible: true });
  const res = launchOverlay(PLUGIN_ROOT, DATA_DIR);
  if (res.error) {
    console.error(res.error);
    process.exit(1);
  }
  if (res.alreadyRunning) {
    console.log(`agy-pet is already running (pid: ${res.pid}).`);
  } else {
    console.log(`agy-pet started (pid: ${res.pid}).`);
  }
}

function cmdOff() {
  writeConfig(DATA_DIR, { visible: false });
  const res = stopOverlay(DATA_DIR);
  if (res.stopped) {
    console.log(`agy-pet stopped (pid: ${res.pid}).`);
  } else {
    console.log('agy-pet is hidden (not running).');
  }
}

function cmdToggle() {
  if (readOverlayPid(DATA_DIR)) {
    cmdOff();
  } else {
    cmdOn();
  }
}

function cmdList() {
  const cfg = readConfig(DATA_DIR);
  const pets = listPets(PLUGIN_ROOT, DATA_DIR);
  for (const p of pets) {
    const marker = p.id === cfg.petId ? '*' : ' ';
    console.log(`${marker} ${p.id}\t${p.name} (${p.source}, ${p.mode})`);
  }
}

function cmdSelect(petId) {
  if (!petId) {
    console.error('Missing <petId>. Run "agy-pet list" to see available pets.');
    process.exit(1);
  }
  const pets = listPets(PLUGIN_ROOT, DATA_DIR);
  const found = pets.find((p) => p.id === petId);
  if (!found) {
    console.error(`Pet "${petId}" not found. Available: ${pets.map((p) => p.id).join(', ')}`);
    process.exit(1);
  }
  writeConfig(DATA_DIR, { petId: found.id });
  console.log(`Selected pet: ${found.id} (${found.name})`);
}

function cmdScale(rawScale) {
  const scale = Number(rawScale);
  if (![1, 2, 3].includes(scale)) {
    console.error('Scale must be 1, 2, or 3.');
    process.exit(1);
  }
  writeConfig(DATA_DIR, { scale });
  console.log(`Updated scale to ${scale}x`);
}

function cmdStatus() {
  const cfg = readConfig(DATA_DIR);
  const state = readState(DATA_DIR);
  const eff = computeEffectiveState(state, cfg);
  const pid = readOverlayPid(DATA_DIR);
  console.log(
    JSON.stringify(
      {
        running: Boolean(pid),
        pid,
        visible: cfg.visible,
        petId: cfg.petId,
        scale: cfg.scale,
        state: eff.state,
        detail: eff.detail,
        activeCount: eff.activeCount,
        dataDir: DATA_DIR,
      },
      null,
      2
    )
  );
}

const [cmd, arg] = process.argv.slice(2);

switch (cmd) {
  case 'on':
  case 'show':
    cmdOn();
    break;
  case 'off':
  case 'hide':
    cmdOff();
    break;
  case 'toggle':
    cmdToggle();
    break;
  case 'list':
    cmdList();
    break;
  case 'select':
    cmdSelect(arg);
    break;
  case 'scale':
    cmdScale(arg);
    break;
  case 'status':
    cmdStatus();
    break;
  case 'help':
  case '-h':
  case '--help':
  case undefined:
    printHelp();
    break;
  default:
    console.error(`Unknown command: ${cmd}`);
    printHelp();
    process.exit(1);
}
