/**
 * User Controller
 * Thin layer — delegates all logic to userService.
 */
const userService = require('../services/userService');
const { successResponse } = require('../utils/apiResponse');

/**
 * GET /users/profile
 * Returns the authenticated user's full profile
 */
const getProfile = async (req, res, next) => {
  try {
    const user = await userService.getUserById(req.user._id);
    return successResponse(res, { user });
  } catch (err) {
    next(err);
  }
};

/**
 * PUT /users/profile
 */
const updateProfile = async (req, res, next) => {
  try {
    const user = await userService.updateProfile(req.user._id, req.body);
    return successResponse(res, { user }, 'Profile updated successfully.');
  } catch (err) {
    next(err);
  }
};

/**
 * PUT /users/payout-details
 */
const updatePayoutDetails = async (req, res, next) => {
  try {
    const user = await userService.updatePayoutDetails(req.user._id, req.body);
    return successResponse(res, { user }, 'Payout details updated successfully.');
  } catch (err) {
    next(err);
  }
};

/**
 * GET /users/:id
 * Public endpoint to view a seller's profile
 */
const getSellerProfile = async (req, res, next) => {
  try {
    const user = await userService.getSellerProfile(req.params.id);
    return successResponse(res, { user });
  } catch (err) {
    next(err);
  }
};

module.exports = { getProfile, updateProfile, updatePayoutDetails, getSellerProfile };

