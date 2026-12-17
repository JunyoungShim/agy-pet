import fs from 'node:fs';
import path from 'node:path';
import { readState, recordHookStats, resolveDataDir, writeState } from '../server/store.mjs';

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

function truncateSummary(text, maxLen = 22) {
  const s = String(text || '').trim();
  if (!s) return '';
  return s.length > maxLen ? `${s.slice(0, maxLen - 1)}…` : s;
}

function extractSummary(toolName, args) {
  if (!args || typeof args !== 'object') return '';
  if (CODING_TOOLS.has(toolName) || READING_TOOLS.has(toolName)) {
    const rawPath = args.Path || args.TargetFile || args.AbsolutePath || args.path || '';
    if (typeof rawPath === 'string' && rawPath.trim()) {
      return truncateSummary(path.basename(rawPath.trim()));
    }
  }
  if (toolName === 'run_command') {
    const cmdLine = String(args.CommandLine || args.command || '').trim();
    if (cmdLine) {
      const firstSeg = cmdLine.split(/[;|&]/)[0].trim();
      const tokens = firstSeg.split(/\s+/).filter(Boolean);
      const summary = tokens.slice(0, 2).join(' ');
      return truncateSummary(summary, 20);
    }
  }
  return '';
}

function mapHookPayload(payload) {
  const event = payload?.hookEventName || '';
  const toolName = payload?.toolCall?.name || '';
  const toolArgs = payload?.toolCall?.args;

  switch (event) {
    case 'SessionStart':
      return { state: 'idle', detail: 'greeting', lastTool: '', summary: '' };

    case 'PreInvocation':
      return { state: 'working', detail: 'thinking', lastTool: '', summary: '' };

    case 'PreToolUse': {
      const summary = extractSummary(toolName, toolArgs);
      if (toolName === 'ask_question') {
        return { state: 'needs_input', detail: 'waiting', lastTool: toolName, summary: '' };
      }
      if (toolName === 'run_command' && toolArgs?.BypassSandbox === true) {
        return { state: 'needs_input', detail: 'approval', lastTool: toolName, summary };
      }
      if (CODING_TOOLS.has(toolName) && toolArgs?.ArtifactMetadata?.RequestFeedback === true) {
        return { state: 'needs_input', detail: 'review', lastTool: toolName, summary };
      }
      if (CODING_TOOLS.has(toolName)) {
        return { state: 'working', detail: 'coding', lastTool: toolName, summary };
      }
      if (toolName === 'run_command') {
        return { state: 'working', detail: 'terminal', lastTool: toolName, summary };
      }
      if (READING_TOOLS.has(toolName)) {
        return { state: 'working', detail: 'reading', lastTool: toolName, summary };
      }
      return { state: 'working', detail: 'thinking', lastTool: toolName, summary };
    }

    case 'PostToolUse': {
      if (payload?.error) {
        return { state: 'error', detail: 'tool_error', lastTool: toolName, summary: '' };
      }
      return { state: 'working', detail: 'thinking', lastTool: toolName, summary: '' };
    }

    case 'Stop': {
      const reason = String(payload?.terminationReason || '');
      if (reason === 'NO_TOOL_CALL') {
        return { state: 'success', detail: 'done', lastTool: '', summary: '' };
      }
      if (reason === 'USER_CANCELED') {
        return { state: 'idle', detail: 'canceled', lastTool: '', summary: '' };
      }
      if (reason === 'ERROR' || reason.startsWith('MAX_')) {
        return { state: 'error', detail: reason.toLowerCase(), lastTool: '', summary: '' };
      }
      return { state: 'idle', detail: 'done', lastTool: '', summary: '' };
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
      summary: mapped.summary || '',
      updatedAt: now,
    };

    writeState(dataDir, {
      version: 1,
      updatedAt: now,
      conversations: nextConversations,
    });

    recordHookStats(dataDir, payload, now);
  } catch {
    // Fail open: never block the Antigravity agent loop
  }

  process.stdout.write('{}\n');
}

main();
