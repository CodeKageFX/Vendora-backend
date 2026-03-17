/**
 * Admin Routes — all protected by admin role check
 *
 * GET  /admin/stats
 * GET  /admin/orders
 * GET  /admin/disputes
 * POST /admin/resolve-dispute
 * POST /admin/users/:id/ban
 * POST /admin/users/:id/unban
 */
const express = require('express');
const router = express.Router();

const adminController = require('../controllers/adminController');
const { protect, restrictTo } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { resolveDisputeSchema } = require('../utils/validators');

// All admin routes: must be authenticated AND have role 'admin'
router.use(protect, restrictTo('admin'));

router.get('/stats', adminController.getDashboardStats);
router.get('/orders', adminController.getAllOrders);
router.get('/disputes', adminController.getDisputes);
router.post('/resolve-dispute', validate(resolveDisputeSchema), adminController.resolveDispute);
router.post('/users/:id/ban', adminController.banUser);
router.post('/users/:id/unban', adminController.unbanUser);

module.exports = router;

