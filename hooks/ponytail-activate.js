#!/usr/bin/env node
// ponytail — SessionStart activation hook.
//
// Runs on every session start: records this chat's mode (see
// ponytail-runtime.js) and, when on, emits the ruleset as hidden SessionStart
// context.

const { getConfiguredDefaultMode, getDefaultMode, isRingActive } = require('./ponytail-config');
const { getPonytailInstructions } = require('./ponytail-instructions');
const { readMode, setMode, writeHookOutput } = require('./ponytail-runtime');

// With the ring (alex-plugins-home) on, a fresh session starts off: the ring
// asks the user first, and loading the ponytail skill turns it on (see
// ponytail-skill-tracker.js). A default the user set still wins.
function startMode() {
  if (!getConfiguredDefaultMode() && isRingActive()) return 'off';
  return getDefaultMode();
}

function activate(mode, sessionId) {
  try {
    setMode(mode, sessionId);
  } catch (e) {
    // Silent fail -- flag is best-effort, don't block the hook
  }
  // "off" is recorded above and emits nothing.
  if (mode === 'off') return;

  try {
    writeHookOutput('SessionStart', getPonytailInstructions());
  } catch (e) {
    // Silent fail — stdout closed/EPIPE at hook exit must not surface as a hook failure
  }
}

// Compaction and resume continue a conversation, so they keep its recorded mode
// (or stay off after "stop ponytail") instead of resetting to the default. With
// nothing recorded, e.g. a resume on a fresh machine or container, they start
// like startup and clear. Claude Code passes the trigger as `source` and the
// chat's `session_id` on stdin.
let input = '';
let done = false;

function finish() {
  if (done) return;
  done = true;
  let data = {};
  try {
    // Strip UTF-8 BOM some shells prepend when piping (breaks JSON.parse)
    data = JSON.parse(input.replace(/^﻿/, '')) || {};
  } catch (e) {
    // No payload, or an unparseable one: treat it as a fresh session
  }
  const continues = data.source === 'compact' || data.source === 'resume';
  activate((continues && readMode(data.session_id)) || startMode(), data.session_id);
}

process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => { input += chunk; });
// Never hang the session start (#443, #790): recover on a stdin error or after
// a short ref'd fallback, and start at the default.
process.stdin.on('end', () => { finish(); process.exit(0); });
process.stdin.on('error', () => { finish(); process.exit(0); });
setTimeout(() => { finish(); process.exit(0); }, 1000);
