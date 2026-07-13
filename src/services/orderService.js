/**
 * Order Service
 * Manages order lifecycle: creation, shipping, disputes.
 * The actual fund flow is handled by escrowService.
 */
const Order = require("../models/Order");
const Product = require("../models/Product");
const { PRODUCT_STATUS } = require("../models/Product");
const { ORDER_STATUS } = require("../models/Order");
const AppError = require("../utils/AppError");
const paymentService = require("./paymentService");
const escrowService = require("./escrowService");
const { generateReference } = require("../utils/helpers");
const { buildPagination, parsePagination } = require("../utils/helpers");
const eventEmitter = require("../events/eventEmitter");
const logger = require("../utils/logger");

/**
 * Create a new order and initialize Paystack payment.
 * Order starts in PENDING_PAYMENT — only transitions to FUNDS_HELD after webhook confirms payment.
 *
 * @param {object} buyer - The full buyer User document (from req.user)
 * @param {{ productId }} data
 * @returns {{ order, paymentUrl, reference }}
 */
const createOrder = async (buyer, { productId }) => {
  const buyerId = buyer._id;

  // Fetch and validate product
  const product = await Product.findById(productId);
  if (!product) throw new AppError("Product not found.", 404);
  if (product.status !== PRODUCT_STATUS.ACTIVE) {
    throw new AppError("This product is no longer available.", 400);
  }
  if (product.sellerId.toString() === buyerId.toString()) {
    throw new AppError("You cannot purchase your own product.", 400);
  }

  // ── School-lock enforcement ──────────────────────────────────────────────────
  // The buyer can only purchase products listed within their own university.
  if (
    buyer.universityId &&
    product.universityId &&
    buyer.universityId.toString() !== product.universityId.toString()
  ) {
    throw new AppError(
      "You can only purchase products listed within your university.",
      403,
    );
  }

  const { platformFee } = escrowService.calculateFees(product.price);

  // Create order in PENDING_PAYMENT state
  const order = await Order.create({
    productId: product._id,
    buyerId,
    sellerId: product.sellerId,
    amount: product.price,
    platformFee,
    status: ORDER_STATUS.PENDING_PAYMENT,
  });

  // Create ALATPay virtual account
  const paymentData = await paymentService.createVirtualAccount({
    email: buyer.email,
    amountNaira: product.price,
    orderId: order._id.toString(),
    phone: buyer.phone,
    firstName: buyer.name ? buyer.name.split(' ')[0] : 'Buyer',
    lastName: buyer.name ? (buyer.name.split(' ')[1] || 'User') : 'User',
  });

  // Update order with ALATPay virtual account details
  order.paymentReference = paymentData.transactionId;
  order.virtualAccountNumber = paymentData.virtualBankAccountNumber;
  order.virtualAccountBank = paymentData.bankName;
  order.virtualAccountExpiresAt = paymentData.expiresAt;
  await order.save();

  logger.info(
    `Order created: ${order._id} by buyer ${buyerId} for product ${productId}`,
  );
  eventEmitter.emit("order:created", order);

  return {
    order,
    virtualAccountNumber: paymentData.virtualBankAccountNumber,
    bankName: paymentData.bankName,
    expiresAt: paymentData.expiresAt,
  };
};

/**
 * Get a single order by ID.
 * Buyers and sellers can only access their own orders.
 * Admins can access any order.
 *
 * @param {string} orderId
 * @param {object} user - Authenticated user
 */
const getOrderById = async (orderId, user) => {
  const order = await Order.findById(orderId)
    .populate("productId", "title images price")
    .populate("buyerId", "name email profilePicture")
    .populate("sellerId", "name email profilePicture");

  if (!order) throw new AppError("Order not found.", 404);

  const isOwner =
    order.buyerId._id.toString() === user._id.toString() ||
    order.sellerId._id.toString() === user._id.toString();

  if (!isOwner && user.role !== "admin") {
    throw new AppError("You do not have access to this order.", 403);
  }

  return order;
};

/**
 * Get all orders for the authenticated user (as buyer or seller).
 * @param {string} userId
 * @param {object} queryParams
 */
const getUserOrders = async (userId, queryParams) => {
  const { page, limit, skip } = parsePagination(queryParams);

  const filter = {
    $or: [{ buyerId: userId }, { sellerId: userId }],
  };

  if (queryParams.status) filter.status = queryParams.status;

  const [orders, total] = await Promise.all([
    Order.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate("productId", "title images price")
      .populate("buyerId", "name profilePicture")
      .populate("sellerId", "name profilePicture"),
    Order.countDocuments(filter),
  ]);

  return { orders, pagination: buildPagination(total, page, limit) };
};

/**
 * Seller marks an order as SHIPPED with optional tracking info.
 * @param {string} orderId
 * @param {string} sellerId
 * @param {{ carrier?, trackingNumber? }} shippingInfo
 */
const markAsShipped = async (orderId, sellerId, shippingInfo = {}) => {
  const order = await Order.findOne({ _id: orderId, sellerId });
  if (!order) throw new AppError("Order not found or access denied.", 404);

  if (order.status !== ORDER_STATUS.FUNDS_HELD) {
    throw new AppError(
      `Cannot mark as shipped. Order is in ${order.status} state. Payment must be confirmed first.`,
      400,
    );
  }

  order.status = ORDER_STATUS.SHIPPED;
  order.shippingInfo = {
    carrier: shippingInfo.carrier,
    trackingNumber: shippingInfo.trackingNumber,
    shippedAt: new Date(),
  };
  await order.save();

  logger.info(`Order ${orderId} marked as SHIPPED by seller ${sellerId}`);
  eventEmitter.emit("order:shipped", order);

  return order;
};

/**
 * Buyer confirms delivery — triggers escrow release to seller.
 * @param {string} orderId
 * @param {string} buyerId
 */
const confirmDelivery = async (orderId, buyerId) => {
  const order = await Order.findById(orderId);
  if (!order) throw new AppError("Order not found.", 404);

  if (order.buyerId.toString() !== buyerId.toString()) {
    throw new AppError("Only the buyer can confirm delivery.", 403);
  }

  if (order.status !== ORDER_STATUS.SHIPPED) {
    throw new AppError(
      `Cannot confirm delivery. Order must be in SHIPPED state. Current: ${order.status}`,
      400,
    );
  }

  // Release escrow — this is the critical step
  const completedOrder = await escrowService.releaseToSeller(
    orderId,
    buyerId,
    "buyer",
  );
  return completedOrder;
};

/**
 * Buyer opens a dispute.
 * @param {string} orderId
 * @param {string} buyerId
 * @param {string} reason
 */
const openDispute = async (orderId, buyerId, reason) => {
  const order = await Order.findOne({
    _id: orderId,
    buyerId,
    status: { $in: [ORDER_STATUS.FUNDS_HELD, ORDER_STATUS.SHIPPED] },
  });

  if (!order) {
    throw new AppError(
      "Order not found, or cannot be disputed in its current state. Only orders with funds held or shipped can be disputed.",
      400,
    );
  }

  order.status = ORDER_STATUS.DISPUTED;
  order.disputeReason = reason;
  await order.save();

  logger.info(`Order ${orderId} DISPUTED by buyer ${buyerId}: ${reason}`);
  eventEmitter.emit("order:disputed", order);

  return order;
};

module.exports = {
  createOrder,
  getOrderById,
  getUserOrders,
  markAsShipped,
  confirmDelivery,
  openDispute,
};
