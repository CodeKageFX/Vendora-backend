/**
 * Joi validation middleware factory
 * Creates request body/params/query validators using Joi schemas
 */
const Joi = require('joi');
const AppError = require('../utils/AppError');

/**
 * Middleware factory that validates a specific part of the request
 * @param {Joi.Schema} schema - Joi schema to validate against
 * @param {'body'|'params'|'query'} target - Which part of req to validate
 */
const validate = (schema, target = 'body') => {
  return (req, res, next) => {
    const { error, value } = schema.validate(req[target], {
      abortEarly: false, // Return all errors, not just the first
      stripUnknown: true, // Remove unknown keys
      convert: true, // Allow type coercion (e.g. string -> number)
    });

    if (error) {
      const errors = error.details.map((detail) => ({
        field: detail.path.join('.'),
        message: detail.message.replace(/['"]/g, ''),
      }));

      return next(new AppError('Validation failed', 422, errors));
    }

    // Replace with sanitized/validated value
    req[target] = value;
    next();
  };
};

module.exports = validate;

