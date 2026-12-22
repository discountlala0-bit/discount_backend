import { DuePayment } from '../models/DuePayment.js';
import { Plan } from '../models/Plan.js';
import { Redemption } from '../models/Redemption.js';
import { Shop } from '../models/Shop.js';
import { resolveShopkeeperShop } from './shop.controller.js';
import { razorpayService } from '../services/razorpay.service.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

async function computeShopDueSummary(shop) {
  const [redemptions, payments, plan] = await Promise.all([
    Redemption.find({
      $or: [{ shop: shop._id }, { shopId: shop.shopId }],
      status: 'completed',
    }),
    DuePayment.find({
      $or: [{ shop: shop._id }, { shopName: shop.name }],
    }).sort({ paidAt: -1, createdAt: -1 }),
    Plan.findOne({ planId: shop.plan }),
  ]);

  const totalCommission = Math.round(
    redemptions.reduce((sum, r) => sum + (Number(r.commissionFee) || 0), 0),
  );
  const totalPaid = Math.round(
    payments.filter((p) => p.status === 'paid').reduce((sum, p) => sum + (Number(p.amount) || 0), 0),
  );
  const pendingAmount = Math.round(
    payments.filter((p) => p.status === 'pending').reduce((sum, p) => sum + (Number(p.amount) || 0), 0),
  );
  const dueAmount = Math.max(0, totalCommission - totalPaid);

  return {
    payments,
    summary: {
      totalCommission,
      totalPaid,
      pendingAmount,
      dueAmount,
      commissionRate: Number(plan?.commission ?? 5),
    },
  };
}

// GET /v1/shopkeeper/dues
export const getShopDues = asyncHandler(async (req, res) => {
  const shop = await resolveShopkeeperShop(req.userId);
  const { payments, summary } = await computeShopDueSummary(shop);

  res.json({ success: true, dues: payments, summary });
});

// POST /v1/shopkeeper/dues/pay-order { amount }
export const createShopDuePayOrder = asyncHandler(async (req, res) => {
  const shop = await resolveShopkeeperShop(req.userId);
  const { summary } = await computeShopDueSummary(shop);
  const amount = Math.round(Number(req.body.amount || summary.dueAmount));

  if (!amount || amount < 1) {
    throw new ApiError(400, 'Amount must be at least ₹1');
  }
  if (amount > summary.dueAmount) {
    throw new ApiError(400, `You only owe ₹${summary.dueAmount} right now`);
  }

  const order = await razorpayService.createOrder({
    amountInRupees: amount,
    receipt: `due_${shop.shopId}_${Date.now()}`,
    notes: { shopId: shop.shopId, type: 'commission_due' },
  });

  res.json({ success: true, order, amount });
});

// POST /v1/shopkeeper/dues/confirm-payment { amount, orderId, paymentId, signature, method }
export const confirmShopDuePayment = asyncHandler(async (req, res) => {
  const shop = await resolveShopkeeperShop(req.userId);
  const { amount, orderId, paymentId, signature, method } = req.body;
  const numAmount = Math.round(Number(amount));

  if (!numAmount || numAmount < 1) {
    throw new ApiError(400, 'Valid positive payment amount is required');
  }

  if (orderId && signature) {
    const isValid = razorpayService.verifySignature({ orderId, paymentId, signature });
    if (!isValid) throw new ApiError(400, 'Invalid Razorpay signature');
  }

  const payId = `PAY-${Date.now().toString().slice(-6)}`;
  const due = await DuePayment.create({
    paymentId: payId,
    shop: shop._id,
    shopName: shop.name,
    amount: numAmount,
    period: new Date().toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }),
    status: 'paid',
    method: method || 'Razorpay',
    paidAt: new Date(),
    dueDate: new Date(),
    razorpayPaymentId: paymentId || orderId || payId,
  });

  const { payments, summary } = await computeShopDueSummary(shop);
  res.status(201).json({
    success: true,
    message: 'Due payment recorded successfully',
    due,
    dues: payments,
    summary,
  });
});

