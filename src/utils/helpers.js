/**
 * Shared utility/helper functions used across the application
 */
const crypto = require('crypto');

/**
 * Generate a SHA-512 HMAC hash for webhook verification
 * @param {string} payload - Raw request body as string
 * @param {string} secret - Secret key for hashing
 * @returns {string} hex digest
 */
const generateHmacHash = (payload, secret) => {
  return crypto.createHmac('sha512', secret).update(payload).digest('hex');
};

/**
 * Verify Paystack webhook signature
 * @param {string} rawBody - Raw request body string
 * @param {string} paystackSignature - Signature from request header
 * @returns {boolean}
 */
const verifyPaystackWebhook = (rawBody, paystackSignature) => {
  const secret = process.env.PAYSTACK_SECRET_KEY;
  const hash = generateHmacHash(rawBody, secret);
  return hash === paystackSignature;
};

/**
 * Verify ALATPay webhook signature using HMAC-SHA256
 * @param {string} rawBody - Raw request body string
 * @param {string} alatpaySignature - Signature from request header
 * @returns {boolean}
 */
const verifyAlatPayWebhook = (rawBody, alatpaySignature) => {
  const secret = process.env.ALATPAY_WEBHOOK_SECRET;
  if (!secret) return false;
  const hash = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  return hash === alatpaySignature;
};

/**
 * Build pagination metadata
 * @param {number} total - Total count of documents
 * @param {number} page - Current page number
 * @param {number} limit - Items per page
 */
const buildPagination = (total, page, limit) => ({
  total,
  page,
  limit,
  totalPages: Math.ceil(total / limit),
  hasNextPage: page * limit < total,
  hasPrevPage: page > 1,
});

/**
 * Parse pagination query params with safe defaults
 * @param {object} query - Express req.query
 * @returns {{ page: number, limit: number, skip: number }}
 */
const parsePagination = (query) => {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 20));
  const skip = (page - 1) * limit;
  return { page, limit, skip };
};

/**
 * Convert kobo to naira (Paystack uses kobo)
 * @param {number} kobo
 * @returns {number}
 */
const koboToNaira = (kobo) => kobo / 100;

/**
 * Convert naira to kobo (Paystack expects kobo)
 * @param {number} naira
 * @returns {number}
 */
const nairaToKobo = (naira) => Math.round(naira * 100);

/**
 * Generate a safe random reference string
 * @param {string} prefix
 * @returns {string}
 */
const generateReference = (prefix = 'VND') => {
  const randomBytes = crypto.randomBytes(8).toString('hex').toUpperCase();
  return `${prefix}-${Date.now()}-${randomBytes}`;
};

module.exports = {
  generateHmacHash,
  verifyPaystackWebhook,
  verifyAlatPayWebhook,
  buildPagination,
  parsePagination,
  koboToNaira,
  nairaToKobo,
  generateReference,
};

