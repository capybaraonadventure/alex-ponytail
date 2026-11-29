#!/usr/bin/env node
// Builds the ruleset the hooks inject: skills/ponytail/SKILL.md without its frontmatter.

const fs = require('fs');
const path = require('path');

const SKILL_PATH = path.join(__dirname, '..', 'skills', 'ponytail', 'SKILL.md');
const HEADER = 'PONYTAIL MODE ACTIVE';

function getPonytailInstructions() {
  try {
    return HEADER + '\n\n' + fs.readFileSync(SKILL_PATH, 'utf8').replace(/^---[\s\S]*?---\s*/, '');
  } catch (e) {
    return HEADER + '\nThe ruleset did not load: follow skills/ponytail/SKILL.md in the ponytail plugin.';
  }
}

module.exports = { getPonytailInstructions };
