import mongoose from 'mongoose';

const supportTicketSchema = new mongoose.Schema(
  {
    ticketId: { type: String, required: true, unique: true },
    subject: { type: String, required: true, trim: true },
    type: {
      type: String,
      enum: ['coupon', 'account', 'shopkeeper', 'app', 'other'],
      default: 'other',
    },
    priority: {
      type: String,
      enum: ['low', 'normal', 'high', 'urgent'],
      default: 'normal',
    },
    status: {
      type: String,
      enum: ['open', 'in_progress', 'resolved', 'closed'],
      default: 'open',
      index: true,
    },
    from: {
      kind: { type: String, enum: ['shopkeeper', 'customer'], default: 'customer' },
      name: { type: String, default: '' },
      ref: { type: String, default: '' },
      extra: { type: String, default: '' },
    },
    messages: [
      {
        from: { type: String, enum: ['user', 'admin'], default: 'user' },
        text: { type: String, required: true },
        time: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true },
);

supportTicketSchema.set('toJSON', {
  transform: (_doc, ret) => {
    ret.id = ret.ticketId;
    ret.mongoId = ret._id.toString();
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

export const SupportTicket = mongoose.model('SupportTicket', supportTicketSchema);
