'use strict';

/**
 * On-Demand Git Diff Service (P1)
 *
 * Implements safe, read-only Git diff generation using argument arrays:
 * - Commit-level diffs via 'git show'
 * - File-level history diffs via 'git show -- <path>' with rename detection (-M)
 * - First-parent diff handling for merge commits (-m --first-parent)
 * - Binary file handling ("Binary files differ")
 * - Size truncation protection for large diffs
 *
 * Scars respected:
 * - The database stores no patches (frozen schema). Diffs are strictly generated on demand.
 * - execFile with args array only (no shell interpolation).
 * - Read-only commands only.
 */

const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);

const MAX_DIFF_BYTES = 1024 * 1024; // 1MB output cap
const CONCURRENCY_LIMIT = 8;

/**
 * Runs a safe read-only git command.
 */
async function gitExecDiff(repoPath, args, { maxBuffer = 5 * 1024 * 1024, timeout = 15000 } = {}) {
  try {
    const { stdout } = await execFileAsync(
      'git',
      [
        '-C', repoPath,
        '-c', 'core.quotepath=false',
        '--no-pager',
        ...args,
      ],
      {
        encoding: 'utf8',
        maxBuffer,
        timeout,
        windowsHide: true,
        env: {
          ...process.env,
          GIT_OPTIONAL_LOCKS: '0',
        },
      }
    );

    return stdout;
  } catch (error) {
    // If Git command exits with an error (e.g. missing object or empty output), return null
    return null;
  }
}

/**
 * Truncates diff text if it exceeds maximum allowable display size.
 */
function sanitizeDiff(rawDiff) {
  if (!rawDiff || typeof rawDiff !== 'string') return null;

  const trimmed = rawDiff.trim();
  if (!trimmed) return null;

  if (trimmed.length > MAX_DIFF_BYTES) {
    return trimmed.slice(0, MAX_DIFF_BYTES) + '\n\n... [diff truncated: output exceeded size limit]';
  }

  return trimmed;
}

/**
 * Retrieves the full unified diff for an entire commit.
 *
 * @param {string} repoPath - Path to Git repository
 * @param {string} sha - Commit SHA
 * @param {object} [options]
 * @param {boolean} [options.isMerge=false] - Whether commit is a merge commit
 * @returns {Promise<string|null>} Unified diff or null if unavailable
 */
async function getCommitDiff(repoPath, sha, { isMerge = false } = {}) {
  if (!repoPath || !sha) return null;

  const args = isMerge
    ? ['show', '-m', '--first-parent', '--format=', '--unified=3', '--no-color', sha]
    : ['show', '--format=', '--unified=3', '--no-color', sha];

  const output = await gitExecDiff(repoPath, args);
  return sanitizeDiff(output);
}

/**
 * Retrieves the unified diff of a specific file for a specific commit.
 * Handles pure file renames, merge commits, binary files, and deleted files.
 *
 * @param {string} repoPath - Path to Git repository
 * @param {string} sha - Commit SHA
 * @param {string|string[]} filePathOrPaths - Path or array of candidate lineage paths
 * @param {string|null} [oldPath=null] - Previous path if renamed in this commit
 * @param {boolean} [isMerge=false] - Whether commit is a merge
 * @returns {Promise<string|null>} Unified diff for the file or null
 */
async function getFileDiff(repoPath, sha, filePathOrPaths, oldPath = null, isMerge = false) {
  if (!repoPath || !sha || !filePathOrPaths) return null;

  let fileArgs;
  if (Array.isArray(filePathOrPaths)) {
    fileArgs = filePathOrPaths.filter(Boolean);
  } else {
    fileArgs = oldPath ? [filePathOrPaths, oldPath] : [filePathOrPaths];
  }

  if (fileArgs.length === 0) return null;

  const args = isMerge
    ? ['show', '-m', '--first-parent', '--format=', '--unified=3', '--no-color', '-M', sha, '--', ...fileArgs]
    : ['show', '--format=', '--unified=3', '--no-color', '-M', sha, '--', ...fileArgs];

  const output = await gitExecDiff(repoPath, args);
  return sanitizeDiff(output);
}

/**
 * Helper to process an array of items with a concurrency limit.
 */
async function mapConcurrent(items, limit, fn) {
  const results = new Array(items.length);
  let index = 0;

  async function worker() {
    while (index < items.length) {
      const current = index++;
      results[current] = await fn(items[current], current);
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

/**
 * Enriches a list of file-history entries with unified diffs on-demand.
 *
 * @param {string} repoPath - Repository path
 * @param {Array<object>} entries - Array of FileHistoryEntry items
 * @param {string} currentPath - Current file path being inspected
 * @returns {Promise<Array<object>>} Enriched entries
 */
async function enrichFileHistoryWithDiffs(repoPath, entries, currentPath) {
  if (!repoPath || !Array.isArray(entries) || entries.length === 0) {
    return entries || [];
  }

  // Collect all known paths across the file lineage (including renames)
  const lineageSet = new Set();
  if (currentPath) lineageSet.add(currentPath);
  for (const entry of entries) {
    if (entry.old_path) lineageSet.add(entry.old_path);
  }
  const lineagePaths = Array.from(lineageSet);

  return mapConcurrent(entries, CONCURRENCY_LIMIT, async (entry) => {
    // If the entry already has a diff, preserve it
    if (entry.diff) return entry;

    const diff = await getFileDiff(
      repoPath,
      entry.sha,
      lineagePaths,
      null,
      Boolean(entry.is_merge)
    );

    return {
      ...entry,
      ...(diff ? { diff } : {}),
    };
  });
}

module.exports = {
  getCommitDiff,
  getFileDiff,
  enrichFileHistoryWithDiffs,
};
