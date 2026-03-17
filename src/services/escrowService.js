/**
 * Escrow Service — Core Escrow Business Logic
 *
 * This is the heart of the platform. It manages:
 *  - Holding funds after confirmed payment
 *  - Releasing funds to seller after delivery confirmation
 *  - Auto-releasing funds after 7-day window
 *  - Refunding buyer on dispute resolution
 *
 * IMPORTANT SAFETY RULES (tamper-proof escrow):
 *  1. Funds are ONLY released via confirmDelivery(), autoRelease(), or adminRelease()
 *  2. Every state transition is validated — no backward or illegal transitions allowed
 *  3. All operations use MongoDB sessions for atomicity
 *  4. Every release/refund is fully logged in EscrowTransaction
 */
const mongoose = require("mongoose");
const Order = require("../models/Order");
const EscrowTransaction = require("../models/EscrowTransaction");
const User = require("../models/User");
const { ORDER_STATUS } = require("../models/Order");
const { ESCROW_STATUS } = require("../models/EscrowTransaction");
const paymentService = require("./paymentService");
const AppError = require("../utils/AppError");
const logger = require("../utils/logger");
const { generateReference } = require("../utils/helpers");
const eventEmitter = require("../events/eventEmitter");
const {
  enqueueAutoRelease,
  removeAutoRelease,
} = require("../jobs/escrowQueue");

/** Platform fee percentage (e.g., 5%) */
const PLATFORM_FEE_PERCENT = parseFloat(
  process.env.PLATFORM_FEE_PERCENT || "5",
);

/** Days before auto-release triggers */
const AUTO_RELEASE_DAYS = parseInt(process.env.AUTO_RELEASE_DAYS || "7", 10);

/**
 * Calculate platform fee and seller payout from order amount
 * @param {number} amount - Full order amount in naira
 * @returns {{ platformFee, sellerPayout }}
 */
const calculateFees = (amount) => {
  const platformFee = parseFloat(
    ((amount * PLATFORM_FEE_PERCENT) / 100).toFixed(2),
  );
  const sellerPayout = parseFloat((amount - platformFee).toFixed(2));
  return { platformFee, sellerPayout };
};

/**
 * Hold funds in escrow after successful payment confirmation.
 * Called by the webhook handler when Paystack confirms payment.
 *
 * @param {string} orderId
 * @param {string} paymentReference
 * @param {object} gatewayResponse - Full Paystack response
 */
const holdFunds = async (orderId, paymentReference, gatewayResponse) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const order = await Order.findById(orderId).session(session);
    if (!order) throw new AppError("Order not found.", 404);

    if (order.status !== ORDER_STATUS.PENDING_PAYMENT) {
      throw new AppError(`Order is already in ${order.status} state.`, 400);
    }

    const { platformFee, sellerPayout } = calculateFees(order.amount);

    // Set auto-release date (7 days from now)
    const autoReleaseAt = new Date();
    autoReleaseAt.setDate(autoReleaseAt.getDate() + AUTO_RELEASE_DAYS);

    // Update order
    order.status = ORDER_STATUS.FUNDS_HELD;
    order.paymentReference = paymentReference;
    order.platformFee = platformFee;
    order.autoReleaseAt = autoReleaseAt;
    await order.save({ session });

    // Create immutable escrow record
    await EscrowTransaction.create(
      [
        {
          orderId: order._id,
          buyerId: order.buyerId,
          sellerId: order.sellerId,
          amount: order.amount,
          platformFee,
          sellerPayout,
          escrowStatus: ESCROW_STATUS.HELD,
          paymentReference,
          paymentGatewayResponse: gatewayResponse,
          heldAt: new Date(),
        },
      ],
      { session },
    );

    await session.commitTransaction();
    logger.info(
      `Escrow HELD for order ${orderId}, amount: ${order.amount} NGN`,
    );

    // Schedule auto-release job (7 days delayed)
    enqueueAutoRelease(orderId.toString()).catch((err) =>
      logger.error(
        `Failed to enqueue auto-release for order ${orderId}: ${err.message}`,
      ),
    );

    // Emit event for notifications
    eventEmitter.emit("order:funds_held", order);

    return order;
  } catch (err) {
    await session.abortTransaction();
    throw err;
  } finally {
    session.endSession();
  }
};

/**
 * Release escrow funds to seller (triggered by buyer delivery confirmation).
 *
 * @param {string} orderId
 * @param {string} buyerId - Must match order's buyerId
 * @returns {object} Updated order
 */
