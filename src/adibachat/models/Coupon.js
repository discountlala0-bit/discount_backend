import mongoose from 'mongoose';

const couponSchema = new mongoose.Schema(
  {
    couponId: { type: String, unique: true, index: true }, // e.g. cpn-101
    code: { type: String, required: true, uppercase: true, trim: true }, // e.g. 'SAVE20'
    shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true, index: true },
    shopId: { type: String, index: true },
    shopName: { type: String, required: true },
    category: { type: String, default: 'Fashion' },
    title: { type: String, required: true, trim: true }, // e.g. 'Flat 20% Off on Apparel & Ethnic Wear'
    type: { type: String, enum: ['percent', 'flat'], default: 'percent' },
    value: { type: Number, required: true }, // e.g. 20 (for 20%) or 250 (for flat ₹250)
    minBill: { type: Number, default: 0 }, // e.g. 500
    maxDiscount: { type: Number, default: null }, // e.g. 200 (for percent discount cap)
    validTill: { type: Date, required: true },
    terms: { type: [String], default: ['Valid once per customer', 'Cannot be combined with other offers'] },
    status: { type: String, enum: ['active', 'expired', 'paused', 'draft'], default: 'active', index: true },
    totalLimit: { type: Number, default: null },
    claimedCount: { type: Number, default: 0 },
    usedCount: { type: Number, default: 0 },
    featured: { type: Boolean, default: false },
    disabledByAdmin: { type: Boolean, default: false },
  },
  { timestamps: true },
);

couponSchema.set('toJSON', {
  transform: (_doc, ret) => {
    ret.id = ret.couponId || ret._id.toString();
    ret.mongoId = ret._id.toString();
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

export const Coupon = mongoose.model('Coupon', couponSchema);
