#!/usr/bin/env node
// Claude Code gives every hook the chat's session_id, so ponytail keeps its
// mode per chat: another chat in the same folder, a new chat, /clear or a
// subagent's skill load never changes this chat's mode.

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const hooks = path.join(__dirname, '..', 'hooks');

// A throwaway home with the ring (alex-plugins-home) installed and on, as in
// real use: a fresh chat starts off, and only the user's choice turns it on.
function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ponytail-chat-'));
  const claude = path.join(root, '.claude');
  const project = path.join(root, 'project');
  fs.mkdirSync(path.join(claude, 'plugins'), { recursive: true });
  fs.mkdirSync(project, { recursive: true });
  fs.writeFileSync(path.join(claude, 'plugins', 'installed_plugins.json'),
    JSON.stringify({ version: 2, plugins: { 'alex-plugins-home@alex': [{ scope: 'user' }] } }));
  fs.writeFileSync(path.join(claude, 'settings.json'),
    JSON.stringify({ enabledPlugins: { 'alex-plugins-home@alex': true } }));
  const env = {
    PATH: process.env.PATH,
    SystemRoot: process.env.SystemRoot,
    HOME: root,
    USERPROFILE: root,
    XDG_CONFIG_HOME: path.join(root, 'xdg'),
    APPDATA: path.join(root, 'appdata'),
    CLAUDE_CONFIG_DIR: claude,
    CLAUDE_PLUGIN_DATA: path.join(root, 'plugin-data'),
    // Every chat below works in this one folder.
    CLAUDE_PROJECT_DIR: project,
  };
  const run = (script, payload, extraEnv = {}) => spawnSync(process.execPath, [path.join(hooks, script)], {
    input: typeof payload === 'string' ? payload : JSON.stringify(payload),
    env: { ...env, ...extraEnv },
    encoding: 'utf8',
    timeout: 10000,
  });
  const read = (file) => {
    try { return fs.readFileSync(file, 'utf8'); } catch (e) { return null; }
  };
  const modesDir = path.join(claude, 'ponytail-modes');
  return {
    root,
    claude,
    env,
    run,
    start: (id, source) => run('ponytail-activate.js', { session_id: id, source }),
    say: (id, prompt) => run('ponytail-mode-tracker.js', { session_id: id, prompt }),
    loadSkill: (id, fields = {}) => run('ponytail-skill-tracker.js',
      { session_id: id, tool_name: 'Skill', tool_input: { skill: 'alex-ponytail:ponytail' }, ...fields }),
    // A subagent's hooks get its parent chat's session_id, plus its own agent_id.
    subagent: (id) => run('ponytail-subagent.js', { session_id: id, agent_id: 'agent-1', agent_type: 'general-purpose' }),
    record: (id) => read(path.join(claude, 'ponytail-sessions', id)),
    // The per-folder file and the shared flag, which hooks without a session id use.
    folderState: () => ({
      flag: read(path.join(claude, '.ponytail-active')),
      modes: fs.existsSync(modesDir) ? fs.readdirSync(modesDir).map((name) => read(path.join(modesDir, name))) : [],
    }),
    cleanup: () => fs.rmSync(root, { recursive: true, force: true }),
  };
}

// A loaded PC can take a second or more just to start node, so the time
// limits below only check for a hang. 5000 ms still catches one: the stdin
// fallback is 1000 ms, and the host kills a hook after 15 s.
const HANG_LIMIT_MS = 5000;

// A stdin pipe that is never written or closed, as when a Windows wrapper
// swallows the hook input (#443).
function runWithOpenStdin(script, env) {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    const child = spawn(process.execPath, [path.join(hooks, script)], { env, stdio: ['pipe', 'pipe', 'ignore'] });
    let stdout = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    const guard = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`${script} hung on open stdin`));
    }, 2 * HANG_LIMIT_MS);
    child.on('close', (code) => {
      clearTimeout(guard);
      resolve({ code, stdout, elapsed: Date.now() - t0 });
    });
    child.on('error', reject);
  });
}

test('two chats in one folder keep their own mode', (t) => {
  const s = setup();
  t.after(s.cleanup);
  for (const id of ['chat-a', 'chat-b']) {
    assert.equal(s.start(id, 'startup').stdout, '', 'the ring makes a fresh chat start off');
  }

  const load = s.loadSkill('chat-a');
  assert.equal(load.status, 0, load.stderr);
  assert.equal(s.subagent('chat-b').stdout, '', "chat A's skill load must not reach a subagent of chat B");
  for (const source of ['compact', 'resume']) {
    assert.equal(s.start('chat-b', source).stdout, '', `chat B's ${source} must not pick up chat A's mode`);
  }
  assert.match(s.subagent('chat-a').stdout, /PONYTAIL MODE ACTIVE/, 'a subagent of chat A gets the rules');
  assert.equal(s.record('chat-a'), 'on');

  assert.equal(s.start('chat-c', 'startup').stdout, '');
  assert.equal(s.record('chat-a'), 'on', 'a new chat leaves chat A on');

  assert.equal(s.say('chat-b', 'stop ponytail').stdout, 'PONYTAIL MODE OFF');
  assert.equal(s.record('chat-a'), 'on', '"stop ponytail" in chat B leaves chat A on');
  assert.match(s.subagent('chat-a').stdout, /PONYTAIL MODE ACTIVE/);

  assert.deepEqual(s.folderState(), { flag: null, modes: [] },
    'chats with a session id never write the per-folder file or the shared flag');
});

