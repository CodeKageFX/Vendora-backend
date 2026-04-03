/**
 * Product Model
 * Represents a listing created by a seller in the marketplace.
 */
const mongoose = require("mongoose");

const PRODUCT_STATUS = Object.freeze({
  ACTIVE: "ACTIVE",
  SOLD: "SOLD",
  REMOVED: "REMOVED",
});

const PRODUCT_CONDITION = Object.freeze({
  NEW: "NEW",
  FAIRLY_USED: "FAIRLY_USED",
  USED: "USED",
});

const ProductSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, "Product title is required"],
      trim: true,
      maxlength: [200, "Title cannot exceed 200 characters"],
    },
    description: {
      type: String,
      required: [true, "Product description is required"],
      trim: true,
      maxlength: [5000, "Description cannot exceed 5000 characters"],
    },
    price: {
      type: Number,
      required: [true, "Price is required"],
      min: [0, "Price cannot be negative"],
    },
    category: {
      type: String,
      required: [true, "Category is required"],
      trim: true,
    },
    /** Array of image URLs (cloud storage URLs) */
    images: {
      type: [String],
      default: [],
      validate: {
        validator: (arr) => arr.length <= 10,
        message: "A product can have at most 10 images",
      },
    },
    sellerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    /**
     * University this listing belongs to.
     * Automatically copied from the seller's universityId at creation time.
     * Used to enforce school-lock: buyers only see products from their own university.
     */
    universityId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "University",
      index: true,
    },
    location: {
      type: String,
      trim: true,
    },
    condition: {
      type: String,
      enum: Object.values(PRODUCT_CONDITION),
      default: PRODUCT_CONDITION.USED,
    },
    status: {
      type: String,
      enum: Object.values(PRODUCT_STATUS),
      default: PRODUCT_STATUS.ACTIVE,
      index: true,
    },
    /** Track view count for analytics */
    viewCount: { type: Number, default: 0 },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  },
);

// ─── Compound indexes for common queries ──────────────────────────────────────
ProductSchema.index({ status: 1, createdAt: -1 });
ProductSchema.index({ category: 1, status: 1 });
ProductSchema.index({ sellerId: 1, status: 1 });
// School-lock: the most common query — active listings for a given university
ProductSchema.index({ universityId: 1, status: 1, createdAt: -1 });

// Full-text search index on title and description
ProductSchema.index({ title: "text", description: "text" });

// ─── Virtual: seller reference ────────────────────────────────────────────────
ProductSchema.virtual("seller", {
  ref: "User",
  localField: "sellerId",
  foreignField: "_id",
  justOne: true,
});

module.exports = mongoose.model("Product", ProductSchema);
module.exports.PRODUCT_STATUS = PRODUCT_STATUS;
module.exports.PRODUCT_CONDITION = PRODUCT_CONDITION;
