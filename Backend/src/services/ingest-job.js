'use strict';

/**
 * Background Ingest Job Runner (P1)
 *
 * Coordinates the background ingestion lifecycle:
 * - Single-flight lock per repository path (prevents duplicate simultaneous ingests).
 * - Delegates extraction and storage to src/services/ingest.js.
 * - Progress tracking across Git parsing (0-50%) and PostgreSQL batch insertion (50-100%).
 * - Resilient restart recovery: reconciles with repos.ingested_at as the durable truth.
 * - Preserves the frozen API response shapes:
 *     POST /repos         -> { repo_id: string, status: 'ingesting' }
 *     GET /repos/:id/status -> { pct: number, commit_count: number, status: 'ingesting' | 'done' | 'error' }
 */

const { findRepoByPath, resolveRepo } = require('../db/queries/repos');
const { validateRepoPath } = require('./git_reader');
const { ingestRepository } = require('./ingest');

const jobs = new Map();
const activeJobsByPath = new Map();

function snapshot(job) {
  return {
    pct: Math.max(0, Math.min(100, Math.round(job.pct))),
    commit_count: job.commit_count || 0,
    status: job.status,
    ...(job.error ? { error: job.error } : {}),
  };
}

/**
 * Starts background ingestion of a Git repository.
 *
 * @param {object} pool - PostgreSQL pool
 * @param {string} rawPath - User repository path
 * @param {object} [options]
 * @param {boolean} [options.force=false] - Force re-ingest if already ingested
 * @returns {Promise<{ repo_id: string, status: 'ingesting' }>}
 */
async function startIngest(pool, rawPath, { force = false } = {}) {
  const repoPath = await validateRepoPath(rawPath);

  // 1. Single active job per repository path:
  // If an ingest job is already running for this path, reuse it to avoid duplicate Git processes.
  const runningJob = activeJobsByPath.get(repoPath);
  if (runningJob && runningJob.status === 'ingesting' && !force) {
    return { repo_id: runningJob.repoId, status: 'ingesting' };
  }

  // 2. Check if already ingested and not forced
  const existing = await findRepoByPath(pool, repoPath);
  if (existing && existing.ingested_at && !force) {
    return { repo_id: existing.id, status: 'ingesting' };
  }

  // 3. Reserve or reset the repo entry in PostgreSQL before background work starts
  // This ensures status polling immediately has a valid repoId.
  const repoName = repoPath.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || 'repository';
  const reserved = await pool.query(
    `
    INSERT INTO repos (path, name, default_branch, ingested_at, commit_count)
    VALUES ($1, $2, NULL, NULL, 0)
    ON CONFLICT (path) DO UPDATE
      SET ingested_at = NULL,
          commit_count = 0
    RETURNING id
    `,
    [repoPath, repoName]
  );

  const repoId = reserved.rows[0].id;
  const job = {
    repoId,
    repoPath,
    pct: 2,
    commit_count: 0,
    status: 'ingesting',
    stage: 'initializing',
    error: undefined,
    startedAt: Date.now(),
  };

  jobs.set(repoId, job);
  activeJobsByPath.set(repoPath, job);

  // 4. Background fire-and-forget job execution
  void (async () => {
    try {
      const result = await ingestRepository(pool, repoPath, {
        onProgress: (pct, stage) => {
          job.pct = Math.max(job.pct, pct);
          job.stage = stage;
        },
      });

      job.commit_count = result.commitCount || result.parsedCommits || 0;
      job.pct = 100;
      job.status = 'done';
      job.stage = 'completed';
    } catch (error) {
      job.status = 'error';
      job.error = error instanceof Error ? error.message : String(error);
      // eslint-disable-next-line no-console
      console.error(`[ingest-job] Failed for ${repoPath}:`, job.error);
    } finally {
      activeJobsByPath.delete(repoPath);
    }
  })();

  return { repo_id: repoId, status: 'ingesting' };
}

/**
 * Retrieves the current ingestion status for a repository.
 * Uses in-memory active job if present; falls back to PostgreSQL durable state.
 *
 * @param {object} pool - PostgreSQL pool
 * @param {string} idOrName - Repository UUID or name
 * @returns {Promise<object|null>}
 */
async function getRepoStatus(pool, idOrName) {
  const job = jobs.get(String(idOrName));
  if (job) return snapshot(job);

  const repo = await resolveRepo(pool, idOrName);
  if (!repo) return null;

  // repos.ingested_at is the authoritative durable "done" indicator
  if (repo.ingested_at) {
    return { pct: 100, commit_count: repo.commit_count, status: 'done' };
  }

  // Repository exists in DB with ingested_at = NULL, but not in active memory
  // This indicates an interrupted job (e.g., server was restarted mid-ingest)
  return {
    pct: 0,
    commit_count: repo.commit_count || 0,
    status: 'error',
    error: 'Ingest did not finish. Load the repository again to retry.',
  };
}

/**
 * Returns a list of all tracked background jobs.
 */
function listJobs() {
  return [...jobs.values()].map((job) => ({
    repo_id: job.repoId,
    path: job.repoPath,
    started_at: new Date(job.startedAt).toISOString(),
    ...snapshot(job),
  }));
}

/**
 * For testing: resets internal in-memory job maps.
 */
function resetJobsForTesting() {
  jobs.clear();
  activeJobsByPath.clear();
}

module.exports = {
  startIngest,
  getRepoStatus,
  listJobs,
  resetJobsForTesting,
};
