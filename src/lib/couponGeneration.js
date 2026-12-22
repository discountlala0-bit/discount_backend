import crypto from 'node:crypto';
import { prisma } from '../../lib/prisma.js';
import { placeBelongsToCity } from './placeUtils.js';

const generateRedeemCode = () => {
  const uuid = crypto.randomUUID();
  const code = uuid.toUpperCase().replaceAll('-', '').substring(0, 12);
  return { id: uuid, code };
};

// Creates the user's redeemable coupons for a completed order. A booklet
// offer with quantity N produces N separate UserCoupon rows for the same
// offer, so the customer can redeem that coupon N separate times.
export const createCouponsForCompletedOrder = async (orderId, userId) => {
  try {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: { items: true },
    });

    if (!order) return;

    const couponsToCreate = [];

    // Fetch every booklet/offer lookup needed for this order in parallel
    // instead of one DB round-trip per item, then build all coupon rows
    // in memory so they can be inserted with a single createMany call.
    await Promise.all(order.items.map(async (item) => {
      if (item.itemType === 'booklet') {
        const [booklet, bookletOffers] = await Promise.all([
          prisma.booklet.findUnique({ where: { id: item.itemId } }),
          // Offers hidden from new users are excluded here so a fresh purchase
          // never grants them — existing owners keep theirs via ensureUserBookletCoupons.
          prisma.bookletOffer.findMany({
            where: { bookletId: item.itemId, hiddenForNewUsers: false },
            select: {
              offerId: true,
              quantity: true,
              offer: {
                select: {
                  offerType: true,
                  place: {
                    select: {
                      cityId: true,
                      placeCities: { select: { cityId: true } },
                    },
                  },
                },
              },
            },
          }),
        ]);

        if (!booklet) return;

        const expiresAt = new Date(Date.now() + booklet.validity * 24 * 60 * 60 * 1000);

        for (const bo of bookletOffers) {
          if (bo.offer?.offerType === 'add_on') continue;
          if (!placeBelongsToCity(bo.offer?.place, booklet.cityId)) continue;
          for (let i = 0; i < (bo.quantity || 1); i++) {
            const { id, code } = generateRedeemCode();
            couponsToCreate.push({
              id,
              redeemCode: code,
              userId,
              offerId: bo.offerId,
              status: 'active',
              isBookletOrigin: true,
              expiresAt,
            });
          }
        }
      } else if (item.itemType === 'add_on' || item.itemType === 'coupon') {
        const [offer, addOnOffer] = await Promise.all([
          prisma.offer.findUnique({ where: { id: item.itemId } }),
          item.itemType === 'add_on'
            ? prisma.addOnOffer.findFirst({
                where: { offerId: item.itemId },
                select: { quantity: true },
              })
            : null,
        ]);

        if (!offer) return;

        // Add-on offers can also carry a quantity multiplier — a single
        // purchase of the offer grants that many independent redemptions.
        const quantity = addOnOffer?.quantity || 1;
        const expiresAt = offer.validity ? new Date(Date.now() + offer.validity * 24 * 60 * 60 * 1000) : null;

        for (let i = 0; i < quantity; i++) {
          const { id, code } = generateRedeemCode();
          couponsToCreate.push({
            id,
            redeemCode: code,
            userId,
            offerId: item.itemId,
            status: 'active',
            isBookletOrigin: false,
            expiresAt,
          });
        }
      }
    }));

    if (couponsToCreate.length > 0) {
      // Validate offer foreign keys before insertion
      const offerIds = [...new Set(couponsToCreate.map(c => c.offerId))];
      const validOffers = await prisma.offer.findMany({
        where: { id: { in: offerIds } },
        select: { id: true },
      });
      const validOfferIdSet = new Set(validOffers.map(o => o.id));
      const filtered = couponsToCreate.filter(c => validOfferIdSet.has(c.offerId));

      if (filtered.length > 0) {
        await prisma.userCoupon.createMany({
          data: filtered,
          skipDuplicates: true,
        });
      }
    }

    // Run ensureUserBookletCoupons to guarantee complete coverage
    await ensureUserBookletCoupons(userId);
  } catch (error) {
    console.error('Error in createCouponsForCompletedOrder:', error.message);
  }
};

