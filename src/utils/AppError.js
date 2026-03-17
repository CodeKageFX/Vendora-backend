/**
 * Custom application error class
 * Allows throwing structured errors from services that controllers can handle
 */
class AppError extends Error {
  /**
   * @param {string} message - Human-readable error message
   * @param {number} statusCode - HTTP status code to return
   * @param {*} errors - Optional validation/field errors
   */
  constructor(message, statusCode = 500, errors = null) {
    super(message);
    this.statusCode = statusCode;
    this.errors = errors;
    this.isOperational = true; // distinguishes from programming errors

    Error.captureStackTrace(this, this.constructor);
  }
}

module.exports = AppError;

