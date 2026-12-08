'use strict';

const { getChurn, getBusFactor, getTimeToMerge } = require('../db/queries/metrics');
const { recomputeMetrics } = require('../db/metrics-store');

function poolOf(req) {
  return req.app.locals.pool;
}

async function churn(req, res) {
  res.json(await getChurn(poolOf(req), req.repo.id));
}

async function busFactor(req, res) {
  res.json(await getBusFactor(poolOf(req), req.repo.id));
}

async function timeToMerge(req, res) {
  res.json(await getTimeToMerge(poolOf(req), req.repo.id));
}

async function recompute(req, res) {
  const pool = poolOf(req);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const totals = await recomputeMetrics(client, req.repo.id);
    await client.query('COMMIT');
    res.json({ repo_id: req.repo.id, ...totals });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

module.exports = {
  churn,
  busFactor,
  timeToMerge,
  recompute,
};
