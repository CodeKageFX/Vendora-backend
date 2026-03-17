/**
 * Webhook Routes
 *
 * IMPORTANT: The webhook endpoint uses express.raw() to capture the raw body
 * for HMAC signature verification. This must be configured BEFORE express.json()
 * parses the body, hence the route-level middleware.
 *
 * POST /webhooks/payments  — Paystack payment events
 */
const express = require('express');
const router = express.Router();
const webhookController = require('../controllers/webhookController');

/**
 * Capture raw body for signature verification.
 * express.raw() gives us the Buffer; we convert to string and attach to req.rawBody.
 */
const captureRawBody = express.raw({ type: 'application/json' });

const attachRawBody = (req, res, next) => {
  if (Buffer.isBuffer(req.body)) {
    req.rawBody = req.body.toString('utf8');
    // Also parse as JSON for handler convenience
    try {
      req.body = JSON.parse(req.rawBody);
    } catch {
      req.body = {};
    }
  }
  next();
};

router.post(
  '/payments',
  captureRawBody,
  attachRawBody,
  webhookController.handlePaystackWebhook
);

module.exports = router;

