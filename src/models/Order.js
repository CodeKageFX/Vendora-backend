/**
 * Order Model
 * Tracks each transaction between a buyer and seller.
 * The escrow lifecycle is managed through status transitions.
 */
const mongoose = require('mongoose');

const ORDER_STATUS = Object.freeze({
  PENDING_PAYMENT: 'PENDING_PAYMENT', // Order created, awaiting payment
  FUNDS_HELD: 'FUNDS_HELD',           // Payment confirmed, funds in escrow
  SHIPPED: 'SHIPPED',                 // Seller shipped the item
  DELIVERED: 'DELIVERED',             // Buyer confirmed delivery
  COMPLETED: 'COMPLETED',             // Funds released to seller
  DISPUTED: 'DISPUTED',               // Buyer raised a dispute
  REFUNDED: 'REFUNDED',               // Funds returned to buyer
  CANCELLED: 'CANCELLED',             // Order cancelled before payment
});

const OrderSchema = new mongoose.Schema(
  {
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: true,
    },
    buyerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    sellerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    /** Amount in naira (stored as decimal for clarity) */
    amount: {
      type: Number,
      required: true,
      min: [0, 'Amount cannot be negative'],
    },
    /** Platform fee deducted before seller payout (e.g. 5%) */
    platformFee: {
      type: Number,
      default: 0,
    },
    status: {
      type: String,
      enum: Object.values(ORDER_STATUS),
      default: ORDER_STATUS.PENDING_PAYMENT,
      index: true,
    },
    /** Paystack payment reference for buyer's initial payment */
    paymentReference: {
      type: String,
      unique: true,
      sparse: true,
    },
    virtualAccountNumber: {
      type: String,
      default: null,
    },
    virtualAccountBank: {
      type: String,
      default: null,
    },
    virtualAccountExpiresAt: {
      type: Date,
      default: null,
    },
    /** Shipping tracking information provided by seller */
    shippingInfo: {
      carrier: { type: String },
      trackingNumber: { type: String },
      shippedAt: { type: Date },
    },
    /** Timestamp when buyer confirmed delivery */
    deliveryConfirmedAt: { type: Date, default: null },
    /** Timestamp when escrow funds were released */
    escrowReleasedAt: { type: Date, default: null },
    /** Timestamp when the auto-release job is scheduled */
    autoReleaseAt: { type: Date, default: null },
    /** Admin dispute resolution notes */
    disputeReason: { type: String, default: null },
    disputeResolvedAt: { type: Date, default: null },
    disputeResolvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    /** Whether this order was auto-released (for auditing) */
    wasAutoReleased: { type: Boolean, default: false },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

// ─── Compound index for seller/buyer order queries ────────────────────────────
OrderSchema.index({ buyerId: 1, status: 1 });
OrderSchema.index({ sellerId: 1, status: 1 });
OrderSchema.index({ status: 1, autoReleaseAt: 1 }); // For auto-release job queries

module.exports = mongoose.model('Order', OrderSchema);
module.exports.ORDER_STATUS = ORDER_STATUS;

