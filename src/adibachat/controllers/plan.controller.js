import { Plan } from '../models/Plan.js';
import { Coupon } from '../models/Coupon.js';
import { Invoice } from '../models/Invoice.js';
import { resolveShopkeeperShop } from './shop.controller.js';
import { createAndPushNotification } from '../services/firebase.service.js';
import { razorpayService } from '../services/razorpay.service.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

async function enforcePlanSlots(shop, plan) {
  if (plan?.slots === null || plan?.slots === undefined) return 0;
  const activeCoupons = await Coupon.find({
    $or: [{ shop: shop._id }, { shopId: shop.shopId }],
    status: 'active',
  }).sort({ createdAt: 1 }); // keep oldest `slots`, pause newest excess

  const excess = activeCoupons.slice(plan.slots);
  if (excess.length === 0) return 0;
  await Coupon.updateMany(
    { _id: { $in: excess.map((c) => c._id) } },
    { $set: { status: 'paused' } },
  );
  return excess.length;
}

// GET /v1/plans
export const listPlans = asyncHandler(async (_req, res) => {
  const plans = await Plan.find({ active: true }).sort({ price: 1 });
  res.json({ success: true, plans });
});

// POST /v1/shopkeeper/plans/upgrade-order { planId }
export const createUpgradeOrder = asyncHandler(async (req, res) => {
  const { planId } = req.body;
  const plan = await Plan.findOne({ planId });
  if (!plan) throw new ApiError(404, 'Subscription plan not found');

  const shop = await resolveShopkeeperShop(req.userId);

  if (plan.price === 0 || plan.isFree) {
    shop.plan = plan.planId || 'free';
    shop.planStartedAt = null;
    shop.planExpiresAt = null;
    await shop.save();
    const pausedCount = await enforcePlanSlots(shop, plan);
    return res.json({
      success: true,
      message: 'Switched to Free plan',
      isFree: true,
      pausedCount,
      shop,
    });
  }

  const order = await razorpayService.createOrder({
    amountInRupees: plan.price,
    receipt: `plan_${plan.planId}_${Date.now()}`,
    notes: { shopId: shop.shopId, planId: plan.planId },
  });

  res.json({
    success: true,
    order,
    plan,
  });
});

// POST /v1/shopkeeper/plans/verify-payment { orderId, paymentId, signature, planId }
export const verifyUpgradePayment = asyncHandler(async (req, res) => {
  const { orderId, paymentId, signature, planId } = req.body;
  const plan = await Plan.findOne({ planId });
  if (!plan) throw new ApiError(404, 'Plan not found');

  const isValid = razorpayService.verifySignature({ orderId, paymentId, signature });
  if (!isValid) throw new ApiError(400, 'Invalid payment signature');

  const shop = await resolveShopkeeperShop(req.userId);
  const now = new Date();
  shop.plan = plan.planId;
  shop.planStartedAt = now;
  shop.planExpiresAt = new Date(now.getTime() + (plan.validityDays || 30) * 86400000);
  await shop.save();

  const pausedCount = await enforcePlanSlots(shop, plan);

  const invoiceId = `INV-${new Date().getFullYear()}-${Date.now().toString().slice(-4)}`;
  const invoice = await Invoice.create({
    invoiceId,
    shop: shop._id,
    shopName: shop.name || 'Shop',
    plan: plan.name,
    amount: plan.price,
    status: 'paid',
    razorpayPaymentId: paymentId || 'pay_verified',
  });

  if (req.userId) {
    await createAndPushNotification({
      userId: req.userId,
      title: `Upgraded to ${plan.name}! 🚀`,
      description: `Your ${plan.name} subscription (₹${plan.price}) is now active.`,
      icon: 'check',
      type: 'payment',
    });
  }

  res.json({
    success: true,
    message: `Upgraded to ${plan.name} plan successfully!`,
    plan: plan.planId,
    pausedCount,
    shop,
    invoice,
  });
});

// --- ADMIN ENDPOINTS ---

// GET /v1/admin/plans
export const adminListPlans = asyncHandler(async (_req, res) => {
  const plans = await Plan.find({}).sort({ price: 1 });
  res.json({ success: true, plans });
});

// POST /v1/admin/plans
export const adminCreatePlan = asyncHandler(async (req, res) => {
  const { name, price, validityDays, slots, maxCouponDays, commission, radiusKm, popular, features } =
    req.body;
  if (!name || price === undefined) {
    throw new ApiError(400, 'Plan name and price are required');
  }
  const planId = `pkg-${Date.now().toString().slice(-6)}`;
  const plan = await Plan.create({
    planId,
    name: String(name).trim(),
    isFree: false,
    price: Number(price),
    validityDays: Number(validityDays) || 30,
    slots: slots === null || slots === '' ? null : Number(slots),
    maxCouponDays: Number(maxCouponDays) || 30,
    cooldownDays: 0,
    commission: Number.isFinite(Number(commission)) && commission !== '' && commission !== null ? Number(commission) : 3, // % of bill
    radiusKm: Number(radiusKm) || 10,
    active: true,
    popular: Boolean(popular),
    features: Array.isArray(features) ? features : [],
  });
  res.status(201).json({ success: true, plan });
});

// PATCH /v1/admin/plans/:id
export const adminUpdatePlan = asyncHandler(async (req, res) => {
  const plan = await Plan.findOne({
    $or: [
      { planId: req.params.id },
      { _id: req.params.id.match(/^[0-9a-fA-F]{24}$/) ? req.params.id : null },
    ],
  });
  if (!plan) throw new ApiError(404, 'Plan not found');

  const fields = [
    'name',
    'price',
    'validityDays',
    'slots',
    'maxCouponDays',
    'cooldownDays',
    'commission',
    'radiusKm',
    'active',
    'popular',
    'features',
  ];
  for (const key of fields) {
    if (req.body[key] !== undefined) plan[key] = req.body[key];
  }
  await plan.save();
  res.json({ success: true, plan });
});

// DELETE /v1/admin/plans/:id
export const adminDeletePlan = asyncHandler(async (req, res) => {
  const plan = await Plan.findOneAndDelete({
    planId: req.params.id,
    isFree: { $ne: true },
  });
  if (!plan) throw new ApiError(404, 'Package not found or cannot delete free plan');
  res.json({ success: true, message: 'Package deleted' });
});

// GET /v1/admin/invoices
export const adminListInvoices = asyncHandler(async (_req, res) => {
  const invoices = await Invoice.find({}).sort({ date: -1 }).limit(100);
  res.json({ success: true, invoices });
});
