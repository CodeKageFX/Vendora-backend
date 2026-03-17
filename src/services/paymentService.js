/**
 * Payment Service — Paystack Integration
 *
 * Responsibilities:
 *  - Initialize payment (generate checkout URL)
 *  - Verify payment after webhook/callback
 *  - Create transfer recipient (seller bank account)
 *  - Initiate payout transfer to seller
 *  - Initiate refund to buyer (via Paystack refund API)
 *
 * All monetary values stored as Naira; Paystack API uses Kobo.
 */
const axios = require('axios');
const { nairaToKobo, koboToNaira, generateReference } = require('../utils/helpers');
const AppError = require('../utils/AppError');
const logger = require('../utils/logger');

const PAYSTACK_BASE = 'https://api.paystack.co';

/**
 * Axios instance with Paystack auth header
 */
const paystackClient = axios.create({
  baseURL: PAYSTACK_BASE,
  headers: {
    Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
    'Content-Type': 'application/json',
  },
  timeout: 30000,
});

// Intercept errors for consistent logging
paystackClient.interceptors.response.use(
  (res) => res,
  (err) => {
    const msg = err.response?.data?.message || err.message;
    logger.error(`Paystack API error: ${msg}`, { url: err.config?.url });
    return Promise.reject(new AppError(`Payment gateway error: ${msg}`, 502));
  }
);

/**
 * Initialize a Paystack payment transaction
 * @param {{ email, amountNaira, reference, metadata }} params
 * @returns {{ authorizationUrl, accessCode, reference }}
 */
const initializePayment = async ({ email, amountNaira, reference, metadata = {} }) => {
  const payload = {
    email,
    amount: nairaToKobo(amountNaira),
    reference,
    metadata,
    callback_url: process.env.PAYSTACK_CALLBACK_URL,
  };

  const { data } = await paystackClient.post('/transaction/initialize', payload);

  if (!data.status) {
    throw new AppError('Failed to initialize payment.', 502);
  }

  return {
    authorizationUrl: data.data.authorization_url,
    accessCode: data.data.access_code,
    reference: data.data.reference,
  };
};

/**
 * Verify a Paystack transaction by reference
 * @param {string} reference
 * @returns {{ status, amountNaira, gatewayResponse }}
 */
const verifyPayment = async (reference) => {
  const { data } = await paystackClient.get(`/transaction/verify/${reference}`);

  if (!data.status) {
    throw new AppError('Payment verification failed.', 502);
  }

  const txn = data.data;

  return {
    status: txn.status, // 'success' | 'failed' | 'abandoned'
    amountNaira: koboToNaira(txn.amount),
    gatewayResponse: txn,
  };
};

/**
 * Create a Paystack transfer recipient for seller payouts
 * @param {{ name, accountNumber, bankCode }} params
 * @returns {string} recipient_code
 */
const createTransferRecipient = async ({ name, accountNumber, bankCode }) => {
  const payload = {
    type: 'nuban',
    name,
    account_number: accountNumber,
    bank_code: bankCode,
    currency: 'NGN',
  };

  const { data } = await paystackClient.post('/transferrecipient', payload);

  if (!data.status) {
    throw new AppError('Failed to create transfer recipient.', 502);
  }

  return data.data.recipient_code;
};

/**
 * Initiate a payout transfer to a seller
 * @param {{ recipientCode, amountNaira, reference, reason }} params
 * @returns {{ transferCode, reference }}
 */
const initiateTransfer = async ({ recipientCode, amountNaira, reference, reason }) => {
  const payload = {
    source: 'balance',
    amount: nairaToKobo(amountNaira),
    recipient: recipientCode,
    reference: reference || generateReference('PAY'),
    reason: reason || 'Escrow release - Vendora',
  };

  const { data } = await paystackClient.post('/transfer', payload);

  if (!data.status) {
    throw new AppError('Failed to initiate payout transfer.', 502);
  }

  logger.info(`Transfer initiated: ${data.data.transfer_code} for ${amountNaira} NGN`);

  return {
    transferCode: data.data.transfer_code,
    reference: data.data.reference,
  };
};

/**
 * Initiate a refund for a transaction (buyer refund)
 * @param {{ transactionReference, amountNaira }} params
 * @returns {{ refundId, status }}
 */
const initiateRefund = async ({ transactionReference, amountNaira }) => {
  const payload = {
    transaction: transactionReference,
    amount: nairaToKobo(amountNaira),
  };

  const { data } = await paystackClient.post('/refund', payload);

  if (!data.status) {
    throw new AppError('Failed to initiate refund.', 502);
  }

  logger.info(`Refund initiated for reference: ${transactionReference}`);

  return {
    refundId: data.data.id,
    status: data.data.status,
  };
};

/**
 * Fetch list of supported banks from Paystack (for front-end bank dropdowns)
 * @returns {Array<{ name, code }>}
 */
const getBanks = async () => {
  const { data } = await paystackClient.get('/bank?currency=NGN&perPage=100');
  if (!data.status) throw new AppError('Failed to fetch banks.', 502);
  return data.data.map((b) => ({ name: b.name, code: b.code }));
};

module.exports = {
  initializePayment,
  verifyPayment,
  createTransferRecipient,
  initiateTransfer,
  initiateRefund,
  getBanks,
};

