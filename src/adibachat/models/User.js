import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    phoneNumber: {
      type: String,
      required: true,
      unique: true,
      match: [/^\d{10}$/, 'Phone number must be 10 digits'],
    },
    name: { type: String, trim: true, default: '' },
    email: { type: String, trim: true, lowercase: true, default: '' },
    city: { type: String, trim: true, default: 'Agra' },
    role: { type: String, enum: ['customer', 'shopkeeper'], default: 'customer' },
    status: { type: String, enum: ['active', 'blocked'], default: 'active' },
    walletBalance: { type: Number, default: 0 },
    totalCashbackEarned: { type: Number, default: 0 },
    avatarUrl: { type: String, default: '' },
    fcmTokens: { type: [String], default: [] },
    referralCode: { type: String, trim: true, uppercase: true, sparse: true, unique: true },
    referredBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    referralRewarded: { type: Boolean, default: false },
    referralEarnings: { type: Number, default: 0 },
  },
  { timestamps: true },
);

userSchema.set('toJSON', {
  transform: (_doc, ret) => {
    ret.id = ret._id.toString();
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

export const User = mongoose.model('User', userSchema);
