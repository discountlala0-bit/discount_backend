import { Shop } from '../models/Shop.js';
import { Coupon } from '../models/Coupon.js';
import { Redemption } from '../models/Redemption.js';
import { Plan } from '../models/Plan.js';
import { User } from '../models/User.js';
import { ShopkeeperApplication } from '../models/ShopkeeperApplication.js';
import { buildPlanRadiusMap, evaluateShopRadius, parseCoords } from '../utils/geo.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

/**
 * Fetch shops ordered by Admin pinned rank (`trendingRank: 1, 2, ...` first)
 * followed by normal popularity/rating order for unpinned shops (`trendingRank: null`).
 */
export async function fetchSortedTrendingShops(
  filter = { status: 'active' },
  { skip = 0, limit = 10 } = {},
) {
  const docs = await Shop.aggregate([
    { $match: filter },
    { $addFields: { _pinOrder: { $ifNull: ['$trendingRank', 999999] } } },
    {
      $sort: {
        _pinOrder: 1,
        totalRedemptions: -1,
        rating: -1,
        reviewsCount: -1,
        joinedAt: -1,
        createdAt: -1,
      },
    },
    { $skip: skip },
    { $limit: limit },
  ]);
  return docs.map((d) => Shop.hydrate(d));
}

// GET /v1/shops?category=Fashion&area=Sadar&search=Taj&sort=trending&lat=...&lng=...&page=1&limit=20
export const listShops = asyncHandler(async (req, res) => {
  const { category, area, search, sort } = req.query;
  const userCoords = parseCoords(req.query);
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));

  const filter = { status: 'active' };
  if (category && category !== 'All') {
    filter.category = new RegExp(`^${category}$`, 'i');
  }
  if (area) {
    filter.area = new RegExp(area, 'i');
  }
  if (search) {
    const rx = new RegExp(String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ name: rx }, { category: rx }, { address: rx }, { area: rx }];
  }

  const skip = (page - 1) * limit;
  // When coordinates are present, evaluate radius strictly across active shops before paginating.
  const shopsPromise =
    sort === 'trending'
      ? fetchSortedTrendingShops(filter, { skip: userCoords ? 0 : skip, limit: userCoords ? 500 : limit })
      : userCoords
        ? Shop.find(filter).sort({ rating: -1, createdAt: -1 }).limit(500)
        : Shop.find(filter).sort({ rating: -1, createdAt: -1 }).skip(skip).limit(limit);

  const [shops, dbTotal, coupons, plans] = await Promise.all([
    shopsPromise,
    Shop.countDocuments(filter),
    Coupon.find({
      status: 'active',
      disabledByAdmin: { $ne: true },
      validTill: { $gte: new Date() },
    }).sort({ featured: -1, createdAt: -1 }),
    Plan.find({}),
  ]);

  const planRadiusByPlanId = buildPlanRadiusMap(plans);

  const couponByShop = new Map();
  for (const c of coupons) {
    const key = c.shopId || c.shop?.toString();
    if (key && !couponByShop.has(key)) couponByShop.set(key, c);
  }

  let enriched = shops.map((s) => {
    const c = couponByShop.get(s.shopId) || couponByShop.get(s._id.toString());
    const obj = s.toJSON();
    const { distanceKm: distKm, visibleWithinKm, withinPlanRadius } = evaluateShopRadius(
      s,
      planRadiusByPlanId,
      userCoords,
    );
    return {
      ...obj,
      reviews: obj.reviewsCount || 0,
      distance: `${distKm} km`,
      distanceKm: distKm,
      visibleWithinKm,
      withinPlanRadius,
      timing: obj.businessHours ? `Open: ${obj.businessHours}` : 'Open: 10:30 AM – 9:30 PM',
      about: obj.description,
      offer: c
        ? `${c.type === 'percent' ? `${c.value}% OFF` : `₹${c.value} OFF`}${c.minBill ? ` on ₹${c.minBill}+` : ''}`
        : 'Special Savings',
      couponId: c?.couponId || c?._id?.toString() || '',
      couponCode: c?.code || 'SAVE20',
      couponTitle: c?.title || 'Verified Local Discount',
      minBill: c?.minBill ? `₹${c.minBill}` : '₹0',
      maxDiscount: c?.maxDiscount ? `₹${c.maxDiscount}` : 'No Cap',
    };
  });

  let total = dbTotal;
  if (userCoords) {
    enriched = enriched.filter((s) => s.withinPlanRadius);
    if (!sort || sort === 'distance') {
      enriched.sort((a, b) => a.distanceKm - b.distanceKm);
    }
    total = enriched.length;
    enriched = enriched.slice(skip, skip + limit);
  }

  res.json({
    success: true,
    shops: enriched,
    total,
    page,
    limit,
    hasMore: page * limit < total,
  });
});

