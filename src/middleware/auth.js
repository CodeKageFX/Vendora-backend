/**
 * Authentication & Authorization middleware
 *
 * protect      – verifies JWT and attaches req.user
 * restrictTo   – role-based access control (RBAC)
 * optionalAuth – attaches user if token present (no error if absent)
 */
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const logger = require('../utils/logger');

/**
 * Sign a JWT for a user
 * @param {string} userId
 * @returns {string} signed JWT
 */
const signToken = (userId) => {
  return jwt.sign({ id: userId }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  });
};

/**
 * Extract JWT from Authorization header (Bearer scheme)
 * @param {object} req
 * @returns {string|null}
 */
const extractToken = (req) => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7);
  }
  return null;
};

/**
 * Middleware: Protect routes — requires valid JWT
 */
const protect = async (req, res, next) => {
  try {
    const token = extractToken(req);

    if (!token) {
      return next(new AppError('Authentication required. Please log in.', 401));
    }

    // Verify signature and expiry
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // Check the user still exists and is not banned
    const user = await User.findById(decoded.id).select('+passwordChangedAt');

    if (!user) {
      return next(new AppError('The user belonging to this token no longer exists.', 401));
    }

    if (user.isBanned) {
      return next(new AppError('Your account has been suspended. Please contact support.', 403));
    }

    // Check if password was changed after this token was issued
    if (user.changedPasswordAfter(decoded.iat)) {
      return next(new AppError('Password was recently changed. Please log in again.', 401));
    }

    req.user = user;
    next();
  } catch (error) {
    if (error.name === 'JsonWebTokenError') {
      return next(new AppError('Invalid token. Please log in again.', 401));
    }
    if (error.name === 'TokenExpiredError') {
      return next(new AppError('Your session has expired. Please log in again.', 401));
    }
    logger.error(`Auth middleware error: ${error.message}`);
    next(error);
  }
};

/**
 * Middleware: Restrict to specific roles
 * Usage: restrictTo('admin') or restrictTo('admin', 'moderator')
 */
const restrictTo = (...roles) => {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return next(
        new AppError('You do not have permission to perform this action.', 403)
      );
    }
    next();
  };
};

/**
 * Middleware: Optional auth — attaches user if token valid, continues if not
 */
const optionalAuth = async (req, res, next) => {
  try {
    const token = extractToken(req);
    if (!token) return next();

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.id);
    if (user && !user.isBanned) {
      req.user = user;
    }
  } catch {
    // Token invalid — proceed without user (non-protected route)
  }
  next();
};

module.exports = { protect, restrictTo, optionalAuth, signToken };

