/**
 * Centralized Joi validation schemas for all request bodies
 */
const Joi = require("joi");

// ─── Auth ─────────────────────────────────────────────────────────────────────

// Reusable: MongoDB ObjectId validation
const objectId = Joi.string().hex().length(24);

const registerSchema = Joi.object({
  name: Joi.string().trim().min(2).max(100).required(),
  email: Joi.string().email().lowercase().trim().required(),
  password: Joi.string()
    .min(8)
    .max(72)
    .required()
    .pattern(/^(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9])/)
    .messages({
      "string.pattern.base":
        "Password must contain at least one uppercase letter, one lowercase letter, and one number",
    }),
  phone: Joi.string()
    .pattern(/^\+?[0-9]{7,15}$/)
    .optional(),
  /**
   * The university the student attends.
   * Required for regular users (school-lock); omit for admin accounts.
   */
  universityId: objectId.optional().messages({
    "string.length": "universityId must be a valid university ID",
  }),
});

const loginSchema = Joi.object({
  email: Joi.string().email().lowercase().trim().required(),
  password: Joi.string().required(),
});

// ─── User ─────────────────────────────────────────────────────────────────────

const updateProfileSchema = Joi.object({
  name: Joi.string().trim().min(2).max(100),
  phone: Joi.string()
    .pattern(/^\+?[0-9]{7,15}$/)
    .allow("", null),
  profilePicture: Joi.string().uri().allow("", null),
}).min(1);

const payoutDetailsSchema = Joi.object({
  bankName: Joi.string().trim().min(2).max(100).required(),
  accountNumber: Joi.string()
    .trim()
    .pattern(/^[0-9]{10}$/)
    .required()
    .messages({
      "string.pattern.base": "Account number must be exactly 10 digits",
    }),
  accountName: Joi.string().trim().min(2).max(200).required(),
});

// ─── Product ──────────────────────────────────────────────────────────────────

const createProductSchema = Joi.object({
  title: Joi.string().trim().min(3).max(200).required(),
  description: Joi.string().trim().min(10).max(5000).required(),
  price: Joi.number().min(0).required(),
  category: Joi.string().trim().min(2).max(100).required(),
  images: Joi.array().items(Joi.string().uri()).max(10).default([]),
  location: Joi.string().trim().max(200).optional(),
  condition: Joi.string().valid("NEW", "USED_NEW", "USED_GOOD", "USED_FAIR").default("NEW"),
});

const updateProductSchema = Joi.object({
  title: Joi.string().trim().min(3).max(200),
  description: Joi.string().trim().min(10).max(5000),
  price: Joi.number().min(0),
  category: Joi.string().trim().min(2).max(100),
  images: Joi.array().items(Joi.string().uri()).max(10),
  location: Joi.string().trim().max(200).allow("", null),
  condition: Joi.string().valid("NEW", "FAIRLY_USED", "USED"),
  status: Joi.string().valid("ACTIVE", "REMOVED"),
}).min(1);

const productQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
  category: Joi.string().trim().optional(),
  condition: Joi.string().valid("NEW", "FAIRLY_USED", "USED").optional(),
  minPrice: Joi.number().min(0).optional(),
  maxPrice: Joi.number().min(0).optional(),
  search: Joi.string().trim().max(200).optional(),
  sortBy: Joi.string()
    .valid("price", "createdAt", "viewCount")
    .default("createdAt"),
  sortOrder: Joi.string().valid("asc", "desc").default("desc"),
  /**
   * Allows unauthenticated users to browse a specific university's listings.
   * For authenticated users this is ignored — their university is used automatically.
   */
  universityId: objectId.optional(),
});

// ─── Order ────────────────────────────────────────────────────────────────────

const createOrderSchema = Joi.object({
  productId: Joi.string().hex().length(24).required(),
  /** Payment reference from Paystack initialization (optional here; required on webhook) */
  paymentReference: Joi.string().trim().optional(),
});

const shipOrderSchema = Joi.object({
  carrier: Joi.string().trim().max(100).optional(),
  trackingNumber: Joi.string().trim().max(200).optional(),
});

const disputeSchema = Joi.object({
  reason: Joi.string().trim().min(10).max(2000).required(),
});

// ─── Review ───────────────────────────────────────────────────────────────────

const createReviewSchema = Joi.object({
  sellerId: Joi.string().hex().length(24).required(),
  orderId: Joi.string().hex().length(24).required(),
  rating: Joi.number().integer().min(1).max(5).required(),
  comment: Joi.string().trim().max(1000).optional(),
});

// ─── University (Admin-managed) ───────────────────────────────────────────────

const createUniversitySchema = Joi.object({
  name: Joi.string().trim().min(3).max(200).required(),
  shortName: Joi.string().trim().uppercase().max(20).optional(),
  location: Joi.string().trim().max(200).optional(),
});

const updateUniversitySchema = Joi.object({
  name: Joi.string().trim().min(3).max(200),
  shortName: Joi.string().trim().uppercase().max(20).allow("", null),
  location: Joi.string().trim().max(200).allow("", null),
  isActive: Joi.boolean(),
}).min(1);

// ─── Admin ────────────────────────────────────────────────────────────────────

const resolveDisputeSchema = Joi.object({
  orderId: Joi.string().hex().length(24).required(),
  resolution: Joi.string()
    .valid("REFUND_BUYER", "RELEASE_TO_SELLER")
    .required(),
  notes: Joi.string().trim().max(2000).optional(),
});

module.exports = {
  registerSchema,
  loginSchema,
  updateProfileSchema,
  payoutDetailsSchema,
  createProductSchema,
  updateProductSchema,
  productQuerySchema,
  createOrderSchema,
  shipOrderSchema,
  disputeSchema,
  createReviewSchema,
  resolveDisputeSchema,
  createUniversitySchema,
  updateUniversitySchema,
};
