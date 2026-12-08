'use strict';

const express = require('express');
const metricsController = require('../controllers/metrics.controller');

const router = express.Router({ mergeParams: true });

router.get('/churn', metricsController.churn);
router.get('/bus-factor', metricsController.busFactor);
router.get('/time-to-merge', metricsController.timeToMerge);

module.exports = router;
