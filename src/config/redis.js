/**
 * Redis connection configuration for BullMQ job queues
 */
const { Redis } = require("ioredis");
const logger = require("../utils/logger");

let redisClient = null;

const getRedisClient = () => {
  if (redisClient) return redisClient;

  redisClient = new Redis({
    host: process.env.REDIS_HOST || "127.0.0.1",
    port: parseInt(process.env.REDIS_PORT || "6379", 10),
    password: process.env.REDIS_PASSWORD || undefined,
    maxRetriesPerRequest: null, // Required by BullMQ
    enableReadyCheck: false,
    lazyConnect: true,
  });

  redisClient.on("connect", () => logger.info("Redis client connected."));
  redisClient.on("error", (err) => logger.error(`Redis error: ${err.message}`));
  redisClient.on("reconnecting", () => logger.warn("Redis reconnecting..."));

  return redisClient;
};

/**
 * Returns a plain object config for BullMQ (uses separate connections per queue).
 * retryStrategy caps retries at 5 attempts (~30s total) so the server doesn't
 * spam error logs indefinitely when Redis is unavailable.
 */
const getBullMQConnection = () => ({
  host: process.env.REDIS_HOST || "127.0.0.1",
  port: parseInt(process.env.REDIS_PORT || "6379", 10),
  password: process.env.REDIS_PASSWORD || undefined,
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
  retryStrategy: (times) => {
    if (times > 5) {
      logger.warn(
        "Redis: max reconnection attempts reached. Background jobs paused until Redis is available.",
      );
      return null; // Stop retrying — ioredis will emit 'end'
    }
    return Math.min(times * 2000, 10000); // Back-off: 2s, 4s, 6s, 8s, 10s
  },
});

module.exports = { getRedisClient, getBullMQConnection };
