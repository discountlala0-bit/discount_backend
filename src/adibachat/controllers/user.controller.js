import { User } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

// GET /v1/user/profile
export const getProfile = asyncHandler(async (req, res) => {
  const user = await User.findById(req.userId);
  if (!user) throw new ApiError(404, 'User not found');

  res.json({
    success: true,
    user,
    name: user.name || 'User',
    phone: user.phoneNumber,
    phoneNumber: user.phoneNumber,
    role: user.role,
    walletBalance: user.walletBalance || 0,
    city: user.city,
    avatarUrl: user.avatarUrl || '',
  });
});

// PATCH /v1/user/profile  { name?, city?, avatarUrl? }
export const updateProfile = asyncHandler(async (req, res) => {
  const { name, city, avatarUrl } = req.body;
  const user = await User.findByIdAndUpdate(
    req.userId,
    {
      ...(name !== undefined && { name }),
      ...(city !== undefined && { city }),
      ...(avatarUrl !== undefined && { avatarUrl: String(avatarUrl).trim() }),
    },
    { new: true, runValidators: true },
  );
  if (!user) throw new ApiError(404, 'User not found');

  res.json({
    success: true,
    user,
    name: user.name || 'User',
    phone: user.phoneNumber,
    phoneNumber: user.phoneNumber,
    role: user.role,
    city: user.city,
    avatarUrl: user.avatarUrl || '',
  });
});

// POST /v1/user/fcm-token  { token }
export const registerFcmToken = asyncHandler(async (req, res) => {
  const token = String(req.body.token || '').trim();
  if (!token) throw new ApiError(400, 'FCM token is required');

  await User.findByIdAndUpdate(req.userId, {
    $addToSet: { fcmTokens: token },
  });
  res.json({ success: true, message: 'FCM token registered' });
});

// DELETE /v1/user/fcm-token  { token? }
export const unregisterFcmToken = asyncHandler(async (req, res) => {
  const token = String(req.body?.token || '').trim();
  if (token) {
    await User.findByIdAndUpdate(req.userId, { $pull: { fcmTokens: token } });
  } else {
    await User.findByIdAndUpdate(req.userId, { $set: { fcmTokens: [] } });
  }
  res.json({ success: true, message: 'FCM token removed' });
});
