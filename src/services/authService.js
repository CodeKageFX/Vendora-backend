/**
 * Auth Service
 * Handles user registration, login, and token management.
 * All business logic lives here — controllers stay thin.
 */
const User = require("../models/User");
const AppError = require("../utils/AppError");
const { signToken } = require("../middleware/auth");
const { validateUniversity } = require("./universityService");
const logger = require("../utils/logger");

/**
 * Register a new user account
 * @param {{ name, email, password, phone, universityId }} data
 * @returns {{ user: object, token: string }}
 */
const register = async ({ name, email, password, phone, universityId }) => {
  // Validate the selected university only when provided.
  // Admin accounts are created without a university; regular users must supply one
  // to benefit from school-lock (only seeing products from their campus).
  if (universityId) {
    await validateUniversity(universityId);
  }

  // Check if email already exists (MongoDB unique index will also catch this)
  const existing = await User.findOne({ email: email.toLowerCase() });
  if (existing) {
    throw new AppError("An account with this email already exists.", 409);
  }

  const user = await User.create({
    name,
    email: email.toLowerCase(),
    password,
    phone,
    universityId,
  });

  // Remove password from the returned object
  user.password = undefined;

  const token = signToken(user._id);

  logger.info(`New user registered: ${user.email} (${user._id})`);

  return { user, token };
};

/**
 * Authenticate a user with email/password
 * @param {{ email, password }} data
 * @returns {{ user: object, token: string }}
 */
const login = async ({ email, password }) => {
  // Explicitly select password field (it's excluded by default)
  const user = await User.findOne({ email: email.toLowerCase() }).select(
    "+password",
  );

  if (!user || !(await user.comparePassword(password))) {
    // Use a generic message to prevent email enumeration
    throw new AppError("Invalid email or password.", 401);
  }

  if (user.isBanned) {
    throw new AppError(
      "Your account has been suspended. Please contact support.",
      403,
    );
  }

  user.password = undefined;
  const token = signToken(user._id);

  logger.info(`User logged in: ${user.email} (${user._id})`);

  return { user, token };
};

/**
 * Get current authenticated user profile
 * @param {string} userId
 * @returns {object} user document
 */
const getMe = async (userId) => {
  const user = await User.findById(userId);
  if (!user) throw new AppError("User not found.", 404);
  return user;
};

module.exports = { register, login, getMe };
