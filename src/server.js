/**
 * Vendora Server Entry Point
 *
 * Responsibilities:
 *  1. Load environment variables
 *  2. Connect to MongoDB
 *  3. Initialize event listeners
 *  4. Start BullMQ background workers
 *  5. Start the HTTP server
 *  6. Handle uncaught exceptions and unhandled rejections
 */
require('dotenv').config();

const app = require('./app');
const connectDB = require('./config/database');
const { initOrderEvents } = require('./events/orderEvents');
const { initEscrowAutoReleaseWorker, stopWorker } = require('./jobs/escrowAutoReleaseJob');
const logger = require('./utils/logger');

const PORT = process.env.PORT || 5000;

// ── Handle uncaught synchronous exceptions ─────────────────────────────────────
process.on('uncaughtException', (err) => {
  logger.error(`UNCAUGHT EXCEPTION: ${err.message}`, { stack: err.stack });
  process.exit(1);
});

// ── Bootstrap ─────────────────────────────────────────────────────────────────
const bootstrap = async () => {
  try {
    // 1. Connect to MongoDB
    await connectDB();

    // 2. Register order event listeners (notifications, etc.)
    initOrderEvents();

    // 3. Start escrow auto-release background worker
    // Workers are only started if Redis is available
    if (process.env.REDIS_HOST) {
      initEscrowAutoReleaseWorker();
    } else {
      logger.warn(
        'REDIS_HOST not set. Escrow auto-release worker will NOT start. ' +
        'Set REDIS_HOST in .env for background job support.'
      );
    }

    // 4. Start HTTP server
    const server = app.listen(PORT, () => {
      logger.info(`🚀 Vendora API running on port ${PORT} [${process.env.NODE_ENV || 'development'}]`);
    });

    // ── Graceful shutdown ────────────────────────────────────────────────────
    const shutdown = async (signal) => {
      logger.info(`${signal} received. Shutting down gracefully...`);

      server.close(async () => {
        logger.info('HTTP server closed.');
        await stopWorker();
        process.exit(0);
      });

      // Force shutdown if graceful exit takes too long
      setTimeout(() => {
        logger.error('Graceful shutdown timeout. Forcing exit.');
        process.exit(1);
      }, 10000);
    };

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));

    // ── Handle unhandled promise rejections ──────────────────────────────────
    process.on('unhandledRejection', (err) => {
      logger.error(`UNHANDLED REJECTION: ${err.message}`, { stack: err.stack });
      server.close(() => process.exit(1));
    });
  } catch (err) {
    logger.error(`Bootstrap failed: ${err.message}`, { stack: err.stack });
    process.exit(1);
  }
};

bootstrap();