// POST /v1/shopkeeper/dues/:id/pay-order
export const createDuePayOrder = asyncHandler(async (req, res) => {
  const due = await DuePayment.findOne({
    $or: [
      { paymentId: req.params.id },
      { _id: req.params.id.match(/^[0-9a-fA-F]{24}$/) ? req.params.id : null },
    ],
  });

  if (!due) throw new ApiError(404, 'Due entry not found');

  const order = await razorpayService.createOrder({
    amountInRupees: due.amount,
    receipt: `due_${due.paymentId}_${Date.now()}`,
  });

  res.json({ success: true, order, due });
});

// POST /v1/shopkeeper/dues/:id/confirm-payment
export const confirmDuePayment = asyncHandler(async (req, res) => {
  const { orderId, paymentId, signature, method } = req.body;
  const due = await DuePayment.findOne({
    $or: [
      { paymentId: req.params.id },
      { _id: req.params.id.match(/^[0-9a-fA-F]{24}$/) ? req.params.id : null },
    ],
  });

  if (!due) throw new ApiError(404, 'Due entry not found');

  if (orderId && signature) {
    const isValid = razorpayService.verifySignature({ orderId, paymentId, signature });
    if (!isValid) throw new ApiError(400, 'Invalid Razorpay signature');
  }

  due.status = 'paid';
  due.paidAt = new Date();
  due.method = method || 'Razorpay';
  due.razorpayPaymentId = paymentId || `pay_${Date.now()}`;
  await due.save();

  res.json({ success: true, message: 'Due cleared successfully', due });
});

// GET /v1/admin/dues
export const adminListDues = asyncHandler(async (_req, res) => {
  const dues = await DuePayment.find({}).populate('shop', 'shopId name').sort({ createdAt: -1 });
  const normalized = dues.map((d) => ({
    id: d.paymentId,
    mongoId: d._id.toString(),
    shopId: d.shop?.shopId || d.shop?._id?.toString() || '',
    shopName: d.shopName || d.shop?.name || '',
    amount: d.amount,
    period: d.period,
    method: d.method || 'UPI',
    reference: d.razorpayPaymentId || d.paymentId,
    status: d.status === 'paid' ? 'verified' : d.status,
    time: d.paidAt || d.createdAt,
    dueDate: d.dueDate,
    by: d.method === 'Cash' ? 'admin' : 'shopkeeper',
  }));
  res.json({ success: true, dues: normalized });
});

// POST /v1/admin/dues/record { shopId, amount, method, reference }
export const adminRecordDuePayment = asyncHandler(async (req, res) => {
  const { shopId, amount, method, reference } = req.body;
  const numAmount = Number(amount);
  if (!shopId || !numAmount || numAmount <= 0) {
    throw new ApiError(400, 'Valid shopId and positive amount are required');
  }

  const shop = await Shop.findOne({
    $or: [{ shopId }, { _id: shopId.match(/^[0-9a-fA-F]{24}$/) ? shopId : null }],
  });
  if (!shop) throw new ApiError(404, 'Shop not found');

  const paymentId = `PAY-${Date.now().toString().slice(-6)}`;
  const due = await DuePayment.create({
    paymentId,
    shop: shop._id,
    shopName: shop.name,
    amount: numAmount,
    period: new Date().toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }),
    status: 'paid',
    method: method || 'Cash',
    paidAt: new Date(),
    dueDate: new Date(),
    razorpayPaymentId: reference || paymentId,
  });

  res.status(201).json({
    success: true,
    message: 'Payment recorded',
    due: {
      id: due.paymentId,
      shopId: shop.shopId || shop._id.toString(),
      shopName: shop.name,
      amount: due.amount,
      method: due.method,
      reference: due.razorpayPaymentId,
      status: 'verified',
      time: due.paidAt,
      by: 'admin',
    },
  });
});
