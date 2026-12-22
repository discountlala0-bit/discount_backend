import mongoose from 'mongoose';

const walletTransactionSchema = new mongoose.Schema(
  {
    txnId: { type: String, required: true, unique: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    title: { type: String, required: true },
    subtitle: { type: String, default: '' },
    amount: { type: Number, required: true }, // positive for credit, negative for debit
    time: { type: Date, default: Date.now },
    withdrawId: { type: String, default: null },
  },
  { timestamps: true },
);

walletTransactionSchema.set('toJSON', {
  transform: (_doc, ret) => {
    ret.id = ret.txnId;
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

export const WalletTransaction = mongoose.model('WalletTransaction', walletTransactionSchema);
