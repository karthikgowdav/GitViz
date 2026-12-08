'use strict';

/**
 * Ingestion Service (P1)
 *
 * Coordinates Git repository extraction and PostgreSQL storage:
 * 1. Validates repository path and extracts Git history in a single pass.
 * 2. Hands the parsed payload to P2's transactional bulk ingest (ingestParsedRepo).
 *
 * Honors all frozen contracts:
 * - One git log --numstat pass
 * - One bulk INSERT transaction in PostgreSQL
 * - No row-by-row commits or schema changes
 */

const { parseGitRepository, validateRepoPath } = require('./git_reader');
const { ingestParsedRepo } = require('../db/ingest');

/**
 * Parses a Git repository and stores the resulting data
 * using the existing P2 database ingestion contract.
 *
 * @param {object} pool - PostgreSQL connection pool
 * @param {string} rawPath - Absolute or user path (~/...) to the Git repository
 * @param {object} [options]
 * @param {Function} [options.onProgress] - Callback (pct: number, stage: 'parsing' | 'ingesting')
 * @param {number} [options.batchSize] - Batch size for database inserts
 * @returns {Promise<object>} Database ingestion result
 */
async function ingestRepository(pool, rawPath, options = {}) {
  if (!pool || typeof pool.query !== 'function') {
    throw new Error('Valid database pool is required');
  }

  if (!rawPath || typeof rawPath !== 'string') {
    throw new Error('Repository path must be a non-empty string');
  }

  const { onProgress, batchSize } = options;

  // 1. Resolve and validate the Git repository path (read-only verification)
  const repoPath = await validateRepoPath(rawPath);

  // 2. Extract repository history via single-pass streaming parser (0% -> 50% overall)
  const parsedRepo = await parseGitRepository(repoPath, {
    onProgress: (pct) => {
      if (typeof onProgress === 'function') {
        const overallPct = Math.round(Math.min(50, (pct || 0) * 0.5));
        onProgress(overallPct, 'parsing');
      }
    },
  });

  // 3. Persist the parsed payload into PostgreSQL in one atomic transaction (50% -> 100% overall)
  const ingestResult = await ingestParsedRepo(pool, parsedRepo, {
    batchSize,
    onProgress: (pct) => {
      if (typeof onProgress === 'function') {
        const overallPct = Math.round(50 + Math.min(50, (pct || 0) * 0.5));
        onProgress(overallPct, 'ingesting');
      }
    },
  });

  return {
    ...ingestResult,
    repoPath,
    parsedCommits: parsedRepo.commits.length,
  };
}

module.exports = {
  ingestRepository,
};
