/**
 * User Routes
 * GET  /users/profile
 * PUT  /users/profile
 * PUT  /users/payout-details
 * GET  /users/:id  (public seller profile)
 */
const express = require('express');
const router = express.Router();

const userController = require('../controllers/userController');
const { protect } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { updateProfileSchema, payoutDetailsSchema } = require('../utils/validators');

// All user routes require authentication
router.use(protect);

router.get('/profile', userController.getProfile);
router.put('/profile', validate(updateProfileSchema), userController.updateProfile);
router.put('/payout-details', validate(payoutDetailsSchema), userController.updatePayoutDetails);

// Public seller profile (still requires auth for personalized context — make optional if public needed)
router.get('/:id', userController.getSellerProfile);

module.exports = router;

