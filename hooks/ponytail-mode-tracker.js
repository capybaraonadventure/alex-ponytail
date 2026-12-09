#!/usr/bin/env node
// ponytail — UserPromptSubmit hook: turns this chat's mode on or off.
// Inspects what the user typed for /ponytail commands and off words
// ("stop ponytail") and records the mode (per chat, see ponytail-runtime.js).

const { readMode, setMode, writeHookOutput } = require('./ponytail-runtime');

// Claude Code can put text the user did not type into `prompt`: the desktop
// app's status block before the typed words, task results and pasted text,
// each as a paired tag block. Only the rest is what the user typed.
const TAG_BLOCK = /<([A-Za-z][\w-]*)\b[^>]*>[\s\S]*?<\/\1\b[^>]*>/g;

// A /ponytail command counts only as the whole typed text, the command plus
// at most one word ("/ponytail", "/ponytail off"). A brief from another chat
// can start with a command and go on; that is not the user's command.
const COMMAND = /^\/ponytail(?:\s+[a-z]+)?$/;

// These words anywhere in the typed text turn ponytail off, unless "not",
// "don't", "dont" or "never" comes before them in the same sentence ("do not
// remove ponytail"). A hyphen after "ponytail" makes it a skill name ("remove
// ponytail-review output"), not the mode.
const OFF_WORDS = /\b(?:(?:stop|remove|unload|disable|drop|deactivate)\s+(?:the\s+)?ponytail|turn\s+off\s+(?:the\s+)?ponytail|turn\s+ponytail\s+off|ponytail\s+(?:mode\s+)?off)(?![\w-])/gi;
// A phone types "don't" with a curly apostrophe; it is the same word.
const NEGATION = /\b(?:not|don['’]?t|never)\b/i;

function saysOff(text) {
  // Every match counts: "don't stop ponytail. no, wait: stop ponytail" is off.
  for (const match of text.matchAll(OFF_WORDS)) {
    const sentence = text.slice(0, match.index).split(/[.!?\r\n]/).pop();
    if (!NEGATION.test(sentence)) return true;
  }
  return false;
}

function turnOff(sessionId) {
  setMode('off', sessionId);
  writeHookOutput('UserPromptSubmit', 'PONYTAIL MODE OFF');
}

let input = '';
let done = false;

function finish() {
  if (done) return;
  done = true;
  try {
    // Strip UTF-8 BOM some shells prepend when piping (breaks JSON.parse)
    const data = JSON.parse(input.replace(/^﻿/, ''));
    // A plugin-namespaced command (/alex-ponytail:ponytail) is the same command.
    const prompt = String(data.prompt || '').replace(TAG_BLOCK, '').trim().toLowerCase()
      .replace(/^\/(?:alex-)?ponytail:(?=ponytail)/, '/');
    const sessionId = data.session_id;

    if (COMMAND.test(prompt)) {
      // /ponytail off turns it off; /ponytail with anything else turns it on,
      // or reports that it already is (#639).
      if (prompt.split(/\s+/)[1] === 'off') {
        turnOff(sessionId);
      } else if (readMode(sessionId) === 'on') {
        writeHookOutput('UserPromptSubmit', 'PONYTAIL MODE ACTIVE');
      } else {
        setMode('on', sessionId);
        writeHookOutput('UserPromptSubmit', 'PONYTAIL MODE ON');
      }
    } else if (saysOff(prompt)) {
      turnOff(sessionId);
    }
  } catch (e) {
    // Silent fail
  }
}

process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => { input += chunk; });
// Exit on 'end', not just finish(): the fallback timer below must stay ref'd
// (see #790) so it can actually fire when stdin is stuck, and a ref'd timer
// would otherwise keep the process alive for its full 1000ms on this normal
// fast path.
process.stdin.on('end', () => { finish(); process.exit(0); });

// Never hang the session. On Windows, Claude Code runs this hook through a
// PowerShell wrapper that can swallow the piped prompt JSON, so stdin 'end'
// never fires and the hook would block forever (#443). On error, or after a
// short fallback, process whatever arrived and exit. The fallback timer MUST
// stay ref'd: on Windows a stuck ref'd stdin handle keeps the event loop
// alive, and an unref'd timer competing with it is never scheduled (#790).
process.stdin.on('error', () => { finish(); process.exit(0); });
setTimeout(() => { finish(); process.exit(0); }, 1000);
