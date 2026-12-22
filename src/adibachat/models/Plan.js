import mongoose from 'mongoose';

const planSchema = new mongoose.Schema(
  {
    planId: { type: String, required: true, unique: true, index: true }, // 'free', 'starter', 'pro', 'premium'
    name: { type: String, required: true },
    isFree: { type: Boolean, default: false },
    price: { type: Number, required: true }, // e.g. 0, 199, 499, 999
    validityDays: { type: Number, default: 30 },
    slots: { type: Number, default: null }, // null = unlimited
    maxCouponDays: { type: Number, default: 15 },
    cooldownDays: { type: Number, default: 0 },
    commission: { type: Number, default: 5 }, // % of the customer's final bill, e.g. 5 = 5%
    radiusKm: { type: Number, default: 3 },
    active: { type: Boolean, default: true },
    popular: { type: Boolean, default: false },
    features: [{ type: String }],
  },
  { timestamps: true },
);

planSchema.set('toJSON', {
  transform: (_doc, ret) => {
    ret.id = ret.planId;
    ret.mongoId = ret._id.toString();
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

export const Plan = mongoose.model('Plan', planSchema);