// GET /v1/shops/:id (fetch single shop with its available live coupons)
export const getShopById = asyncHandler(async (req, res) => {
  const shop = await Shop.findOne({
    $or: [{ shopId: req.params.id }, { _id: req.params.id.match(/^[0-9a-fA-F]{24}$/) ? req.params.id : null }],
  });

  if (!shop) throw new ApiError(404, 'Shop not found');

  const coupons = await Coupon.find({
    $or: [{ shop: shop._id }, { shopId: shop.shopId }],
    status: 'active',
    disabledByAdmin: { $ne: true },
    validTill: { $gte: new Date() },
  }).sort({ createdAt: -1 });

  res.json({
    success: true,
    shop,
    coupons,
  });
});

// GET /v1/shops/nearby-map?lat=...&lng=...&radiusKm=10&category=All
// Lightweight pins payload for interactive Nearby Shops Map view.
export const getNearbyMapShops = asyncHandler(async (req, res) => {
  const { category, search } = req.query;
  const userCoords = parseCoords(req.query);
  const rawRadius = Number(req.query.radiusKm);
  const maxRadiusKm =
    Number.isFinite(rawRadius) && rawRadius > 0 ? Math.min(100, rawRadius) : null;

  const filter = {
    status: 'active',
    latitude: { $ne: null },
    longitude: { $ne: null },
  };
  if (category && category !== 'All') {
    filter.category = new RegExp(`^${String(category).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
  }
  if (search) {
    const rx = new RegExp(String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ name: rx }, { category: rx }, { address: rx }, { area: rx }];
  }

  const [shops, coupons, plans] = await Promise.all([
    Shop.find(filter).sort({ rating: -1 }).limit(300),
    Coupon.find({
      status: 'active',
      disabledByAdmin: { $ne: true },
      validTill: { $gte: new Date() },
    }).sort({ featured: -1, createdAt: -1 }),
    Plan.find({}),
  ]);

  const planRadiusByPlanId = buildPlanRadiusMap(plans);
  const couponByShop = new Map();
  for (const c of coupons) {
    const key = c.shopId || c.shop?.toString();
    if (key && !couponByShop.has(key)) couponByShop.set(key, c);
  }

  let pins = shops
    .map((s) => {
      const obj = s.toJSON();
      const c = couponByShop.get(s.shopId) || couponByShop.get(s._id.toString());
      const { distanceKm, visibleWithinKm, withinPlanRadius } = evaluateShopRadius(
        s,
        planRadiusByPlanId,
        userCoords,
      );
      return {
        id: obj.id,
        initials: obj.initials,
        name: obj.name,
        category: obj.category,
        address: obj.address,
        area: obj.area,
        city: obj.city,
        latitude: obj.latitude,
        longitude: obj.longitude,
        rating: obj.rating,
        reviews: obj.reviewsCount || 0,
        distanceKm,
        distance: `${distanceKm} km`,
        visibleWithinKm,
        withinPlanRadius,
        timing: obj.businessHours ? `Open: ${obj.businessHours}` : 'Open: 10:30 AM – 9:30 PM',
        phone: obj.phone,
        about: obj.description,
        logoUrl: obj.logoUrl,
        bannerUrl: obj.bannerUrl,
        galleryImages: Array.isArray(obj.galleryImages) ? obj.galleryImages : [],
        offer: c
          ? `${c.type === 'percent' ? `${c.value}% OFF` : `₹${c.value} OFF`}${c.minBill ? ` on ₹${c.minBill}+` : ''}`
          : 'Special Savings',
        couponId: c?.couponId || c?._id?.toString() || '',
        couponCode: c?.code || 'SAVE20',
        couponTitle: c?.title || 'Verified Local Discount',
        minBill: c?.minBill ? `₹${c.minBill}` : '₹0',
        maxDiscount: c?.maxDiscount ? `₹${c.maxDiscount}` : 'No Cap',
      };
    })
    .filter((p) => {
      if (typeof p.latitude !== 'number' || typeof p.longitude !== 'number') return false;
      if (p.latitude === 0 && p.longitude === 0) return false;
      if (!userCoords) return true;
      if (maxRadiusKm !== null) return p.distanceKm <= maxRadiusKm;
      return p.withinPlanRadius;
    });

  if (userCoords) {
    pins.sort((a, b) => a.distanceKm - b.distanceKm);
  }

  res.json({
    success: true,
    center: userCoords,
    radiusKm: maxRadiusKm,
    count: pins.length,
    shops: pins,
  });
});

// GET /v1/shops/featured
export const getFeaturedShops = asyncHandler(async (_req, res) => {
  const shops = await Shop.find({ status: 'active', plan: { $in: ['pro', 'premium'] } })
    .sort({ rating: -1 })
    .limit(8);
  res.json({ success: true, shops });
});

// --- SHOPKEEPER ENDPOINTS (requires requireUser) ---

/** Resolve the Shop owned by `userId`, auto-linking/creating from an approved application if needed. */
export async function resolveShopkeeperShop(userId) {
  let shop = await Shop.findOne({ user: userId });
  if (shop) return shop;

  const user = await User.findById(userId);
  if (user?.phoneNumber) {
    shop = await Shop.findOne({ phone: user.phoneNumber, $or: [{ user: null }, { user: { $exists: false } }] });
    if (shop) {
      shop.user = user._id;
      await shop.save();
      return shop;
    }
  }

  const approvedApp = await ShopkeeperApplication.findOne({
    user: userId,
    status: 'approved',
  }).sort({ createdAt: -1 });

  if (approvedApp) {
    const initials = (approvedApp.shopName || 'Shop')
      .split(/\s+/)
      .filter((w) => w && w !== '&')
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('');
    shop = await Shop.create({
      shopId: `shop-${Date.now().toString().slice(-6)}`,
      user: userId,
      name: approvedApp.shopName,
      initials: initials || 'AB',
      category: approvedApp.category || 'Fashion',
      ownerName: approvedApp.ownerName,
      phone: approvedApp.phoneNumber,
      address: approvedApp.address,
      area: approvedApp.area || approvedApp.address?.split(',')[0]?.trim() || 'Local Market',
      city: approvedApp.city || 'Agra',
      latitude: approvedApp.latitude ?? null,
      longitude: approvedApp.longitude ?? null,
      panNumber: approvedApp.panNumber || '',
      gstNumber: approvedApp.gstNumber || '',
      panImageUrl: approvedApp.panImageUrl || null,
      businessHours: approvedApp.businessHours || '10:30 AM – 9:30 PM',
      ...(approvedApp.description ? { description: approvedApp.description } : {}),
      logoUrl: approvedApp.shopImageUrl || '',
      bannerUrl: approvedApp.shopImageUrl || '',
      galleryImages:
        Array.isArray(approvedApp.galleryImages) && approvedApp.galleryImages.length > 0
          ? approvedApp.galleryImages.slice(0, 4)
          : approvedApp.shopImageUrl
            ? [approvedApp.shopImageUrl]
            : [],
      plan: 'free',
      status: 'active',
    });
    if (user && user.role !== 'shopkeeper') {
      user.role = 'shopkeeper';
      await user.save();
    }
    return shop;
  }

  throw new ApiError(404, 'Shop not found for this shopkeeper');
}

function shopMatchQuery(shop) {
  return { $or: [{ shop: shop._id }, { shopId: shop.shopId }] };
}

// GET /v1/shopkeeper/me/shop
export const getMyShop = asyncHandler(async (req, res) => {
  const shop = await resolveShopkeeperShop(req.userId);

  const plan =
    (await Plan.findOne({ planId: shop.plan })) ||
    (await Plan.findOne({ isFree: true })) || {
      planId: 'free',
      name: 'Free',
      slots: 1,
      maxCouponDays: 15,
      cooldownDays: 15,
      commission: 5,
      radiusKm: 3,
      validityDays: 365,
    };

  const activeCouponsCount = await Coupon.countDocuments({
    ...shopMatchQuery(shop),
    status: 'active',
  });

  res.json({
    success: true,
    shop,
    planDetails: {
      currentPlan: shop.plan,
      planName: plan.name,
      usedSlots: activeCouponsCount,
      totalSlots: plan.slots ?? null,
      isUnlimited: plan.slots === null || plan.slots === undefined,
      commission: plan.commission ?? 5,
      radiusKm: plan.radiusKm ?? 3,
      maxCouponDays: plan.maxCouponDays ?? 15,
      cooldownDays: plan.cooldownDays ?? 15,
      validityDays: plan.validityDays ?? 30,
      startedAt: shop.planStartedAt,
      expiresAt: shop.planExpiresAt,
    },
  });
});

// PATCH /v1/shopkeeper/me/shop
export const updateMyShop = asyncHandler(async (req, res) => {
  const shop = await resolveShopkeeperShop(req.userId);

  const {
    name,
    ownerName,
    category,
    businessHours,
    description,
    address,
    area,
    city,
    latitude,
    longitude,
    logoUrl,
    bannerUrl,
    galleryImages,
  } = req.body;
  if (name !== undefined && String(name).trim()) {
    shop.name = String(name).trim();
    const initials = shop.name
      .split(/\s+/)
      .filter((w) => w && w !== '&')
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('');
    if (initials) shop.initials = initials;
  }
  if (ownerName !== undefined && String(ownerName).trim()) shop.ownerName = String(ownerName).trim();
  if (category !== undefined && String(category).trim()) shop.category = String(category).trim();
  if (businessHours !== undefined) shop.businessHours = String(businessHours).trim();
  if (description !== undefined) shop.description = String(description).trim();
  if (address !== undefined && String(address).trim()) shop.address = String(address).trim();
  if (area !== undefined) shop.area = String(area).trim();
  if (city !== undefined && String(city).trim()) shop.city = String(city).trim();
  if (latitude !== undefined) {
    const latNum = latitude === null || latitude === '' ? null : Number(latitude);
    shop.latitude = Number.isFinite(latNum) ? latNum : null;
  }
  if (longitude !== undefined) {
    const lngNum = longitude === null || longitude === '' ? null : Number(longitude);
    shop.longitude = Number.isFinite(lngNum) ? lngNum : null;
  }
  if (logoUrl !== undefined) shop.logoUrl = logoUrl;
  if (bannerUrl !== undefined) shop.bannerUrl = bannerUrl;
  if (Array.isArray(galleryImages)) {
    shop.galleryImages = [
      ...new Set(galleryImages.map((u) => String(u || '').trim()).filter(Boolean)),
    ].slice(0, 4);
  }

  await shop.save();
  res.json({ success: true, message: 'Shop details updated successfully', shop });
});

// GET /v1/shopkeeper/dashboard
export const getShopDashboardStats = asyncHandler(async (req, res) => {
  const shop = await resolveShopkeeperShop(req.userId);
  const plan =
    (await Plan.findOne({ planId: shop.plan })) ||
    (await Plan.findOne({ isFree: true })) || { slots: 1, name: 'Free' };

  const [shopCoupons, completedRedemptions] = await Promise.all([
    Coupon.find(shopMatchQuery(shop)).sort({ createdAt: -1 }),
    Redemption.find({ ...shopMatchQuery(shop), status: 'completed' }).sort({ redeemedAt: -1, createdAt: -1 }),
  ]);

  const activeCoupons = shopCoupons.filter((c) => c.status === 'active');
  const sevenDaysAgo = new Date(Date.now() - 7 * 86400000);

  let redemptionsThisWeek = 0;
  let totalDiscountGiven = 0;
  let totalSalesDriven = 0;
  const uniqueCustomers = new Set();

  for (const r of completedRedemptions) {
    const when = r.redeemedAt || r.createdAt;
    if (when && when >= sevenDaysAgo) redemptionsThisWeek += 1;
    totalDiscountGiven += r.discountAmount || 0;
    totalSalesDriven += r.billAmount || 0;
    const custKey = r.user?.toString() || r.customerPhone || r.customerName || r.redemptionId;
    uniqueCustomers.add(custKey);
  }

  const couponPerformance = activeCoupons.slice(0, 5).map((c) => ({
    id: c.couponId || c._id.toString(),
    code: c.code,
    title: c.title,
    used: c.usedCount || 0,
    total: c.totalLimit ?? null,
  }));

  res.json({
    success: true,
    shop: {
      name: shop.name,
      ownerName: shop.ownerName,
      status: shop.status,
      plan: shop.plan,
    },
    stats: {
      activeCoupons: activeCoupons.length,
      totalCouponsCreated: shopCoupons.length,
      couponSlotsTotal: plan.slots ?? null,
      totalRedemptions: completedRedemptions.length,
      redemptionsThisWeek,
      totalCustomers: uniqueCustomers.size,
      discountsGiven: Math.round(totalDiscountGiven),
      salesDriven: Math.round(totalSalesDriven),
    },
    couponPerformance,
    recentRedemptions: completedRedemptions.slice(0, 5).map((r) => ({
      id: r.redemptionId,
      customerTag: r.customerPhone ? `CUST-${r.customerPhone.slice(-4)}` : r.user?.toString().slice(-6) || 'WALKIN',
      customerName: r.customerName || 'Customer',
      couponCode: r.couponCode,
      billAmount: r.billAmount,
      discountAmount: r.discountAmount,
      time: r.redeemedAt || r.updatedAt,
    })),
  });
});

// GET /v1/shopkeeper/redemptions
export const getShopRedemptions = asyncHandler(async (req, res) => {
  const shop = await resolveShopkeeperShop(req.userId);
  const redemptions = await Redemption.find({
    ...shopMatchQuery(shop),
    status: 'completed',
  }).sort({ redeemedAt: -1, createdAt: -1 });

  const normalized = redemptions.map((r) => ({
    id: r.redemptionId,
    redemptionId: r.redemptionId,
    couponId: r.couponId || r.coupon?.toString() || '',
    couponCode: r.couponCode,
    customerId: r.user ? r.user.toString() : r.customerPhone || r.redemptionId,
    customerName: r.customerName || 'Customer',
    customerPhone: r.customerPhone || '',
    billAmount: r.billAmount || 0,
    discountAmount: r.discountAmount || 0,
    finalAmount: r.finalAmount || 0,
    commissionFee: r.commissionFee || 0,
    redeemedAt: r.redeemedAt || r.createdAt,
  }));

  res.json({ success: true, redemptions: normalized, count: normalized.length });
});

// GET /v1/shopkeeper/customers
export const getShopCustomers = asyncHandler(async (req, res) => {
  const shop = await resolveShopkeeperShop(req.userId);

  const redemptions = await Redemption.find({
    ...shopMatchQuery(shop),
    status: 'completed',
  }).sort({ redeemedAt: -1, createdAt: -1 });

  const map = new Map();
  for (const r of redemptions) {
    const key = r.user?.toString() || r.customerPhone || r.customerName || r.redemptionId;
    if (!map.has(key)) {
      map.set(key, {
        id: key,
        name: r.customerName || 'Customer',
        phone: r.customerPhone ? `+91 ${r.customerPhone}` : 'N/A',
        visits: 0,
        totalSaved: 0,
        totalSpent: 0,
        lastVisited: r.redeemedAt || r.createdAt,
      });
    }
    const c = map.get(key);
    c.visits += 1;
    c.totalSaved += r.discountAmount || 0;
    c.totalSpent += r.billAmount || 0;
  }

  const customers = Array.from(map.values());
  res.json({ success: true, customers, count: customers.length });
});

// GET /v1/shopkeeper/analytics
export const getShopAnalytics = asyncHandler(async (req, res) => {
  const shop = await resolveShopkeeperShop(req.userId);

  const redemptions = await Redemption.find({
    ...shopMatchQuery(shop),
    status: 'completed',
  }).sort({ redeemedAt: -1, createdAt: -1 });

  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const weeklyCounts = { Sun: 0, Mon: 0, Tue: 0, Wed: 0, Thu: 0, Fri: 0, Sat: 0 };

  let totalSalesDriven = 0;
  let totalDiscountGiven = 0;
  const visitsByCustomer = new Map();

  for (const r of redemptions) {
    const when = r.redeemedAt || r.createdAt;
    if (when) {
      const dayName = days[new Date(when).getDay()];
      weeklyCounts[dayName] = (weeklyCounts[dayName] || 0) + 1;
    }
    totalSalesDriven += r.billAmount || 0;
    totalDiscountGiven += r.discountAmount || 0;
    const custKey = r.user?.toString() || r.customerPhone || r.customerName || r.redemptionId;
    visitsByCustomer.set(custKey, (visitsByCustomer.get(custKey) || 0) + 1);
  }

  const uniqueCustomers = visitsByCustomer.size;
  const repeatCustomers = Array.from(visitsByCustomer.values()).filter((v) => v > 1).length;
  const repeatRate = uniqueCustomers > 0 ? Math.round((repeatCustomers / uniqueCustomers) * 100) : 0;

  res.json({
    success: true,
    analytics: {
      totalRedemptions: redemptions.length,
      totalSalesDriven: Math.round(totalSalesDriven),
      totalDiscountGiven: Math.round(totalDiscountGiven),
      uniqueCustomers,
      weeklyRedemptions: weeklyCounts,
      repeatCustomerRate: `${repeatRate}%`,
    },
  });
});

// --- ADMIN ENDPOINTS (requires requireAdmin) ---

// GET /v1/admin/shops
export const adminListShops = asyncHandler(async (req, res) => {
  const { status, category, search } = req.query;
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));

  const filter = {};
  if (status && status !== 'all') filter.status = status;
  if (category && category !== 'all') filter.category = category;
  if (search) {
    const rx = new RegExp(String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ name: rx }, { ownerName: rx }, { phone: rx }, { shopId: rx }];
  }

  const [shops, total] = await Promise.all([
    Shop.aggregate([
      { $match: filter },
      { $addFields: { _pinOrder: { $ifNull: ['$trendingRank', 999999] } } },
      { $sort: { _pinOrder: 1, createdAt: -1 } },
      { $skip: (page - 1) * limit },
      { $limit: limit },
    ]).then((docs) => docs.map((d) => Shop.hydrate(d))),
    Shop.countDocuments(filter),
  ]);

  res.json({ success: true, shops, total, page, limit });
});

// PATCH /v1/admin/shops/:id/trending-rank  { trendingRank: number | null }
export const adminUpdateShopTrendingRank = asyncHandler(async (req, res) => {
  const rawRank = req.body.trendingRank;
  let rank = null;

  if (rawRank !== null && rawRank !== undefined && rawRank !== '' && Number(rawRank) !== 0) {
    rank = Math.floor(Number(rawRank));
    if (!Number.isFinite(rank) || rank < 1 || rank > 999) {
      throw new ApiError(400, 'Trending position must be a number between 1 and 999 (or null for auto)');
    }
  }

  const shop = await Shop.findOne({
    $or: [{ shopId: req.params.id }, { _id: req.params.id.match(/^[0-9a-fA-F]{24}$/) ? req.params.id : null }],
  });
  if (!shop) throw new ApiError(404, 'Shop not found');

  if (rank !== null) {
    await Shop.updateMany(
      { _id: { $ne: shop._id }, trendingRank: rank },
      { $set: { trendingRank: null } },
    );
  }

  shop.trendingRank = rank;
  await shop.save();

  res.json({
    success: true,
    message: rank ? `${shop.name} pinned at Trending #${rank}` : `${shop.name} set to auto trending order`,
    shop,
  });
});