test('a chat with a session id never reads or writes the per-folder file or the shared flag', (t) => {
  const s = setup();
  t.after(s.cleanup);
  // A hook that ran without a session id left the folder on.
  s.run('ponytail-activate.js', { source: 'startup' }, { PONYTAIL_DEFAULT_MODE: 'on' });
  const before = s.folderState();
  assert.deepEqual(before, { flag: 'on', modes: ['on'] });

  assert.equal(s.start('chat-d', 'compact').stdout, '', 'compact starts at the start mode, not the folder mode');
  assert.equal(s.subagent('chat-d').stdout, '', 'a subagent of chat D ignores the folder mode');
  assert.equal(s.say('chat-d', '/ponytail').stdout, 'PONYTAIL MODE ON', 'bare /ponytail reads only the chat record');
  s.say('chat-d', 'stop ponytail');
  s.loadSkill('chat-d');
  s.start('chat-d', 'clear');
  assert.deepEqual(s.folderState(), before, 'the per-folder file and the shared flag stay as they were');
});

test("compact and resume keep the chat's own mode; startup and clear start fresh", (t) => {
  const s = setup();
  t.after(s.cleanup);
  s.say('chat-a', '/ponytail');
  s.say('chat-b', '/ponytail');
  s.say('chat-b', 'stop ponytail');
  for (const source of ['compact', 'resume']) {
    assert.match(s.start('chat-a', source).stdout, /^PONYTAIL MODE ACTIVE/, `${source} keeps chat A on`);
    assert.equal(s.start('chat-b', source).stdout, '', `${source} keeps chat B off`);
    assert.equal(s.record('chat-b'), 'off');
  }

  s.say('chat-b', '/ponytail');
  for (const source of ['startup', 'clear']) {
    s.say('chat-a', '/ponytail');
    assert.equal(s.start('chat-a', source).stdout, '', `${source} starts chat A at the start mode (off while the ring asks)`);
    assert.equal(s.record('chat-a'), 'off');
    assert.equal(s.record('chat-b'), 'on', `${source} in chat A leaves chat B alone`);
  }

  // No record yet, e.g. a resume on a fresh machine: the start mode.
  assert.equal(s.start('chat-c', 'resume').stdout, '');
  assert.equal(s.record('chat-c'), 'off');
});

test('a record written by an older version (a level name) counts as on', (t) => {
  const s = setup();
  t.after(s.cleanup);
  fs.mkdirSync(path.join(s.claude, 'ponytail-sessions'), { recursive: true });
  fs.writeFileSync(path.join(s.claude, 'ponytail-sessions', 'chat-old'), 'ultra');
  assert.match(s.subagent('chat-old').stdout, /PONYTAIL MODE ACTIVE/);
  assert.match(s.start('chat-old', 'resume').stdout, /^PONYTAIL MODE ACTIVE/);
  assert.equal(s.record('chat-old'), 'on');
});

test("a subagent's skill load records nothing", (t) => {
  const s = setup();
  t.after(s.cleanup);
  s.start('chat-a', 'startup');
  const load = s.loadSkill('chat-a', { agent_id: 'agent-1', agent_type: 'general-purpose' });
  assert.equal(load.status, 0, load.stderr);
  assert.equal(load.stdout, '');
  assert.equal(s.subagent('chat-a').stdout, '', "a subagent's skill load must not turn its parent chat on");
  assert.equal(s.record('chat-a'), 'off');
  assert.deepEqual(s.folderState(), { flag: null, modes: [] });
});

test('the subagent hook injects nothing without a valid session id, and never hangs', async (t) => {
  const s = setup();
  t.after(s.cleanup);
  // Chat A and the folder state are both on, so a fallback to either would show.
  s.loadSkill('chat-a');
  s.run('ponytail-activate.js', { source: 'startup' }, { PONYTAIL_DEFAULT_MODE: 'on' });

  for (const [label, input] of [
    ['empty stdin', ''],
    ['bad JSON', 'not json'],
    ['no session id', { agent_type: 'general-purpose' }],
    ['a path as session id', { session_id: '../ponytail-sessions/chat-a', agent_type: 'general-purpose' }],
  ]) {
    const t0 = Date.now();
    const result = s.run('ponytail-subagent.js', input);
    const elapsed = Date.now() - t0;
    assert.equal(result.status, 0, `${label}: ${result.stderr}`);
    assert.equal(result.stdout, '', `${label} must inject nothing`);
    assert.ok(elapsed < HANG_LIMIT_MS, `${label} took ${elapsed} ms`);
  }

  const open = await runWithOpenStdin('ponytail-subagent.js', s.env);
  assert.equal(open.code, 0, 'the 1000 ms fallback must exit 0');
  assert.equal(open.stdout, '', 'the 1000 ms fallback must inject nothing');
  assert.ok(open.elapsed < HANG_LIMIT_MS, `the fallback took ${open.elapsed} ms`);
});

