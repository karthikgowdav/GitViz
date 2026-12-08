'use strict';

const express = require('express');
const exportController = require('../controllers/export.controller');

const router = express.Router({ mergeParams: true });

router.get('/', exportController.exportSnapshot);

module.exports = router;
