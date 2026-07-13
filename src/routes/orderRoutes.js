/**
 * Order Routes
 *
 * POST /orders/create
 * GET  /orders/user
 * GET  /orders/:id
 * POST /orders/:id/ship
 * POST /orders/:id/confirm-delivery
 * POST /orders/:id/dispute
 */
const express = require('express');
const router = express.Router();

const orderController = require('../controllers/orderController');
const { protect } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { createOrderSchema, shipOrderSchema, disputeSchema } = require('../utils/validators');

// All order routes require authentication
router.use(protect);

// IMPORTANT: specific routes BEFORE parameterized :id route
router.post('/create', validate(createOrderSchema), orderController.createOrder);
router.get('/user', orderController.getUserOrders);

router.get('/:id', orderController.getOrder);
router.post('/:id/ship', validate(shipOrderSchema), orderController.shipOrder);
router.post('/:id/confirm-delivery', orderController.confirmDelivery);
router.post('/:id/dispute', validate(disputeSchema), orderController.openDispute);
router.post('/:id/simulate-payment', orderController.simulatePayment);

module.exports = router;

