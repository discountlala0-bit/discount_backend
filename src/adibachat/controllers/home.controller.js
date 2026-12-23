import { Banner } from '../models/Banner.js';
import { Category } from '../models/Category.js';
import { Coupon } from '../models/Coupon.js';
import { Notification } from '../models/Notification.js';
import { Plan } from '../models/Plan.js';
import { Redemption } from '../models/Redemption.js';
import { Shop } from '../models/Shop.js';
import { User } from '../models/User.js';
import { fetchSortedTrendingShops } from './shop.controller.js';
import {
  buildPlanRadiusMap,
  computeShopDistanceKm,
  evaluateShopRadius,
  parseCoords,
} from '../utils/geo.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const SHOP_COLORS = ['#084387', '#0A4E9B', '#1357A6', '#063266', '#1D63B8'];

function formatCouponBadge(coupon) {
  if (!coupon) return 'Special Savings';
  const disc = coupon.type === 'percent' ? `${coupon.value}% OFF` : `₹${coupon.value} OFF`;
  return coupon.minBill > 0 ? `${disc} on ₹${coupon.minBill}+` : disc;
}

function formatValidTill(dateValue) {
  if (!dateValue) return '31 Dec 2026';
  return new Date(dateValue).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function parseDistanceKm(distanceStr) {
  const num = parseFloat(String(distanceStr || '0.6').replace(/[^0-9.]/g, ''));
  return Number.isFinite(num) ? num : 0.6;
}

function initialsOf(name) {
  return String(name || 'AB')
    .split(/\s+/)
    .filter((w) => w && w !== '&')
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');
}

function formatHomeShop(s, primaryCoupon, idx, planRadiusByPlanId, userCoords) {
  const { distanceKm: distKm, visibleWithinKm, withinPlanRadius } = evaluateShopRadius(
    s,
    planRadiusByPlanId,
    userCoords,
  );
  return {
    id: s.shopId || s._id.toString(),
    initials: s.initials || initialsOf(s.name),
    name: s.name,
    category: s.category,
    rating: s.rating?.toFixed(1) || '4.8',
    reviews: s.reviewsCount || 0,
    distance: `${distKm} km`,
    distanceKm: distKm,
    withinPlanRadius,
    offer: formatCouponBadge(primaryCoupon),
    color: SHOP_COLORS[idx % SHOP_COLORS.length],
    address: s.address,
    latitude: s.latitude ?? null,
    longitude: s.longitude ?? null,
    timing: s.businessHours ? `Open: ${s.businessHours}` : 'Open: 10:30 AM – 9:30 PM',
    phone: s.phone ? (s.phone.startsWith('+') ? s.phone : `+91 ${s.phone}`) : '+91 94122 88910',
    about: s.description,
    logoUrl: s.logoUrl,
    bannerUrl: s.bannerUrl,
    galleryImages: Array.isArray(s.galleryImages) ? s.galleryImages : [],
    visibleWithinKm,
    couponId: primaryCoupon?.couponId || primaryCoupon?._id?.toString() || '',
    couponCode: primaryCoupon?.code || 'SAVE20',
    couponTitle: primaryCoupon?.title || 'Verified Local Discount',
    minBill: primaryCoupon?.minBill ? `₹${primaryCoupon.minBill}` : '₹0',
    maxDiscount: primaryCoupon?.maxDiscount
      ? `₹${primaryCoupon.maxDiscount}`
      : primaryCoupon?.type === 'flat'
        ? `₹${primaryCoupon.value}`
        : 'No Cap',
    validTill: formatValidTill(primaryCoupon?.validTill),
    totalRedemptions: s.totalRedemptions || 0,
    trendingRank: s.trendingRank ?? null,
    joinedAt: s.joinedAt || s.createdAt || null,
  };
}

function formatHomeOffer(c, idx, userCoords) {
  const shopObj = c.shop;
  const shopName = c.shopName || shopObj?.name || 'Local Store';
  const discountLabel = c.type === 'percent' ? `${c.value}% OFF` : `₹${c.value} OFF`;
  const validLabel = new Date(c.validTill).toLocaleDateString('en-IN', {
    month: 'short',
    day: 'numeric',
  });
  const distKm = computeShopDistanceKm(shopObj, userCoords);

  return {
    id: c.couponId || c._id.toString(),
    couponId: c.couponId || c._id.toString(),
    shopId: c.shopId || shopObj?.shopId || shopObj?._id?.toString() || '',
    discount: discountLabel,
    discountType: c.type || 'percent',
    discountValue: Number(c.value) || 0,
    offer: formatCouponBadge(c),
    title: shopName,
    subtitle: `${c.title} • Valid till ${validLabel}`,
    shopName,
    initials: shopObj?.initials || initialsOf(shopName),
    category: c.category || shopObj?.category || 'Shopping',
    rating: shopObj?.rating?.toFixed(1) || '4.8',
    reviews: shopObj?.reviewsCount || 120,
    distanceKm: distKm,
    color: SHOP_COLORS[idx % SHOP_COLORS.length],
    address: shopObj?.address || 'Sadar Bazaar, Agra',
    latitude: shopObj?.latitude ?? null,
    longitude: shopObj?.longitude ?? null,
    timing: shopObj?.businessHours
      ? `Open: ${shopObj.businessHours}`
      : 'Open: 10:30 AM – 9:30 PM',
    phone: shopObj?.phone
      ? shopObj.phone.startsWith('+')
        ? shopObj.phone
        : `+91 ${shopObj.phone}`
      : '+91 94122 88910',
    about: shopObj?.description || 'Verified local store on AdiBachat.',
    logoUrl: shopObj?.logoUrl || null,
    bannerUrl: shopObj?.bannerUrl || null,
    galleryImages: Array.isArray(shopObj?.galleryImages) ? shopObj.galleryImages : [],
    couponCode: c.code,
    couponTitle: c.title,
    minBill: `₹${c.minBill || 0}`,
    maxDiscount: c.maxDiscount
      ? `₹${c.maxDiscount}`
      : c.type === 'flat'
        ? `₹${c.value}`
        : 'No Cap',
    validTill: formatValidTill(c.validTill),
    validTillIso: c.validTill ? new Date(c.validTill).toISOString() : null,
  };
}

// GET /v1/home/feed
export const getHomeFeed = asyncHandler(async (req, res) => {
  const now = new Date();
  const userCoords = parseCoords(req.query);
  const activeCouponFilter = {
    status: 'active',
    disabledByAdmin: { $ne: true },
    validTill: { $gte: now },
  };

  const [
    banners,
    categories,
    nearbyShops,
    trendingShopDocs,
    newShopDocs,
    trendingCoupons,
    topDiscountCoupons,
    expiringCoupons,
    plans,
  ] = await Promise.all([
    Banner.find({ active: true }).sort({ order: 1 }),
    Category.find({ visible: true }).sort({ order: 1 }),
    Shop.find({ status: 'active' }).sort({ rating: -1, joinedAt: -1 }).limit(userCoords ? 500 : 50),
    fetchSortedTrendingShops({ status: 'active' }, { skip: 0, limit: userCoords ? 200 : 10 }),
    Shop.find({ status: 'active' }).sort({ joinedAt: -1, createdAt: -1 }).limit(userCoords ? 150 : 10),
    Coupon.find(activeCouponFilter).populate('shop').sort({ featured: -1, createdAt: -1 }).limit(userCoords ? 150 : 15),
    Coupon.find(activeCouponFilter).populate('shop').sort({ value: -1, featured: -1 }).limit(userCoords ? 100 : 10),
    Coupon.find(activeCouponFilter).populate('shop').sort({ validTill: 1, featured: -1 }).limit(userCoords ? 100 : 10),
    Plan.find({}),
  ]);

  const planRadiusByPlanId = buildPlanRadiusMap(plans);

  // Map primary active coupon per shop so each shop card opens cleanly
  const primaryCouponByShopId = new Map();
  for (const coupon of trendingCoupons) {
    const key = coupon.shopId || coupon.shop?._id?.toString();
    if (key && !primaryCouponByShopId.has(key)) {
      primaryCouponByShopId.set(key, coupon);
    }
  }

  // Personalized header + savings when authenticated
  let userSummary = null;
  let savingsSummary = {
    lifetimeSavings: 0,
    thisMonthSavings: 0,
    couponsRedeemed: 0,
    activeWallet: 0,
  };
  let unreadNotifications = 0;

  if (req.userId) {
    const [user, completedRedemptions, activePassesCount, unreadCount] = await Promise.all([
      User.findById(req.userId),
      Redemption.find({ user: req.userId, status: 'completed' }),
      Redemption.countDocuments({
        user: req.userId,
        status: 'ready',
        expiresAt: { $gte: now },
      }),
      Notification.countDocuments({
        $or: [{ user: req.userId }, { user: null }],
        read: false,
      }),
    ]);

    if (user) {
      const displayName = user.name?.trim() || 'Shopper';
      userSummary = {
        id: user.id,
        name: displayName,
        initials: initialsOf(displayName),
        city: user.city?.trim() || 'Sadar Bazaar, Agra',
        phoneNumber: user.phoneNumber,
        role: user.role,
        avatarUrl: user.avatarUrl || '',
      };
    }

    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();
    let lifetimeSavings = 0;
    let thisMonthSavings = 0;
    for (const r of completedRedemptions) {
      lifetimeSavings += r.discountAmount || 0;
      if (r.redeemedAt) {
        const d = new Date(r.redeemedAt);
        if (d.getMonth() === currentMonth && d.getFullYear() === currentYear) {
          thisMonthSavings += r.discountAmount || 0;
        }
      }
    }

    savingsSummary = {
      lifetimeSavings: Math.round(lifetimeSavings),
      thisMonthSavings: Math.round(thisMonthSavings),
      couponsRedeemed: completedRedemptions.length,
      activeWallet: activePassesCount,
    };
    unreadNotifications = unreadCount;
  } else {
    unreadNotifications = await Notification.countDocuments({ user: null, read: false });
  }

  // Extract banner image URLs for simple client models + rich bannerDetails
  const bannerUrls = banners.map((b) => b.imageUrl).filter(Boolean);

  // Format & strictly filter shops + offers within each shop's plan radius when user coordinates are available.
  const isCouponInRadius = (coupon) => {
    const shopObj = coupon?.shop;
    if (!shopObj || typeof shopObj !== 'object' || shopObj.status !== 'active') return false;
    if (!userCoords) return true;
    return evaluateShopRadius(shopObj, planRadiusByPlanId, userCoords).withinPlanRadius;
  };

  const allFormattedNearby = nearbyShops.map((s, idx) => {
    const primaryCoupon =
      primaryCouponByShopId.get(s.shopId) || primaryCouponByShopId.get(s._id.toString());
    return formatHomeShop(s, primaryCoupon, idx, planRadiusByPlanId, userCoords);
  });

  let formattedShops = allFormattedNearby;
  if (userCoords) {
    formattedShops = formattedShops
      .filter((s) => s.withinPlanRadius)
      .sort((a, b) => a.distanceKm - b.distanceKm)
      .slice(0, 10);
  } else {
    formattedShops = formattedShops.slice(0, 10);
  }

  let formattedTrendingShops = trendingShopDocs.map((s, idx) => {
    const primaryCoupon =
      primaryCouponByShopId.get(s.shopId) || primaryCouponByShopId.get(s._id.toString());
    return formatHomeShop(s, primaryCoupon, idx, planRadiusByPlanId, userCoords);
  });
  if (userCoords) {
    formattedTrendingShops = formattedTrendingShops.filter((s) => s.withinPlanRadius);
  }
  formattedTrendingShops = formattedTrendingShops.slice(0, 10);

  let formattedNewShops = newShopDocs.map((s, idx) => {
    const primaryCoupon =
      primaryCouponByShopId.get(s.shopId) || primaryCouponByShopId.get(s._id.toString());
    return formatHomeShop(s, primaryCoupon, idx, planRadiusByPlanId, userCoords);
  });
  if (userCoords) {
    formattedNewShops = formattedNewShops.filter((s) => s.withinPlanRadius);
  }
  formattedNewShops = formattedNewShops.slice(0, 10);

  const formattedOffers = trendingCoupons
    .filter(isCouponInRadius)
    .slice(0, 15)
    .map((c, idx) => formatHomeOffer(c, idx, userCoords));
  const formattedTopDiscounts = topDiscountCoupons
    .filter(isCouponInRadius)
    .slice(0, 10)
    .map((c, idx) => formatHomeOffer(c, idx, userCoords));
  const formattedExpiringSoon = expiringCoupons
    .filter(isCouponInRadius)
    .slice(0, 10)
    .map((c, idx) => formatHomeOffer(c, idx, userCoords));

  res.json({
    success: true,
    user: userSummary,
    savings: savingsSummary,
    unreadNotifications,
    banners: bannerUrls,
    bannerDetails: banners,
    categories,
    nearbyShops: formattedShops,
    trendingShops: formattedTrendingShops,
    newShops: formattedNewShops,
    trendingOffers: formattedOffers,
    topDiscounts: formattedTopDiscounts,
    expiringSoon: formattedExpiringSoon,
  });
});