// Ensures that for any booklets purchased by the user, UserCoupon rows exist
// for every offer currently in those booklets (including offers added after purchase
// or quantity increases). Runs for users who already own the booklet, so it
// intentionally does NOT filter out hiddenForNewUsers offers — that flag only
// blocks a *new* purchase from granting the coupon, not an existing owner.
export const ensureUserBookletCoupons = async (userId) => {
  try {
    const [orders, user] = await Promise.all([
      prisma.order.findMany({
        where: {
          userId,
          OR: [
            { status: { in: ['completed', 'Completed', 'COMPLETED', 'paid', 'PAID', 'success', 'SUCCESS'] } },
            { payments: { some: { paymentStatus: { in: ['success', 'SUCCESS', 'completed', 'Completed'] } } } },
          ],
          items: { some: { itemType: 'booklet' } },
        },
        include: {
          items: { where: { itemType: 'booklet' } },
        },
      }),
      prisma.user.findUnique({
        where: { id: userId },
        select: { hasBooklet: true, cityId: true },
      }),
    ]);

    let bookletIds = [...new Set(orders.flatMap(o => o.items.map(i => i.itemId)))];

    // Fallback: If user.hasBooklet is true but completed order items were not returned
    if (bookletIds.length === 0 && user?.hasBooklet) {
      const anyBookletOrders = await prisma.order.findMany({
        where: {
          userId,
          items: { some: { itemType: 'booklet' } },
        },
        include: {
          items: { where: { itemType: 'booklet' } },
        },
      });
      bookletIds = [...new Set(anyBookletOrders.flatMap(o => o.items.map(i => i.itemId)))];

      // If still empty, find active booklets for the user's city
      if (bookletIds.length === 0) {
        const activeBooklets = await prisma.booklet.findMany({
          where: user.cityId ? { cityId: user.cityId, status: 'active' } : { status: 'active' },
          select: { id: true },
        });
        bookletIds = activeBooklets.map(b => b.id);
      }
    }

    if (bookletIds.length === 0) return;

    const [booklets, existingCoupons] = await Promise.all([
      prisma.booklet.findMany({
        where: { id: { in: bookletIds } },
        include: { bookletOffers: true },
      }),
      prisma.userCoupon.findMany({
        where: { userId },
        select: { offerId: true, status: true },
      }),
    ]);

    // Check which offers actually exist in the DB to avoid foreign key violations
    const allBookletOfferIds = [...new Set(booklets.flatMap(b => b.bookletOffers.map(bo => bo.offerId)))];
    const validOffers = await prisma.offer.findMany({
      where: { id: { in: allBookletOfferIds } },
      select: {
        id: true,
        offerType: true,
        place: {
          select: {
            cityId: true,
            placeCities: { select: { cityId: true } },
          },
        },
      },
    });
    const validOfferMap = new Map(validOffers.map(o => [o.id, o]));

    const bookletMap = new Map(booklets.map(b => [b.id, b]));
    const offerCounts = new Map();
    for (const c of existingCoupons) {
      offerCounts.set(c.offerId, (offerCounts.get(c.offerId) || 0) + 1);
    }

    const couponsToCreate = [];

    for (const booklet of booklets) {
      const expiresAt = new Date(Date.now() + (booklet.validity || 365) * 24 * 60 * 60 * 1000);

      for (const bo of booklet.bookletOffers) {
        const offerObj = validOfferMap.get(bo.offerId);
        if (!offerObj) continue;

        const requiredQty = bo.quantity || 1;
        const currentCount = offerCounts.get(bo.offerId) || 0;
        if (
          currentCount === 0 &&
          (bo.hiddenForNewUsers ||
            offerObj.offerType === 'add_on' ||
            !placeBelongsToCity(offerObj.place, booklet.cityId))
        ) {
          continue;
        }
        const missingQty = Math.max(0, requiredQty - currentCount);

        for (let i = 0; i < missingQty; i++) {
          const { id, code } = generateRedeemCode();
          couponsToCreate.push({
            id,
            redeemCode: code,
            userId,
            offerId: bo.offerId,
            status: 'active',
            isBookletOrigin: true,
            expiresAt,
          });
          offerCounts.set(bo.offerId, (offerCounts.get(bo.offerId) || 0) + 1);
        }
      }
    }

    if (couponsToCreate.length > 0) {
      await prisma.userCoupon.createMany({
        data: couponsToCreate,
        skipDuplicates: true,
      });
    }
  } catch (error) {
    console.error('Error ensuring booklet coupons:', error.message);
  }
};
