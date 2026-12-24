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
  localDateKey,
  readState,
  readStats,
} from '../server/store.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const HOOK_PATH = path.join(ROOT, 'hooks', 'hook.mjs');
const MCP_PATH = path.join(ROOT, 'server', 'mcp.mjs');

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
      toolCall: { name: 'edit_file', args: { Path: '/tmp/workspace/app.go' } },
    });
    assert.equal(readState(dataDir).conversations.c1.detail, 'coding');
    assert.equal(readState(dataDir).conversations.c1.summary, 'app.go');

    res = runHook(dataDir, {
      hookEventName: 'PreToolUse',
      conversationId: 'c1',
      toolCall: { name: 'run_command', args: { CommandLine: 'go test -v ./...' } },
    });
    assert.equal(readState(dataDir).conversations.c1.detail, 'terminal');
    assert.equal(readState(dataDir).conversations.c1.summary, 'go test');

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

test('listPets returns 4 built-ins and addCustomPet registers custom single-image pet', () => {
  const dataDir = makeTempDir();
  try {
    const builtins = listPets(ROOT, dataDir);
    assert.equal(builtins.length, 4);
    assert.deepEqual(
      builtins.map((p) => p.id).sort(),
      ['agy-arch', 'pixel-bot', 'pixel-cat', 'pixel-slime']
    );

    const samplePng = path.join(ROOT, 'assets', 'pets', 'agy-arch', 'idle.png');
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
    assert.equal(all.length, 5);
    assert.equal(all.find((p) => p.id === 'my-custom-dog')?.source, 'custom');
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('server/mcp.mjs handles initialize, tools/list, pet_list, pet_select', async () => {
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
    sendReq(5, 'tools/call', { name: 'pet_list', arguments: {} });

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
    assert.deepEqual(
      responses[1].result.tools.map((t) => t.name).sort(),
      ['pet_add_custom', 'pet_list', 'pet_select']
    );

    const listData = JSON.parse(responses[2].result.content[0].text);
    assert.equal(listData.pets.length, 4);

    const selectData = JSON.parse(responses[3].result.content[0].text);
    assert.equal(selectData.selected, 'pixel-cat');

    const listAfterData = JSON.parse(responses[4].result.content[0].text);
    assert.equal(listAfterData.activePetId, 'pixel-cat');
  } finally {
    child.kill();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('hook.mjs records daily local activity stats into stats.json', () => {
  const dataDir = makeTempDir();
  try {
    runHook(dataDir, { hookEventName: 'SessionStart', conversationId: 's1' });
    runHook(dataDir, { hookEventName: 'PreInvocation', conversationId: 's1', invocationNum: 0 });
    runHook(dataDir, { hookEventName: 'PreToolUse', conversationId: 's1', toolCall: { name: 'edit_file' } });
    runHook(dataDir, { hookEventName: 'PostToolUse', conversationId: 's1', toolCall: { name: 'run_command' }, error: 'fail' });

    const stats = readStats(dataDir);
    const today = localDateKey();
    const day = stats.days[today];
    assert.ok(day);
    assert.equal(day.turns, 1);
    assert.equal(day.toolCalls, 1);
    assert.equal(day.errors, 1);
    assert.deepEqual(day.sessions, ['s1']);
    assert.equal(day.tools.edit_file, 1);
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
