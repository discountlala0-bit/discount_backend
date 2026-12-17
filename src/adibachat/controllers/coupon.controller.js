import { Coupon } from '../models/Coupon.js';
import { Plan } from '../models/Plan.js';
import { resolveShopkeeperShop } from './shop.controller.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

// GET /v1/coupons (public trending coupons)
export const listTrendingCoupons = asyncHandler(async (req, res) => {
  const { category } = req.query;
  const filter = {
    status: 'active',
    disabledByAdmin: { $ne: true },
    validTill: { $gte: new Date() },
  };

  if (category && category !== 'All') {
    filter.category = new RegExp(`^${category}$`, 'i');
  }

  const coupons = await Coupon.find(filter)
    .populate('shop', 'name initials rating area distance address phone')
    .sort({ featured: -1, createdAt: -1 })
    .limit(20);

  res.json({ success: true, coupons });
});

// GET /v1/coupons/:id
export const getCouponDetails = asyncHandler(async (req, res) => {
  const coupon = await Coupon.findOne({
    $or: [{ couponId: req.params.id }, { _id: req.params.id.match(/^[0-9a-fA-F]{24}$/) ? req.params.id : null }],
  }).populate('shop');

  if (!coupon) throw new ApiError(404, 'Coupon not found');
  res.json({ success: true, coupon });
});

// --- SHOPKEEPER ENDPOINTS ---

async function assertSlotAvailable(shop) {
  const plan =
    (await Plan.findOne({ planId: shop.plan })) ||
    (await Plan.findOne({ isFree: true })) || { slots: 1, maxCouponDays: 15 };
  if (plan.slots !== null && plan.slots !== undefined) {
    const activeCount = await Coupon.countDocuments({
      $or: [{ shop: shop._id }, { shopId: shop.shopId }],
      status: 'active',
      validTill: { $gte: new Date() },
    });
    if (activeCount >= plan.slots) {
      throw new ApiError(
        400,
        `Coupon slot limit reached (${activeCount}/${plan.slots}). Please upgrade your plan for more slots.`,
      );
    }
  }
  return plan;
}

function normalizeTerms(terms) {
  if (Array.isArray(terms)) return terms.map((t) => String(t).trim()).filter(Boolean);
  if (typeof terms === 'string' && terms.trim()) return [terms.trim()];
  return [];
}

// GET /v1/shopkeeper/coupons
export const getMyShopCoupons = asyncHandler(async (req, res) => {
  const shop = await resolveShopkeeperShop(req.userId);
  const coupons = await Coupon.find({
    $or: [{ shop: shop._id }, { shopId: shop.shopId }],
  }).sort({ createdAt: -1 });

  res.json({ success: true, coupons });
});

// POST /v1/shopkeeper/coupons (create coupon with slot limit check)
export const createShopCoupon = asyncHandler(async (req, res) => {
  const shop = await resolveShopkeeperShop(req.userId);
  const { code, title, terms, type, value, minBill, maxDiscount, validTill, validTillDays, totalLimit, status } =
    req.body;

  if (!code || !title || value === undefined) {
    throw new ApiError(400, 'Code, title, and discount value are required');
  }

  const targetStatus = status === 'draft' ? 'draft' : 'active';
  const plan =
    targetStatus === 'active'
      ? await assertSlotAvailable(shop)
      : (await Plan.findOne({ planId: shop.plan })) || { maxCouponDays: 15 };

  let expiryDate;
  if (validTill && !Number.isNaN(Date.parse(validTill))) {
    expiryDate = new Date(validTill);
  } else {
    const days = Math.min(plan.maxCouponDays || 30, Math.max(1, Number(validTillDays) || 15));
    expiryDate = new Date(Date.now() + days * 86400000);
  }

  const cleanCode = String(code).trim().toUpperCase();
  const duplicate = await Coupon.exists({
    $or: [{ shop: shop._id }, { shopId: shop.shopId }],
    code: cleanCode,
  });
  if (duplicate) {
    throw new ApiError(409, `You already have a coupon with code ${cleanCode}`);
  }

  const couponId = `cpn-${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 100)}`;
  const coupon = await Coupon.create({
    couponId,
    code: cleanCode,
    title: String(title).trim(),
    terms: normalizeTerms(terms),
    type: type === 'flat' ? 'flat' : 'percent',
    value: Number(value),
    minBill: Number(minBill) || 0,
    maxDiscount: maxDiscount != null && maxDiscount !== '' ? Number(maxDiscount) : null,
    validTill: expiryDate,
    totalLimit: totalLimit != null && totalLimit !== '' ? Number(totalLimit) : null,
    shop: shop._id,
    shopId: shop.shopId,
    shopName: shop.name,
    category: shop.category,
    status: targetStatus,
  });

  res.status(201).json({
    success: true,
    message: targetStatus === 'draft' ? 'Coupon saved as draft' : 'Coupon launched successfully',
    coupon,
  });
});

