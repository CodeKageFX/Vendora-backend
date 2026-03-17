/**
 * Escrow Queue
 *
 * BullMQ queue that manages delayed auto-release jobs.
 *
 * Usage:
 *   - enqueueAutoRelease(orderId, delayMs) — add a delayed job
 *   - removeAutoRelease(orderId)           — cancel if buyer confirms
 */
const { Queue } = require('bullmq');
const { getBullMQConnection } = require('../config/redis');
const logger = require('../utils/logger');

const QUEUE_NAME = 'escrow-auto-release';

let escrowQueue = null;

const getEscrowQueue = () => {
  if (!escrowQueue) {
    escrowQueue = new Queue(QUEUE_NAME, {
      connection: getBullMQConnection(),
      defaultJobOptions: {
        attempts: 3, // Retry up to 3 times if job fails
        backoff: {
          type: 'exponential',
          delay: 60000, // 1 minute initial backoff
        },
        removeOnComplete: 100, // Keep last 100 completed jobs for inspection
        removeOnFail: 500,
      },
    });

    escrowQueue.on('error', (err) => {
      logger.error(`Escrow queue error: ${err.message}`);
    });
  }

  return escrowQueue;
};

/**
 * Schedule an auto-release job for a specific order.
 * The job will fire after `delayMs` milliseconds.
 *
 * @param {string} orderId - MongoDB Order ID
 * @param {number} delayMs - Delay in milliseconds (default: 7 days)
 */
const enqueueAutoRelease = async (orderId, delayMs) => {
  const AUTO_RELEASE_DAYS = parseInt(process.env.AUTO_RELEASE_DAYS || '7', 10);
  const delay = delayMs ?? AUTO_RELEASE_DAYS * 24 * 60 * 60 * 1000;

  const queue = getEscrowQueue();
  const jobId = `auto-release-${orderId}`; // Deduplicate: one job per order

  // Remove existing job if re-enqueuing (e.g., re-shipped order)
  const existingJob = await queue.getJob(jobId);
  if (existingJob) {
    await existingJob.remove();
    logger.info(`Removed existing auto-release job for order: ${orderId}`);
  }

  const job = await queue.add(
    'release-escrow',
    { orderId },
    {
      jobId,
      delay,
    }
  );

  const releasesAt = new Date(Date.now() + delay).toISOString();
  logger.info(`Auto-release job enqueued for order ${orderId}. Will trigger at: ${releasesAt}`);

  return job;
};

/**
 * Remove/cancel an auto-release job (e.g., when buyer confirms delivery)
 * @param {string} orderId
 */
const removeAutoRelease = async (orderId) => {
  const queue = getEscrowQueue();
  const jobId = `auto-release-${orderId}`;

  const job = await queue.getJob(jobId);
  if (job) {
    await job.remove();
    logger.info(`Auto-release job cancelled for order: ${orderId}`);
  }
};

module.exports = { getEscrowQueue, enqueueAutoRelease, removeAutoRelease };

