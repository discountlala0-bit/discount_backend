import { prisma } from '../../lib/prisma.js';
import { placeBelongsToCity } from '../lib/placeUtils.js';

export const getAddOnsByCity = async (req, res) => {
  try {
    const { city_id } = req.params;
    const { status, category_id } = req.query;

    const where = {
      OR: [
        { cityId: city_id },
        {
          addOnOffers: {
            some: {
              offer: {
                place: {
                  OR: [
                    { cityId: city_id },
                    { placeCities: { some: { cityId: city_id } } },
                  ],
                },
              },
            },
          },
        },
      ],
    };
    if (status) {
      where.status = status;
    }

    if (category_id) {
      where.addOnCategories = {
        some: { categoryId: category_id },
      };
    }

    const addOns = await prisma.addOn.findMany({
      where,
      relationLoadStrategy: 'join',
      include: {
        city: true,
        addOnCategories: { include: { category: true } },
        addOnOffers: { include: { offer: { include: { place: { include: { placeCities: true } } } } } },
      },
      orderBy: { createdAt: 'desc' },
    });

    // Embed each link's quantity directly onto the offer object so clients
    // that flatten addOnOffers down to a plain offer list (e.g. the app's
    // home screen) don't lose it.
    const addOnsWithOffersCount = addOns.map((addOn) => {
      const validAddOnOffers = addOn.addOnOffers.filter(
        (ao) =>
          ao.offer &&
          ao.offer.offerType !== 'booklet' &&
          placeBelongsToCity(ao.offer.place, city_id)
      );
      return {
        ...addOn,
        addOnOffers: validAddOnOffers.map((ao) => ({
          ...ao,
          offer: { ...ao.offer, quantity: ao.quantity },
        })),
        offersCount: validAddOnOffers.reduce((acc, ao) => acc + (ao.quantity || 1), 0),
      };
    });

    res.json({ success: true, data: addOnsWithOffersCount });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

export const getPurchasedAddOns = async (req, res) => {
  try {
    const userId = req.user.id;

    const orders = await prisma.order.findMany({
      where: {
        userId,
        status: 'completed',
        items: { some: { itemType: 'add_on' } },
      },
      include: {
        items: { where: { itemType: 'add_on' } },
      },
      orderBy: { createdAt: 'asc' },
    });

    const purchaseMap = new Map();
    for (const order of orders) {
      for (const item of order.items) {
        if (!purchaseMap.has(item.itemId)) {
          purchaseMap.set(item.itemId, order.createdAt);
        }
      }
    }

    if (purchaseMap.size === 0) {
      return res.json({ success: true, data: [] });
    }

    const addOns = await prisma.addOn.findMany({
      where: { id: { in: Array.from(purchaseMap.keys()) } },
      include: {
        city: true,
        addOnCategories: { include: { category: true } },
        addOnOffers: {
          include: {
            offer: { include: { place: true } },
          },
        },
      },
    });

    const result = addOns.map((addOn) => ({
      ...addOn,
      addOnOffers: addOn.addOnOffers.map((ao) => ({
        ...ao,
        offer: { ...ao.offer, quantity: ao.quantity },
      })),
      offersCount: addOn.addOnOffers.reduce((acc, ao) => acc + (ao.quantity || 1), 0),
      purchasedAt: purchaseMap.get(addOn.id),
    }));

    res.json({ success: true, data: result });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

export const filterAddOns = async (req, res) => {
  try {
    const { city_id, min_price, max_price, status, category_id } = req.query;

    const where = {};

    if (city_id) {
      where.cityId = city_id;
    }

    if (status) {
      where.status = status;
    }

    if (category_id) {
      where.addOnCategories = {
        some: { categoryId: category_id },
      };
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

    const addOns = await prisma.addOn.findMany({
      where,
      include: {
        city: true,
        addOnCategories: { include: { category: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json({ success: true, data: addOns });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};
