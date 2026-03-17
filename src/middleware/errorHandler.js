/**
 * Global Express error handler
 * Catches all errors thrown/passed to next() and returns structured JSON responses.
 */
const logger = require('../utils/logger');
const AppError = require('../utils/AppError');

/**
 * Handle Mongoose CastError (invalid ObjectId)
 */
const handleCastError = (err) => {
  const message = `Invalid ${err.path}: ${err.value}`;
  return new AppError(message, 400);
};

/**
 * Handle Mongoose duplicate key error (code 11000)
 */
const handleDuplicateKeyError = (err) => {
  const field = Object.keys(err.keyValue)[0];
  const value = err.keyValue[field];
  const message = `Duplicate value for field '${field}': '${value}'. Please use a different value.`;
  return new AppError(message, 409);
};

/**
 * Handle Mongoose ValidationError
 */
const handleValidationError = (err) => {
  const errors = Object.values(err.errors).map((el) => ({
    field: el.path,
    message: el.message,
  }));
  return new AppError('Validation failed', 422, errors);
};

/**
 * Handle JWT errors
 */
const handleJwtError = () => new AppError('Invalid token. Please log in again.', 401);
const handleJwtExpiredError = () =>
  new AppError('Your session has expired. Please log in again.', 401);

/**
 * Development error response — full stack trace
 */
const sendDevError = (err, res) => {
  res.status(err.statusCode).json({
    success: false,
    message: err.message,
    errors: err.errors || null,
    stack: err.stack,
    error: err,
  });
};

/**
 * Production error response — no leak of internal details
 */
const sendProdError = (err, res) => {
  if (err.isOperational) {
    // Trusted operational error — safe to expose
    res.status(err.statusCode).json({
      success: false,
      message: err.message,
      errors: err.errors || null,
    });
  } else {
    // Programming/unknown error — log it, return generic message
    logger.error('UNHANDLED ERROR:', err);
    res.status(500).json({
      success: false,
      message: 'Something went wrong. Please try again later.',
    });
  }
};

/**
 * Main error handler middleware (4 params — Express recognizes as error handler)
 */
const errorHandler = (err, req, res, next) => {
  err.statusCode = err.statusCode || 500;

  // Log all errors at appropriate level
  if (err.statusCode >= 500) {
    logger.error(`[${req.method}] ${req.originalUrl} — ${err.message}`, {
      stack: err.stack,
      body: req.body,
    });
  } else {
    logger.warn(`[${req.method}] ${req.originalUrl} — ${err.message}`);
  }

  if (process.env.NODE_ENV === 'development') {
    return sendDevError(err, res);
  }

  // Transform known Mongoose/JWT errors into AppErrors
  let error = { ...err, message: err.message, stack: err.stack };

  if (error.name === 'CastError') error = handleCastError(error);
  if (error.code === 11000) error = handleDuplicateKeyError(error);
  if (error.name === 'ValidationError') error = handleValidationError(error);
  if (error.name === 'JsonWebTokenError') error = handleJwtError();
  if (error.name === 'TokenExpiredError') error = handleJwtExpiredError();

  sendProdError(error, res);
};

module.exports = errorHandler;

