import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { Coupon } from '../models/Coupon.js';
import { Redemption } from '../models/Redemption.js';
import { Shop } from '../models/Shop.js';
import { ShopkeeperApplication, APPLICATION_STATUS } from '../models/ShopkeeperApplication.js';
import { User } from '../models/User.js';
import { createAndPushNotification } from '../services/firebase.service.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { signToken } from '../utils/token.js';

function safeEqual(a, b) {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

// POST /v1/admin/login  { email, password }
export const adminLogin = asyncHandler(async (req, res) => {
  const rawId = String(req.body?.email ?? req.body?.id ?? '').trim().toLowerCase();
  const password = String(req.body?.password ?? '');
  if (!rawId || !password) {
    throw new ApiError(400, 'Admin ID and password are required');
  }

  const expectedEmail = String(env.adminEmail || '').trim().toLowerCase();
  const expectedPassword = String(env.adminPassword || '');
  if (!safeEqual(rawId, expectedEmail) || !safeEqual(password, expectedPassword)) {
    throw new ApiError(401, 'Invalid admin ID or password');
  }

  const token = signToken({ sub: env.adminEmail, type: 'admin' });
  res.json({ success: true, token, admin: { email: env.adminEmail } });
});

// GET /v1/admin/me
export const getMe = asyncHandler(async (req, res) => {
  res.json({ success: true, admin: { email: req.admin.email } });
});

// GET /v1/admin/stats
export const getStats = asyncHandler(async (_req, res) => {
  const [pending, approved, rejected, users, shopkeepers, shops, coupons, redemptions] =
    await Promise.all([
      ShopkeeperApplication.countDocuments({ status: 'pending' }),
      ShopkeeperApplication.countDocuments({ status: 'approved' }),
      ShopkeeperApplication.countDocuments({ status: 'rejected' }),
      User.countDocuments(),
      User.countDocuments({ role: 'shopkeeper' }),
      Shop.countDocuments(),
      Coupon.countDocuments(),
      Redemption.countDocuments({ status: 'completed' }),
    ]);

  res.json({
    success: true,
    stats: {
      applications: { pending, approved, rejected },
      users,
      shopkeepers,
      shops,
      coupons,
      redemptions,
    },
  });
});

// GET /v1/admin/customers
export const listCustomers = asyncHandler(async (req, res) => {
  const { status, search } = req.query;
  const filter = {};
  if (status && status !== 'all') filter.status = status;
  if (search) {
    const rx = new RegExp(String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ name: rx }, { phoneNumber: rx }, { city: rx }];
  }

  const users = await User.find(filter).sort({ createdAt: -1 }).limit(200);
  const customers = users.map((u) => ({
    id: u.id,
    name: u.name?.trim() || `User ${u.phoneNumber.slice(-4)}`,
    phone: u.phoneNumber,
    city: u.city || 'Agra',
    status: u.status || 'active',
    role: u.role,
    walletBalance: u.walletBalance || 0,
    joinedAt: u.createdAt,
  }));

  res.json({ success: true, customers });
});

// PATCH /v1/admin/customers/:id/status { status }
export const updateCustomerStatus = asyncHandler(async (req, res) => {
  const { status } = req.body;
  if (!['active', 'blocked'].includes(status)) {
    throw new ApiError(400, 'Status must be active or blocked');
  }
  const user = await User.findByIdAndUpdate(
    req.params.id,
    { status },
    { new: true },
  );
  if (!user) throw new ApiError(404, 'Customer not found');
  res.json({ success: true, message: `Customer ${status}`, customer: user });
});

// GET /v1/admin/applications?status=pending&search=taj&page=1&limit=20
export const listApplications = asyncHandler(async (req, res) => {
  const { status, search } = req.query;
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));

  const filter = {};
  if (status && APPLICATION_STATUS.includes(status)) filter.status = status;
  if (search) {
    const rx = new RegExp(String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ shopName: rx }, { ownerName: rx }, { phoneNumber: rx }, { applicationId: rx }];
  }

  const [items, total] = await Promise.all([
    ShopkeeperApplication.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    ShopkeeperApplication.countDocuments(filter),
  ]);

  res.json({ success: true, applications: items, total, page, limit });
});

async function findApplication(id) {
  const application = await ShopkeeperApplication.findOne({ applicationId: id });
  if (!application) throw new ApiError(404, 'Application not found');
  return application;
}

// GET /v1/admin/applications/:id
export const getApplication = asyncHandler(async (req, res) => {
  res.json({ success: true, application: await findApplication(req.params.id) });
});

// PATCH /v1/admin/applications/:id/approve
export const approveApplication = asyncHandler(async (req, res) => {
  const application = await findApplication(req.params.id);
  if (application.status !== 'pending') {
    throw new ApiError(409, `Application is already ${application.status}`);
  }
  application.status = 'approved';
  application.reviewedAt = new Date();
  application.reviewedBy = req.admin.email;
  application.rejectionReason = null;
  await application.save();

  await User.findByIdAndUpdate(application.user, { role: 'shopkeeper' });

  // Auto-create or link Shop if not present
  let shop = await Shop.findOne({ user: application.user });
  if (!shop) {
    const initials = (application.shopName || 'Shop')
      .split(' ')
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('');

    const shopId = `shop-${Date.now().toString().slice(-6)}`;
    shop = await Shop.create({
      shopId,
      user: application.user,
      name: application.shopName,
      initials: initials || 'AB',
      category: application.category || 'Fashion',
      ownerName: application.ownerName,
      phone: application.phoneNumber,
      address: application.address,
      area: application.area || application.address?.split(',')[0]?.trim() || 'Local Market',
      city: application.city || 'Agra',
      latitude: application.latitude ?? null,
      longitude: application.longitude ?? null,
      panNumber: application.panNumber || '',
      gstNumber: application.gstNumber || '',
      panImageUrl: application.panImageUrl || null,
      businessHours: application.businessHours || '10:30 AM – 9:30 PM',
      ...(application.description ? { description: application.description } : {}),
      logoUrl: application.shopImageUrl || '',
      bannerUrl: application.shopImageUrl || '',
      galleryImages:
        Array.isArray(application.galleryImages) && application.galleryImages.length > 0
          ? application.galleryImages.slice(0, 4)
          : application.shopImageUrl
            ? [application.shopImageUrl]
            : [],
      plan: 'free',
      status: 'active',
      rating: 5.0,
      reviewsCount: 1,
    });
  }

  await createAndPushNotification({
    userId: application.user,
    title: 'Shop Application Approved! 🎉',
    description: `${application.shopName} is now live on AdiBachat. Start launching coupons from your Shopkeeper Dashboard.`,
    icon: 'check',
    type: 'shopkeeper',
  });

  res.json({ success: true, message: 'Application approved', application, shop });
});

// PATCH /v1/admin/applications/:id/reject  { reason }
export const rejectApplication = asyncHandler(async (req, res) => {
  const reason = String(req.body.reason || '').trim();
  if (!reason) throw new ApiError(400, 'Please provide a rejection reason');

  const application = await findApplication(req.params.id);
  if (application.status !== 'pending') {
    throw new ApiError(409, `Application is already ${application.status}`);
  }
  application.status = 'rejected';
  application.reviewedAt = new Date();
  application.reviewedBy = req.admin.email;
  application.rejectionReason = reason;
  await application.save();

  await createAndPushNotification({
    userId: application.user,
    title: 'Shop Application Update',
    description: `Your application for ${application.shopName} was rejected: ${reason}`,
    icon: 'alert',
    type: 'shopkeeper',
  });

  res.json({ success: true, message: 'Application rejected', application });
});