const releaseToSeller = async (orderId, buyerId, releasedBy = "buyer") => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const order = await Order.findById(orderId).session(session);
    if (!order) throw new AppError("Order not found.", 404);

    // Buyer validation (skip for auto/admin release)
    if (
      releasedBy === "buyer" &&
      order.buyerId.toString() !== buyerId.toString()
    ) {
      throw new AppError(
        "You are not authorized to confirm this delivery.",
        403,
      );
    }

    // Only SHIPPED or FUNDS_HELD orders can be confirmed
    if (
      ![ORDER_STATUS.FUNDS_HELD, ORDER_STATUS.SHIPPED].includes(order.status)
    ) {
      throw new AppError(
        `Cannot release funds for an order in ${order.status} state.`,
        400,
      );
    }

    const escrow = await EscrowTransaction.findOne({
      orderId: order._id,
    }).session(session);
    if (!escrow) throw new AppError("Escrow record not found.", 404);

    if (escrow.escrowStatus !== ESCROW_STATUS.HELD) {
      throw new AppError(
        `Escrow already ${escrow.escrowStatus}. Cannot release again.`,
        400,
      );
    }

    // Get seller's payout details
    const seller = await User.findById(order.sellerId).session(session);
    if (!seller?.payoutDetails?.paystackRecipientCode) {
      throw new AppError("Seller has not set up payout details.", 400);
    }

    // Initiate Paystack transfer to seller
    const payoutRef = generateReference("POUT");
    const transferResult = await paymentService.initiateTransfer({
      recipientCode: seller.payoutDetails.paystackRecipientCode,
      amountNaira: escrow.sellerPayout,
      reference: payoutRef,
      reason: `Order payment - ${order._id}`,
    });

    const now = new Date();

    // Update escrow record
    escrow.escrowStatus = ESCROW_STATUS.RELEASED;
    escrow.payoutReference = transferResult.reference;
    escrow.releasedAt = now;
    escrow.releasedBy = releasedBy;
    await escrow.save({ session });

    // Update order
    order.status = ORDER_STATUS.COMPLETED;
    order.deliveryConfirmedAt = now;
    order.escrowReleasedAt = now;
    if (releasedBy === "auto") order.wasAutoReleased = true;
    await order.save({ session });

    // Update seller stats
    await User.findByIdAndUpdate(
      order.sellerId,
      {
        $inc: {
          "sellerStats.totalSales": 1,
          "sellerStats.totalRevenue": escrow.sellerPayout,
          "sellerStats.completedOrders": 1,
        },
      },
      { session },
    );

    await session.commitTransaction();
    logger.info(
      `Escrow RELEASED for order ${orderId}: ${escrow.sellerPayout} NGN → seller ${order.sellerId} [by: ${releasedBy}]`,
    );

    // Cancel any pending auto-release job (buyer confirmed before 7 days)
    removeAutoRelease(orderId.toString()).catch(() => {});

    eventEmitter.emit("order:escrow_released", order);

    return order;
  } catch (err) {
    await session.abortTransaction();
    throw err;
  } finally {
    session.endSession();
  }
};

/**
 * Refund escrow funds to buyer (used for dispute resolution or admin override).
 *
 * @param {string} orderId
 * @param {string} adminId - Admin performing the refund
 * @returns {object} Updated order
 */
const refundToBuyer = async (orderId, adminId) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const order = await Order.findById(orderId).session(session);
    if (!order) throw new AppError("Order not found.", 404);

    if (
      ![
        ORDER_STATUS.FUNDS_HELD,
        ORDER_STATUS.SHIPPED,
        ORDER_STATUS.DISPUTED,
      ].includes(order.status)
    ) {
      throw new AppError(`Cannot refund order in ${order.status} state.`, 400);
    }

    const escrow = await EscrowTransaction.findOne({
      orderId: order._id,
    }).session(session);
    if (!escrow || escrow.escrowStatus !== ESCROW_STATUS.HELD) {
      throw new AppError("No held escrow found for this order.", 400);
    }

    // Initiate Paystack refund
    await paymentService.initiateRefund({
      transactionReference: escrow.paymentReference,
      amountNaira: escrow.amount,
    });

    const now = new Date();

    escrow.escrowStatus = ESCROW_STATUS.REFUNDED;
    escrow.releasedAt = now;
    escrow.releasedBy = "admin";
    await escrow.save({ session });

    order.status = ORDER_STATUS.REFUNDED;
    order.disputeResolvedAt = now;
    order.disputeResolvedBy = adminId;
    await order.save({ session });

    await session.commitTransaction();
    logger.info(
      `Escrow REFUNDED for order ${orderId}: ${escrow.amount} NGN → buyer ${order.buyerId}`,
    );

    eventEmitter.emit("order:refunded", order);

    return order;
  } catch (err) {
    await session.abortTransaction();
    throw err;
  } finally {
    session.endSession();
  }
};

module.exports = {
  holdFunds,
  releaseToSeller,
  refundToBuyer,
  calculateFees,
  AUTO_RELEASE_DAYS,
};
