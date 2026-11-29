const fs = require('fs');
const path = require('path');
const { createHash } = require('crypto');
const { getClaudeDir } = require('./ponytail-config');

const stateDir = getClaudeDir();
const statePath = path.join(stateDir, '.ponytail-active');

// Without a chat id (below), the mode is kept per project when Claude Code
// passes its project dir, so sessions in different repos stop overwriting each
// other (#662, #809). Without either, one shared flag.
const projectDir = (process.env.CLAUDE_PROJECT_DIR || '').trim();
const projectStatePath = projectDir
  ? path.join(stateDir, 'ponytail-modes',
    createHash('sha256').update(path.normalize(projectDir)).digest('hex'))
  : null;

// Claude Code gives every hook the chat's session_id (a subagent gets its
// parent chat's), so each chat keeps its own record: another chat in the same
// folder, a new chat or /clear never changes it. The id becomes a file name,
// so only a plain id counts.
const SESSION_ID = /^[A-Za-z0-9_-]{1,128}$/;

function isSessionId(id) {
  return typeof id === 'string' && SESSION_ID.test(id);
}

// shortcut: chat records are never pruned (a few bytes each; uninstall removes
// them), prune old ones if ponytail-sessions/ ever grows large.
function sessionStatePath(sessionId) {
  return isSessionId(sessionId) ? path.join(stateDir, 'ponytail-sessions', sessionId) : null;
}

// A chat with its own record writes only that. Otherwise the per-project file
// and the shared flag are written. "off" is written too, so a compacted or
// resumed session stays off.
function setMode(mode, sessionId) {
  const own = sessionStatePath(sessionId);
  for (const file of own ? [own] : [projectStatePath, statePath]) {
    if (!file) continue;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, mode);
  }
}

// 'on', 'off', or null when nothing is recorded. Any other recorded value (a
// level written by an older version) counts as on.
function readMode(sessionId) {
  try {
    const mode = fs.readFileSync(sessionStatePath(sessionId) || projectStatePath || statePath, 'utf8').trim();
    return mode === 'off' ? 'off' : mode ? 'on' : null;
  } catch (e) {
    return null;
  }
}

// Synchronous: every hook calls process.exit() right after this, and on macOS a pipe
// write is async, so a pending write died with the process (#1043).
function writeOut(text) {
  fs.writeSync(1, text);
}

// SessionStart and UserPromptSubmit accept raw stdout; SubagentStart needs the
// hookSpecificOutput JSON form or the context is dropped.
function writeHookOutput(event, context = '') {
  if (event === 'SubagentStart') {
    writeOut(JSON.stringify(
      { hookSpecificOutput: { hookEventName: event, additionalContext: context } }));
    return;
  }
  writeOut(context);
}

module.exports = {
  isSessionId,
  readMode,
  setMode,
  writeHookOutput,
};
