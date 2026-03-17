/**
 * Review Service
 * Buyers can leave reviews for sellers after a completed order.
 */
const Review = require('../models/Review');
const Order = require('../models/Order');
const { ORDER_STATUS } = require('../models/Order');
const AppError = require('../utils/AppError');
const { buildPagination, parsePagination } = require('../utils/helpers');

/**
 * Create a review for a seller.
 * Only allowed if the reviewer has a completed order with this seller.
 *
 * @param {string} reviewerId - Authenticated buyer's ID
 * @param {{ sellerId, orderId, rating, comment }} data
 */
const createReview = async (reviewerId, { sellerId, orderId, rating, comment }) => {
  // Verify the order is completed and belongs to this buyer/seller pair
  const order = await Order.findOne({
    _id: orderId,
    buyerId: reviewerId,
    sellerId,
    status: ORDER_STATUS.COMPLETED,
  });

  if (!order) {
    throw new AppError(
      'You can only review sellers after a completed transaction.',
      403
    );
  }

  // Prevent duplicate review (unique index on reviewerId + sellerId will also catch this)
  const existing = await Review.findOne({ reviewerId, sellerId });
  if (existing) {
    throw new AppError('You have already reviewed this seller.', 409);
  }

  const review = await Review.create({
    reviewerId,
    sellerId,
    orderId,
    rating,
    comment,
  });

  return review;
};

/**
 * Get all reviews for a seller
 * @param {string} sellerId
 * @param {object} queryParams
 */
const getSellerReviews = async (sellerId, queryParams) => {
  const { page, limit, skip } = parsePagination(queryParams);

  const [reviews, total] = await Promise.all([
    Review.find({ sellerId })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('reviewerId', 'name profilePicture'),
    Review.countDocuments({ sellerId }),
  ]);

  return { reviews, pagination: buildPagination(total, page, limit) };
};

module.exports = { createReview, getSellerReviews };

