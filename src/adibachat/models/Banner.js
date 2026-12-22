import mongoose from 'mongoose';

const bannerSchema = new mongoose.Schema(
  {
    bannerId: { type: String, required: true, unique: true },
    title: { type: String, required: true },
    subtitle: { type: String, default: '' },
    imageUrl: { type: String, required: true },
    imagePublicId: { type: String, default: '' },
    targetType: { type: String, enum: ['shop', 'category', 'coupon', 'external'], default: 'shop' },
    targetId: { type: String, default: '' },
    active: { type: Boolean, default: true },
    order: { type: Number, default: 0 },
  },
  { timestamps: true },
);

bannerSchema.set('toJSON', {
  transform: (_doc, ret) => {
    ret.id = ret.bannerId;
    ret.mongoId = ret._id.toString();
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

export const Banner = mongoose.model('Banner', bannerSchema);
