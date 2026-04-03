/**
 * Product Controller — thin layer delegating to productService
 */
const productService = require("../services/productService");
const { successResponse, paginatedResponse } = require("../utils/apiResponse");

/** POST /products */
const createProduct = async (req, res, next) => {
  try {
    // Pass full user document so the service can stamp universityId
    const product = await productService.createProduct(req.user, req.body);
    return successResponse(
      res,
      { product },
      "Product listed successfully.",
      201,
    );
  } catch (err) {
    next(err);
  }
};

/** GET /products */
const listProducts = async (req, res, next) => {
  try {
    /**
     * School-lock resolution (priority order):
     *   1. Authenticated user → always use their university (cannot be overridden)
     *   2. Unauthenticated + ?universityId query param → use the param
     *   3. Neither → no university filter (shows all active listings)
     */
    const universityId = req.user
      ? req.user.universityId
      : req.query.universityId;

    const { products, pagination } = await productService.listProducts(
      req.query,
      universityId,
    );
    return paginatedResponse(
      res,
      products,
      pagination,
      "Products fetched successfully.",
    );
  } catch (err) {
    next(err);
  }
};

/** GET /products/:id */
const getProduct = async (req, res, next) => {
  try {
    const product = await productService.getProductById(req.params.id);
    return successResponse(res, { product });
  } catch (err) {
    next(err);
  }
};

/** PUT /products/:id */
const updateProduct = async (req, res, next) => {
  try {
    const product = await productService.updateProduct(
      req.params.id,
      req.user._id,
      req.body,
    );
    return successResponse(res, { product }, "Product updated successfully.");
  } catch (err) {
    next(err);
  }
};

/** DELETE /products/:id */
const deleteProduct = async (req, res, next) => {
  try {
    await productService.deleteProduct(req.params.id, req.user._id);
    return successResponse(res, null, "Product removed successfully.");
  } catch (err) {
    next(err);
  }
};

/** GET /products/user/:id */
const getProductsByUser = async (req, res, next) => {
  try {
    const { products, pagination } = await productService.getProductsBySeller(
      req.params.id,
      req.query,
    );
    return paginatedResponse(res, products, pagination);
  } catch (err) {
    next(err);
  }
};

module.exports = {
  createProduct,
  listProducts,
  getProduct,
  updateProduct,
  deleteProduct,
  getProductsByUser,
};
