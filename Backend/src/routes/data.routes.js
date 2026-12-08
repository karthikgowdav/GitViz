'use strict';

/**
 * REST API Router (P1 + P2)
 *
 * Exposes the frozen frontend contract (Frontend/src/api/types.ts).
 * Delegates to modular controllers under src/controllers/.
 */

const express = require('express');

const { resolveRepo } = require('../db/queries/repos');
const repoController = require('../controllers/repo.controller');
const commitController = require('../controllers/commit.controller');
const fileController = require('../controllers/file.controller');
const metricsController = require('../controllers/metrics.controller');
const exportController = require('../controllers/export.controller');

const router = express.Router();

function poolOf(req) {
  return req.app.locals.pool;
}

async function repoMiddleware(req, res, next) {
  const repo = await resolveRepo(poolOf(req), req.params.id);
  if (!repo) {
    return res.status(404).json({ message: `Repository not found: ${req.params.id}` });
  }
  req.repo = repo;
  return next();
}

// --- Repository lifecycle ---
router.get('/repos', repoController.list);
router.post('/repos', repoController.create);
router.get('/repos/:id/status', repoController.status);
router.get('/ingest-jobs', repoController.jobs);

// --- Commits ---
router.get('/repos/:id/commits', repoMiddleware, commitController.list);
router.get('/repos/:id/commits/:sha', repoMiddleware, commitController.detail);

// --- Files ---
router.get('/repos/:id/files', repoMiddleware, fileController.list);
router.get(/^\/repos\/([^/]+)\/files\/(.+)\/history$/, fileController.history);

// --- Metrics ---
router.get('/repos/:id/metrics/churn', repoMiddleware, metricsController.churn);
router.get('/repos/:id/metrics/bus-factor', repoMiddleware, metricsController.busFactor);
router.get('/repos/:id/metrics/time-to-merge', repoMiddleware, metricsController.timeToMerge);
router.post('/repos/:id/recompute', repoMiddleware, metricsController.recompute);

// --- Export ---
router.get('/repos/:id/export', repoMiddleware, exportController.exportSnapshot);

module.exports = router;
