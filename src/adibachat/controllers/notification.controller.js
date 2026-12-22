import { Notification } from '../models/Notification.js';
import { createAndPushNotification } from '../services/firebase.service.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

// GET /v1/notifications (public broadcasts + user-specific notifications if authenticated)
export const getMyNotifications = asyncHandler(async (req, res) => {
  const filter = req.userId ? { $or: [{ user: req.userId }, { user: null }] } : { user: null };
  const notifications = await Notification.find(filter).sort({ createdAt: -1 }).limit(50);

  res.json({ success: true, notifications });
});

// PATCH /v1/notifications/:id/read
export const markAsRead = asyncHandler(async (req, res) => {
  const notification = await Notification.findOneAndUpdate(
    {
      $or: [
        { notificationId: req.params.id },
        { _id: req.params.id.match(/^[0-9a-fA-F]{24}$/) ? req.params.id : null },
      ],
    },
    { read: true },
    { new: true },
  );

  if (!notification) throw new ApiError(404, 'Notification not found');
  res.json({ success: true, notification });
});

// PATCH /v1/notifications/read-all
export const markAllAsRead = asyncHandler(async (req, res) => {
  const filter = req.userId ? { $or: [{ user: req.userId }, { user: null }] } : { user: null };
  await Notification.updateMany(filter, { read: true });
  res.json({ success: true, message: 'All notifications marked as read' });
});

// GET /v1/admin/notifications
export const adminListNotifications = asyncHandler(async (_req, res) => {
  const notifications = await Notification.find({}).sort({ createdAt: -1 }).limit(100);
  res.json({ success: true, notifications });
});

// POST /v1/admin/notifications/broadcast
export const adminBroadcastNotification = asyncHandler(async (req, res) => {
  const { title, description, icon, type, userId } = req.body;
  if (!title || !description) {
    throw new ApiError(400, 'Title and description are required');
  }

  const notification = await createAndPushNotification({
    userId: userId || null,
    title: title.trim(),
    description: description.trim(),
    icon: icon || 'tag',
    type: type || 'system',
  });

  res.status(201).json({ success: true, message: 'Notification broadcasted', notification });
});