test('off words in the typed text turn this chat off', (t) => {
  const s = setup();
  t.after(s.cleanup);
  const reply = (prompt) => {
    s.say('chat-a', '/ponytail');
    const result = s.say('chat-a', prompt);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  };

  for (const prompt of [
    'load superpowers and remove ponytail',
    'stop ponytail',
    'stop ponytail.',
    'please turn off ponytail',
    'Ponytail off.',
    "don't stop ponytail. No, wait: stop ponytail",
    // The desktop app puts a status block before the typed words in side chats.
    '<system-reminder>x</system-reminder>\nstop ponytail',
    '<system-reminder>x</system-reminder>\n/ponytail off',
  ]) {
    assert.equal(reply(prompt), 'PONYTAIL MODE OFF', prompt);
    assert.equal(s.record('chat-a'), 'off', prompt);
  }

  for (const prompt of [
    'do not remove ponytail',
    "don't stop ponytail",
    'don’t stop ponytail',
    'normal mode',
    'stop adhd mode',
    // A hyphen makes it a skill name, not the mode.
    'remove ponytail-review output',
    'drop the ponytail-review findings',
    // Pasted text and task results are not typed words.
    '<pasted_content id="1">stop ponytail</pasted_content id="1">',
    '<task-notification>the agent said: stop ponytail</task-notification>',
  ]) {
    assert.equal(reply(prompt), '', prompt);
    assert.equal(s.record('chat-a'), 'on', prompt);
  }
});

test('/ponytail commands act on this chat only', (t) => {
  const s = setup();
  t.after(s.cleanup);
  assert.equal(s.say('chat-a', '/ponytail').stdout, 'PONYTAIL MODE ON');
  assert.equal(s.say('chat-a', '/ponytail').stdout, 'PONYTAIL MODE ACTIVE', 'bare /ponytail reports that this chat is on');
  assert.equal(s.say('chat-b', '/ponytail ultra').stdout, 'PONYTAIL MODE ON', 'an old level name still turns it on');

  assert.equal(s.say('chat-b', '/alex-ponytail:ponytail off').stdout, 'PONYTAIL MODE OFF');
  assert.equal(s.record('chat-b'), 'off');
  assert.equal(s.record('chat-a'), 'on', '/ponytail off in chat B leaves chat A alone');

  // /ponytail default is gone: three words are not a command, and nothing writes the config file.
  assert.equal(s.say('chat-a', '/ponytail default off').stdout, '');
  assert.equal(s.record('chat-a'), 'on');
  assert.equal(fs.existsSync(path.join(s.root, 'xdg', 'ponytail', 'config.json')), false);

  // /ponytail-review is a one-shot skill, not the mode (#736).
  assert.equal(s.say('chat-b', '/ponytail-review').stdout, '');
  assert.equal(s.say('chat-b', '/alex-ponytail:ponytail-review src/app.js').stdout, '');
  assert.equal(s.record('chat-b'), 'off');
  assert.deepEqual(s.folderState(), { flag: null, modes: [] });
});

test('a /ponytail command counts only as the whole typed message', (t) => {
  const s = setup();
  t.after(s.cleanup);
  s.say('chat-a', 'stop ponytail');

  // A brief from another chat can start with a command and go on: it is not the user's command.
  for (const prompt of ['/ponytail\nImplement the parser.', '/ponytail ultra Task: review x.js']) {
    const result = s.say('chat-a', prompt);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, '', prompt);
    assert.equal(s.record('chat-a'), 'off', prompt);
  }

  // The command alone still works, also after the desktop app's status block.
  assert.equal(s.say('chat-a', '<system-reminder>x</system-reminder>\n/ponytail').stdout, 'PONYTAIL MODE ON');
  assert.equal(s.record('chat-a'), 'on');
  assert.equal(s.say('chat-a', '<system-reminder>x</system-reminder>\n/ponytail off').stdout, 'PONYTAIL MODE OFF');
  assert.equal(s.record('chat-a'), 'off');
});

test('an invalid session id names no file: those hooks keep the folder state', (t) => {
  const s = setup();
  t.after(s.cleanup);
  for (const [id, command, mode] of [
    ['../escape', '/ponytail', 'on'],
    ['x'.repeat(129), '/ponytail off', 'off'],
    ['chat a', '/ponytail', 'on'],
    [42, '/ponytail off', 'off'],
  ]) {
    s.say(id, command);
    assert.deepEqual(s.folderState(), { flag: mode, modes: [mode] }, JSON.stringify(id));
  }
  assert.equal(fs.existsSync(path.join(s.claude, 'ponytail-sessions')), false);
  assert.equal(fs.existsSync(path.join(s.claude, 'escape')), false);
});
