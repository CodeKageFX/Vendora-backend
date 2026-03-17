/**
 * Auth Controller
 * Thin controller — delegates all logic to authService.
 */
const authService = require('../services/authService');
const { successResponse } = require('../utils/apiResponse');

/**
 * POST /auth/register
 */
const register = async (req, res, next) => {
  try {
    const { user, token } = await authService.register(req.body);
    return successResponse(
      res,
      { user, token },
      'Account created successfully.',
      201
    );
  } catch (err) {
    next(err);
  }
};

/**
 * POST /auth/login
 */
const login = async (req, res, next) => {
  try {
    const { user, token } = await authService.login(req.body);
    return successResponse(res, { user, token }, 'Logged in successfully.');
  } catch (err) {
    next(err);
  }
};

/**
 * POST /auth/logout
 * JWT is stateless — the client discards the token.
 * For production add token to a Redis denylist here.
 */
const logout = (req, res) => {
  return successResponse(res, null, 'Logged out successfully.');
};

/**
 * GET /auth/me
 */
const getMe = async (req, res, next) => {
  try {
    const user = await authService.getMe(req.user._id);
    return successResponse(res, { user }, 'Profile fetched successfully.');
  } catch (err) {
    next(err);
  }
};

module.exports = { register, login, logout, getMe };

