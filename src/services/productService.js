/**
 * Product Service
 * Handles product CRUD, listing queries, and status management.
 */
const Product = require('../models/Product');
const { PRODUCT_STATUS } = require('../models/Product');
const AppError = require('../utils/AppError');
const { buildPagination, parsePagination } = require('../utils/helpers');
const logger = require('../utils/logger');

/**
 * Create a new product listing
 * @param {string} sellerId
 * @param {object} data - Validated product data
 */
const createProduct = async (sellerId, data) => {
  const product = await Product.create({ ...data, sellerId });
  logger.info(`Product created: ${product._id} by seller ${sellerId}`);
  return product;
};

/**
 * List products with filtering, search, and pagination
 * @param {object} queryParams - Validated query parameters
 */
const listProducts = async (queryParams) => {
  const { page, limit, skip } = parsePagination(queryParams);
  const { category, condition, minPrice, maxPrice, search, sortBy, sortOrder } = queryParams;

  const filter = { status: PRODUCT_STATUS.ACTIVE };

  if (category) filter.category = new RegExp(category, 'i');
  if (condition) filter.condition = condition;
  if (minPrice !== undefined || maxPrice !== undefined) {
    filter.price = {};
    if (minPrice !== undefined) filter.price.$gte = minPrice;
    if (maxPrice !== undefined) filter.price.$lte = maxPrice;
  }
  if (search) {
    filter.$text = { $search: search };
  }

  const sort = { [sortBy || 'createdAt']: sortOrder === 'asc' ? 1 : -1 };

  const [products, total] = await Promise.all([
    Product.find(filter)
      .sort(sort)
      .skip(skip)
      .limit(limit)
      .populate('sellerId', 'name profilePicture rating'),
    Product.countDocuments(filter),
  ]);

  return { products, pagination: buildPagination(total, page, limit) };
};

/**
 * Get a single product by ID (increments view count)
 * @param {string} productId
 */
const getProductById = async (productId) => {
  const product = await Product.findByIdAndUpdate(
    productId,
    { $inc: { viewCount: 1 } },
    { new: true }
  ).populate('sellerId', 'name profilePicture rating sellerStats');

  if (!product) throw new AppError('Product not found.', 404);
  return product;
};

/**
 * Update a product (seller must own it)
 * @param {string} productId
 * @param {string} sellerId
 * @param {object} updates
 */
const updateProduct = async (productId, sellerId, updates) => {
  // Restrict update to non-sold, non-removed products
  const product = await Product.findOne({ _id: productId, sellerId });
  if (!product) throw new AppError('Product not found or access denied.', 404);

  if (product.status === PRODUCT_STATUS.SOLD) {
    throw new AppError('Sold products cannot be edited.', 400);
  }

  Object.assign(product, updates);
  await product.save();

  logger.info(`Product updated: ${productId}`);
  return product;
};

/**
 * Delete (soft-delete via REMOVED status) a product
 * @param {string} productId
 * @param {string} sellerId
 */
const deleteProduct = async (productId, sellerId) => {
  const product = await Product.findOne({ _id: productId, sellerId });
  if (!product) throw new AppError('Product not found or access denied.', 404);

  if (product.status === PRODUCT_STATUS.SOLD) {
    throw new AppError('Sold products cannot be removed.', 400);
  }

  product.status = PRODUCT_STATUS.REMOVED;
  await product.save();

  logger.info(`Product removed: ${productId}`);
};

/**
 * Get all products listed by a specific user
 * @param {string} userId - The seller's user ID
 * @param {object} queryParams
 */
const getProductsBySeller = async (userId, queryParams) => {
  const { page, limit, skip } = parsePagination(queryParams);

  const filter = {
    sellerId: userId,
    status: { $ne: PRODUCT_STATUS.REMOVED }, // Exclude removed listings from public view
  };

  const [products, total] = await Promise.all([
    Product.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    Product.countDocuments(filter),
  ]);

  return { products, pagination: buildPagination(total, page, limit) };
};

module.exports = {
  createProduct,
  listProducts,
  getProductById,
  updateProduct,
  deleteProduct,
  getProductsBySeller,
};

