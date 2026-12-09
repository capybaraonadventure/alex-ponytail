const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

// From upstream's fix for split UTF-8 in hook input (DietrichGebert/ponytail
// #1495), rewritten for this fork: one on/off mode per chat, no levels.

const CHAT = 'chat-utf8';

// A throwaway home and config dir, so no case reads or writes the real state.
// `mode` is what this chat has on record before the hook runs.
function fixture(t, mode) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ponytail-hook-utf8-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const env = {
    ...process.env,
    CLAUDE_CONFIG_DIR: dir,
    HOME: dir,
    USERPROFILE: dir,
    XDG_CONFIG_HOME: path.join(dir, 'xdg-config'),
    APPDATA: path.join(dir, 'appdata'),
    PONYTAIL_DEFAULT_MODE: 'on',
  };
  for (const key of ['CLAUDE_PROJECT_DIR', 'CLAUDE_PLUGIN_ROOT']) delete env[key];
  const record = path.join(dir, 'ponytail-sessions', CHAT);
  if (mode) {
    fs.mkdirSync(path.dirname(record), { recursive: true });
    fs.writeFileSync(record, mode);
  }
  return { env, record };
}

function recorded(record) {
  return fs.existsSync(record) ? fs.readFileSync(record, 'utf8') : null;
}

// Real hook subprocesses receive a Node byte stream with deterministic chunk boundaries.
// One-byte chunks also split every multibyte character without relying on pipe timing.
function run(script, payload, env, bom = false) {
  const bytes = Buffer.from((bom ? '﻿' : '') + JSON.stringify(payload));
  const entry = path.join(__dirname, '..', 'hooks', script);
  const source = `
    const { Readable } = require('node:stream');
    const chunks = ${JSON.stringify([...bytes])}.map(byte => Buffer.from([byte]));
    Object.defineProperty(process, 'stdin', { value: Readable.from(chunks, { objectMode: false }) });
    require(${JSON.stringify(entry)});
  `;
  const result = spawnSync(process.execPath, ['-e', source], { env, encoding: 'utf8', timeout: 5000 });
  assert.equal(result.status, 0, result.stderr || String(result.error));
  return result.stdout;
}

test('"stop ponytail" turns this chat off when the BOM is split between stdin chunks', t => {
  const { env, record } = fixture(t, 'on');
  const stdout = run('ponytail-mode-tracker.js', { prompt: 'stop ponytail', session_id: CHAT }, env, true);
  assert.equal(recorded(record), 'off');
  assert.equal(stdout, 'PONYTAIL MODE OFF');
});

// A phone types "don't" with a curly apostrophe, three bytes in UTF-8.
test('"don’t stop ponytail" keeps this chat on when the apostrophe is split between stdin chunks', t => {
  const { env, record } = fixture(t, 'on');
  const stdout = run('ponytail-mode-tracker.js', { prompt: 'don’t stop ponytail', session_id: CHAT }, env);
  assert.equal(recorded(record), 'on');
  assert.equal(stdout, '');
});

test('a resume keeps this chat off when the BOM is split between stdin chunks', t => {
  const { env, record } = fixture(t, 'off');
  const stdout = run('ponytail-activate.js', { source: 'resume', session_id: CHAT }, env, true);
  assert.equal(stdout, '');
  assert.equal(recorded(record), 'off');
});

test('a subagent of a chat that is on gets the rules when the BOM is split between stdin chunks', t => {
  const { env } = fixture(t, 'on');
  const stdout = run('ponytail-subagent.js', { session_id: CHAT, agent_type: 'general-purpose' }, env, true);
  const context = stdout ? JSON.parse(stdout).hookSpecificOutput.additionalContext : '';
  assert.match(context, /^PONYTAIL MODE ACTIVE/);
});

test('a load of the ponytail skill records this chat as on when the BOM is split between stdin chunks', t => {
  const { env, record } = fixture(t);
  run('ponytail-skill-tracker.js', { session_id: CHAT, tool_input: { skill: 'alex-ponytail:ponytail' } }, env, true);
  assert.equal(recorded(record), 'on');
});
