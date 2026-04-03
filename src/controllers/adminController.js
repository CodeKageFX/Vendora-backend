/**
 * Admin Controller — thin layer delegating to adminService and universityService
 */
const adminService = require("../services/adminService");
const universityController = require("./universityController");
const { successResponse, paginatedResponse } = require("../utils/apiResponse");

/** GET /admin/stats */
const getDashboardStats = async (req, res, next) => {
  try {
    const stats = await adminService.getDashboardStats();
    return successResponse(res, { stats });
  } catch (err) {
    next(err);
  }
};

/** GET /admin/orders */
const getAllOrders = async (req, res, next) => {
  try {
    const { orders, pagination } = await adminService.getAllOrders(req.query);
    return paginatedResponse(res, orders, pagination, "Orders fetched.");
  } catch (err) {
    next(err);
  }
};

/** GET /admin/disputes */
const getDisputes = async (req, res, next) => {
  try {
    const { orders, pagination } = await adminService.getDisputes(req.query);
    return paginatedResponse(res, orders, pagination, "Disputes fetched.");
  } catch (err) {
    next(err);
  }
};

/** POST /admin/resolve-dispute */
const resolveDispute = async (req, res, next) => {
  try {
    const order = await adminService.resolveDispute(req.body, req.user._id);
    return successResponse(res, { order }, "Dispute resolved successfully.");
  } catch (err) {
    next(err);
  }
};

/** POST /admin/users/:id/ban */
const banUser = async (req, res, next) => {
  try {
    const user = await adminService.setUserBanStatus(
      req.params.id,
      true,
      req.user._id,
    );
    return successResponse(res, { user }, "User banned successfully.");
  } catch (err) {
    next(err);
  }
};

/** POST /admin/users/:id/unban */
const unbanUser = async (req, res, next) => {
  try {
    const user = await adminService.setUserBanStatus(
      req.params.id,
      false,
      req.user._id,
    );
    return successResponse(res, { user }, "User unbanned successfully.");
  } catch (err) {
    next(err);
  }
};

// ── University management (re-exported from universityController) ──────────────
// Keeps admin routes clean while reusing the same handler functions.
const listAllUniversities = universityController.listAllUniversities;
const createUniversity = universityController.createUniversity;
const updateUniversity = universityController.updateUniversity;

module.exports = {
  getDashboardStats,
  getAllOrders,
  getDisputes,
  resolveDispute,
  banUser,
  unbanUser,
  listAllUniversities,
  createUniversity,
  updateUniversity,
};
