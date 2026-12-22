import { Redemption } from '../models/Redemption.js';
import { Coupon } from '../models/Coupon.js';
import { Shop } from '../models/Shop.js';
import { User } from '../models/User.js';
import { WalletTransaction } from '../models/WalletTransaction.js';
import { Plan } from '../models/Plan.js';
import { ScratchCard } from '../models/ScratchCard.js';
import { resolveShopkeeperShop } from './shop.controller.js';
import { createAndPushNotification } from '../services/firebase.service.js';
import { emitPassEvent } from '../services/socket.service.js';
import { rollReward } from './reward.controller.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { commissionPercentOf, computeCommissionFee } from '../utils/commission.js';

/**
 * Generate unique redemption ID format: SAV-XXXX-AGRA
 */
function generatePassCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let rand = '';
  for (let i = 0; i < 4; i++) {
    rand += chars[Math.floor(Math.random() * chars.length)];
  }
  return `SAV-${rand}-AGRA`;
}

// POST /v1/coupons/:id/claim  (Customer claims a coupon -> generates QR pass)
export const claimCoupon = asyncHandler(async (req, res) => {
  const coupon = await Coupon.findOne({
    $or: [{ couponId: req.params.id }, { _id: req.params.id.match(/^[0-9a-fA-F]{24}$/) ? req.params.id : null }],
  });

  if (!coupon) throw new ApiError(404, 'Coupon not found');
  if (coupon.status !== 'active' || coupon.disabledByAdmin) {
    throw new ApiError(400, 'This coupon is not active');
  }

  // Check if customer already has an active ready pass for this coupon
  const existingPass = await Redemption.findOne({
    user: req.userId,
    coupon: coupon._id,
    status: 'ready',
    expiresAt: { $gte: new Date() },
  });

  if (existingPass) {
    return res.json({
      success: true,
      message: 'You already have an active pass for this coupon',
      redemption: existingPass,
    });
  }

  const user = await User.findById(req.userId);
  const shop = await Shop.findById(coupon.shop);

  const passCode = generatePassCode();
  const expiresAt = new Date(Date.now() + 48 * 3600000); // 48-hour counter validity

  const qrPayload = JSON.stringify({
    passId: passCode,
    couponCode: coupon.code,
    shopId: shop?.shopId || coupon.shopId,
    userId: req.userId,
  });

  const redemption = await Redemption.create({
    redemptionId: passCode,
    user: req.userId,
    customerName: user?.name || 'Customer',
    customerPhone: user?.phoneNumber || '',
    shop: coupon.shop,
    shopId: shop?.shopId || coupon.shopId,
    shopName: coupon.shopName,
    coupon: coupon._id,
    couponId: coupon.couponId,
    couponCode: coupon.code,
    couponTitle: coupon.title,
    discountType: coupon.type,
    discountValue: coupon.value,
    minBill: coupon.minBill,
    maxDiscount: coupon.maxDiscount,
    status: 'ready',
    expiresAt,
    qrData: qrPayload,
  });

  // Increment coupon claimed count
  await Coupon.findByIdAndUpdate(coupon._id, { $inc: { claimedCount: 1 } });

  await createAndPushNotification({
    userId: req.userId,
    title: `Coupon Claimed: ${coupon.code}`,
    description: `Show pass ${passCode} at ${coupon.shopName} counter before it expires.`,
    icon: 'tag',
    type: 'coupon',
  });

  res.status(201).json({
    success: true,
    message: 'Coupon claimed! Show this pass at counter.',
    redemption,
  });
});

// GET /v1/user/coupons (Customer active, redeemed, and expired passes)
export const getMyPasses = asyncHandler(async (req, res) => {
  const now = new Date();
  const all = await Redemption.find({ user: req.userId }).sort({ createdAt: -1 });

  const active = [];
  const redeemed = [];
  const expired = [];

  for (const r of all) {
    if (r.status === 'completed' || r.status === 'scanned') {
      redeemed.push(r);
    } else if (r.status === 'ready' && (!r.expiresAt || r.expiresAt >= now)) {
      active.push(r);
    } else {
      expired.push(r);
    }
  }

  res.json({ success: true, passes: active, active, redeemed, expired });
});

