import mongoose from 'mongoose';

const shopSchema = new mongoose.Schema(
  {
    shopId: { type: String, unique: true, index: true }, // e.g. shop-1 or custom ID
    name: { type: String, required: true, trim: true },
    initials: { type: String, trim: true },
    category: { type: String, required: true, trim: true, index: true },
    ownerName: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    address: { type: String, required: true, trim: true },
    area: { type: String, trim: true, default: 'Sadar Bazaar' },
    city: { type: String, trim: true, default: 'Agra' },
    latitude: { type: Number, default: null },
    longitude: { type: Number, default: null },
    distance: { type: String, default: '0.6 km' },
    rating: { type: Number, default: 4.8 },
    reviewsCount: { type: Number, default: 0 },
    plan: {
      type: String,
      default: 'free',
    },
    planStartedAt: { type: Date, default: null },
    planExpiresAt: { type: Date, default: null },
    status: {
      type: String,
      enum: ['active', 'suspended', 'pending'],
      default: 'active',
      index: true,
    },
    description: {
      type: String,
      default: 'Curated collection with verified local discounts.',
    },
    businessHours: { type: String, default: '10:30 AM – 9:30 PM' },
    panNumber: { type: String, trim: true, uppercase: true, default: '' },
    gstNumber: { type: String, trim: true, uppercase: true, default: '' },
    panImageUrl: { type: String, default: null },
    logoUrl: { type: String, default: null },
    bannerUrl: { type: String, default: null },
    galleryImages: { type: [String], default: [] },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    // Analytics & counters
    totalRedemptions: { type: Number, default: 0 },
    totalSalesDriven: { type: Number, default: 0 },
    totalDiscountGiven: { type: Number, default: 0 },
    uniqueCustomersCount: { type: Number, default: 0 },
    trendingRank: { type: Number, default: null, index: true },
    joinedAt: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

shopSchema.set('toJSON', {
  transform: (_doc, ret) => {
    ret.id = ret.shopId || ret._id.toString();
    ret.mongoId = ret._id.toString();
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

export const Shop = mongoose.model('Shop', shopSchema);
