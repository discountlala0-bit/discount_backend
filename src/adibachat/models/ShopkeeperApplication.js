import mongoose from 'mongoose';

export const CATEGORIES = [
  'Fashion',
  'Grocery',
  'Restaurants',
  'Electronics',
  'Beauty & Salon',
  'Healthcare',
  'Home & Living',
  'Other',
];

export const APPLICATION_STATUS = ['pending', 'approved', 'rejected'];

const applicationSchema = new mongoose.Schema(
  {
    applicationId: { type: String, required: true, unique: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    ownerName: { type: String, required: [true, 'Owner name is required'], trim: true },
    shopName: { type: String, required: [true, 'Shop name is required'], trim: true },
    phoneNumber: {
      type: String,
      required: true,
      match: [/^\d{10}$/, 'Phone number must be 10 digits'],
    },
    category: { type: String, enum: CATEGORIES, required: true },
    address: { type: String, required: [true, 'Address is required'], trim: true },
    area: { type: String, trim: true, default: null },
    city: { type: String, trim: true, default: null },
    latitude: { type: Number, default: null },
    longitude: { type: Number, default: null },
    panNumber: { type: String, trim: true, uppercase: true, default: '' },
    gstNumber: { type: String, trim: true, uppercase: true, default: '' },
    businessHours: { type: String, trim: true, default: '10:30 AM – 9:30 PM' },
    description: { type: String, trim: true, default: '' },
    shopImageUrl: { type: String, default: null },
    panImageUrl: { type: String, default: null },
    galleryImages: { type: [String], default: [] },
    status: { type: String, enum: APPLICATION_STATUS, default: 'pending', index: true },
    reviewedAt: { type: Date, default: null },
    reviewedBy: { type: String, default: null },
    rejectionReason: { type: String, default: null },
  },
  { timestamps: true },
);

// Shape matches the Flutter `ShopkeeperApplication.fromJson`.
applicationSchema.set('toJSON', {
  transform: (doc, ret) => ({
    id: ret.applicationId,
    mongoId: ret._id.toString(),
    userId: ret.user?._id ? ret.user._id.toString() : ret.user?.toString(),
    ownerName: ret.ownerName,
    shopName: ret.shopName,
    phoneNumber: ret.phoneNumber,
    category: ret.category,
    address: ret.address,
    area: ret.area,
    city: ret.city,
    latitude: ret.latitude ?? null,
    longitude: ret.longitude ?? null,
    panNumber: ret.panNumber || '',
    gstNumber: ret.gstNumber || '',
    businessHours: ret.businessHours || '10:30 AM – 9:30 PM',
    description: ret.description || '',
    hasShopImage: Boolean(ret.shopImageUrl),
    shopImageUrl: ret.shopImageUrl,
    hasPanImage: Boolean(ret.panImageUrl),
    panImageUrl: ret.panImageUrl,
    galleryImages: Array.isArray(ret.galleryImages) ? ret.galleryImages : [],
    status: ret.status,
    submittedAt: ret.createdAt,
    reviewedAt: ret.reviewedAt,
    reviewedBy: ret.reviewedBy,
    rejectionReason: ret.rejectionReason,
  }),
});

export const ShopkeeperApplication = mongoose.model(
  'ShopkeeperApplication',
  applicationSchema,
);
