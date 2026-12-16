import crypto from 'node:crypto';
import { prisma } from '../../lib/prisma.js';
import { ensureUserBookletCoupons } from '../lib/couponGeneration.js';

export const getUserCoupons = async (req, res) => {
  try {
    const userId = req.user.id;
    const { status, page = '1', limit = '20' } = req.query;

    await ensureUserBookletCoupons(userId);

    const pageNum = Math.max(1, parseInt(page));
    const limitNum = Math.min(100, Math.max(1, parseInt(limit)));

    const where = { userId };
    if (status) where.status = status.toLowerCase();

    const orderBy = (status && status.toLowerCase() === 'redeemed')
      ? [{ redeemedAt: 'desc' }, { createdAt: 'desc' }]
      : { createdAt: 'desc' };

    const [coupons, total] = await Promise.all([
      prisma.userCoupon.findMany({
        where,
        relationLoadStrategy: 'join',
        include: { offer: { include: { place: true } }, user: true },
        orderBy,
        skip: (pageNum - 1) * limitNum,
        take: limitNum,
      }),
      prisma.userCoupon.count({ where }),
    ]);

    // isBookletOrigin is set correctly at creation time (see couponGeneration.js),
    // so no need to re-derive it here with a full bookletOffer table scan.
    const data = coupons;

    res.json({
      success: true,
      data,
      meta: {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.ceil(total / limitNum),
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

export const redeemCoupon = async (req, res) => {
  try {
    const { coupon_id } = req.params;
    const userId = req.user.id;

    const coupon = await prisma.userCoupon.findUnique({
      where: { id: coupon_id },
      include: { offer: true },
    });

    if (!coupon) {
      return res.status(404).json({ success: false, error: 'Coupon not found' });
    }

    if (coupon.userId !== userId) {
      return res.status(403).json({ success: false, error: 'Unauthorized' });
    }

    if (coupon.status !== 'active') {
      return res.status(400).json({ success: false, error: 'Coupon is not active' });
    }

    const updatedCoupon = await prisma.userCoupon.update({
      where: { id: coupon_id },
      data: { status: 'redeemed', redeemedAt: new Date() },
    });

    res.json({ success: true, message: 'Coupon redeemed', data: updatedCoupon });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

const ADMIN_COUPON_INCLUDE = {
  user: {
    select: {
      id: true,
      name: true,
      phoneNumber: true,
      email: true,
      image: true,
      hasBooklet: true,
      isActive: true,
      createdAt: true,
    },
  },
  offer: {
    include: {
      place: {
        include: {
          category: true,
          city: true,
        },
      },
      bookletOffers: {
        include: {
          booklet: {
            select: {
              id: true,
              title: true,
              price: true,
              validity: true,
              city: { select: { id: true, name: true } },
            },
          },
        },
      },
      addOnOffers: {
        include: {
          addOn: {
            select: {
              id: true,
              title: true,
              price: true,
              city: { select: { id: true, name: true } },
            },
          },
        },
      },
    },
  },
};

export const getAllCoupons = async (req, res) => {
  try {
    const { status, search } = req.query;

    const where = {};
    if (status) where.status = status;

    const query = typeof search === 'string' ? search.trim() : '';
    if (query) {
      where.OR = [
        { redeemCode: { contains: query, mode: 'insensitive' } },
        { user: { name: { contains: query, mode: 'insensitive' } } },
        { user: { phoneNumber: { contains: query, mode: 'insensitive' } } },
        { user: { email: { contains: query, mode: 'insensitive' } } },
        { offer: { title: { contains: query, mode: 'insensitive' } } },
        { offer: { place: { name: { contains: query, mode: 'insensitive' } } } },
      ];
    }

    const orderBy =
      status === 'redeemed'
        ? [{ redeemedAt: 'desc' }, { createdAt: 'desc' }]
        : { createdAt: 'desc' };

    const coupons = await prisma.userCoupon.findMany({
      where,
      include: ADMIN_COUPON_INCLUDE,
      orderBy,
    });

    res.json({ success: true, data: coupons });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

export const getCouponByIdAdmin = async (req, res) => {
  try {
    const { id } = req.params;

    const coupon = await prisma.userCoupon.findUnique({
      where: { id },
      include: ADMIN_COUPON_INCLUDE,
    });

    if (!coupon) {
      return res.status(404).json({ success: false, error: 'Coupon not found' });
    }

    res.json({ success: true, data: coupon });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

export const createCoupon = async (req, res) => {
  try {
    const { user_id, offer_id } = req.body;

    if (!user_id || !offer_id) {
      return res.status(400).json({ success: false, error: 'User ID and offer ID are required' });
    }

    const user = await prisma.user.findUnique({ where: { id: user_id } });
    if (!user) {
      return res.status(404).json({ success: false, error: 'User not found' });
    }

    const offer = await prisma.offer.findUnique({ where: { id: offer_id } });
    if (!offer) {
      return res.status(404).json({ success: false, error: 'Offer not found' });
    }

    const uuid = crypto.randomUUID();
    const redeemCode = uuid.toUpperCase().replaceAll('-', '').substring(0, 12);

    const coupon = await prisma.userCoupon.create({
      data: { id: uuid, redeemCode, userId: user_id, offerId: offer_id },
    });

    res.status(201).json({ success: true, message: 'Coupon created', data: coupon });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

export const updateCoupon = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    const coupon = await prisma.userCoupon.findUnique({ where: { id } });
    if (!coupon) {
      return res.status(404).json({ success: false, error: 'Coupon not found' });
    }

    const updatedCoupon = await prisma.userCoupon.update({
      where: { id },
      data: { status },
    });

    res.json({ success: true, message: 'Coupon updated', data: updatedCoupon });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};
