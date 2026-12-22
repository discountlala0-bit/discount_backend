import mongoose from 'mongoose';

const duePaymentSchema = new mongoose.Schema(
  {
    paymentId: { type: String, required: true, unique: true }, // e.g. DUE-101
    shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true, index: true },
    shopName: { type: String, required: true },
    amount: { type: Number, required: true },
    period: { type: String, default: 'November 2026' },
    status: { type: String, enum: ['pending', 'paid', 'overdue'], default: 'pending', index: true },
    method: { type: String, default: 'UPI' }, // 'UPI', 'NetBanking', 'Cash'
    paidAt: { type: Date, default: null },
    dueDate: { type: Date, required: true },
    razorpayPaymentId: { type: String, default: null },
  },
  { timestamps: true },
);

duePaymentSchema.set('toJSON', {
  transform: (_doc, ret) => {
    ret.id = ret.paymentId;
    ret.mongoId = ret._id.toString();
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

export const DuePayment = mongoose.model('DuePayment', duePaymentSchema);
