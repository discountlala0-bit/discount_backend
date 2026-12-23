import mongoose from 'mongoose';

const categorySchema = new mongoose.Schema(
  {
    slug: { type: String, required: true, unique: true, index: true }, // e.g. 'fashion', 'grocery'
    title: { type: String, required: true, trim: true },
    tint: { type: String, default: '#5B37B2' },
    tagline: { type: String, default: '' },
    iconUrl: { type: String, default: null },
    iconName: { type: String, default: '' },
    subCategories: [{ type: String }],
    visible: { type: Boolean, default: true },
    order: { type: Number, default: 0 },
  },
  { timestamps: true },
);

categorySchema.set('toJSON', {
  transform: (_doc, ret) => {
    ret.id = ret.slug;
    ret.mongoId = ret._id.toString();
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

export const Category = mongoose.model('Category', categorySchema);
