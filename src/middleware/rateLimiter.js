/**
 * Rate Limiting Middleware
 *
 * Provides multiple rate limiters for different route sensitivities:
 *  - globalLimiter        : general API protection
 *  - authLimiter          : strict limit on login/register to prevent brute-force
 *  - paymentLimiter       : prevent payment abuse
 */
const rateLimit = require('express-rate-limit');

/**
 * Global API rate limiter — applied to all routes
 * 100 requests per 15 minutes per IP
 */
const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many requests from this IP. Please try again after 15 minutes.',
  },
  skip: (req) => {
    // Skip rate limiting for webhook endpoints (handled separately)
    return req.path.startsWith('/api/v1/webhooks');
  },
});

/**
 * Strict auth limiter — login and register routes
 * 10 attempts per 15 minutes per IP
 */
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many authentication attempts. Please try again after 15 minutes.',
  },
});

/**
 * Payment initialization limiter
 * 20 payment attempts per hour per IP
 */
const paymentLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many payment attempts. Please try again after an hour.',
  },
});

module.exports = { globalLimiter, authLimiter, paymentLimiter };

