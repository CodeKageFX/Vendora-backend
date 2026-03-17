/**
 * Order Event Subscribers
 *
 * Subscribes to order lifecycle events and triggers notifications.
 * This keeps notification logic decoupled from business services.
 *
 * Call initOrderEvents() once during app startup.
 */
const eventEmitter = require('./eventEmitter');
const User = require('../models/User');
const Product = require('../models/Product');
const EscrowTransaction = require('../models/EscrowTransaction');
const notificationService = require('../services/notificationService');
const logger = require('../utils/logger');

const safeHandler = (eventName, fn) => async (data) => {
  try {
    await fn(data);
  } catch (err) {
    logger.error(`Event handler error [${eventName}]: ${err.message}`);
  }
};

const initOrderEvents = () => {
  // ─── order:created ───────────────────────────────────────────────────────────
  eventEmitter.on(
    'order:created',
    safeHandler('order:created', async (order) => {
      const [buyer, seller, product] = await Promise.all([
        User.findById(order.buyerId).select('name email'),
        User.findById(order.sellerId).select('name email'),
        Product.findById(order.productId).select('title'),
      ]);
      await notificationService.sendOrderCreatedEmail(buyer, seller, order, product);
    })
  );

  // ─── order:funds_held ────────────────────────────────────────────────────────
  eventEmitter.on(
    'order:funds_held',
    safeHandler('order:funds_held', async (order) => {
      const seller = await User.findById(order.sellerId).select('name email');
      await notificationService.sendFundsHeldEmail(seller, order);
    })
  );

  // ─── order:shipped ───────────────────────────────────────────────────────────
  eventEmitter.on(
    'order:shipped',
    safeHandler('order:shipped', async (order) => {
      const buyer = await User.findById(order.buyerId).select('name email');
      await notificationService.sendItemShippedEmail(buyer, order);
    })
  );

  // ─── order:escrow_released ───────────────────────────────────────────────────
  eventEmitter.on(
    'order:escrow_released',
    safeHandler('order:escrow_released', async (order) => {
      const [seller, escrowTxn] = await Promise.all([
        User.findById(order.sellerId).select('name email'),
        EscrowTransaction.findOne({ orderId: order._id }),
      ]);
      await notificationService.sendEscrowReleasedEmail(seller, order, escrowTxn);
    })
  );

  // ─── order:disputed ──────────────────────────────────────────────────────────
  eventEmitter.on(
    'order:disputed',
    safeHandler('order:disputed', async (order) => {
      const [buyer, seller] = await Promise.all([
        User.findById(order.buyerId).select('name email'),
        User.findById(order.sellerId).select('name email'),
      ]);
      await notificationService.sendDisputeOpenedEmail(buyer, seller, order);
    })
  );

  // ─── order:refunded ──────────────────────────────────────────────────────────
  eventEmitter.on(
    'order:refunded',
    safeHandler('order:refunded', async (order) => {
      const buyer = await User.findById(order.buyerId).select('name email');
      await notificationService.sendRefundEmail(buyer, order);
    })
  );

  logger.info('Order event listeners initialized.');
};

module.exports = { initOrderEvents };

