/**
 * University Model
 *
 * Represents a university/institution on the platform.
 * Admin-managed: only admins can create or disable universities.
 * Users select their university during registration.
 * Products are scoped to a university — buyers only see listings from their school.
 */
const mongoose = require('mongoose');

const UniversitySchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'University name is required'],
      unique: true,
      trim: true,
      maxlength: [200, 'University name cannot exceed 200 characters'],
    },
    shortName: {
      type: String,
      trim: true,
      uppercase: true,
      maxlength: [20, 'Short name cannot exceed 20 characters'],
    },
    location: {
      type: String,
      trim: true,
      maxlength: [200, 'Location cannot exceed 200 characters'],
    },
    /**
     * Active universities appear in the registration dropdown.
     * Disabled universities are hidden from new users but existing
     * accounts and their data remain intact.
     */
    isActive: {
      type: Boolean,
      default: true,
    },
    /** Admin user who added this university */
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  },
);

// ─── Indexes ───────────────────────────────────────────────────────────────────
UniversitySchema.index({ isActive: 1, name: 1 });

module.exports = mongoose.model('University', UniversitySchema);

