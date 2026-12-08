'use strict';

const express = require('express');
const commitController = require('../controllers/commit.controller');

const router = express.Router({ mergeParams: true });

router.get('/', commitController.list);
router.get('/:sha', commitController.detail);

module.exports = router;
