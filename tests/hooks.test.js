#!/usr/bin/env node

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');

const { DEFAULT_MODE, getDefaultMode } = require('../hooks/ponytail-config');
const { getPonytailInstructions } = require('../hooks/ponytail-instructions');

// Keep the base env clean so the default-dir checks are deterministic.
delete process.env.CLAUDE_CONFIG_DIR;
delete process.env.CLAUDE_PLUGIN_ROOT;
// A leaked project dir would move the flag into ponytail-modes/ (#662).
delete process.env.CLAUDE_PROJECT_DIR;
// A leaked default would change every start mode asserted below.
delete process.env.PONYTAIL_DEFAULT_MODE;

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'ponytail-hooks-'));
// Runs on normal exit and on assertion-throw exit; force makes it idempotent.
process.on('exit', () => fs.rmSync(temp, { recursive: true, force: true }));

const home = path.join(temp, 'home');
fs.mkdirSync(home, { recursive: true });

// Every hook run gets a throwaway home and config dirs, so no case can read or
// delete the real ~/.claude, ~/.config/ponytail or %APPDATA%\ponytail state.
// USERPROFILE alongside HOME: os.homedir() reads USERPROFILE on Windows, HOME on POSIX.
const isolated = {
  HOME: home,
  USERPROFILE: home,
  XDG_CONFIG_HOME: path.join(temp, 'xdg-config'),
  APPDATA: path.join(temp, 'appdata'),
};

function run(script, env, input = '') {
  return spawnSync(process.execPath, [path.join(root, 'hooks', script)], {
    env: { ...process.env, ...isolated, ...env },
    input,
    encoding: 'utf8',
  });
}

let result;

// Off-mode SessionStart records "off" over a stale mode, so a later compaction
// or resume stays off, and emits nothing.
{
  const statePath = path.join(home, '.claude', '.ponytail-active');
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(statePath, 'on');
  result = run('ponytail-activate.js', { PONYTAIL_DEFAULT_MODE: 'off' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, '', 'SessionStart must stay silent when ponytail is off');
  assert.equal(fs.readFileSync(statePath, 'utf8'), 'off', 'stale mode state must be replaced by off');
}

// The manifest commands run clean through /bin/sh, which native Windows lacks
// (#774); skip them there so the rest of this file still runs. WSL2 can hand
// hooks a backslashed root (\home\user\...); the commands turn it back into a
// POSIX path, so both shapes must load the script (#646).
if (fs.existsSync('/bin/sh')) {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'hooks', 'claude-hooks.json'), 'utf8'));
  const commands = Object.values(manifest.hooks).flat().flatMap((entry) => entry.hooks).map((h) => h.command);
  assert.ok(commands.length === 4, 'four hook commands');
  for (const command of commands) {
    for (const pluginRoot of [root, root.split(path.sep).join('\\')]) {
      result = spawnSync('/bin/sh', ['-c', command], {
        env: { ...process.env, ...isolated, CLAUDE_PLUGIN_ROOT: pluginRoot },
        encoding: 'utf8',
      });
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stderr, '', command);
    }
  }
}

// Default start: on, recorded in the shared flag when there is no chat id, and
// the ruleset as raw SessionStart output.
result = run('ponytail-activate.js', {});
assert.equal(result.status, 0, result.stderr);
assert.equal(fs.readFileSync(path.join(home, '.claude', '.ponytail-active'), 'utf8'), 'on');
assert.equal(result.stdout, getPonytailInstructions());

// CLAUDE_CONFIG_DIR overrides ~/.claude for the flag file (issue #34).
{
  const home2 = path.join(temp, 'home2');
  fs.mkdirSync(home2, { recursive: true });
  const customConfigDir = path.join(temp, 'custom-claude');
  result = run('ponytail-activate.js', { HOME: home2, USERPROFILE: home2, CLAUDE_CONFIG_DIR: customConfigDir });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(fs.readFileSync(path.join(customConfigDir, '.ponytail-active'), 'utf8'), 'on');
  assert.equal(
    fs.existsSync(path.join(home2, '.claude', '.ponytail-active')),
    false,
    'flag must not land in ~/.claude when CLAUDE_CONFIG_DIR is set',
  );
}

