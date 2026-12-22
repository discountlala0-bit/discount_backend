import { prisma } from '../../lib/prisma.js';
import { verifyToken } from '../../lib/jwt.js';
import { ensureUserBookletCoupons } from '../lib/couponGeneration.js';
import { placeBelongsToCity } from '../lib/placeUtils.js';

function sortBookletOffers(bookletOffers, bookletPlaces = []) {
  if (!bookletOffers || bookletOffers.length === 0) return;
  const placePriorityMap = new Map((bookletPlaces || []).map((bp) => [bp.placeId, bp.priority]));
  bookletOffers.sort((x, y) => {
    const pX = placePriorityMap.get(x.offer?.placeId) ?? 999999;
    const pY = placePriorityMap.get(y.offer?.placeId) ?? 999999;
    if (pX !== pY) return pX - pY;
    return (x.offer?.popularity ?? 0) - (y.offer?.popularity ?? 0);
  });
}

function filterBookletOffersForUser(booklet, { isPurchased, ownedOfferIds }) {
  return (booklet.bookletOffers || []).filter((bo) => {
    if (!bo.offer) {
      return false;
    }
    // Preserve offers/places an existing buyer already owns UserCoupons for,
    // even if admin later removes the city, hides the offer, or changes its type.
    if (isPurchased && ownedOfferIds.has(bo.offerId)) {
      return true;
    }
    return (
      !bo.hiddenForNewUsers &&
      bo.offer.offerType !== 'add_on' &&
      placeBelongsToCity(bo.offer.place, booklet.cityId)
    );
  });
}

