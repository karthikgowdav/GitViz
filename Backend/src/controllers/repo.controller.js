'use strict';

const { resolveRepo, listRepos } = require('../db/queries/repos');
const { startIngest, getRepoStatus, listJobs } = require('../services/ingest-job');

function poolOf(req) {
  return req.app.locals.pool;
}

async function list(req, res) {
  const repos = await listRepos(poolOf(req));
  res.json(repos);
}

async function create(req, res) {
  const { path: repoPath, reingest } = req.body || {};
  const result = await startIngest(poolOf(req), repoPath, { force: Boolean(reingest) });
  res.status(202).json(result);
}

async function status(req, res) {
  const repoStatus = await getRepoStatus(poolOf(req), req.params.id);
  if (!repoStatus) {
    return res.status(404).json({ message: `Repository not found: ${req.params.id}` });
  }
  return res.json(repoStatus);
}

function jobs(req, res) {
  res.json(listJobs());
}

module.exports = {
  list,
  create,
  status,
  jobs,
};
