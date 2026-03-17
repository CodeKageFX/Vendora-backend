/**
 * Product Routes
 * POST   /products
 * GET    /products
 * GET    /products/user/:id
 * GET    /products/:id
 * PUT    /products/:id
 * DELETE /products/:id
 */
const express = require('express');
const router = express.Router();

const productController = require('../controllers/productController');
const { protect, optionalAuth } = require('../middleware/auth');
const validate = require('../middleware/validate');
const {
  createProductSchema,
  updateProductSchema,
  productQuerySchema,
} = require('../utils/validators');

// Public: list and view products (optionalAuth for personalization later)
router.get('/', optionalAuth, validate(productQuerySchema, 'query'), productController.listProducts);

// IMPORTANT: specific routes BEFORE parameterized :id route
router.get('/user/:id', productController.getProductsByUser);

router.get('/:id', optionalAuth, productController.getProduct);

// Protected: requires authentication to create/modify listings
router.post('/', protect, validate(createProductSchema), productController.createProduct);
router.put('/:id', protect, validate(updateProductSchema), productController.updateProduct);
router.delete('/:id', protect, productController.deleteProduct);

module.exports = router;

