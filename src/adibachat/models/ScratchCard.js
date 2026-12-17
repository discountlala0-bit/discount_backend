import mongoose from 'mongoose';

const scratchCardSchema = new mongoose.Schema(
  {
    cardId: { type: String, required: true, unique: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop' },
    shopName: { type: String, required: true },
    couponCode: { type: String, required: true },
    billAmount: { type: Number, required: true },
    type: { type: String, enum: ['cash', 'none'], default: 'cash' },
    amount: { type: Number, default: 0 },
    scratched: { type: Boolean, default: false },
    scratchedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

scratchCardSchema.set('toJSON', {
  transform: (_doc, ret) => {
    ret.id = ret.cardId;
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

export const ScratchCard = mongoose.model('ScratchCard', scratchCardSchema);
