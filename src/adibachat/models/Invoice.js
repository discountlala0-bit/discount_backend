import mongoose from 'mongoose';

const invoiceSchema = new mongoose.Schema(
  {
    invoiceId: { type: String, required: true, unique: true }, // e.g. INV-2026-001
    shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true, index: true },
    shopName: { type: String, required: true },
    plan: { type: String, required: true },
    amount: { type: Number, required: true },
    status: { type: String, enum: ['paid', 'failed', 'refunded'], default: 'paid' },
    date: { type: Date, default: Date.now },
    razorpayPaymentId: { type: String, default: null },
  },
  { timestamps: true },
);

invoiceSchema.set('toJSON', {
  transform: (_doc, ret) => {
    ret.id = ret.invoiceId;
    ret.mongoId = ret._id.toString();
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

export const Invoice = mongoose.model('Invoice', invoiceSchema);
