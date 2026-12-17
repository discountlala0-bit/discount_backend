import { Banner } from '../models/Banner.js';
import { cloudinaryService } from '../services/cloudinary.service.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

async function resolveBannerImage(imageUrl, imagePublicId) {
  const raw = String(imageUrl || '').trim();
  if (!raw) return { url: '', publicId: '' };

  if (raw.startsWith('data:image/')) {
    const uploaded = await cloudinaryService.uploadImage(raw, {
      folder: 'adibachat/banners',
    });
    return {
      url: uploaded.url,
      publicId: uploaded.isMock ? '' : uploaded.publicId || '',
    };
  }

  return {
    url: raw,
    publicId:
      String(imagePublicId || '').trim() ||
      cloudinaryService.extractPublicId(raw) ||
      '',
  };
}

// GET /v1/banners (public)
export const listBanners = asyncHandler(async (_req, res) => {
  const banners = await Banner.find({ active: true }).sort({ order: 1 });
  res.json({ success: true, banners });
});

// GET /v1/admin/banners
export const adminListBanners = asyncHandler(async (_req, res) => {
  const banners = await Banner.find({}).sort({ order: 1, createdAt: -1 });
  res.json({ success: true, banners });
});

// POST /v1/admin/banners
export const adminCreateBanner = asyncHandler(async (req, res) => {
  const { title, subtitle, imageUrl, imagePublicId, targetType, targetId, order } = req.body;
  if (!title || !imageUrl) {
    throw new ApiError(400, 'Title and banner image are required');
  }

  const resolved = await resolveBannerImage(imageUrl, imagePublicId);
  const bannerId = `BNR-${Date.now().toString().slice(-4)}`;
  const banner = await Banner.create({
    bannerId,
    title: title.trim(),
    subtitle: subtitle?.trim() || '',
    imageUrl: resolved.url,
    imagePublicId: resolved.publicId,
    targetType: targetType || 'shop',
    targetId: targetId || '',
    order: Number(order) || 0,
    active: true,
  });

  res.status(201).json({ success: true, message: 'Banner created', banner });
});

// PATCH /v1/admin/banners/:id
export const adminUpdateBanner = asyncHandler(async (req, res) => {
  const banner = await Banner.findOne({
    $or: [{ bannerId: req.params.id }, { _id: req.params.id.match(/^[0-9a-fA-F]{24}$/) ? req.params.id : null }],
  });

  if (!banner) throw new ApiError(404, 'Banner not found');

  const { title, subtitle, imageUrl, imagePublicId, targetType, targetId, order, active } = req.body;
  const previousUrl = banner.imageUrl;
  const previousPublicId = banner.imagePublicId;

  if (title !== undefined) banner.title = title.trim();
  if (subtitle !== undefined) banner.subtitle = subtitle.trim();
  if (imageUrl !== undefined) {
    const resolved = await resolveBannerImage(imageUrl, imagePublicId);
    banner.imageUrl = resolved.url;
    banner.imagePublicId = resolved.publicId;
  }
  if (targetType !== undefined) banner.targetType = targetType;
  if (targetId !== undefined) banner.targetId = targetId;
  if (order !== undefined) banner.order = Number(order);
  if (active !== undefined) banner.active = Boolean(active);

  await banner.save();

  if (imageUrl !== undefined && banner.imageUrl !== previousUrl) {
    await cloudinaryService.deleteImage(previousPublicId || previousUrl);
  }

  res.json({ success: true, message: 'Banner updated', banner });
});

// DELETE /v1/admin/banners/:id
export const adminDeleteBanner = asyncHandler(async (req, res) => {
  const banner = await Banner.findOneAndDelete({
    $or: [{ bannerId: req.params.id }, { _id: req.params.id.match(/^[0-9a-fA-F]{24}$/) ? req.params.id : null }],
  });

  if (!banner) throw new ApiError(404, 'Banner not found');

  const cloudinaryResult = await cloudinaryService.deleteImage(
    banner.imagePublicId || banner.imageUrl,
  );

  res.json({
    success: true,
    message: 'Banner deleted',
    cloudinaryDeleted: Boolean(cloudinaryResult.deleted),
  });
});
