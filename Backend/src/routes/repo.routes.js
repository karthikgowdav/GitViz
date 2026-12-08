'use strict';

const express = require('express');
const repoController = require('../controllers/repo.controller');

const router = express.Router();

router.get('/', repoController.list);
router.post('/', repoController.create);
router.get('/:id/status', repoController.status);

module.exports = router;
