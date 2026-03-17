/**
 * Standardized API response helpers
 * All API responses follow a consistent shape
 */

/**
 * Send a successful response
 * @param {object} res - Express response object
 * @param {*} data - Payload to return
 * @param {string} message - Human readable message
 * @param {number} statusCode - HTTP status code (default 200)
 */
const successResponse = (res, data = null, message = 'Success', statusCode = 200) => {
  return res.status(statusCode).json({
    success: true,
    message,
    data,
  });
};

/**
 * Send an error response
 * @param {object} res - Express response object
 * @param {string} message - Error message
 * @param {number} statusCode - HTTP status code (default 400)
 * @param {*} errors - Optional validation errors
 */
const errorResponse = (res, message = 'An error occurred', statusCode = 400, errors = null) => {
  const payload = {
    success: false,
    message,
  };

  if (errors) payload.errors = errors;

  return res.status(statusCode).json(payload);
};

/**
 * Send a paginated response
 */
const paginatedResponse = (res, data, pagination, message = 'Success') => {
  return res.status(200).json({
    success: true,
    message,
    data,
    pagination,
  });
};

module.exports = { successResponse, errorResponse, paginatedResponse };