// PATCH /v1/admin/shops/:id/status
export const adminUpdateShopStatus = asyncHandler(async (req, res) => {
  const { status } = req.body;
  if (!['active', 'suspended'].includes(status)) {
    throw new ApiError(400, 'Invalid status');
  }

  const shop = await Shop.findOneAndUpdate(
    { $or: [{ shopId: req.params.id }, { _id: req.params.id.match(/^[0-9a-fA-F]{24}$/) ? req.params.id : null }] },
    { status },
    { new: true },
  );

  if (!shop) throw new ApiError(404, 'Shop not found');
  res.json({ success: true, message: `Shop ${status}`, shop });
});

// PATCH /v1/admin/shops/:id/plan
export const adminUpdateShopPlan = asyncHandler(async (req, res) => {
  const { plan } = req.body;
  const planDoc = await Plan.findOne({ planId: plan });
  if (!planDoc && plan !== 'free') {
    throw new ApiError(400, 'Invalid plan');
  }

  const shop = await Shop.findOneAndUpdate(
    { $or: [{ shopId: req.params.id }, { _id: req.params.id.match(/^[0-9a-fA-F]{24}$/) ? req.params.id : null }] },
    {
      plan,
      planStartedAt: plan === 'free' ? null : new Date(),
      planExpiresAt:
        plan === 'free'
          ? null
          : new Date(Date.now() + (planDoc?.validityDays || 30) * 86400000),
    },
    { new: true },
  );

  if (!shop) throw new ApiError(404, 'Shop not found');
  res.json({ success: true, message: 'Shop plan updated', shop });
});

