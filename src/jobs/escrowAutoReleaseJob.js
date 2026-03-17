/**
 * Escrow Auto-Release Background Job
 *
 * Uses BullMQ to process delayed jobs that auto-release escrow funds
 * to sellers when the buyer hasn't confirmed delivery within 7 days.
 *
 * Flow:
 *  1. When order enters FUNDS_HELD state, a delayed job is enqueued
 *     with a 7-day delay (see escrowQueue.js).
 *  2. This worker picks up the job after the delay.
 *  3. It checks the order is still in a releasable state.
 *  4. If yes, calls escrowService.releaseToSeller() with 'auto' as releasedBy.
 */
const { Worker } = require('bullmq');
const { getBullMQConnection } = require('../config/redis');
const escrowService = require('../services/escrowService');
const Order = require('../models/Order');
const { ORDER_STATUS } = require('../models/Order');
const logger = require('../utils/logger');

const QUEUE_NAME = 'escrow-auto-release';

let worker = null;

/**
 * Initialize the BullMQ worker for auto-release jobs
 */
const initEscrowAutoReleaseWorker = () => {
  worker = new Worker(
    QUEUE_NAME,
    async (job) => {
      const { orderId } = job.data;

      logger.info(`Processing auto-release job for order: ${orderId}`);

      // Re-fetch current order state to check if release is still needed
      const order = await Order.findById(orderId);

      if (!order) {
        logger.warn(`Auto-release: Order ${orderId} not found. Skipping.`);
        return { skipped: true, reason: 'Order not found' };
      }

      // Only release if order is still waiting (buyer never confirmed)
      if (![ORDER_STATUS.FUNDS_HELD, ORDER_STATUS.SHIPPED].includes(order.status)) {
        logger.info(
          `Auto-release: Order ${orderId} already in ${order.status} state. Skipping.`
        );
        return { skipped: true, reason: `Already ${order.status}` };
      }

      // Trigger automatic escrow release
      await escrowService.releaseToSeller(orderId, null, 'auto');

      logger.info(`Auto-release COMPLETE for order: ${orderId}`);
      return { released: true, orderId };
    },
    {
      connection: getBullMQConnection(),
      concurrency: 5, // Process up to 5 auto-release jobs concurrently
    }
  );

  worker.on('completed', (job, result) => {
    logger.info(`Auto-release job ${job.id} completed:`, result);
  });

  worker.on('failed', (job, err) => {
    logger.error(`Auto-release job ${job?.id} failed: ${err.message}`);
  });

  worker.on('error', (err) => {
    logger.error(`Auto-release worker error: ${err.message}`);
  });

  logger.info('Escrow auto-release worker started.');
  return worker;
};

const stopWorker = async () => {
  if (worker) {
    await worker.close();
    logger.info('Escrow auto-release worker stopped.');
  }
};

module.exports = { initEscrowAutoReleaseWorker, stopWorker };