// SubagentStart: when the parent chat is on, the ruleset goes into each
// subagent (issue #252) in the hookSpecificOutput JSON form, or Claude Code
// drops it. Only the parent chat's own record counts.
{
  const subHome = path.join(temp, 'sub-home');
  const subRecord = path.join(subHome, '.claude', 'ponytail-sessions', 'chat-1');
  fs.mkdirSync(path.dirname(subRecord), { recursive: true });
  const subEnv = { HOME: subHome, USERPROFILE: subHome };
  const subChat = JSON.stringify({ session_id: 'chat-1' });

  fs.writeFileSync(subRecord, 'on');
  result = run('ponytail-subagent.js', subEnv, subChat);
  assert.equal(result.status, 0, result.stderr);
  const output = JSON.parse(result.stdout);
  assert.equal(output.hookSpecificOutput.hookEventName, 'SubagentStart');
  assert.equal(output.hookSpecificOutput.additionalContext, getPonytailInstructions());

  fs.writeFileSync(subRecord, 'off');
  result = run('ponytail-subagent.js', subEnv, subChat);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, '', 'SubagentStart must stay silent when the chat is off');

  // No record → ponytail off → inject nothing (empty stdout, no failure).
  fs.unlinkSync(subRecord);
  result = run('ponytail-subagent.js', subEnv, subChat);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, '', 'SubagentStart must stay silent without a record');
}

// The default: PONYTAIL_DEFAULT_MODE, then the config file, then on. Anything
// but on/off (an old level name, review) falls back to the next source.
{
  const configHome = path.join(temp, 'config-home');
  const configPath = path.join(configHome, 'ponytail', 'config.json');
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  const prevXdg = process.env.XDG_CONFIG_HOME;
  process.env.XDG_CONFIG_HOME = configHome;
  try {
    assert.equal(DEFAULT_MODE, 'on');
    assert.equal(getDefaultMode(), 'on', 'no env var, no config file: on');
    fs.writeFileSync(configPath, '﻿' + JSON.stringify({ defaultMode: 'off' }));
    assert.equal(getDefaultMode(), 'off', 'the config file (with a BOM) sets the default');
    process.env.PONYTAIL_DEFAULT_MODE = ' ON ';
    assert.equal(getDefaultMode(), 'on', 'the env var wins over the config file');
    for (const stray of ['full', 'ultra', 'review']) {
      process.env.PONYTAIL_DEFAULT_MODE = stray;
      assert.equal(getDefaultMode(), 'off', `PONYTAIL_DEFAULT_MODE=${stray} falls through to the config file`);
    }
    fs.writeFileSync(configPath, JSON.stringify({ defaultMode: 'lite' }));
    assert.equal(getDefaultMode(), 'on', 'an unknown config value falls through to on');
  } finally {
    delete process.env.PONYTAIL_DEFAULT_MODE;
    if (prevXdg === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = prevXdg;
  }
}

// A loaded PC can take a second or more just to start node, so the time
// limits below only check for a hang. 5000ms still catches one: the stdin
// fallback is 1000ms, and the host kills a hook after 15s.
const HANG_LIMIT_MS = 5000;

// Normal path stays fast: 'end' exits explicitly, so the (ref'd) fallback
// timer never adds its full 1000ms to a prompt that does reach EOF. On the
// clock a slow node start looks like that delay, so a probe preloaded into
// the hook reports whether a timer fired before the exit.
{
  const probe = path.join(temp, 'timer-probe.js');
  fs.writeFileSync(probe, [
    "const fs = require('fs');",
    'const realSetTimeout = setTimeout;',
    'global.setTimeout = (fn, ms, ...args) => realSetTimeout(() => {',
    "  fs.writeSync(2, 'timer of ' + ms + 'ms fired\\n');",
    '  fn(...args);',
    '}, ms, ...args);',
  ].join('\n'));
  const t0 = Date.now();
  const r = spawnSync(process.execPath, ['--require', probe, path.join(root, 'hooks', 'ponytail-mode-tracker.js')], {
    env: { ...process.env, ...isolated },
    input: JSON.stringify({ prompt: 'hi' }),
    encoding: 'utf8',
  });
  const elapsed = Date.now() - t0;
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stderr, /timer of \d+ms fired/, "ref'd fallback timer is delaying EOF exits");
  assert.ok(elapsed < HANG_LIMIT_MS, `normal path took ${elapsed}ms`);
}

