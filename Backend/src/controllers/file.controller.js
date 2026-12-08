'use strict';

const { listFiles, getFileHistory } = require('../db/queries/commits');
const { resolveRepo } = require('../db/queries/repos');
const { enrichFileHistoryWithDiffs } = require('../services/git_diff');

function poolOf(req) {
  return req.app.locals.pool;
}

function decodePathParam(raw) {
  try {
    return decodeURIComponent(raw);
  } catch {
    const error = new Error('Invalid URL-encoded file path');
    error.status = 400;
    throw error;
  }
}

async function list(req, res) {
  res.json(await listFiles(poolOf(req), req.repo.id, { limit: req.query.limit }));
}

async function history(req, res) {
  const repoParam = req.params[0] || req.params.id;
  const rawPath = req.params[1] || req.params.path;

  const repo = req.repo || await resolveRepo(poolOf(req), repoParam);
  if (!repo) {
    return res.status(404).json({ message: `Repository not found: ${repoParam}` });
  }

  const filePath = decodePathParam(rawPath);
  const fileHistory = await getFileHistory(poolOf(req), repo.id, filePath);

  if (fileHistory && Array.isArray(fileHistory.entries) && fileHistory.entries.length > 0) {
    fileHistory.entries = await enrichFileHistoryWithDiffs(repo.path, fileHistory.entries, filePath);
  }

  return res.json(fileHistory);
}

module.exports = {
  list,
  history,
  decodePathParam,
};
