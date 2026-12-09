#!/usr/bin/env node
// ponytail — SubagentStart hook.
//
// SessionStart context is parent-thread only and never reaches subagents, so
// without this every Agent-spawned subagent runs ponytail-unaware (issue #252).
// When the parent chat is on, inject the same ruleset into each subagent. The
// hook input carries the parent chat's session_id, and only that chat's own
// record counts.

const { getPonytailInstructions } = require('./ponytail-instructions');
const { isSessionId, readMode, writeHookOutput } = require('./ponytail-runtime');

let input = '';
let done = false;

function finish() {
  if (done) return;
  done = true;
  try {
    // Strip UTF-8 BOM some shells prepend when piping (breaks JSON.parse)
    const data = JSON.parse(input.replace(/^﻿/, '')) || {};
    if (isSessionId(data.session_id) && readMode(data.session_id) === 'on') {
      writeHookOutput('SubagentStart', getPonytailInstructions());
    }
  } catch (e) {
    // Unparseable payload: no chat to read, so inject nothing.
  }
}

process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => { input += chunk; });
// Exit on 'end' (not just finish()) so the ref'd fallback timer below can't
// add its full 1000ms to the normal fast path.
process.stdin.on('end', () => { finish(); process.exit(0); });
// Never block the session (#443): on a stdin error or after a short ref'd
// fallback (#790), exit. Without the whole input there is no chat to read, so
// nothing is injected.
process.stdin.on('error', () => process.exit(0));
setTimeout(() => process.exit(0), 1000);
