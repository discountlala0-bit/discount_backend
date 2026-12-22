import { ShopkeeperApplication } from '../models/ShopkeeperApplication.js';
import { User } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

function newApplicationId() {
  return `APP-${Date.now().toString().slice(-7)}`;
}

// POST /v1/shopkeeper/applications  (logged-in user applies to become a shopkeeper)
export const createApplication = asyncHandler(async (req, res) => {
  const user = await User.findById(req.userId);
  if (!user) throw new ApiError(404, 'User not found');
  if (user.role === 'shopkeeper') {
    throw new ApiError(409, 'You are already an approved shopkeeper');
  }

  const pending = await ShopkeeperApplication.exists({ user: user._id, status: 'pending' });
  if (pending) {
    throw new ApiError(409, 'You already have an application under review');
  }

  const {
    ownerName,
    shopName,
    phoneNumber,
    category,
    address,
    area,
    city,
    latitude,
    longitude,
    panNumber,
    gstNumber,
    businessHours,
    description,
    shopImageUrl,
    panImageUrl,
    galleryImages,
  } = req.body;

  if (!String(shopImageUrl || '').trim()) {
    throw new ApiError(400, 'Shop storefront image is required for registration');
  }

  const normalizedGallery = Array.isArray(galleryImages)
    ? [...new Set(galleryImages.map((u) => String(u || '').trim()).filter(Boolean))].slice(0, 4)
    : [];

  const cleanPhone = String(phoneNumber || user.phoneNumber || '')
    .replace(/\D/g, '')
    .slice(-10);

  const latNum = latitude != null && latitude !== '' ? Number(latitude) : null;
  const lngNum = longitude != null && longitude !== '' ? Number(longitude) : null;

  const application = await ShopkeeperApplication.create({
    applicationId: newApplicationId(),
    user: user._id,
    ownerName,
    shopName,
    phoneNumber: cleanPhone || user.phoneNumber,
    category,
    address,
    area: area ? String(area).trim() : null,
    city: city ? String(city).trim() : null,
    latitude: Number.isFinite(latNum) ? latNum : null,
    longitude: Number.isFinite(lngNum) ? lngNum : null,
    panNumber: panNumber ? String(panNumber).trim().toUpperCase() : '',
    gstNumber: gstNumber ? String(gstNumber).trim().toUpperCase() : '',
    businessHours: businessHours ? String(businessHours).trim() : '10:30 AM – 9:30 PM',
    description: description ? String(description).trim() : '',
    shopImageUrl: shopImageUrl || null,
    panImageUrl: panImageUrl || null,
    galleryImages: normalizedGallery,
  });

  res.status(201).json({
    success: true,
    message: 'Application submitted. The admin will review it soon.',
    application,
  });
});

// GET /v1/shopkeeper/applications/me  (latest application of the logged-in user)
export const getMyApplication = asyncHandler(async (req, res) => {
  const application = await ShopkeeperApplication.findOne({ user: req.userId }).sort({
    createdAt: -1,
  });
  res.json({ success: true, application });
});
