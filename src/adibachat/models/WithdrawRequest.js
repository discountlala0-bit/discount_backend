import mongoose from 'mongoose';

const withdrawRequestSchema = new mongoose.Schema(
  {
    withdrawId: { type: String, required: true, unique: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    amount: { type: Number, required: true },
    upiId: { type: String, required: true },
    name: { type: String, required: true },
    status: { type: String, enum: ['pending', 'paid', 'rejected'], default: 'pending' },
    requestedAt: { type: Date, default: Date.now },
    resolvedAt: { type: Date, default: null },
    note: { type: String, default: null },
  },
  { timestamps: true },
);

withdrawRequestSchema.set('toJSON', {
  transform: (_doc, ret) => {
    ret.id = ret.withdrawId;
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

export const WithdrawRequest = mongoose.model('WithdrawRequest', withdrawRequestSchema);
