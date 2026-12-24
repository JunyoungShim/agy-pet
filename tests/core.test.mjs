import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  ensureOverlayBinary,
  getPrebuiltBinaryName,
  resolveOverlayBinary,
} from '../server/overlay.mjs';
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

test('ensureOverlayBinary downloads via redirect, caches locally, and cleans up on error', async () => {
  const pluginRoot = makeTempDir();
  const dataDir = makeTempDir();
  const expectedName = getPrebuiltBinaryName(process.platform, process.arch);
  assert.ok(expectedName, `Expected prebuilt binary name for ${process.platform}-${process.arch}`);

  const payload = Buffer.from('fake-overlay-binary-bytes-v1');
  let downloadHits = 0;

  const server = http.createServer((req, res) => {
    if (req.url === `/releases/${expectedName}`) {
      res.writeHead(302, { Location: `/cdn/${expectedName}` });
      res.end();
      return;
    }
    if (req.url === `/cdn/${expectedName}`) {
      downloadHits += 1;
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
      res.end(payload);
      return;
    }
    res.writeHead(404);
    res.end('not found');
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/releases`;

  try {
    // autoDownload: false fails cleanly without hitting network
    const disabled = await ensureOverlayBinary(pluginRoot, dataDir, {
      autoDownload: false,
      releaseBaseUrl: baseUrl,
    });
    assert.equal(disabled.ok, false);
    assert.equal(downloadHits, 0);

    // 404 fails cleanly and leaves no temp files
    const missing = await ensureOverlayBinary(pluginRoot, dataDir, {
      releaseBaseUrl: `http://127.0.0.1:${port}/missing`,
    });
    assert.equal(missing.ok, false);
    const leftoverFiles = fs.existsSync(path.join(pluginRoot, 'bin'))
      ? fs.readdirSync(path.join(pluginRoot, 'bin'))
      : [];
    assert.equal(leftoverFiles.length, 0);

    // Successful download via 302 redirect
    const first = await ensureOverlayBinary(pluginRoot, dataDir, { releaseBaseUrl: baseUrl });
    assert.equal(first.ok, true);
    assert.equal(first.downloaded, true);
    assert.equal(downloadHits, 1);
    assert.deepEqual(fs.readFileSync(first.binary), payload);

    // Second call uses cached binary without re-downloading
    const second = await ensureOverlayBinary(pluginRoot, dataDir, { releaseBaseUrl: baseUrl });
    assert.equal(second.ok, true);
    assert.equal(second.downloaded, false);
    assert.equal(second.binary, first.binary);
    assert.equal(downloadHits, 1);

    // resolveOverlayBinary also finds binaries placed in dataDir/bin
    const altPluginRoot = makeTempDir();
    try {
      const dataBinDir = path.join(dataDir, 'bin');
      fs.mkdirSync(dataBinDir, { recursive: true });
      const dataBinPath = path.join(dataBinDir, expectedName);
      fs.writeFileSync(dataBinPath, payload);
      assert.equal(resolveOverlayBinary(altPluginRoot, dataDir), dataBinPath);
    } finally {
      fs.rmSync(altPluginRoot, { recursive: true, force: true });
    }

    // Rejects non-loopback plaintext http:// URLs
    const insecure = await ensureOverlayBinary(makeTempDir(), makeTempDir(), {
      releaseBaseUrl: 'http://example.com/releases',
    });
    assert.equal(insecure.ok, false);
    assert.match(insecure.error, /non-loopback/i);

    // Rejects oversized payloads without leaving temp files
    const sizePluginRoot = makeTempDir();
    const sizeDataDir = makeTempDir();
    try {
      const tooBig = await ensureOverlayBinary(sizePluginRoot, sizeDataDir, {
        releaseBaseUrl: baseUrl,
        maxBytes: 8,
      });
      assert.equal(tooBig.ok, false);
      assert.match(tooBig.error, /size limit/i);
      const leftovers = fs.existsSync(path.join(sizePluginRoot, 'bin'))
        ? fs.readdirSync(path.join(sizePluginRoot, 'bin'))
        : [];
      assert.equal(leftovers.length, 0);
    } finally {
      fs.rmSync(sizePluginRoot, { recursive: true, force: true });
      fs.rmSync(sizeDataDir, { recursive: true, force: true });
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(pluginRoot, { recursive: true, force: true });
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('addCustomPet rejects traversal state names and unsupported extensions', () => {
  const dataDir = makeTempDir();
  const tmpFilesDir = makeTempDir();
  try {
    const samplePng = path.join(ROOT, 'assets', 'pets', 'agy-arch', 'idle.png');
    const badExtFile = path.join(tmpFilesDir, 'notes.txt');
    fs.writeFileSync(badExtFile, 'not an image', 'utf8');

    assert.throws(
      () =>
        addCustomPet({
          dataDir,
          id: 'bad-ext-pet',
          name: 'Bad Ext',
          mode: 'single',
          imagePath: badExtFile,
        }),
      /Unsupported image extension/i
    );

    assert.throws(
      () =>
        addCustomPet({
          dataDir,
          id: 'traversal-pet',
          name: 'Traversal',
          mode: 'spritesheet',
          states: {
            '../evil': { sprite: samplePng, frames: 1, fps: 4 },
          },
        }),
      /Invalid state name/i
    );
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
    fs.rmSync(tmpFilesDir, { recursive: true, force: true });
  }
});