// POST /v1/admin/shops  (Admin directly registers a shopkeeper + shop)
export const adminCreateShop = asyncHandler(async (req, res) => {
  const {
    name,
    ownerName,
    phone,
    email,
    category = 'Fashion',
    address,
    area,
    city = 'Agra',
    latitude,
    longitude,
    plan = 'free',
    businessHours = '10:30 AM – 9:30 PM',
    description = '',
    panNumber = '',
    gstNumber = '',
    panImageUrl = null,
    logoUrl = '',
    bannerUrl = '',
  } = req.body;

  if (!name || !ownerName || !address) {
    throw new ApiError(400, 'Shop name, owner name, and address are required');
  }
  const cleanPhone = String(phone || '')
    .replace(/\D/g, '')
    .slice(-10);
  if (!/^\d{10}$/.test(cleanPhone)) {
    throw new ApiError(400, 'Please provide a valid 10-digit mobile number');
  }

  const user = await User.findOneAndUpdate(
    { phoneNumber: cleanPhone },
    {
      $set: {
        role: 'shopkeeper',
        name: String(ownerName).trim(),
        city: String(city || 'Agra').trim(),
        ...(email ? { email: String(email).trim().toLowerCase() } : {}),
      },
      $setOnInsert: { phoneNumber: cleanPhone },
    },
    { new: true, upsert: true },
  );

  const initials = String(name)
    .trim()
    .split(/\s+/)
    .filter((w) => w && w !== '&')
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');

  const latNum = latitude != null && latitude !== '' ? Number(latitude) : null;
  const lngNum = longitude != null && longitude !== '' ? Number(longitude) : null;
  const shopId = `shop-${Date.now().toString().slice(-6)}`;

  const shop = await Shop.create({
    shopId,
    user: user._id,
    name: String(name).trim(),
    initials: initials || 'AB',
    category: String(category).trim(),
    ownerName: String(ownerName).trim(),
    phone: cleanPhone,
    address: String(address).trim(),
    area: String(area || address.split(',')[0] || 'Local Market').trim(),
    city: String(city || 'Agra').trim(),
    latitude: Number.isFinite(latNum) ? latNum : null,
    longitude: Number.isFinite(lngNum) ? lngNum : null,
    plan,
    businessHours: String(businessHours).trim(),
    description:
      String(description).trim() ||
      'Curated collection with verified local discounts.',
    panNumber: String(panNumber).trim().toUpperCase(),
    gstNumber: String(gstNumber).trim().toUpperCase(),
    panImageUrl: panImageUrl || null,
    logoUrl: logoUrl || '',
    bannerUrl: bannerUrl || logoUrl || '',
    status: 'active',
    rating: 5.0,
    reviewsCount: 1,
  });

  await ShopkeeperApplication.create({
    applicationId: `APP-${Date.now().toString().slice(-7)}`,
    user: user._id,
    ownerName: shop.ownerName,
    shopName: shop.name,
    phoneNumber: cleanPhone,
    category: shop.category,
    address: shop.address,
    area: shop.area,
    city: shop.city,
    latitude: shop.latitude,
    longitude: shop.longitude,
    panNumber: shop.panNumber,
    gstNumber: shop.gstNumber,
    businessHours: shop.businessHours,
    description: shop.description,
    shopImageUrl: shop.logoUrl || null,
    panImageUrl: shop.panImageUrl || null,
    status: 'approved',
    reviewedAt: new Date(),
    reviewedBy: req.admin?.email || 'admin',
  });

  res.status(201).json({
    success: true,
    message: 'Shop and shopkeeper created successfully',
    shop,
  });
});
