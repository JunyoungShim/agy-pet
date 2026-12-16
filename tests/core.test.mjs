import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  addCustomPet,
  computeEffectiveState,
  listPets,
  readState,
} from '../server/store.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const HOOK_PATH = path.join(ROOT, 'hooks', 'hook.mjs');
const MCP_PATH = path.join(ROOT, 'server', 'mcp.mjs');
const CLI_PATH = path.join(ROOT, 'cli', 'agy-pet.mjs');

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'agy-pet-test-'));
}

function runHook(dataDir, payload) {
  return spawnSync(process.execPath, [HOOK_PATH], {
    input: JSON.stringify(payload),
    env: { ...process.env, AGY_PET_DATA_DIR: dataDir },
    encoding: 'utf8',
  });
}

test('hook.mjs maps all 5 lifecycle events and emits {}', () => {
  const dataDir = makeTempDir();
  try {
    let res = runHook(dataDir, { hookEventName: 'SessionStart', conversationId: 'c1' });
    assert.equal(res.status, 0);
    assert.equal(res.stdout.trim(), '{}');
    assert.equal(readState(dataDir).conversations.c1.state, 'idle');

    res = runHook(dataDir, { hookEventName: 'PreInvocation', conversationId: 'c1', invocationNum: 0 });
    assert.equal(res.stdout.trim(), '{}');
    assert.equal(readState(dataDir).conversations.c1.state, 'working');

    res = runHook(dataDir, {
      hookEventName: 'PreToolUse',
      conversationId: 'c1',
      toolCall: { name: 'edit_file' },
    });
    assert.equal(readState(dataDir).conversations.c1.detail, 'coding');

    res = runHook(dataDir, {
      hookEventName: 'PreToolUse',
      conversationId: 'c1',
      toolCall: { name: 'ask_question' },
    });
    assert.equal(readState(dataDir).conversations.c1.state, 'needs_input');

    res = runHook(dataDir, {
      hookEventName: 'PostToolUse',
      conversationId: 'c1',
      toolCall: { name: 'run_command' },
      error: 'exit status 1',
    });
    assert.equal(readState(dataDir).conversations.c1.state, 'error');

    res = runHook(dataDir, {
      hookEventName: 'Stop',
      conversationId: 'c1',
      terminationReason: 'NO_TOOL_CALL',
    });
    assert.equal(res.stdout.trim(), '{}');
    assert.equal(readState(dataDir).conversations.c1.state, 'success');
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('computeEffectiveState prioritizes needs_input > error > working > success > idle > sleeping', () => {
  const now = 1_000_000;
  const cfg = { sleepAfterSec: 180 };

  const eff1 = computeEffectiveState(
    {
      updatedAt: now,
      conversations: {
        a: { state: 'working', detail: 'coding', updatedAt: now - 1000 },
        b: { state: 'needs_input', detail: 'waiting', updatedAt: now - 5000 },
        c: { state: 'error', detail: 'tool_error', updatedAt: now - 2000 },
      },
    },
    cfg,
    now
  );
  assert.equal(eff1.state, 'needs_input');
  assert.equal(eff1.activeCount, 3);

  // success expires to idle after 30s
  const eff2 = computeEffectiveState(
    {
      updatedAt: now - 35_000,
      conversations: {
        a: { state: 'success', detail: 'done', updatedAt: now - 35_000 },
      },
    },
    cfg,
    now
  );
  assert.equal(eff2.state, 'idle');

  // idle transitions to sleeping after sleepAfterSec
  const eff3 = computeEffectiveState(
    {
      updatedAt: now - 200_000,
      conversations: {
        a: { state: 'idle', detail: 'idle', updatedAt: now - 200_000 },
      },
    },
    cfg,
    now
  );
  assert.equal(eff3.state, 'sleeping');
});

test('listPets returns 3 built-ins and addCustomPet registers custom single-image pet', () => {
  const dataDir = makeTempDir();
  try {
    const builtins = listPets(ROOT, dataDir);
    assert.equal(builtins.length, 3);
    assert.deepEqual(
      builtins.map((p) => p.id).sort(),
      ['pixel-bot', 'pixel-cat', 'pixel-slime']
    );

    const samplePng = path.join(ROOT, 'assets', 'pets', 'pixel-bot', 'idle.png');
    const created = addCustomPet({
      dataDir,
      id: 'My Custom Dog!',
      name: 'My Dog',
      mode: 'single',
      imagePath: samplePng,
      frameWidth: 32,
      frameHeight: 32,
    });
    assert.equal(created.id, 'my-custom-dog');

    const all = listPets(ROOT, dataDir);
    assert.equal(all.length, 4);
    assert.equal(all.find((p) => p.id === 'my-custom-dog')?.source, 'custom');
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('server/mcp.mjs handles initialize, tools/list, pet_list, pet_select, pet_status', async () => {
  const dataDir = makeTempDir();
  const child = spawn(process.execPath, [MCP_PATH, '--data-dir', dataDir, '--plugin-root', ROOT], {
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  const responses = [];
  let buffer = '';
  child.stdout.on('data', (chunk) => {
    buffer += chunk.toString('utf8');
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const line of lines) {
      if (line.trim()) responses.push(JSON.parse(line));
    }
  });

  const sendReq = (id, method, params = {}) => {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  };

  try {
    // Disable autoLaunch so test doesn't spawn GUI overlay
    fs.writeFileSync(
      path.join(dataDir, 'config.json'),
      JSON.stringify({ autoLaunch: false, visible: false })
    );

    sendReq(1, 'initialize', { protocolVersion: '2024-11-05' });
    sendReq(2, 'tools/list');
    sendReq(3, 'tools/call', { name: 'pet_list', arguments: {} });
    sendReq(4, 'tools/call', { name: 'pet_select', arguments: { petId: 'pixel-cat' } });
    sendReq(5, 'tools/call', { name: 'pet_status', arguments: {} });

    await new Promise((resolve) => {
      const check = setInterval(() => {
        if (responses.length >= 5) {
          clearInterval(check);
          resolve();
        }
      }, 20);
      setTimeout(() => {
        clearInterval(check);
        resolve();
      }, 3000);
    });

    assert.equal(responses.length, 5);
    assert.equal(responses[0].result.serverInfo.name, 'agy-pet');
    assert.ok(responses[1].result.tools.some((t) => t.name === 'pet_show'));

    const listData = JSON.parse(responses[2].result.content[0].text);
    assert.equal(listData.pets.length, 3);

    const selectData = JSON.parse(responses[3].result.content[0].text);
    assert.equal(selectData.selected, 'pixel-cat');

    const statusData = JSON.parse(responses[4].result.content[0].text);
    assert.equal(statusData.config.petId, 'pixel-cat');
  } finally {
    child.kill();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('cli/agy-pet.mjs supports list, select, scale, status, and off', () => {
  const dataDir = makeTempDir();
  const runCli = (args) =>
    spawnSync(process.execPath, [CLI_PATH, ...args], {
      env: { ...process.env, AGY_PET_DATA_DIR: dataDir },
      encoding: 'utf8',
    });

  try {
    let res = runCli(['list']);
    assert.equal(res.status, 0);
    assert.match(res.stdout, /pixel-bot/);
    assert.match(res.stdout, /pixel-cat/);
    assert.match(res.stdout, /pixel-slime/);

    res = runCli(['select', 'pixel-slime']);
    assert.equal(res.status, 0);
    assert.match(res.stdout, /Selected pet: pixel-slime/);

    res = runCli(['scale', '3']);
    assert.equal(res.status, 0);
    assert.match(res.stdout, /3x/);

    res = runCli(['off']);
    assert.equal(res.status, 0);

    res = runCli(['status']);
    assert.equal(res.status, 0);
    const status = JSON.parse(res.stdout);
    assert.equal(status.petId, 'pixel-slime');
    assert.equal(status.scale, 3);
    assert.equal(status.visible, false);
    assert.equal(status.running, false);
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
