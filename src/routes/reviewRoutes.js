/**
 * Review Routes
 *
 * POST /reviews             — create a review (authenticated buyers)
 * GET  /reviews/seller/:id  — get all reviews for a seller (public)
 */
const express = require('express');
const router = express.Router();
const reviewService = require('../services/reviewService');
const { protect } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { createReviewSchema } = require('../utils/validators');
const { successResponse, paginatedResponse } = require('../utils/apiResponse');

/** POST /reviews */
router.post('/', protect, validate(createReviewSchema), async (req, res, next) => {
  try {
    const review = await reviewService.createReview(req.user._id, req.body);
    return successResponse(res, { review }, 'Review submitted successfully.', 201);
  } catch (err) {
    next(err);
  }
});

/** GET /reviews/seller/:id */
router.get('/seller/:id', async (req, res, next) => {
  try {
    const { reviews, pagination } = await reviewService.getSellerReviews(
      req.params.id,
      req.query
    );
    return paginatedResponse(res, reviews, pagination, 'Reviews fetched.');
  } catch (err) {
    next(err);
  }
});

module.exports = router;