// PATCH /v1/shopkeeper/coupons/:id
export const updateShopCoupon = asyncHandler(async (req, res) => {
  const shop = await resolveShopkeeperShop(req.userId);
  const coupon = await Coupon.findOne({
    $and: [
      { $or: [{ shop: shop._id }, { shopId: shop.shopId }] },
      { $or: [{ couponId: req.params.id }, { _id: req.params.id.match(/^[0-9a-fA-F]{24}$/) ? req.params.id : null }] },
    ],
  });
  if (!coupon) throw new ApiError(404, 'Coupon not found');

  const { code, title, terms, type, value, minBill, maxDiscount, validTill, totalLimit, status } = req.body;

  if (status === 'active' && coupon.status !== 'active') {
    await assertSlotAvailable(shop);
  }

  if (code !== undefined) coupon.code = String(code).trim().toUpperCase();
  if (title !== undefined) coupon.title = String(title).trim();
  if (terms !== undefined) coupon.terms = normalizeTerms(terms);
  if (type !== undefined) coupon.type = type === 'flat' ? 'flat' : 'percent';
  if (value !== undefined) coupon.value = Number(value);
  if (minBill !== undefined) coupon.minBill = Number(minBill) || 0;
  if (maxDiscount !== undefined) {
    coupon.maxDiscount = maxDiscount != null && maxDiscount !== '' ? Number(maxDiscount) : null;
  }
  if (validTill !== undefined && !Number.isNaN(Date.parse(validTill))) {
    coupon.validTill = new Date(validTill);
  }
  if (totalLimit !== undefined) {
    coupon.totalLimit = totalLimit != null && totalLimit !== '' ? Number(totalLimit) : null;
  }
  if (status !== undefined && ['active', 'paused', 'draft', 'expired'].includes(status)) {
    coupon.status = status;
  }

  await coupon.save();
  res.json({ success: true, message: 'Coupon updated', coupon });
});

// PATCH /v1/shopkeeper/coupons/:id/toggle
export const toggleCouponStatus = asyncHandler(async (req, res) => {
  const shop = await resolveShopkeeperShop(req.userId);
  const coupon = await Coupon.findOne({
    $and: [
      { $or: [{ shop: shop._id }, { shopId: shop.shopId }] },
      { $or: [{ couponId: req.params.id }, { _id: req.params.id.match(/^[0-9a-fA-F]{24}$/) ? req.params.id : null }] },
    ],
  });

  if (!coupon) throw new ApiError(404, 'Coupon not found');

  const nextStatus = coupon.status === 'active' ? 'paused' : 'active';
  if (nextStatus === 'active') {
    await assertSlotAvailable(shop);
  }
  coupon.status = nextStatus;
  await coupon.save();

  res.json({ success: true, message: `Coupon is now ${coupon.status}`, coupon });
});

// DELETE /v1/shopkeeper/coupons/:id
export const deleteShopCoupon = asyncHandler(async (req, res) => {
  const shop = await resolveShopkeeperShop(req.userId);
  const coupon = await Coupon.findOneAndDelete({
    $and: [
      { $or: [{ shop: shop._id }, { shopId: shop.shopId }] },
      { $or: [{ couponId: req.params.id }, { _id: req.params.id.match(/^[0-9a-fA-F]{24}$/) ? req.params.id : null }] },
    ],
  });
  if (!coupon) throw new ApiError(404, 'Coupon not found');
  res.json({ success: true, message: 'Coupon deleted' });
});

// --- ADMIN ENDPOINTS ---

// GET /v1/admin/coupons
export const adminListCoupons = asyncHandler(async (req, res) => {
  const { status, search } = req.query;
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));

  const filter = {};
  if (status && status !== 'all') filter.status = status;
  if (search) {
    const rx = new RegExp(String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ code: rx }, { title: rx }, { shopName: rx }];
  }

  const [coupons, total] = await Promise.all([
    Coupon.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
    Coupon.countDocuments(filter),
  ]);

  res.json({ success: true, coupons, total, page, limit });
});

// PATCH /v1/admin/coupons/:id/toggle-disabled
export const adminToggleCouponDisabled = asyncHandler(async (req, res) => {
  const coupon = await Coupon.findOne({
    $or: [{ couponId: req.params.id }, { _id: req.params.id.match(/^[0-9a-fA-F]{24}$/) ? req.params.id : null }],
  });
  if (!coupon) throw new ApiError(404, 'Coupon not found');

  coupon.disabledByAdmin = !coupon.disabledByAdmin;
  await coupon.save();

  res.json({ success: true, message: 'Coupon status updated', coupon });
});

// PATCH /v1/admin/coupons/:id/toggle-featured
export const adminToggleCouponFeatured = asyncHandler(async (req, res) => {
  const coupon = await Coupon.findOne({
    $or: [{ couponId: req.params.id }, { _id: req.params.id.match(/^[0-9a-fA-F]{24}$/) ? req.params.id : null }],
  });
  if (!coupon) throw new ApiError(404, 'Coupon not found');

  coupon.featured = !coupon.featured;
  await coupon.save();

  res.json({ success: true, message: 'Featured status updated', coupon });
});
