/**
 * Review Model
 * Buyers can leave reviews for sellers after a completed order.
 * One review per buyer per seller (enforced by unique compound index).
 */
const mongoose = require('mongoose');

const ReviewSchema = new mongoose.Schema(
  {
    /** The user writing the review */
    reviewerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    /** The seller being reviewed */
    sellerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    /** The completed order this review is tied to */
    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      required: true,
    },
    rating: {
      type: Number,
      required: [true, 'Rating is required'],
      min: [1, 'Rating must be at least 1'],
      max: [5, 'Rating cannot exceed 5'],
    },
    comment: {
      type: String,
      trim: true,
      maxlength: [1000, 'Comment cannot exceed 1000 characters'],
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

// ─── One review per buyer per seller ─────────────────────────────────────────
ReviewSchema.index({ reviewerId: 1, sellerId: 1 }, { unique: true });
ReviewSchema.index({ sellerId: 1 });
ReviewSchema.index({ orderId: 1 });

// ─── Post-save: Update seller's average rating ────────────────────────────────
ReviewSchema.post('save', async function () {
  const Review = this.constructor;
  const User = mongoose.model('User');

  const stats = await Review.aggregate([
    { $match: { sellerId: this.sellerId } },
    {
      $group: {
        _id: '$sellerId',
        averageRating: { $avg: '$rating' },
        totalReviews: { $sum: 1 },
      },
    },
  ]);

  if (stats.length > 0) {
    await User.findByIdAndUpdate(this.sellerId, {
      rating: Math.round(stats[0].averageRating * 10) / 10,
      'sellerStats.averageRating': Math.round(stats[0].averageRating * 10) / 10,
      'sellerStats.totalReviews': stats[0].totalReviews,
    });
  }
});

module.exports = mongoose.model('Review', ReviewSchema);

