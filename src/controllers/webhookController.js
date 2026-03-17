/**
 * Webhook Controller — Paystack Payment Webhooks
 *
 * Handles inbound Paystack webhook events.
 * Security: Verifies HMAC-SHA512 signature before processing any event.
 *
 * Supported events:
 *  - charge.success    → hold funds in escrow, update order
 *  - transfer.success  → log seller payout confirmation
 *  - transfer.failed   → flag for manual review
 *  - refund.processed  → confirm buyer refund complete
 */
const escrowService = require('../services/escrowService');
const Order = require('../models/Order');
const EscrowTransaction = require('../models/EscrowTransaction');
const { ORDER_STATUS } = require('../models/Order');
const { verifyPaystackWebhook, koboToNaira } = require('../utils/helpers');
const logger = require('../utils/logger');

/**
 * POST /webhooks/payments
 *
 * IMPORTANT: This route must receive the RAW request body (not JSON parsed)
 * so the HMAC signature can be verified against the original payload.
 */
const handlePaystackWebhook = async (req, res) => {
  // ── Step 1: Verify Signature ────────────────────────────────────────────────
  const signature = req.headers['x-paystack-signature'];
  const rawBody = req.rawBody; // Set by express.raw() middleware on this route

  if (!signature || !rawBody) {
    logger.warn('Webhook received without signature or raw body. Rejected.');
    return res.status(400).json({ success: false, message: 'Invalid webhook request.' });
  }

  const isValid = verifyPaystackWebhook(rawBody, signature);
  if (!isValid) {
    logger.warn('Webhook signature verification FAILED. Possible tampering detected.');
    return res.status(401).json({ success: false, message: 'Invalid signature.' });
  }

  // ── Step 2: Always respond 200 quickly (Paystack requires this) ─────────────
  // Process asynchronously to avoid Paystack timeout
  res.status(200).json({ success: true });

  // ── Step 3: Parse and Route Event ───────────────────────────────────────────
  const event = JSON.parse(rawBody);
  const { event: eventType, data } = event;

  logger.info(`Paystack webhook received: ${eventType}`, { reference: data?.reference });

  try {
    switch (eventType) {
      case 'charge.success':
        await handleChargeSuccess(data);
        break;

      case 'transfer.success':
        await handleTransferSuccess(data);
        break;

      case 'transfer.failed':
      case 'transfer.reversed':
        await handleTransferFailure(data, eventType);
        break;

      case 'refund.processed':
        logger.info(`Refund confirmed for reference: ${data.transaction_reference}`);
        break;

      default:
        logger.info(`Unhandled Paystack event: ${eventType}`);
    }
  } catch (err) {
    logger.error(`Webhook processing error [${eventType}]: ${err.message}`, {
      stack: err.stack,
      reference: data?.reference,
    });
  }
};

/**
 * Handle successful charge (buyer payment confirmed)
 * Transitions order from PENDING_PAYMENT → FUNDS_HELD
 */
const handleChargeSuccess = async (data) => {
  const reference = data.reference;
  const amountNaira = koboToNaira(data.amount);

  // Find the pending order by payment reference
  const order = await Order.findOne({
    paymentReference: reference,
    status: ORDER_STATUS.PENDING_PAYMENT,
  });

  if (!order) {
    logger.warn(`No pending order found for reference: ${reference}. May be duplicate webhook.`);
    return;
  }

  // Validate amount matches (prevent tampering)
  if (Math.abs(order.amount - amountNaira) > 1) {
    logger.error(
      `Amount mismatch for order ${order._id}! Expected ${order.amount}, got ${amountNaira}. NOT releasing escrow.`
    );
    return;
  }

  // Hold funds in escrow (atomic operation)
  await escrowService.holdFunds(order._id.toString(), reference, data);

  logger.info(`Payment confirmed and escrowed for order ${order._id}: ₦${amountNaira}`);
};

/**
 * Handle successful transfer (seller payout confirmed)
 */
const handleTransferSuccess = async (data) => {
  const payoutReference = data.reference;

  const escrowTxn = await EscrowTransaction.findOne({ payoutReference });
  if (!escrowTxn) {
    logger.warn(`No escrow transaction found for payout reference: ${payoutReference}`);
    return;
  }

  // Update gateway response for full audit trail
  await EscrowTransaction.findByIdAndUpdate(escrowTxn._id, {
    payoutGatewayResponse: data,
  });

  logger.info(`Seller payout CONFIRMED via webhook: ${payoutReference}`);
};

/**
 * Handle transfer failure (seller payout failed — requires attention)
 */
const handleTransferFailure = async (data, eventType) => {
  const payoutReference = data.reference;
  logger.error(
    `Seller payout FAILED [${eventType}] for reference: ${payoutReference}. Manual intervention required.`,
    { data }
  );
  // In production: alert admin via email/Slack, flag escrow record for retry
};

module.exports = { handlePaystackWebhook };

