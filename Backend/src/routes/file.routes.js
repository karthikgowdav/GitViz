'use strict';

const express = require('express');
const fileController = require('../controllers/file.controller');

const router = express.Router({ mergeParams: true });

router.get('/', fileController.list);
router.get(/^\/(.+)\/history$/, fileController.history);

module.exports = router;
