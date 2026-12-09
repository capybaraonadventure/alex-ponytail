#!/usr/bin/env node
// ponytail — PostToolUse hook for Claude Code's Skill tool.
//
// When Claude loads the ponytail skill itself (for example after the ring's
// yes), the skill's text brings the rules into the conversation, but nothing
// recorded the mode, so subagents got no rules. Record it here, exactly as
// typing /ponytail would. Prints nothing.

const { setMode } = require('./ponytail-runtime');

let input = '';
let done = false;

function finish() {
  if (done) return;
  done = true;
  try {
    const data = JSON.parse(input.replace(/^﻿/, ''));
    // A subagent's hook input has agent_id and the parent chat's session_id:
    // a subagent's skill load must not turn the parent chat on.
    if (data.agent_id) return;
    const toolInput = data.tool_input || {};
    const skill = String(toolInput.skill || '').trim().toLowerCase();
    // The mode itself (ponytail or <plugin>:ponytail), not ponytail-review.
    if (!/^(?:[\w.-]+:)?ponytail$/.test(skill)) return;
    const arg = String(toolInput.args || '').trim().toLowerCase().split(/\s+/)[0];
    setMode(arg === 'off' ? 'off' : 'on', data.session_id);
  } catch (e) {
    // Best effort: never block a tool call
  }
}

process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => { input += chunk; });
process.stdin.on('end', () => { finish(); process.exit(0); });
process.stdin.on('error', () => { finish(); process.exit(0); });
setTimeout(() => { finish(); process.exit(0); }, 1000);
