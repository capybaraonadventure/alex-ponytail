#!/usr/bin/env node
// Version-consistency guard. The version is declared in the files listed in
// VERSION_FILES: the Claude Code plugin manifest and package.json. Every release
// bumps both by hand. This script checks:
//   1. every file in VERSION_FILES declares the same X.Y.Z-alx.N version, and
//   2. when run for a tag (GITHUB_REF_TYPE=tag), that version equals the tag.

const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
// This fork's version is upstream's X.Y.Z plus the fork's own release counter:
// 5.3.3-alx.1 is this fork's release 1 on upstream 5.3.3.
const FORK_VERSION = /^\d+\.\d+\.\d+-alx\.\d+$/;

// Every file that declares the project version.
const VERSION_FILES = [
  '.claude-plugin/plugin.json',  // Claude Code plugin — what users install
  'package.json',                // repo root
];

function readVersion(relPath) {
  try {
    // Strip a UTF-8 BOM some Windows editors prepend (breaks JSON.parse).
    const raw = fs.readFileSync(path.join(root, relPath), 'utf8').replace(/^\uFEFF/, '');
    return JSON.parse(raw).version;
  } catch (e) {
    throw new Error(`${relPath}: ${e.message}`);
  }
}

let failed = false;
const versions = VERSION_FILES.map((relPath) => {
  const version = readVersion(relPath);
  if (typeof version !== 'string' || !FORK_VERSION.test(version)) {
    console.error(`${relPath}: version must be upstream's version plus this fork's release counter (X.Y.Z-alx.N), got ${JSON.stringify(version)}`);
    failed = true;
  }
  return [relPath, version];
});

// Every file must declare the same version.
const distinct = [...new Set(versions.map(([, v]) => v))];
if (distinct.length > 1) {
  console.error('Version mismatch — every manifest must share one version:');
  for (const [relPath, version] of versions) console.error(`  ${version}\t${relPath}`);
  failed = true;
}
const shared = distinct.length === 1 ? distinct[0] : null;

// On a release-tag push CI sets GITHUB_REF_TYPE=tag and GITHUB_REF_NAME=vX.Y.Z-alx.N.
// The shared version must equal the tag — this catches tagging a release whose
// version files were never bumped, which mutual agreement alone cannot.
if (shared && process.env.GITHUB_REF_TYPE === 'tag') {
  const tag = process.env.GITHUB_REF_NAME || '';
  const tagVersion = tag.replace(/^v/, '');
  if (FORK_VERSION.test(tagVersion) && tagVersion !== shared) {
    console.error(`release tag ${tag} does not match version ${shared}; bump the version files before tagging`);
    failed = true;
  }
}

if (failed) {
  console.error('Align the version fields (see issue #260) so every manifest shares one version.');
  process.exit(1);
}

console.log(`All ${VERSION_FILES.length} version files pinned at ${shared}.`);
