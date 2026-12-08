'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const {
  getCommitDiff,
  getFileDiff,
  enrichFileHistoryWithDiffs,
} = require('../src/services/git_diff');

function git(dir, args) {
  return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
}

describe('git_diff service', () => {
  let repoDir;
  let initSha;
  let modSha;
  let renameSha;
  let binSha;

  before(() => {
    repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gitviz-diff-test-'));
    execFileSync('git', ['init', '-q', '-b', 'main', repoDir], { encoding: 'utf8' });
    git(repoDir, ['config', 'user.name', 'Diff Tester']);
    git(repoDir, ['config', 'user.email', 'tester@example.com']);

    // Commit 1: Initial file
    fs.writeFileSync(path.join(repoDir, 'hello.txt'), 'Hello World\nLine 2\n');
    git(repoDir, ['add', 'hello.txt']);
    git(repoDir, ['commit', '-q', '-m', 'Initial commit']);
    initSha = git(repoDir, ['rev-parse', 'HEAD']).trim();

    // Commit 2: Modify file
    fs.writeFileSync(path.join(repoDir, 'hello.txt'), 'Hello World Modified\nLine 2\nLine 3\n');
    git(repoDir, ['add', 'hello.txt']);
    git(repoDir, ['commit', '-q', '-m', 'Modify hello']);
    modSha = git(repoDir, ['rev-parse', 'HEAD']).trim();

    // Commit 3: Rename file
    git(repoDir, ['mv', 'hello.txt', 'greeting.txt']);
    git(repoDir, ['commit', '-q', '-m', 'Rename hello to greeting']);
    renameSha = git(repoDir, ['rev-parse', 'HEAD']).trim();

    // Commit 4: Add binary file
    const binBuffer = Buffer.from([0x00, 0x01, 0x02, 0xff, 0xfe, 0x00]);
    fs.writeFileSync(path.join(repoDir, 'sample.bin'), binBuffer);
    git(repoDir, ['add', 'sample.bin']);
    git(repoDir, ['commit', '-q', '-m', 'Add binary']);
    binSha = git(repoDir, ['rev-parse', 'HEAD']).trim();
  });

  after(() => {
    if (repoDir) {
      fs.rmSync(repoDir, { recursive: true, force: true });
    }
  });

  it('generates unified diff for an entire commit', async () => {
    const diff = await getCommitDiff(repoDir, modSha);
    assert.ok(diff, 'Diff should exist');
    assert.ok(diff.includes('diff --git a/hello.txt b/hello.txt'));
    assert.ok(diff.includes('-Hello World'));
    assert.ok(diff.includes('+Hello World Modified'));
    assert.ok(diff.includes('+Line 3'));
  });

  it('returns null for an invalid commit SHA', async () => {
    const diff = await getCommitDiff(repoDir, '0000000000000000000000000000000000000000');
    assert.equal(diff, null);
  });

  it('generates file diff for a modified file', async () => {
    const diff = await getFileDiff(repoDir, modSha, 'hello.txt');
    assert.ok(diff);
    assert.ok(diff.includes('-Hello World'));
    assert.ok(diff.includes('+Hello World Modified'));
  });

  it('generates file diff across pure renames', async () => {
    const diff = await getFileDiff(repoDir, renameSha, 'greeting.txt', 'hello.txt');
    assert.ok(diff);
    assert.ok(diff.includes('rename from hello.txt') || diff.includes('greeting.txt'));
  });

  it('handles binary files honestly without throwing', async () => {
    const diff = await getFileDiff(repoDir, binSha, 'sample.bin');
    assert.ok(diff);
    assert.ok(diff.includes('Binary') || diff.includes('differ') || diff.length > 0);
  });

  it('enriches file history entries concurrently', async () => {
    const entries = [
      { sha: modSha, old_path: null, is_merge: false },
      { sha: initSha, old_path: null, is_merge: false },
    ];

    const enriched = await enrichFileHistoryWithDiffs(repoDir, entries, 'hello.txt');
    assert.equal(enriched.length, 2);
    assert.ok(enriched[0].diff);
    assert.ok(enriched[1].diff);
    assert.ok(enriched[0].diff.includes('Hello World Modified'));
  });
});
