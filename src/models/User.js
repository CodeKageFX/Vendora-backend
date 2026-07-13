/**
 * User Model
 * Represents both buyers and sellers in the marketplace.
 * Every user can buy and sell. Payout details are required before receiving funds.
 */
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

const PayoutDetailsSchema = new mongoose.Schema(
  {
    bankName: { type: String, trim: true },
    accountNumber: { type: String, trim: true },
    accountName: { type: String, trim: true },
    /** Paystack recipient code returned after creating a transfer recipient */
    paystackRecipientCode: { type: String, default: null },
  },
  { _id: false },
);

const SellerStatsSchema = new mongoose.Schema(
  {
    totalSales: { type: Number, default: 0 },
    totalRevenue: { type: Number, default: 0 },
    completedOrders: { type: Number, default: 0 },
    disputedOrders: { type: Number, default: 0 },
    averageRating: { type: Number, default: 0, min: 0, max: 5 },
    totalReviews: { type: Number, default: 0 },
  },
  { _id: false },
);

const UserSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Name is required"],
      trim: true,
      maxlength: [100, "Name cannot exceed 100 characters"],
    },
    email: {
      type: String,
      required: [true, "Email is required"],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, "Please provide a valid email address"],
    },
    password: {
      type: String,
      required: [true, "Password is required"],
      minlength: [8, "Password must be at least 8 characters"],
      select: false, // Never returned in queries by default
    },
    phone: {
      type: String,
      trim: true,
      match: [/^\+?[0-9]{7,15}$/, "Please provide a valid phone number"],
    },
    /**
     * The university this user belongs to.
     * Set during registration; determines which products the user can see and buy.
     * Not required at schema level so admin accounts can exist without one.
     */
    universityId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "University",
      default: null,
    },
    profilePicture: { type: String, default: null },
    role: {
      type: String,
      enum: ["user", "admin"],
      default: "user",
    },
    verified: { type: Boolean, default: false },
    isBanned: { type: Boolean, default: false },
    payoutDetails: { type: PayoutDetailsSchema, default: {} },
    sellerStats: { type: SellerStatsSchema, default: {} },
    rating: { type: Number, default: 0, min: 0, max: 5 },
    passwordChangedAt: { type: Date, select: false },
    passwordResetToken: { type: String, select: false },
    passwordResetExpires: { type: Date, select: false },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  },
);

// ─── Indexes ───────────────────────────────────────────────────────────────────
// NOTE: email index is already created by the `unique: true` field option above.
// Only add non-unique additional indexes here.
UserSchema.index({ role: 1 });
UserSchema.index({ universityId: 1 });

// ─── Pre-save: Hash password ──────────────────────────────────────────────────
// Mongoose 7+ async hooks: do NOT call next() — just return early or let the
// async function resolve. Mongoose handles the chain internally.
UserSchema.pre("save", async function () {
  // Only hash when the password field is new/modified
  if (!this.isModified("password")) return;

  const saltRounds = parseInt(process.env.BCRYPT_SALT_ROUNDS || "12", 10);
  this.password = await bcrypt.hash(this.password, saltRounds);
});

// ─── Instance method: Compare password ───────────────────────────────────────
UserSchema.methods.comparePassword = async function (candidatePassword) {
  return bcrypt.compare(candidatePassword, this.password);
};

// ─── Instance method: Check if password was changed after JWT issued ─────────
UserSchema.methods.changedPasswordAfter = function (jwtTimestamp) {
  if (this.passwordChangedAt) {
    const changedTimestamp = parseInt(
      this.passwordChangedAt.getTime() / 1000,
      10,
    );
    return jwtTimestamp < changedTimestamp;
  }
  return false;
};

// ─── Virtual: hasPayoutDetails ────────────────────────────────────────────────
UserSchema.virtual("hasPayoutDetails").get(function () {
  return !!(
    this.payoutDetails &&
    this.payoutDetails.bankName &&
    this.payoutDetails.accountNumber &&
    this.payoutDetails.accountName
  );
});

UserSchema.virtual("joined").get(function () {
  return this.createdAt;
});

module.exports = mongoose.model("User", UserSchema);
