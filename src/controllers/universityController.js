/**
 * University Controller
 *
 * Public:
 *   GET /universities — list active universities (for registration dropdown)
 *
 * Admin (via adminRoutes):
 *   GET    /admin/universities       — list all (including disabled)
 *   POST   /admin/universities       — create a new university
 *   PATCH  /admin/universities/:id   — update name, location, or toggle isActive
 */
const universityService = require('../services/universityService');
const { successResponse } = require('../utils/apiResponse');

/**
 * GET /universities
 * Public endpoint — returns active universities for the registration dropdown.
 */
const listActiveUniversities = async (req, res, next) => {
  try {
    const universities = await universityService.getActiveUniversities();
    return successResponse(res, { universities }, 'Universities fetched successfully.');
  } catch (err) {
    next(err);
  }
};

/**
 * GET /admin/universities
 * Admin — returns all universities including disabled ones.
 */
const listAllUniversities = async (req, res, next) => {
  try {
    const universities = await universityService.getAllUniversities();
    return successResponse(res, { universities }, 'All universities fetched.');
  } catch (err) {
    next(err);
  }
};

/**
 * POST /admin/universities
 * Admin — create a new university.
 */
const createUniversity = async (req, res, next) => {
  try {
    const university = await universityService.createUniversity(req.body, req.user._id);
    return successResponse(res, { university }, 'University created successfully.', 201);
  } catch (err) {
    next(err);
  }
};

/**
 * PATCH /admin/universities/:id
 * Admin — update name, shortName, location, or isActive.
 */
const updateUniversity = async (req, res, next) => {
  try {
    const university = await universityService.updateUniversity(
      req.params.id,
      req.body,
      req.user._id,
    );
    return successResponse(res, { university }, 'University updated successfully.');
  } catch (err) {
    next(err);
  }
};

module.exports = {
  listActiveUniversities,
  listAllUniversities,
  createUniversity,
  updateUniversity,
};

