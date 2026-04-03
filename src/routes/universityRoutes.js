/**
 * University Routes (Public)
 *
 * GET /universities — list all active universities
 *
 * Admin university routes are mounted inside adminRoutes.js
 * under /admin/universities
 */
const express = require('express');
const router = express.Router();

const universityController = require('../controllers/universityController');

// Public: no authentication required — needed for registration dropdown
router.get('/', universityController.listActiveUniversities);

module.exports = router;

