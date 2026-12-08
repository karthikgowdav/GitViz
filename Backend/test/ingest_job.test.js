'use strict';

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const {
  startIngest,
  getRepoStatus,
  listJobs,
  resetJobsForTesting,
} = require('../src/services/ingest-job');
const { ingestRepository } = require('../src/services/ingest');

describe('ingest-job service lifecycle & concurrency', () => {
  beforeEach(() => {
    resetJobsForTesting();
  });

  it('rejects invalid inputs to ingestRepository', async () => {
    await assert.rejects(
      () => ingestRepository(null, '/path'),
      /Valid database pool is required/i
    );

    await assert.rejects(
      () => ingestRepository({ query: () => {} }, ''),
      /Repository path must be a non-empty string/i
    );
  });

  it('reconciles status from database when job is not in memory', async () => {
    // Mock pool for completed repo
    const mockCompletedPool = {
      query: async (sql, params) => {
        if (sql.includes('FROM repos')) {
          return {
            rows: [
              {
                id: '11111111-1111-1111-1111-111111111111',
                name: 'completed-repo',
                path: '/repos/completed',
                ingested_at: new Date().toISOString(),
                commit_count: 42,
              },
            ],
          };
        }
        return { rows: [] };
      },
    };

    const doneStatus = await getRepoStatus(mockCompletedPool, '11111111-1111-1111-1111-111111111111');
    assert.deepEqual(doneStatus, {
      pct: 100,
      commit_count: 42,
      status: 'done',
    });

    // Mock pool for interrupted repo (restart recovery)
    const mockInterruptedPool = {
      query: async (sql, params) => {
        if (sql.includes('FROM repos')) {
          return {
            rows: [
              {
                id: '22222222-2222-2222-2222-222222222222',
                name: 'interrupted-repo',
                path: '/repos/interrupted',
                ingested_at: null,
                commit_count: 0,
              },
            ],
          };
        }
        return { rows: [] };
      },
    };

    const errorStatus = await getRepoStatus(mockInterruptedPool, '22222222-2222-2222-2222-222222222222');
    assert.equal(errorStatus.status, 'error');
    assert.equal(errorStatus.pct, 0);
    assert.match(errorStatus.error, /Ingest did not finish/i);
  });

  it('returns null for unknown repository', async () => {
    const mockEmptyPool = {
      query: async () => ({ rows: [] }),
    };

    const status = await getRepoStatus(mockEmptyPool, '33333333-3333-3333-3333-333333333333');
    assert.equal(status, null);
  });
});
