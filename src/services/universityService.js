/**
 * University Service
 *
 * Manages university (school) records.
 * - Public: list active universities (for registration dropdown)
 * - Admin: list all, create, and update (enable/disable) universities
 */
const University = require('../models/University');
const AppError = require('../utils/AppError');
const logger = require('../utils/logger');

/**
 * Get all ACTIVE universities — used by the registration endpoint
 * so users can pick their school.
 * @returns {Promise<University[]>}
 */
const getActiveUniversities = async () => {
  return University.find({ isActive: true })
    .sort({ name: 1 })
    .select('name shortName location');
};

/**
 * Get ALL universities (active + disabled) — admin view.
 * @returns {Promise<University[]>}
 */
const getAllUniversities = async () => {
  return University.find()
    .sort({ name: 1 })
    .populate('createdBy', 'name email');
};

/**
 * Create a new university (admin only).
 * Prevents duplicate names (case-insensitive check).
 *
 * @param {{ name, shortName?, location? }} data
 * @param {string} adminId - ID of the admin creating the record
 * @returns {Promise<University>}
 */
const createUniversity = async (data, adminId) => {
  // Case-insensitive duplicate check
  const existing = await University.findOne({
    name: { $regex: new RegExp(`^${data.name.trim()}$`, 'i') },
  });
  if (existing) {
    throw new AppError('A university with this name already exists.', 409);
  }

  const university = await University.create({ ...data, createdBy: adminId });
  logger.info(`University created: "${university.name}" by admin ${adminId}`);
  return university;
};

/**
 * Update a university record (admin only).
 * Used to rename, re-locate, or toggle isActive status.
 *
 * @param {string} universityId
 * @param {{ name?, shortName?, location?, isActive? }} data
 * @param {string} adminId
 * @returns {Promise<University>}
 */
const updateUniversity = async (universityId, data, adminId) => {
  // If renaming, ensure no duplicate
  if (data.name) {
    const duplicate = await University.findOne({
      _id: { $ne: universityId },
      name: { $regex: new RegExp(`^${data.name.trim()}$`, 'i') },
    });
    if (duplicate) {
      throw new AppError('Another university with this name already exists.', 409);
    }
  }

  const university = await University.findByIdAndUpdate(
    universityId,
    data,
    { new: true, runValidators: true },
  );

  if (!university) throw new AppError('University not found.', 404);

  logger.info(
    `University "${university.name}" (${universityId}) updated by admin ${adminId}: ${JSON.stringify(data)}`,
  );
  return university;
};

/**
 * Validate that a university exists and is active.
 * Used by authService during user registration.
 *
 * @param {string} universityId
 * @returns {Promise<University>}
 * @throws {AppError} if not found or disabled
 */
const validateUniversity = async (universityId) => {
  const university = await University.findById(universityId);
  if (!university) {
    throw new AppError('Selected university not found.', 404);
  }
  if (!university.isActive) {
    throw new AppError(
      'This university is currently unavailable. Please contact support.',
      400,
    );
  }
  return university;
};

module.exports = {
  getActiveUniversities,
  getAllUniversities,
  createUniversity,
  updateUniversity,
  validateUniversity,
};