// GET /v1/user/savings (Customer lifetime savings & history)
export const getMySavingsAndHistory = asyncHandler(async (req, res) => {
  const history = await Redemption.find({
    user: req.userId,
    status: 'completed',
  }).sort({ redeemedAt: -1 });

  let lifetimeSavings = 0;
  let thisMonthSavings = 0;
  const currentMonth = new Date().getMonth();
  const currentYear = new Date().getFullYear();

  for (const item of history) {
    lifetimeSavings += item.discountAmount || 0;
    if (item.redeemedAt) {
      const d = new Date(item.redeemedAt);
      if (d.getMonth() === currentMonth && d.getFullYear() === currentYear) {
        thisMonthSavings += item.discountAmount || 0;
      }
    }
  }

  res.json({
    success: true,
    summary: {
      lifetimeSavings: Math.round(lifetimeSavings),
      thisMonthSavings: Math.round(thisMonthSavings),
      couponsRedeemed: history.length,
    },
    history: history.map((h) => ({
      id: h.redemptionId,
      shopName: h.shopName,
      couponCode: h.couponCode,
      date: new Date(h.redeemedAt || h.createdAt).toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      }),
      billAmount: h.billAmount,
      paidAmount: h.finalAmount,
      savedAmount: h.discountAmount,
      status: 'Completed',
    })),
  });
});

/**
 * Parse any QR format generated or scanned by the Flutter app.
 * Supports:
 * 1. JSON payload: {"passId":"SAV-...", "couponCode":"..."}
 * 2. Prefix format: ADIBACHAT:<CODE>:<passId>
 * 3. Pass ID: SAV-XXXX-AGRA
 * 4. Plain coupon code: SAVE20
 */
export function extractQrIdentifiers(input) {
  if (!input) return { passId: null, couponCode: null, raw: '' };
  const str = String(input).trim();

  // 1. JSON string
  if (str.startsWith('{') && str.endsWith('}')) {
    try {
      const parsed = JSON.parse(str);
      return {
        passId: parsed.passId || parsed.id || null,
        couponCode: parsed.couponCode || parsed.code || null,
        raw: str,
      };
    } catch {}
  }

  // 2. Colon-separated format: ADIBACHAT:<CODE>:<passId>
  if (str.toUpperCase().startsWith('ADIBACHAT:')) {
    const parts = str.split(':');
    const code = parts[1]?.trim() || null;
    const passId = parts[2]?.trim() || null;
    return { passId: passId || null, couponCode: code, raw: str };
  }

  // 3. Direct pass format (e.g. SAV-8821-AGRA or ADB-1234)
  if (/^SAV-[A-Z0-9]+-[A-Z0-9]+$/i.test(str) || /^ADB-[A-Z0-9]+$/i.test(str)) {
    return { passId: str, couponCode: null, raw: str };
  }

  // 4. Default / coupon code
  return { passId: str, couponCode: str, raw: str };
}

// --- SHOPKEEPER ENDPOINTS ---

