import mongoose from 'mongoose';

const reviewSchema = new mongoose.Schema(
  {
    reviewId: { type: String, required: true, unique: true },
    shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true, index: true },
    shopId: { type: String, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    customerId: { type: String, default: 'cust-1' },
    customerName: { type: String, default: 'Anonymous Shopper' },
    rating: { type: Number, required: true, min: 1, max: 5 },
    text: { type: String, required: true, trim: true },
    status: {
      type: String,
      enum: ['published', 'flagged', 'hidden'],
      default: 'published',
      index: true,
    },
    reply: { type: String, default: null },
    repliedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

reviewSchema.set('toJSON', {
  transform: (_doc, ret) => {
    ret.id = ret.reviewId;
    ret.mongoId = ret._id.toString();
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

export const Review = mongoose.model('Review', reviewSchema);
