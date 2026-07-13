/**
 * Order Controller — thin layer delegating to orderService
 */
const orderService = require("../services/orderService");
const { successResponse, paginatedResponse } = require("../utils/apiResponse");

/** POST /orders/create */
const createOrder = async (req, res, next) => {
  try {
    // Pass full user object so orderService can enforce school-lock
    const result = await orderService.createOrder(req.user, req.body);
    return successResponse(
      res,
      result,
      "Order created. Transfer the specified amount to the virtual account within 30 minutes.",
      201,
    );
  } catch (err) {
    next(err);
  }
};

/** GET /orders/:id */
const getOrder = async (req, res, next) => {
  try {
    const order = await orderService.getOrderById(req.params.id, req.user);
    return successResponse(res, { order });
  } catch (err) {
    next(err);
  }
};

/** GET /orders/user */
const getUserOrders = async (req, res, next) => {
  try {
    const { orders, pagination } = await orderService.getUserOrders(
      req.user._id,
      req.query,
    );
    return paginatedResponse(
      res,
      orders,
      pagination,
      "Orders fetched successfully.",
    );
  } catch (err) {
    next(err);
  }
};

/** POST /orders/:id/ship */
const shipOrder = async (req, res, next) => {
  try {
    const order = await orderService.markAsShipped(
      req.params.id,
      req.user._id,
      req.body,
    );
    return successResponse(res, { order }, "Order marked as shipped.");
  } catch (err) {
    next(err);
  }
};

/** POST /orders/:id/confirm-delivery */
const confirmDelivery = async (req, res, next) => {
  try {
    const order = await orderService.confirmDelivery(
      req.params.id,
      req.user._id,
    );
    return successResponse(
      res,
      { order },
      "Delivery confirmed. Payment has been released to the seller.",
    );
  } catch (err) {
    next(err);
  }
};

/** POST /orders/:id/dispute */
const openDispute = async (req, res, next) => {
  try {
    const order = await orderService.openDispute(
      req.params.id,
      req.user._id,
      req.body.reason,
    );
    return successResponse(
      res,
      { order },
      "Dispute opened. Our team will review your case.",
    );
  } catch (err) {
    next(err);
  }
};

module.exports = {
  createOrder,
  getOrder,
  getUserOrders,
  shipOrder,
  confirmDelivery,
  openDispute,
};