// POST /v1/shopkeeper/redemptions/verify-pass  { passCode }
export const verifyPass = asyncHandler(async (req, res) => {
  const { passCode } = req.body;
  if (!passCode) throw new ApiError(400, 'Pass code or QR data is required');

  const myShop = await resolveShopkeeperShop(req.userId);
  const { passId, couponCode, raw } = extractQrIdentifiers(passCode);

  let redemption = null;
  if (passId) {
    const rx = new RegExp(`^${passId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
    redemption = await Redemption.findOne({ redemptionId: rx });
  }

  if (redemption && String(redemption.shop) !== String(myShop._id) && redemption.shopId !== myShop.shopId) {
    throw new ApiError(403, 'This coupon pass belongs to a different shop.');
  }

  // If not found by passId, check by coupon code for ready pass or active coupon at THIS shop
  if (!redemption && couponCode) {
    const codeRx = new RegExp(`^${couponCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
    redemption = await Redemption.findOne({
      $or: [{ shop: myShop._id }, { shopId: myShop.shopId }],
      couponCode: codeRx,
      status: 'ready',
      expiresAt: { $gte: new Date() },
    }).sort({ createdAt: -1 });

    // Counter walk-in redemption for coupon belonging to this shop
    if (!redemption) {
      const coupon = await Coupon.findOne({
        $or: [{ shop: myShop._id }, { shopId: myShop.shopId }],
        code: codeRx,
      });

      if (coupon) {
        if (coupon.disabledByAdmin) {
          throw new ApiError(400, 'This coupon has been disabled by admin.');
        }
        if (coupon.status === 'draft') {
          throw new ApiError(400, 'This coupon is still a draft.');
        }
        if (coupon.status === 'paused') {
          throw new ApiError(400, 'This coupon is currently paused.');
        }
        if (coupon.validTill && coupon.validTill < new Date()) {
          throw new ApiError(400, 'This coupon has expired.');
        }
        if (coupon.totalLimit && (coupon.usedCount || 0) >= coupon.totalLimit) {
          throw new ApiError(400, 'This coupon has reached its usage limit.');
        }

        const passCodeNew = generatePassCode();
        redemption = await Redemption.create({
          redemptionId: passCodeNew,
          user: req.userId,
          customerName: 'Counter Customer',
          customerPhone: '',
          shop: myShop._id,
          shopId: myShop.shopId,
          shopName: myShop.name,
          coupon: coupon._id,
          couponId: coupon.couponId,
          couponCode: coupon.code,
          couponTitle: coupon.title,
          discountType: coupon.type,
          discountValue: coupon.value,
          minBill: coupon.minBill,
          maxDiscount: coupon.maxDiscount,
          status: 'ready',
          expiresAt: new Date(Date.now() + 48 * 3600000),
          qrData: raw,
        });
      }
    }
  }

  if (!redemption) {
    throw new ApiError(404, 'Invalid coupon pass. Code not found.');
  }

  if (redemption.status === 'completed') {
    throw new ApiError(400, 'This pass has already been used and redeemed.');
  }

  if (redemption.status === 'scanned') {
    throw new ApiError(400, 'This QR code has already been scanned and expired.');
  }

  if (redemption.status !== 'ready' || (redemption.expiresAt && redemption.expiresAt < new Date())) {
    throw new ApiError(400, 'This pass is expired or no longer valid.');
  }

  const couponDoc = await Coupon.findById(redemption.coupon);
  if (couponDoc) {
    if (couponDoc.disabledByAdmin) {
      throw new ApiError(400, 'This coupon has been disabled by admin.');
    }
    if (couponDoc.status === 'paused') {
      throw new ApiError(400, 'This coupon is currently paused.');
    }
    if (couponDoc.validTill && couponDoc.validTill < new Date()) {
      throw new ApiError(400, 'This coupon has expired.');
    }
    if (couponDoc.totalLimit && (couponDoc.usedCount || 0) >= couponDoc.totalLimit) {
      throw new ApiError(400, 'This coupon has reached its usage limit.');
    }
  }

  // Expire QR immediately on scan & notify the customer's device over WebSocket.
  redemption.status = 'scanned';
  redemption.scannedAt = new Date();
  await redemption.save();

  emitPassEvent(redemption.redemptionId, redemption.user, 'pass:scanned', {
    redemptionId: redemption.redemptionId,
    status: 'scanned',
    shopName: redemption.shopName,
    couponCode: redemption.couponCode,
    scannedAt: redemption.scannedAt,
  });

  res.json({
    success: true,
    message: 'Pass verified! Please enter bill amount.',
    pass: {
      redemptionId: redemption.redemptionId,
      customerId: redemption.user ? redemption.user.toString() : redemption.customerPhone || '',
      customerName: redemption.customerName,
      customerPhone: redemption.customerPhone ? `+91 ${redemption.customerPhone}` : 'Walk-in Customer',
      couponId: redemption.couponId || couponDoc?.couponId || '',
      couponCode: redemption.couponCode,
      couponTitle: redemption.couponTitle,
      discountType: redemption.discountType,
      discountValue: redemption.discountValue,
      minBill: redemption.minBill,
      maxDiscount: redemption.maxDiscount,
      terms: Array.isArray(couponDoc?.terms) ? couponDoc.terms.join(' ') : '',
      usedCount: couponDoc?.usedCount || 0,
      totalLimit: couponDoc?.totalLimit ?? null,
      validTill: couponDoc?.validTill || redemption.expiresAt,
    },
  });
});

// POST /v1/shopkeeper/redemptions/confirm  { passCode, billAmount }
export const confirmRedemption = asyncHandler(async (req, res) => {
  const { passCode, billAmount } = req.body;
  const bill = Number(billAmount);

  if (!passCode || isNaN(bill) || bill <= 0) {
    throw new ApiError(400, 'Valid pass code and positive bill amount are required');
  }

  const myShop = await resolveShopkeeperShop(req.userId);
  const { passId, couponCode } = extractQrIdentifiers(passCode);

  let redemption = null;
  if (passId) {
    const rx = new RegExp(`^${passId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
    redemption = await Redemption.findOne({ redemptionId: rx });
  }

  if (!redemption && couponCode) {
    const codeRx = new RegExp(`^${couponCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
    redemption = await Redemption.findOne({
      $or: [{ shop: myShop._id }, { shopId: myShop.shopId }],
      couponCode: codeRx,
      status: { $in: ['scanned', 'ready'] },
      expiresAt: { $gte: new Date() },
    }).sort({ createdAt: -1 });
  }

  if (!redemption) throw new ApiError(404, 'Pass not found');
  if (String(redemption.shop) !== String(myShop._id) && redemption.shopId !== myShop.shopId) {
    throw new ApiError(403, 'This pass belongs to another shop');
  }
  if (redemption.status === 'completed') throw new ApiError(400, 'Pass is already redeemed');
  if (redemption.status === 'expired' || redemption.status === 'cancelled') {
    throw new ApiError(400, 'This pass has expired');
  }

  if (redemption.minBill && bill < redemption.minBill) {
    throw new ApiError(400, `Minimum bill amount for this coupon is ₹${redemption.minBill}`);
  }

  // Calculate discount
  let discount = 0;
  if (redemption.discountType === 'flat') {
    discount = Math.min(bill, redemption.discountValue);
  } else {
    discount = (bill * redemption.discountValue) / 100;
    if (redemption.maxDiscount && discount > redemption.maxDiscount) {
      discount = redemption.maxDiscount;
    }
    discount = Math.min(bill, Math.round(discount));
  }

  const finalAmount = Math.max(0, bill - discount);

  // AdiBachat commission = plan % of the amount the customer actually pays
  const plan =
    (await Plan.findOne({ planId: myShop.plan })) ||
    (await Plan.findOne({ isFree: true })) || { commission: 5 };
  const commissionRate = commissionPercentOf(plan);
  const commissionFee = computeCommissionFee(finalAmount, commissionRate);

  redemption.billAmount = bill;
  redemption.discountAmount = discount;
  redemption.finalAmount = finalAmount;
  redemption.commissionFee = commissionFee;
  redemption.commissionRate = commissionRate;
  redemption.status = 'completed';
  redemption.redeemedAt = new Date();
  await redemption.save();

  emitPassEvent(redemption.redemptionId, redemption.user, 'pass:redeemed', {
    redemptionId: redemption.redemptionId,
    status: 'completed',
    billAmount: bill,
    discountAmount: discount,
    finalAmount,
    shopName: redemption.shopName,
    couponCode: redemption.couponCode,
    redeemedAt: redemption.redeemedAt,
  });

  const distinctUsers = await Redemption.distinct('user', {
    $or: [{ shop: myShop._id }, { shopId: myShop.shopId }],
    status: 'completed',
  });

  // Update shop metrics & coupon counts
  await Promise.all([
    Shop.findByIdAndUpdate(myShop._id, {
      $inc: {
        totalRedemptions: 1,
        totalSalesDriven: bill,
        totalDiscountGiven: discount,
      },
      $set: { uniqueCustomersCount: distinctUsers.length },
    }),
    Coupon.findByIdAndUpdate(redemption.coupon, {
      $inc: { usedCount: 1 },
    }),
  ]);

  // Automatically grant a scratch card reward (50% of shopkeeper commission earned)
  let scratchCard = null;
  if (redemption.user) {
    try {
      const now = new Date();
      const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
      const [hasCards, monthlyCards] = await Promise.all([
        ScratchCard.exists({ user: redemption.user }),
        ScratchCard.find({
          user: redemption.user,
          type: 'cash',
          createdAt: { $gte: monthStart },
        }).select('amount'),
      ]);
      const monthlyEarned = monthlyCards.reduce(
        (sum, c) => sum + (Number(c.amount) || 0),
        0,
      );
      const reward = rollReward(bill, !hasCards, monthlyEarned, commissionFee);
      const cardId = `SC-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;

      scratchCard = await ScratchCard.create({
        cardId,
        user: redemption.user,
        shop: redemption.shop,
        shopName: redemption.shopName || myShop.name || 'Local Shop',
        couponCode: redemption.couponCode,
        billAmount: bill,
        type: reward.type,
        amount: reward.amount,
        scratched: false,
      });

      await createAndPushNotification({
        userId: redemption.user,
        title: `₹${Math.round(discount)} Saved at ${redemption.shopName}! 🎉`,
        description: `Coupon ${redemption.couponCode} redeemed + 1 Scratch Card unlocked in Rewards.`,
        icon: 'percent',
        type: 'reward',
      });

      // Award ₹5 referral bonus to the referrer on the user's first coupon redemption
      const customerDoc = await User.findById(redemption.user);
      if (customerDoc?.referredBy && !customerDoc.referralRewarded) {
        const completedCount = await Redemption.countDocuments({
          user: redemption.user,
          status: 'completed',
        });
        if (completedCount <= 1) {
          customerDoc.referralRewarded = true;
          await customerDoc.save();
          const bonus = 5;
          await Promise.all([
            User.findByIdAndUpdate(customerDoc.referredBy, {
              $inc: { walletBalance: bonus, totalCashbackEarned: bonus, referralEarnings: bonus },
            }),
            WalletTransaction.create({
              txnId: `TX-${Date.now().toString().slice(-6)}`,
              user: customerDoc.referredBy,
              title: 'Referral bonus',
              subtitle: `${customerDoc.name || 'Your friend'} redeemed their first coupon`,
              amount: bonus,
              time: new Date(),
            }),
            createAndPushNotification({
              userId: customerDoc.referredBy,
              title: `₹${bonus} Referral Bonus Credited! 🎁`,
              description: `${customerDoc.name || 'Your friend'} redeemed their first AdiBachat coupon.`,
              icon: 'gift',
              type: 'reward',
            }),
          ]);
        }
      }
    } catch (e) {
      console.warn('Failed to grant scratch card:', e.message);
    }
  }

  res.json({
    success: true,
    message: 'Redemption successful!',
    redemption: {
      id: redemption.redemptionId,
      redemptionId: redemption.redemptionId,
      couponId: redemption.couponId,
      couponCode: redemption.couponCode,
      customerId: redemption.user ? redemption.user.toString() : '',
      customerName: redemption.customerName || 'Customer',
      billAmount: bill,
      discountAmount: discount,
      discountGiven: discount,
      finalPaidAmount: finalAmount,
      commissionFee,
      commissionRate,
      redeemedAt: redemption.redeemedAt,
    },
    scratchCard: scratchCard ? { id: scratchCard.cardId, type: scratchCard.type } : null,
  });
});

// GET /v1/coupons/pass/:id/status
export const getPassStatus = asyncHandler(async (req, res) => {
  const rx = new RegExp(
    `^${String(req.params.id || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`,
    'i',
  );
  const redemption = await Redemption.findOne({ redemptionId: rx, user: req.userId });
  if (!redemption) throw new ApiError(404, 'Pass not found');

  res.json({
    success: true,
    pass: {
      redemptionId: redemption.redemptionId,
      status: redemption.status,
      billAmount: redemption.billAmount || 0,
      discountAmount: redemption.discountAmount || 0,
      finalAmount: redemption.finalAmount || 0,
      scannedAt: redemption.scannedAt,
      redeemedAt: redemption.redeemedAt,
      expiresAt: redemption.expiresAt,
      shopName: redemption.shopName,
      couponCode: redemption.couponCode,
    },
  });
});

// --- ADMIN ENDPOINTS ---

// GET /v1/admin/redemptions
export const adminListRedemptions = asyncHandler(async (req, res) => {
  const { status, search } = req.query;
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 100));

  const filter = {};
  if (status && status !== 'all') {
    filter.status = status;
  } else {
    filter.status = 'completed';
  }
  if (search) {
    const rx = new RegExp(String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ redemptionId: rx }, { shopName: rx }, { customerName: rx }, { couponCode: rx }];
  }

  const [redemptions, total] = await Promise.all([
    Redemption.find(filter)
      .populate('shop', 'shopId name')
      .populate('coupon', 'couponId code')
      .sort({ redeemedAt: -1, createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Redemption.countDocuments(filter),
  ]);

  const normalized = redemptions.map((r) => ({
    id: r.redemptionId,
    passId: r.redemptionId,
    customerId: r.user ? r.user.toString() : '',
    customerName: r.customerName || 'Customer',
    customerPhone: r.customerPhone || '',
    shopId: r.shopId || r.shop?.shopId || r.shop?._id?.toString() || '',
    shopName: r.shopName || r.shop?.name || '',
    couponId: r.couponId || r.coupon?.couponId || r.coupon?._id?.toString() || '',
    couponCode: r.couponCode,
    bill: r.billAmount || 0,
    discount: r.discountAmount || 0,
    finalAmount: r.finalAmount || 0,
    fee: r.commissionFee || 0,
    status: r.status,
    time: r.redeemedAt || r.createdAt,
  }));

  res.json({ success: true, redemptions: normalized, total, page, limit });
});