export const createBooklet = async (req, res) => {
  try {
    const { city_id, title, description, price, validity, popularity, image, status, categories } = req.body;

    if (!city_id || !title || price === undefined) {
      return res.status(400).json({ success: false, error: 'City ID, title, and price are required' });
    }

    const city = await prisma.city.findUnique({ where: { id: city_id } });
    if (!city) {
      return res.status(404).json({ success: false, error: 'City not found' });
    }

    const booklet = await prisma.booklet.create({
      data: {
        cityId: city_id,
        title,
        description,
        price,
        validity: validity || 365,
        popularity: popularity !== undefined ? (parseInt(popularity) || 0) : 0,
        image,
        status: status || 'active',
      },
    });

    if (categories && Array.isArray(categories) && categories.length > 0) {
      await prisma.bookletCategory.createMany({
        data: categories.map((categoryId) => ({
          bookletId: booklet.id,
          categoryId,
        })),
      });
    }

    const bookletWithCategories = await prisma.booklet.findUnique({
      where: { id: booklet.id },
      include: { city: true, bookletCategories: { include: { category: true } } },
    });

    res.status(201).json({ success: true, message: 'Booklet created successfully', data: bookletWithCategories });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

export const getBooklets = async (req, res) => {
  try {
    const { status } = req.query;

    const where = {};
    if (status) {
      where.status = status;
    }

    const booklets = await prisma.booklet.findMany({
      where,
      include: {
        city: true,
        bookletCategories: { include: { category: true } },
        bookletPlaces: true,
        bookletOffers: {
          include: {
            offer: { include: { place: { include: { placeCities: true } } } },
          },
        },
      },
      orderBy: [{ popularity: 'asc' }, { createdAt: 'desc' }],
    });

    booklets.forEach((b) => {
      b.bookletOffers = b.bookletOffers.filter((bo) =>
        placeBelongsToCity(bo.offer?.place, b.cityId)
      );
      sortBookletOffers(b.bookletOffers, b.bookletPlaces);
    });

    res.json({ success: true, data: booklets });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

// Public booklet detail — offers marked hiddenForNewUsers are stripped out
// unless the requesting user already owns this booklet (a completed order
// for it), so existing buyers keep seeing coupons removed for new buyers.
export const getBookletById = async (req, res) => {
  try {
    const { id } = req.params;

    const booklet = await prisma.booklet.findUnique({
      where: { id },
      include: {
        city: true,
        bookletCategories: { include: { category: true } },
        bookletPlaces: true,
        bookletOffers: {
          include: {
            offer: { include: { place: { include: { placeCities: true } } } },
          },
        },
      },
    });

    if (!booklet) {
      return res.status(404).json({ success: false, error: 'Booklet not found' });
    }

    let hasPurchased = false;
    let ownedOfferIds = new Set();
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      try {
        const token = authHeader.split(' ')[1];
        const decoded = verifyToken(token);
        if (decoded && decoded.id) {
          const order = await prisma.order.findFirst({
            where: {
              userId: decoded.id,
              OR: [
                { status: { in: ['completed', 'Completed', 'COMPLETED', 'paid', 'PAID', 'success', 'SUCCESS'] } },
                { payments: { some: { paymentStatus: { in: ['success', 'SUCCESS', 'completed', 'Completed'] } } } },
              ],
              items: { some: { itemType: 'booklet', itemId: id } },
            },
            select: { id: true },
          });
          hasPurchased = !!order;
          if (hasPurchased) {
            const userCoupons = await prisma.userCoupon.findMany({
              where: { userId: decoded.id },
              select: { offerId: true },
            });
            ownedOfferIds = new Set(userCoupons.map((c) => c.offerId));
          }
        }
      } catch (_) {}
    }

    const bookletOffers = filterBookletOffersForUser(booklet, {
      isPurchased: hasPurchased,
      ownedOfferIds,
    });

    sortBookletOffers(bookletOffers, booklet.bookletPlaces);

    res.json({ success: true, data: { ...booklet, bookletOffers } });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

// Admin booklet detail — always returns every linked offer (including ones
// hidden from new users) so the admin panel can manage visibility.
export const getBookletByIdAdmin = async (req, res) => {
  try {
    const { id } = req.params;

    const booklet = await prisma.booklet.findUnique({
      where: { id },
      include: {
        city: true,
        bookletCategories: { include: { category: true } },
        bookletPlaces: true,
        bookletOffers: {
          include: {
            offer: { include: { place: { include: { placeCities: true } } } },
          },
        },
      },
    });

    if (booklet?.bookletOffers) {
      booklet.bookletOffers = booklet.bookletOffers.filter((bo) =>
        placeBelongsToCity(bo.offer?.place, booklet.cityId)
      );
      sortBookletOffers(booklet.bookletOffers, booklet.bookletPlaces);
    }

    if (!booklet) {
      return res.status(404).json({ success: false, error: 'Booklet not found' });
    }

    res.json({ success: true, data: booklet });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

export const updateBooklet = async (req, res) => {
  try {
    const { id } = req.params;
    const { city_id, title, description, price, validity, popularity, image, status, categories } = req.body;

    const booklet = await prisma.booklet.findUnique({ where: { id } });
    if (!booklet) {
      return res.status(404).json({ success: false, error: 'Booklet not found' });
    }

    if (city_id && city_id !== booklet.cityId) {
      const city = await prisma.city.findUnique({ where: { id: city_id } });
      if (!city) {
        return res.status(404).json({ success: false, error: 'City not found' });
      }
    }

    const updatedBooklet = await prisma.booklet.update({
      where: { id },
      data: {
        ...(city_id && { cityId: city_id }),
        ...(title && { title }),
        ...(description !== undefined && { description }),
        ...(price !== undefined && { price }),
        ...(validity !== undefined && { validity }),
        ...(popularity !== undefined && { popularity: parseInt(popularity) || 0 }),
        ...(image !== undefined && { image }),
        ...(status && { status }),
      },
    });

    if (categories && Array.isArray(categories)) {
      await prisma.bookletCategory.deleteMany({ where: { bookletId: id } });
      if (categories.length > 0) {
        await prisma.bookletCategory.createMany({
          data: categories.map((categoryId) => ({ bookletId: id, categoryId })),
        });
      }
    }

    const bookletWithCategories = await prisma.booklet.findUnique({
      where: { id },
      include: { city: true, bookletCategories: { include: { category: true } } },
    });

    res.json({ success: true, message: 'Booklet updated successfully', data: bookletWithCategories });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

export const deleteBooklet = async (req, res) => {
  try {
    const { id } = req.params;

    const booklet = await prisma.booklet.findUnique({ where: { id } });
    if (!booklet) {
      return res.status(404).json({ success: false, error: 'Booklet not found' });
    }

    await prisma.booklet.delete({ where: { id } });

    res.json({ success: true, message: 'Booklet deleted successfully' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

export const getBookletsByCity = async (req, res) => {
  try {
    const { city_id } = req.params;
    const { status } = req.query;

    const where = { cityId: city_id };
    if (status) {
      where.status = status;
    }

    const booklets = await prisma.booklet.findMany({
      where,
      relationLoadStrategy: 'join',
      include: {
        city: true,
        bookletCategories: { include: { category: true } },
        bookletPlaces: true,
        bookletOffers: {
          include: {
            offer: {
              include: { place: { include: { placeCities: true } } },
            },
          },
        },
      },
      orderBy: [{ popularity: 'asc' }, { createdAt: 'desc' }],
    });

    // Optional auth — extract user if token present
    let userId = null;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      try {
        const token = authHeader.split(' ')[1];
        const decoded = verifyToken(token);
        if (decoded && decoded.id) userId = decoded.id;
      } catch (_) {}
    }

    const [userBookletOrders, userCoupons] = userId
      ? await Promise.all([
          prisma.order.findMany({
            where: {
              userId,
              OR: [
                { status: { in: ['completed', 'Completed', 'COMPLETED', 'paid', 'PAID', 'success', 'SUCCESS'] } },
                { payments: { some: { paymentStatus: { in: ['success', 'SUCCESS', 'completed', 'Completed'] } } } },
              ],
              items: { some: { itemType: 'booklet' } },
            },
            include: { items: { where: { itemType: 'booklet' } } },
            orderBy: { createdAt: 'desc' },
          }),
          prisma.userCoupon.findMany({
            where: { userId },
            select: { offerId: true },
          }),
        ])
      : [[], []];

    const ownedOfferIds = new Set(userCoupons.map((c) => c.offerId));
    const userPurchaseMap = new Map();
    for (const order of userBookletOrders) {
      for (const item of order.items) {
        if (!userPurchaseMap.has(item.itemId)) {
          userPurchaseMap.set(item.itemId, order.createdAt);
        }
      }
    }

    const bookletsWithUserInfo = booklets.map((booklet) => {
      const purchasedAt = userPurchaseMap.get(booklet.id) || null;
      const expiresAt = (purchasedAt && booklet.validity)
        ? new Date(purchasedAt.getTime() + booklet.validity * 24 * 60 * 60 * 1000)
        : null;
      const bookletOffers = filterBookletOffersForUser(booklet, {
        isPurchased: !!purchasedAt,
        ownedOfferIds,
      });

      sortBookletOffers(bookletOffers, booklet.bookletPlaces);

      return {
        ...booklet,
        bookletOffers,
        offersCount: bookletOffers.reduce((acc, bo) => acc + (bo.quantity || 1), 0),
        purchasedAt,
        expiresAt,
      };
    });

    res.json({ success: true, data: bookletsWithUserInfo });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

export const getPurchasedBooklets = async (req, res) => {
  try {
    const userId = req.user.id;

    // Ensure all booklet coupons exist for this user in DB
    await ensureUserBookletCoupons(userId);

    const orders = await prisma.order.findMany({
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
      orderBy: { createdAt: 'asc' },
    });

    // Map bookletId → first purchase date (earliest order)
    const purchaseMap = new Map();
    for (const order of orders) {
      for (const item of order.items) {
        if (!purchaseMap.has(item.itemId)) {
          purchaseMap.set(item.itemId, order.createdAt);
        }
      }
    }

    if (purchaseMap.size === 0) {
      // Fallback: If user has hasBooklet: true, find active booklets
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { hasBooklet: true, cityId: true, createdAt: true },
      });
      if (user?.hasBooklet) {
        const activeBooklets = await prisma.booklet.findMany({
          where: user.cityId ? { cityId: user.cityId, status: 'active' } : { status: 'active' },
          select: { id: true, createdAt: true },
        });
        for (const b of activeBooklets) {
          purchaseMap.set(b.id, b.createdAt || user.createdAt);
        }
      }
    }

    if (purchaseMap.size === 0) {
      return res.json({ success: true, data: [] });
    }

    const [booklets, userCoupons] = await Promise.all([
      prisma.booklet.findMany({
        where: { id: { in: Array.from(purchaseMap.keys()) } },
        include: {
          city: true,
          bookletCategories: { include: { category: true } },
          bookletPlaces: true,
          bookletOffers: {
            include: {
              offer: { include: { place: { include: { placeCities: true } } } },
            },
          },
        },
        orderBy: [{ popularity: 'asc' }, { createdAt: 'desc' }],
      }),
      prisma.userCoupon.findMany({
        where: { userId },
        select: { offerId: true },
      }),
    ]);

    const ownedOfferIds = new Set(userCoupons.map((c) => c.offerId));

    const result = booklets.map((booklet) => {
      const bookletOffers = filterBookletOffersForUser(booklet, {
        isPurchased: true,
        ownedOfferIds,
      });
      sortBookletOffers(bookletOffers, booklet.bookletPlaces);
      const purchasedAt = purchaseMap.get(booklet.id);
      const expiresAt = booklet.validity
        ? new Date(purchasedAt.getTime() + booklet.validity * 24 * 60 * 60 * 1000)
        : null;
      return {
        ...booklet,
        bookletOffers,
        offersCount: bookletOffers.reduce((acc, bo) => acc + (bo.quantity || 1), 0),
        purchasedAt,
        expiresAt,
      };
    });

    res.json({ success: true, data: result });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

export const filterBooklets = async (req, res) => {
  try {
    const { city_id, min_price, max_price, status, validity } = req.query;

    const where = {};

    if (city_id) {
      where.cityId = city_id;
    }

    if (status) {
      where.status = status;
    }

    if (validity) {
      where.validity = parseInt(validity);
    }

    if (min_price !== undefined || max_price !== undefined) {
      where.price = {};
      if (min_price !== undefined) {
        where.price.gte = parseFloat(min_price);
      }
      if (max_price !== undefined) {
        where.price.lte = parseFloat(max_price);
      }
    }

    const booklets = await prisma.booklet.findMany({
      where,
      include: { city: true },
      orderBy: [{ popularity: 'asc' }, { createdAt: 'desc' }],
    });

    res.json({ success: true, data: booklets });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

export const getBookletPlaces = async (req, res) => {
  try {
    const { id } = req.params;

    const booklet = await prisma.booklet.findUnique({
      where: { id },
      include: {
        city: true,
        bookletCategories: { include: { category: true } },
        bookletPlaces: true,
        bookletOffers: {
          include: {
            offer: {
              include: { place: { include: { category: true, placeCities: true } } },
            },
          },
        },
      },
    });

    if (!booklet) {
      return res.status(404).json({ success: false, error: 'Booklet not found' });
    }

    const priorityMap = new Map((booklet.bookletPlaces || []).map((bp) => [bp.placeId, bp.priority]));
    const placeMap = new Map();
    const visibleOffers = (booklet.bookletOffers || []).filter((bo) =>
      placeBelongsToCity(bo.offer?.place, booklet.cityId)
    );

    for (const bo of visibleOffers) {
      const place = bo.offer?.place;
      if (!place) continue;

      if (!placeMap.has(place.id)) {
        placeMap.set(place.id, {
          placeId: place.id,
          name: place.name,
          image: place.image,
          address: place.address,
          phone: place.phone,
          category: place.category?.name || '—',
          priority: priorityMap.get(place.id) ?? 999,
          offersCount: bo.quantity || 1,
        });
      } else {
        const item = placeMap.get(place.id);
        item.offersCount += (bo.quantity || 1);
      }
    }

    const places = Array.from(placeMap.values()).sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      return a.name.localeCompare(b.name);
    });

    res.json({
      success: true,
      data: {
        booklet: {
          id: booklet.id,
          title: booklet.title,
          image: booklet.image,
          price: booklet.price,
          validity: booklet.validity,
          status: booklet.status,
          cityName: booklet.city?.name ?? '—',
          totalOffers: visibleOffers.reduce((sum, bo) => sum + (bo.quantity || 1), 0),
          totalPlaces: places.length,
        },
        places,
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

export const updateBookletPlacesSequence = async (req, res) => {
  try {
    const { id } = req.params;
    const { places } = req.body;

    if (!Array.isArray(places)) {
      return res.status(400).json({ success: false, error: 'places must be an array' });
    }

    const booklet = await prisma.booklet.findUnique({ where: { id } });
    if (!booklet) {
      return res.status(404).json({ success: false, error: 'Booklet not found' });
    }

    await prisma.$transaction(
      places.map((item) =>
        prisma.bookletPlace.upsert({
          where: {
            bookletId_placeId: {
              bookletId: id,
              placeId: item.placeId,
            },
          },
          update: {
            priority: parseInt(item.priority, 10) || 0,
          },
          create: {
            bookletId: id,
            placeId: item.placeId,
            priority: parseInt(item.priority, 10) || 0,
          },
        })
      )
    );

    res.json({ success: true, message: 'Places sequence updated successfully' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};