// #790: when stdin never emits 'end' (the Windows PowerShell wrapper can
// swallow the piped JSON, #443), the hook must still exit on its own via the
// 1000ms fallback timer, not hang until the host's watchdog kills it. An
// unref'd timer never fires in that state on Windows (a ref'd stdin keeps the
// loop alive and the unref'd timer is never scheduled), so the timer is ref'd;
// that contract is also asserted statically below. spawnSync's timeout acts as
// the watchdog: status null / SIGTERM means the hook hung.
{
  const hangHome = path.join(temp, 'hang-home');
  fs.mkdirSync(hangHome, { recursive: true });
  const hangEnv = { HOME: hangHome, USERPROFILE: hangHome, CLAUDE_CONFIG_DIR: hangHome };
  for (const script of ['ponytail-mode-tracker.js', 'ponytail-subagent.js', 'ponytail-skill-tracker.js']) {
    const r = spawnSync(process.execPath, [path.join(root, 'hooks', script)], {
      env: { ...process.env, ...isolated, ...hangEnv },
      timeout: HANG_LIMIT_MS,
      encoding: 'utf8',
    });
    assert.notEqual(r.status, null, `${script} never exited on its fallback with open stdin (#790)`);
    assert.equal(r.status, 0, `${script} exited non-zero on its fallback (#790): ${r.stderr}`);
    assert.ok(r.signal === null || r.signal === undefined, `${script} was watchdog-killed; 1s fallback did not fire (#790)`);

    const src = fs.readFileSync(path.join(root, 'hooks', script), 'utf8');
    assert.ok(!src.includes('.unref('), `${script} fallback timer must stay ref'd (#790)`);
  }
}

