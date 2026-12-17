import mongoose from 'mongoose';

const notificationSchema = new mongoose.Schema(
  {
    notificationId: { type: String, required: true, unique: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }, // null = broadcast to all
    title: { type: String, required: true },
    description: { type: String, required: true },
    icon: { type: String, default: 'tag' },
    type: {
      type: String,
      enum: ['coupon', 'reward', 'system', 'order', 'shopkeeper', 'payment'],
      default: 'system',
    },
    read: { type: Boolean, default: false },
  },
  { timestamps: true },
);

notificationSchema.set('toJSON', {
  transform: (_doc, ret) => {
    ret.id = ret.notificationId;
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

export const Notification = mongoose.model('Notification', notificationSchema);
