const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

// This fork's version is upstream's version plus the fork's own release
// counter: 5.3.3-alx.1 is this fork's release 1 on upstream 5.3.3.

// Runs a copy of the guard in a throwaway repo whose version files declare `version`.
function check(t, version) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ponytail-versions-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'scripts'));
  fs.mkdirSync(path.join(dir, '.claude-plugin'));
  const guard = path.join(dir, 'scripts', 'check-versions.js');
  fs.copyFileSync(path.join(__dirname, '..', 'scripts', 'check-versions.js'), guard);
  for (const file of ['package.json', '.claude-plugin/plugin.json']) {
    fs.writeFileSync(path.join(dir, file), JSON.stringify({ version }));
  }
  const env = { ...process.env };
  for (const key of ['GITHUB_REF_TYPE', 'GITHUB_REF_NAME']) delete env[key];
  return spawnSync(process.execPath, [guard], { env, encoding: 'utf8' });
}

test("upstream's version plus the fork's release counter passes", t => {
  const result = check(t, '5.3.3-alx.1');
  assert.equal(result.status, 0, result.stderr);
});

test("upstream's bare version fails: it names upstream's release, not this fork's", t => {
  const result = check(t, '5.3.3');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /X\.Y\.Z-alx\.N/);
});
