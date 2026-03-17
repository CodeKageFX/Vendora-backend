/**
 * User Service
 * Manages user profile updates and payout detail registration.
 */
const User = require('../models/User');
const AppError = require('../utils/AppError');
const paymentService = require('./paymentService');
const logger = require('../utils/logger');

/**
 * Get a user's public profile
 * @param {string} userId
 */
const getUserById = async (userId) => {
  const user = await User.findById(userId).select('-password -passwordChangedAt');
  if (!user) throw new AppError('User not found.', 404);
  return user;
};

/**
 * Update the authenticated user's profile
 * @param {string} userId
 * @param {{ name?, phone?, profilePicture? }} data
 */
const updateProfile = async (userId, data) => {
  const allowedFields = ['name', 'phone', 'profilePicture'];
  const updates = {};
  allowedFields.forEach((field) => {
    if (data[field] !== undefined) updates[field] = data[field];
  });

  const user = await User.findByIdAndUpdate(userId, updates, {
    new: true,
    runValidators: true,
  }).select('-password -passwordChangedAt');

  if (!user) throw new AppError('User not found.', 404);

  logger.info(`User profile updated: ${userId}`);
  return user;
};

/**
 * Register or update a seller's payout (bank) details.
 * This also creates a Paystack transfer recipient so payouts can be initiated.
 * @param {string} userId
 * @param {{ bankName, accountNumber, accountName }} data
 */
const updatePayoutDetails = async (userId, data) => {
  const { bankName, accountNumber, accountName } = data;

  // Create (or update) a Paystack transfer recipient for automated payouts
  let paystackRecipientCode = null;
  try {
    paystackRecipientCode = await paymentService.createTransferRecipient({
      name: accountName,
      accountNumber,
      bankCode: bankName, // The front-end should send the Paystack bank code
    });
  } catch (err) {
    // Log but don't block — recipient code can be added later
    logger.warn(`Failed to create Paystack recipient for user ${userId}: ${err.message}`);
  }

  const user = await User.findByIdAndUpdate(
    userId,
    {
      payoutDetails: {
        bankName,
        accountNumber,
        accountName,
        paystackRecipientCode,
      },
    },
    { new: true, runValidators: true }
  ).select('-password -passwordChangedAt');

  if (!user) throw new AppError('User not found.', 404);

  logger.info(`Payout details updated for user: ${userId}`);
  return user;
};

/**
 * Get seller stats and reviews summary
 * @param {string} sellerId
 */
const getSellerProfile = async (sellerId) => {
  const user = await User.findById(sellerId).select(
    'name profilePicture rating sellerStats createdAt'
  );
  if (!user) throw new AppError('Seller not found.', 404);
  return user;
};

module.exports = { getUserById, updateProfile, updatePayoutDetails, getSellerProfile };

