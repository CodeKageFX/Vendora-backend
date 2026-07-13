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

const ALATPAY_BASE = process.env.ALATPAY_BASE_URL || 'https://api.alatpay.ng';

const alatPayClient = axios.create({
  baseURL: ALATPAY_BASE,
  headers: {
    'Ocp-Apim-Subscription-Key': process.env.ALATPAY_API_KEY,
    'Content-Type': 'application/json',
  },
  timeout: 30000,
});

alatPayClient.interceptors.response.use(
  (res) => res,
  (err) => {
    const msg = err.response?.data?.message || err.message;
    logger.error(`ALATPay API error: ${msg}`, { url: err.config?.url });
    return Promise.reject(new AppError(`Payment gateway error: ${msg}`, 502));
  }
);

/**
 * Create an ALATPay virtual account for order payment
 * @param {{ email, amountNaira, orderId, phone, firstName, lastName }} params
 * @returns {Promise<{ virtualBankAccountNumber, bankName, transactionId, expiresAt }>}
 */
const createVirtualAccount = async ({ email, amountNaira, orderId, phone, firstName, lastName }) => {
  const payload = {
    businessId: process.env.ALATPAY_BUSINESS_ID,
    amount: amountNaira,
    currency: 'NGN',
    orderId,
    description: `Payment for Order ${orderId}`,
    customer: {
      email,
      phone: phone || '08000000000',
      firstName: firstName || 'Buyer',
      lastName: lastName || 'User',
    },
  };

  const { data } = await alatPayClient.post('/bank-transfer/api/v1/bankTransfer/virtualAccount', payload);

  if (!data.status) {
    throw new AppError('Failed to generate virtual account.', 502);
  }

  return {
    virtualBankAccountNumber: data.data.virtualBankAccountNumber,
    bankName: 'Wema Bank',
    transactionId: data.data.id,
    expiresAt: new Date(Date.now() + 30 * 60 * 1000), // 30 minutes countdown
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
  createVirtualAccount,
  createTransferRecipient,
  initiateTransfer,
  initiateRefund,
  getBanks,
};

