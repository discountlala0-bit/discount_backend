import mongoose from 'mongoose';

const redemptionSchema = new mongoose.Schema(
  {
    redemptionId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    }, // Format: 'SAV-XXXX-AGRA'
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    customerName: { type: String, default: 'Customer' },
    customerPhone: { type: String, default: '' },
    shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true, index: true },
    shopId: { type: String, index: true },
    shopName: { type: String, required: true },
    coupon: { type: mongoose.Schema.Types.ObjectId, ref: 'Coupon', required: true, index: true },
    couponId: { type: String },
    couponCode: { type: String, required: true },
    couponTitle: { type: String, required: true },
    discountType: { type: String, enum: ['percent', 'flat'], default: 'percent' },
    discountValue: { type: Number, required: true },
    minBill: { type: Number, default: 0 },
    maxDiscount: { type: Number, default: null },
    // Financials computed at redemption confirmation
    billAmount: { type: Number, default: 0 },
    discountAmount: { type: Number, default: 0 },
    finalAmount: { type: Number, default: 0 },
    commissionFee: { type: Number, default: 0 }, // AdiBachat commission in ₹ (rate% of finalAmount)
    commissionRate: { type: Number, default: null }, // plan commission % applied
    status: {
      type: String,
      enum: ['ready', 'scanned', 'completed', 'expired', 'cancelled'],
      default: 'ready',
      index: true,
    },
    claimedAt: { type: Date, default: Date.now },
    scannedAt: { type: Date, default: null },
    redeemedAt: { type: Date, default: null },
    expiresAt: { type: Date, required: true },
    qrData: { type: String, required: true }, // Encoded JSON or pass string
  },
  { timestamps: true },
);

redemptionSchema.set('toJSON', {
  transform: (_doc, ret) => {
    ret.id = ret.redemptionId;
    ret.mongoId = ret._id.toString();
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

export const Redemption = mongoose.model('Redemption', redemptionSchema);