// #662/#809: two Claude Code sessions in different repos keep their own mode.
// Hooks without a session id (input that never arrived) still keep it per
// project; with one, each chat keeps its own (see per-chat.test.js).
{
  const projHome = path.join(temp, 'per-project-home');
  fs.mkdirSync(projHome, { recursive: true });
  const repoA = { HOME: projHome, USERPROFILE: projHome, CLAUDE_PROJECT_DIR: '/work/repo-a' };
  const repoB = { HOME: projHome, USERPROFILE: projHome, CLAUDE_PROJECT_DIR: '/work/repo-b' };
  // The mode as the runtime reads it without a session id.
  const liveMode = (env) => {
    const r = spawnSync(process.execPath, [
      '-e', 'process.stdout.write(String(require(process.argv[1]).readMode()))',
      path.join(root, 'hooks', 'ponytail-runtime.js'),
    ], { env: { ...process.env, ...isolated, ...env }, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };

  run('ponytail-activate.js', repoA);
  run('ponytail-activate.js', { ...repoB, PONYTAIL_DEFAULT_MODE: 'off' });
  assert.equal(liveMode(repoA), 'on', 'an off session in repo B must not clear repo A');
  assert.equal(liveMode(repoB), 'off');

  run('ponytail-mode-tracker.js', repoB, JSON.stringify({ prompt: '/ponytail' }));
  assert.equal(liveMode(repoB), 'on');
  run('ponytail-mode-tracker.js', repoA, JSON.stringify({ prompt: '/ponytail off' }));
  assert.equal(liveMode(repoA), 'off', '/ponytail off works in repo A');
  assert.equal(liveMode(repoB), 'on', '/ponytail off in repo A leaves repo B alone');

  // Paths with a directory separator and an underscore must not share a mode.
  const nested = path.join(temp, 'project', 'nested');
  const sibling = path.join(temp, 'project_nested');
  fs.mkdirSync(nested, { recursive: true });
  fs.mkdirSync(sibling, { recursive: true });
  const nestedEnv = { HOME: projHome, USERPROFILE: projHome, CLAUDE_PROJECT_DIR: nested };
  const siblingEnv = { HOME: projHome, USERPROFILE: projHome, CLAUDE_PROJECT_DIR: sibling };
  run('ponytail-activate.js', nestedEnv);
  if (process.platform === 'win32') {
    assert.equal(liveMode({ ...nestedEnv, CLAUDE_PROJECT_DIR: nested.replace(/\\/g, '/') }), 'on',
      'alternate path separators still identify the same project');
  }
  run('ponytail-activate.js', { ...siblingEnv, PONYTAIL_DEFAULT_MODE: 'off' });
  assert.equal(liveMode(nestedEnv), 'on', 'an off sibling must not clear the nested project');
  assert.equal(liveMode(siblingEnv), 'off');
}

// #639: bare /ponytail switches ponytail on when it is off, and only reports
// when it is already on.
{
  const bareHome = path.join(temp, 'bare-home');
  const bareFlag = path.join(bareHome, '.claude', '.ponytail-active');
  fs.mkdirSync(path.dirname(bareFlag), { recursive: true });
  const bareEnv = { HOME: bareHome, USERPROFILE: bareHome };
  const bare = (env) => run('ponytail-mode-tracker.js', env, JSON.stringify({ prompt: '/ponytail' }));

  fs.writeFileSync(bareFlag, 'on');
  assert.equal(bare(bareEnv).stdout, 'PONYTAIL MODE ACTIVE');
  assert.equal(fs.readFileSync(bareFlag, 'utf8'), 'on');

  fs.unlinkSync(bareFlag);
  assert.equal(bare(bareEnv).stdout, 'PONYTAIL MODE ON');
  assert.equal(fs.readFileSync(bareFlag, 'utf8'), 'on', 'bare /ponytail switches an unrecorded session on');

  fs.writeFileSync(bareFlag, 'off');
  assert.equal(bare({ ...bareEnv, PONYTAIL_DEFAULT_MODE: 'off' }).stdout, 'PONYTAIL MODE ON');
  assert.equal(fs.readFileSync(bareFlag, 'utf8'), 'on', 'bare /ponytail switches a stopped session on, even with an off default');
}

// Compaction and resume continue the conversation: they keep the recorded mode
// instead of resetting to the default. startup and clear start at the default.
{
  const keepHome = path.join(temp, 'keep-home');
  const keepFlag = path.join(keepHome, '.claude', '.ponytail-active');
  const keepEnv = { HOME: keepHome, USERPROFILE: keepHome };
  const start = (source) => run('ponytail-activate.js', keepEnv, JSON.stringify({ source }));
  const say = (prompt) => run('ponytail-mode-tracker.js', keepEnv, JSON.stringify({ prompt }));

  for (const source of ['compact', 'resume']) {
    start('startup');
    assert.match(start(source).stdout, /^PONYTAIL MODE ACTIVE/, `${source} must keep the chat on`);

    for (const stop of ['stop ponytail', '/ponytail off']) {
      say('/ponytail');
      say(stop);
      assert.equal(start(source).stdout, '', `${source} must not switch a session back on after "${stop}"`);
      assert.equal(fs.readFileSync(keepFlag, 'utf8'), 'off', `${source} must keep ponytail off after "${stop}"`);
      assert.equal(start(source).stdout, '', `a second ${source} must stay off after "${stop}"`);
    }
  }

  // Nothing recorded, e.g. a resume on a fresh machine or container: the default.
  fs.rmSync(keepFlag);
  assert.match(start('resume').stdout, /^PONYTAIL MODE ACTIVE/, 'an unrecorded resume starts at the default');

  // startup and clear start a new conversation at the default, even after "stop ponytail".
  for (const source of ['startup', 'clear']) {
    say('stop ponytail');
    assert.match(start(source).stdout, /^PONYTAIL MODE ACTIVE/, `${source} must start at the default`);
  }
}

// The injected ruleset is SKILL.md without its frontmatter, under one header.
{
  const rules = getPonytailInstructions();
  const skill = fs.readFileSync(path.join(root, 'skills', 'ponytail', 'SKILL.md'), 'utf8');
  assert.ok(rules.startsWith('PONYTAIL MODE ACTIVE\n\n# Ponytail\n'));
  assert.ok(skill.endsWith(rules.slice('PONYTAIL MODE ACTIVE\n\n'.length)), 'the body is SKILL.md verbatim');
  assert.doesNotMatch(rules, /^name: ponytail/m, 'the frontmatter is stripped');
  assert.match(rules, /Search first/);
}

// Without a readable SKILL.md the hooks point at the skill instead of carrying
// a stale copy of the rules.
{
  const plugin = path.join(temp, 'plugin-without-skills');
  fs.cpSync(path.join(root, 'hooks'), path.join(plugin, 'hooks'), { recursive: true });
  const r = spawnSync(process.execPath, [path.join(plugin, 'hooks', 'ponytail-activate.js')], {
    env: { ...process.env, ...isolated, HOME: path.join(temp, 'no-skill-home'), USERPROFILE: path.join(temp, 'no-skill-home') },
    input: '',
    encoding: 'utf8',
  });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(
    r.stdout,
    'PONYTAIL MODE ACTIVE\nThe ruleset did not load: follow skills/ponytail/SKILL.md in the ponytail plugin.',
  );
}

console.log('hook checks passed');
