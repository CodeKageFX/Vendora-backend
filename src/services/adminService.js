/**
 * Admin Service
 * Admin-only operations: dispute resolution, user banning, order oversight.
 */
const Order = require('../models/Order');
const User = require('../models/User');
const EscrowTransaction = require('../models/EscrowTransaction');
const { ORDER_STATUS } = require('../models/Order');
const escrowService = require('./escrowService');
const AppError = require('../utils/AppError');
const { buildPagination, parsePagination } = require('../utils/helpers');
const logger = require('../utils/logger');

/**
 * Get all orders with optional status filter and pagination
 * @param {object} queryParams
 */
const getAllOrders = async (queryParams) => {
  const { page, limit, skip } = parsePagination(queryParams);
  const filter = {};

  if (queryParams.status) filter.status = queryParams.status;
  if (queryParams.buyerId) filter.buyerId = queryParams.buyerId;
  if (queryParams.sellerId) filter.sellerId = queryParams.sellerId;

  const [orders, total] = await Promise.all([
    Order.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('productId', 'title price')
      .populate('buyerId', 'name email')
      .populate('sellerId', 'name email'),
    Order.countDocuments(filter),
  ]);

  return { orders, pagination: buildPagination(total, page, limit) };
};

/**
 * Get all disputed orders
 * @param {object} queryParams
 */
const getDisputes = async (queryParams) => {
  const { page, limit, skip } = parsePagination(queryParams);

  const [orders, total] = await Promise.all([
    Order.find({ status: ORDER_STATUS.DISPUTED })
      .sort({ updatedAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('productId', 'title price images')
      .populate('buyerId', 'name email phone')
      .populate('sellerId', 'name email phone'),
    Order.countDocuments({ status: ORDER_STATUS.DISPUTED }),
  ]);

  return { orders, pagination: buildPagination(total, page, limit) };
};

/**
 * Resolve a dispute: either refund buyer or release funds to seller
 *
 * @param {{ orderId, resolution: 'REFUND_BUYER'|'RELEASE_TO_SELLER', notes }} data
 * @param {string} adminId - Admin performing the action
 */
const resolveDispute = async ({ orderId, resolution, notes }, adminId) => {
  const order = await Order.findOne({ _id: orderId, status: ORDER_STATUS.DISPUTED });
  if (!order) {
    throw new AppError('Disputed order not found.', 404);
  }

  let updatedOrder;

  if (resolution === 'REFUND_BUYER') {
    updatedOrder = await escrowService.refundToBuyer(orderId, adminId);
    logger.info(`Dispute RESOLVED — REFUND_BUYER: order ${orderId} by admin ${adminId}`);
  } else if (resolution === 'RELEASE_TO_SELLER') {
    updatedOrder = await escrowService.releaseToSeller(orderId, null, 'admin');
    // Update dispute resolution metadata
    await Order.findByIdAndUpdate(orderId, {
      disputeResolvedAt: new Date(),
      disputeResolvedBy: adminId,
    });
    logger.info(`Dispute RESOLVED — RELEASE_TO_SELLER: order ${orderId} by admin ${adminId}`);
  } else {
    throw new AppError('Invalid resolution type.', 400);
  }

  return updatedOrder;
};

/**
 * Ban or unban a user
 * @param {string} userId
 * @param {boolean} isBanned
 * @param {string} adminId
 */
const setUserBanStatus = async (userId, isBanned, adminId) => {
  const user = await User.findByIdAndUpdate(
    userId,
    { isBanned },
    { new: true }
  ).select('-password -passwordChangedAt');

  if (!user) throw new AppError('User not found.', 404);

  logger.info(`User ${userId} ${isBanned ? 'BANNED' : 'UNBANNED'} by admin ${adminId}`);
  return user;
};

/**
 * Get platform stats summary for admin dashboard
 */
const getDashboardStats = async () => {
  const [
    totalUsers,
    totalProducts,
    totalOrders,
    disputedOrders,
    completedOrders,
    totalEscrowHeld,
    totalEscrowReleased,
  ] = await Promise.all([
    User.countDocuments({ role: 'user' }),
    require('../models/Product').countDocuments({ status: 'ACTIVE' }),
    Order.countDocuments(),
    Order.countDocuments({ status: ORDER_STATUS.DISPUTED }),
    Order.countDocuments({ status: ORDER_STATUS.COMPLETED }),
    EscrowTransaction.aggregate([
      { $match: { escrowStatus: 'HELD' } },
      { $group: { _id: null, total: { $sum: '$amount' } } },
    ]),
    EscrowTransaction.aggregate([
      { $match: { escrowStatus: 'RELEASED' } },
      { $group: { _id: null, total: { $sum: '$sellerPayout' } } },
    ]),
  ]);

  return {
    totalUsers,
    totalProducts,
    totalOrders,
    disputedOrders,
    completedOrders,
    totalEscrowHeld: totalEscrowHeld[0]?.total || 0,
    totalEscrowReleased: totalEscrowReleased[0]?.total || 0,
  };
};

module.exports = {
  getAllOrders,
  getDisputes,
  resolveDispute,
  setUserBanStatus,
  getDashboardStats,
};

