import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchOverlay, readOverlayPid } from '../server/overlay.mjs';
import { readConfig, readState, resolveDataDir, writeState } from '../server/store.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = path.resolve(__dirname, '..');

const PRUNE_AGE_MS = 2 * 60 * 60_000;

const CODING_TOOLS = new Set([
  'edit_file',
  'write_file',
  'replace_file_content',
  'multi_replace_file_content',
]);

const READING_TOOLS = new Set([
  'read_file',
  'search_web',
  'grep_search',
  'find_by_name',
  'view_file',
]);

function mapHookPayload(payload) {
  const event = payload?.hookEventName || '';
  const toolName = payload?.toolCall?.name || '';

  switch (event) {
    case 'SessionStart':
      return { state: 'idle', detail: 'greeting', lastTool: '' };

    case 'PreInvocation':
      return { state: 'working', detail: 'thinking', lastTool: '' };

    case 'PreToolUse': {
      if (toolName === 'ask_question') {
        return { state: 'needs_input', detail: 'waiting', lastTool: toolName };
      }
      if (CODING_TOOLS.has(toolName)) {
        return { state: 'working', detail: 'coding', lastTool: toolName };
      }
      if (toolName === 'run_command') {
        return { state: 'working', detail: 'terminal', lastTool: toolName };
      }
      if (READING_TOOLS.has(toolName)) {
        return { state: 'working', detail: 'reading', lastTool: toolName };
      }
      return { state: 'working', detail: 'thinking', lastTool: toolName };
    }

    case 'PostToolUse': {
      if (payload?.error) {
        return { state: 'error', detail: 'tool_error', lastTool: toolName };
      }
      return { state: 'working', detail: 'thinking', lastTool: toolName };
    }

    case 'Stop': {
      const reason = String(payload?.terminationReason || '');
      if (reason === 'NO_TOOL_CALL') {
        return { state: 'success', detail: 'done', lastTool: '' };
      }
      if (reason === 'USER_CANCELED') {
        return { state: 'idle', detail: 'canceled', lastTool: '' };
      }
      if (reason === 'ERROR' || reason.startsWith('MAX_')) {
        return { state: 'error', detail: reason.toLowerCase(), lastTool: '' };
      }
      return { state: 'idle', detail: 'done', lastTool: '' };
    }

    default:
      return null;
  }
}

function main() {
  try {
    const raw = fs.readFileSync(0, 'utf8');
    if (!raw || !raw.trim()) {
      process.stdout.write('{}\n');
      return;
    }

    const payload = JSON.parse(raw);
    const mapped = mapHookPayload(payload);
    if (!mapped) {
      process.stdout.write('{}\n');
      return;
    }

    const dataDir = resolveDataDir();
    const state = readState(dataDir);
    const now = Date.now();
    const convId = payload.conversationId || 'default';

    // Prune stale conversations older than 2 hours
    const nextConversations = {};
    for (const [id, entry] of Object.entries(state.conversations || {})) {
      if (entry && now - (Number(entry.updatedAt) || 0) <= PRUNE_AGE_MS) {
        nextConversations[id] = entry;
      }
    }

    nextConversations[convId] = {
      state: mapped.state,
      detail: mapped.detail,
      lastTool: mapped.lastTool || nextConversations[convId]?.lastTool || '',
      updatedAt: now,
    };

    writeState(dataDir, {
      version: 1,
      updatedAt: now,
      conversations: nextConversations,
    });

    // Auto-launch overlay when visible & enabled (0-token GPT-style appearance)
    const event = payload.hookEventName || '';
    if (event === 'SessionStart' || (event === 'PreInvocation' && Number(payload.invocationNum) === 0)) {
      const cfg = readConfig(dataDir);
      if (cfg.visible && cfg.autoLaunch && !readOverlayPid(dataDir)) {
        launchOverlay(PLUGIN_ROOT, dataDir);
      }
    }
  } catch {
    // Fail open: never block the Antigravity agent loop
  }

  process.stdout.write('{}\n');
}

main();
