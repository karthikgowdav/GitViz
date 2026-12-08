'use strict';

const { InvalidCursorError, listCommits, getCommitDetail } = require('../db/queries/commits');
const { getCommitDiff } = require('../services/git_diff');

function poolOf(req) {
  return req.app.locals.pool;
}

async function list(req, res, next) {
  try {
    const result = await listCommits(poolOf(req), req.repo.id, {
      cursor: req.query.cursor || null,
      limit: req.query.limit,
    });
    res.json(result);
  } catch (error) {
    if (error instanceof InvalidCursorError) {
      res.status(400).json({ message: error.message });
      return;
    }
    next(error);
  }
}

async function detail(req, res) {
  const commit = await getCommitDetail(poolOf(req), req.repo.id, req.params.sha);
  if (!commit) {
    return res.status(404).json({ message: `Commit not found: ${req.params.sha}` });
  }

  const diff = await getCommitDiff(req.repo.path, req.params.sha, { isMerge: commit.is_merge });

  return res.json({
    ...commit,
    ...(diff ? { diff } : {}),
  });
}

module.exports = {
  list,
  detail,
};
