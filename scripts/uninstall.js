#!/usr/bin/env node
// ponytail — removes state ponytail wrote outside the plugin's own files: the
// mode flags and the config file. The plugin files themselves are removed by
// `/plugin remove alex-ponytail` (see INSTALL.md); this only cleans up what that
// command can't see.

const fs = require('fs');
const path = require('path');
const { getConfigPath, getClaudeDir } = require('../hooks/ponytail-config');

function removeIfExists(filePath, label) {
  try {
    fs.unlinkSync(filePath);
    console.log(`Removed ${label}: ${filePath}`);
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
}

function removeDirIfExists(dirPath, label) {
  if (!fs.existsSync(dirPath)) return;
  fs.rmSync(dirPath, { recursive: true });
  console.log(`Removed ${label}: ${dirPath}`);
}

removeIfExists(path.join(getClaudeDir(), '.ponytail-active'), 'mode flag');
removeDirIfExists(path.join(getClaudeDir(), 'ponytail-modes'), 'per-project mode flags');
removeDirIfExists(path.join(getClaudeDir(), 'ponytail-sessions'), 'per-chat mode records');
removeIfExists(getConfigPath(), 'config file');
