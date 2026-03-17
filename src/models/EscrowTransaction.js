/**
 * EscrowTransaction Model
 * Immutable audit trail for every escrow payment event.
 * One record per order — updated as escrow state changes.
 */
const mongoose = require('mongoose');

const ESCROW_STATUS = Object.freeze({
  HELD: 'HELD',         // Funds captured and held by platform
  RELEASED: 'RELEASED', // Funds transferred to seller
  REFUNDED: 'REFUNDED', // Funds returned to buyer
});

const EscrowTransactionSchema = new mongoose.Schema(
  {
    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      required: true,
      unique: true, // One escrow record per order
      index: true,
    },
    buyerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    sellerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    /** Total amount collected from buyer (in naira) */
    amount: {
      type: Number,
      required: true,
      min: 0,
    },
    /** Platform fee deducted before payout */
    platformFee: {
      type: Number,
      default: 0,
    },
    /** Net amount paid out to seller after platform fee */
    sellerPayout: {
      type: Number,
      default: 0,
    },
    escrowStatus: {
      type: String,
      enum: Object.values(ESCROW_STATUS),
      default: ESCROW_STATUS.HELD,
      index: true,
    },
    /** Paystack/Flutterwave reference for the buyer's incoming payment */
    paymentReference: {
      type: String,
      required: true,
    },
    /** Paystack transfer reference for seller payout */
    payoutReference: {
      type: String,
      default: null,
    },
    /** Full payment gateway response snapshot for auditing */
    paymentGatewayResponse: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
      select: false, // Hidden from default queries — accessible when explicitly selected
    },
    /** Full payout gateway response snapshot for auditing */
    payoutGatewayResponse: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
      select: false,
    },
    /** Timestamp when funds were received into escrow */
    heldAt: { type: Date, default: Date.now },
    /** Timestamp when funds were released or refunded */
    releasedAt: { type: Date, default: null },
    /** Who triggered the release: 'buyer', 'auto', 'admin' */
    releasedBy: {
      type: String,
      enum: ['buyer', 'auto', 'admin'],
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model('EscrowTransaction', EscrowTransactionSchema);
module.exports.ESCROW_STATUS = ESCROW_STATUS;

