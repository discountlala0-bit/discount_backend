import { prisma } from '../../../lib/prisma.js';

export const createOffer = async (req, res) => {
  try {
    const { title, description, price, timing, place_id, offer_type, status, terms_and_conditions, popularity } = req.body;

    if (!place_id) {
      return res.status(400).json({ success: false, error: 'Place ID is required' });
    }

    const place = await prisma.place.findUnique({
      where: { id: place_id },
      include: { category: true },
    });

    if (!place) {
      return res.status(404).json({ success: false, error: 'Place not found' });
    }

    if (offer_type === 'both') {
      const bookletOffer = await prisma.offer.create({
        data: {
          title,
          description,
          price,
          timing,
          validity: 365,
          placeId: place_id,
          offerType: 'booklet',
          status: status || 'active',
          ...(terms_and_conditions !== undefined && { termsAndConditions: terms_and_conditions }),
          popularity: popularity !== undefined ? (parseInt(popularity) || 0) : 0,
        },
        include: { place: { include: { category: true } } },
      });

      const addOnOffer = await prisma.offer.create({
        data: {
          title,
          description,
          price,
          timing,
          validity: null,
          placeId: place_id,
          offerType: 'add_on',
          status: status || 'active',
          ...(terms_and_conditions !== undefined && { termsAndConditions: terms_and_conditions }),
          popularity: popularity !== undefined ? (parseInt(popularity) || 0) : 0,
        },
        include: { place: { include: { category: true } } },
      });

      return res.status(201).json({
        success: true,
        message: 'Created 2 separate offers for Booklet and Add-On',
        data: bookletOffer,
      });
    }

    let validity;
    if (offer_type === 'booklet') {
      validity = 365;
    } else {
      validity = null;
    }

    const offerData = {
      title,
      description,
      price,
      timing,
      validity,
      placeId: place_id,
      offerType: offer_type || 'add_on',
      status: status || 'active',
      ...(terms_and_conditions !== undefined && { termsAndConditions: terms_and_conditions }),
      popularity: popularity !== undefined ? (parseInt(popularity) || 0) : 0,
    };

    const offer = await prisma.offer.create({
      data: offerData,
      include: { place: { include: { category: true } } },
    });

    res.status(201).json({ success: true, message: 'Offer created successfully', data: offer });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

export const getOffers = async (req, res) => {
  try {
    const { status, place_id, city_id } = req.query;

    const where = {};
    if (status) where.status = status;
    if (place_id) where.placeId = place_id;
    if (city_id) {
      where.place = {
        OR: [
          { cityId: city_id },
          { placeCities: { some: { cityId: city_id } } },
        ],
      };
    }

    const offers = await prisma.offer.findMany({
      where,
      include: {
        place: {
          include: {
            category: true,
            city: true,
            placeCities: { include: { city: true } },
          },
        },
        bookletOffers: { select: { bookletId: true } },
        addOnOffers: { select: { addOnId: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json({ success: true, data: offers });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

export const getOfferById = async (req, res) => {
  try {
    const { id } = req.params;

    const offer = await prisma.offer.findUnique({
      where: { id },
      include: {
        place: { include: { category: true } },
        bookletOffers: { include: { booklet: true } },
        addOnOffers: { include: { addOn: true } },
      },
    });

    if (!offer) {
      return res.status(404).json({ success: false, error: 'Offer not found' });
    }

    res.json({ success: true, data: offer });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

function collectCandidateCityIds(place, bookletOffers = [], addOnOffers = []) {
  const ids = [
    ...bookletOffers.map((bo) => bo.booklet?.cityId),
    ...addOnOffers.map((ao) => ao.addOn?.cityId),
    place?.cityId,
    ...(place?.placeCities || []).map((pc) => pc.cityId),
  ].filter(Boolean);
  return [...new Set(ids)];
}

async function ensureBookletPlaceTx(tx, bookletId, placeId) {
  if (!bookletId || !placeId) return;
  const existingBP = await tx.bookletPlace.findUnique({
    where: { bookletId_placeId: { bookletId, placeId } },
  });
  if (!existingBP) {
    const lastBP = await tx.bookletPlace.findFirst({
      where: { bookletId },
      orderBy: { priority: 'desc' },
    });
    await tx.bookletPlace.create({
      data: {
        bookletId,
        placeId,
        priority: (lastBP?.priority ?? 0) + 1,
      },
    });
  }
}

async function resolveCityBookletTx(tx, candidateCityIds) {
  for (const cityId of candidateCityIds) {
    const match = await tx.booklet.findFirst({
      where: { cityId },
      orderBy: [{ status: 'asc' }, { popularity: 'asc' }, { createdAt: 'desc' }],
    });
    if (match) return match;
  }
  return null;
}

async function resolveCityAddOnTx(tx, candidateCityIds) {
  for (const cityId of candidateCityIds) {
    const match = await tx.addOn.findFirst({
      where: { cityId },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
    });
    if (match) return match;
  }
  if (candidateCityIds.length > 0) {
    const city = await tx.city.findUnique({ where: { id: candidateCityIds[0] } });
    if (city) {
      return tx.addOn.create({
        data: {
          cityId: city.id,
          title: `${city.name} Add-Ons`,
          price: 0,
          status: 'active',
        },
      });
    }
  }
  return null;
}

export const updateOffer = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      title,
      description,
      price,
      validity,
      timing,
      place_id,
      offer_type,
      status,
      terms_and_conditions,
      popularity,
    } = req.body;

    const offer = await prisma.offer.findUnique({
      where: { id },
      include: {
        place: { include: { city: true, placeCities: true } },
        bookletOffers: { include: { booklet: { select: { id: true, cityId: true, validity: true } } } },
        addOnOffers: { include: { addOn: { select: { id: true, cityId: true } } } },
      },
    });
    if (!offer) {
      return res.status(404).json({ success: false, error: 'Offer not found' });
    }

    let targetPlace = offer.place;
    if (place_id && place_id !== offer.placeId) {
      targetPlace = await prisma.place.findUnique({
        where: { id: place_id },
        include: { city: true, placeCities: true },
      });
      if (!targetPlace) {
        return res.status(404).json({ success: false, error: 'Place not found' });
      }
    }

    const effectivePlaceId = place_id || offer.placeId;
    const validOfferType = ['booklet', 'add_on', 'both'].includes(offer_type) ? offer_type : undefined;
    const effectiveOfferType = validOfferType ?? offer.offerType;
    const candidateCityIds = collectCandidateCityIds(
      targetPlace,
      offer.bookletOffers,
      offer.addOnOffers
    );
    const defaultQty =
      offer.bookletOffers?.[0]?.quantity ?? offer.addOnOffers?.[0]?.quantity ?? 1;

    const updatedOffer = await prisma.$transaction(async (tx) => {
      let nextValidity = validity;

      if (effectiveOfferType === 'booklet') {
        await tx.addOnOffer.deleteMany({ where: { offerId: id } });

        let targetBooklet = offer.bookletOffers[0]?.booklet ?? null;
        if (offer.bookletOffers.length > 0) {
          await tx.bookletOffer.updateMany({
            where: { offerId: id },
            data: { hiddenForNewUsers: false },
          });
          for (const bo of offer.bookletOffers) {
            await ensureBookletPlaceTx(tx, bo.bookletId, effectivePlaceId);
          }
        } else {
          targetBooklet = await resolveCityBookletTx(tx, candidateCityIds);
          if (targetBooklet) {
            await tx.bookletOffer.create({
              data: {
                bookletId: targetBooklet.id,
                offerId: id,
                quantity: defaultQty,
                hiddenForNewUsers: false,
              },
            });
            await ensureBookletPlaceTx(tx, targetBooklet.id, effectivePlaceId);
          }
        }

        if (nextValidity === undefined && offer.validity === null) {
          nextValidity = targetBooklet?.validity ?? 365;
        }
      } else if (effectiveOfferType === 'add_on') {
        // Hide from future/un-bought booklet viewers instead of deleting, so
        // customers who already purchased the booklet keep their existing offer.
        if (offer.bookletOffers.length > 0) {
          await tx.bookletOffer.updateMany({
            where: { offerId: id },
            data: { hiddenForNewUsers: true },
          });
        }

        if (offer.addOnOffers.length === 0) {
          const targetAddOn = await resolveCityAddOnTx(tx, candidateCityIds);
          if (targetAddOn) {
            await tx.addOnOffer.create({
              data: {
                addOnId: targetAddOn.id,
                offerId: id,
                quantity: defaultQty,
              },
            });
          }
        }

        if (nextValidity === undefined && offer.offerType !== 'add_on') {
          nextValidity = null;
        }
      } else if (effectiveOfferType === 'both') {
        let targetBooklet = offer.bookletOffers[0]?.booklet ?? null;
        if (offer.bookletOffers.length > 0) {
          await tx.bookletOffer.updateMany({
            where: { offerId: id },
            data: { hiddenForNewUsers: false },
          });
          for (const bo of offer.bookletOffers) {
            await ensureBookletPlaceTx(tx, bo.bookletId, effectivePlaceId);
          }
        } else {
          targetBooklet = await resolveCityBookletTx(tx, candidateCityIds);
          if (targetBooklet) {
            await tx.bookletOffer.create({
              data: {
                bookletId: targetBooklet.id,
                offerId: id,
                quantity: defaultQty,
                hiddenForNewUsers: false,
              },
            });
            await ensureBookletPlaceTx(tx, targetBooklet.id, effectivePlaceId);
          }
        }

        if (offer.addOnOffers.length === 0) {
          const targetAddOn = await resolveCityAddOnTx(tx, candidateCityIds);
          if (targetAddOn) {
            await tx.addOnOffer.create({
              data: {
                addOnId: targetAddOn.id,
                offerId: id,
                quantity: defaultQty,
              },
            });
          }
        }

        if (nextValidity === undefined && offer.validity === null) {
          nextValidity = targetBooklet?.validity ?? 365;
        }
      }

      return tx.offer.update({
        where: { id },
        data: {
          ...(title && { title }),
          ...(description !== undefined && { description }),
          ...(price !== undefined && { price }),
          ...(nextValidity !== undefined && { validity: nextValidity }),
          ...(timing !== undefined && { timing }),
          ...(place_id && { placeId: place_id }),
          ...(validOfferType && { offerType: validOfferType }),
          ...(status && { status }),
          ...(terms_and_conditions !== undefined && { termsAndConditions: terms_and_conditions }),
          ...(popularity !== undefined && { popularity: parseInt(popularity) || 0 }),
        },
        include: { place: { include: { category: true } } },
      });
    });

    res.json({ success: true, message: 'Offer updated successfully', data: updatedOffer });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

export const deleteOffer = async (req, res) => {
  try {
    const { id } = req.params;

    const offer = await prisma.offer.findUnique({ where: { id } });
    if (!offer) {
      return res.status(404).json({ success: false, error: 'Offer not found' });
    }

    await prisma.offer.delete({ where: { id } });

    res.json({ success: true, message: 'Offer deleted successfully' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

export const addOfferToBooklet = async (req, res) => {
  try {
    const { booklet_id, offer_id } = req.body;
    let quantity = parseInt(req.body.quantity, 10);
    if (!Number.isInteger(quantity) || quantity < 1) quantity = 1;
    if (quantity > 100) quantity = 100;

    // If the offer is already in this booklet, just update its quantity
    // (e.g. changing 1x to 4x) instead of rejecting the request.
    const existing = await prisma.bookletOffer.findUnique({
      where: { bookletId_offerId: { bookletId: booklet_id, offerId: offer_id } },
    });

    if (existing) {
      const updated = await prisma.bookletOffer.update({
        where: { bookletId_offerId: { bookletId: booklet_id, offerId: offer_id } },
        data: { quantity },
      });
      return res.json({ success: true, message: 'Booklet offer quantity updated', data: updated });
    }

    const booklet = await prisma.booklet.findUnique({
      where: { id: booklet_id },
    });

    if (!booklet) {
      return res.status(404).json({ success: false, error: 'Booklet not found' });
    }

    const offer = await prisma.offer.findUnique({
      where: { id: offer_id },
    });

    if (!offer) {
      return res.status(404).json({ success: false, error: 'Offer not found' });
    }

    // Enforce business rule: only booklet-type (or both) offers can be added to a booklet
    if (offer.offerType !== 'booklet' && offer.offerType !== 'both') {
      return res.status(400).json({
        success: false,
        error: 'Only booklet-type offers can be added to a booklet.',
      });
    }

    // Sync offer validity to booklet validity
    await prisma.offer.update({
      where: { id: offer_id },
      data: { validity: booklet.validity },
    });

    // Create the relationship
    const bookletOffer = await prisma.bookletOffer.create({
      data: { bookletId: booklet_id, offerId: offer_id, quantity },
    });

    // Ensure place is linked in booklet_places
    if (offer.placeId) {
      const existingBP = await prisma.bookletPlace.findUnique({
        where: {
          bookletId_placeId: {
            bookletId: booklet_id,
            placeId: offer.placeId,
          },
        },
      });
      if (!existingBP) {
        const lastBP = await prisma.bookletPlace.findFirst({
          where: { bookletId: booklet_id },
          orderBy: { priority: 'desc' },
        });
        await prisma.bookletPlace.create({
          data: {
            bookletId: booklet_id,
            placeId: offer.placeId,
            priority: (lastBP?.priority ?? 0) + 1,
          },
        });
      }
    }

    res.status(201).json({ success: true, message: 'Offer added to booklet', data: bookletOffer });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

export const removeOfferFromBooklet = async (req, res) => {
  try {
    const { booklet_id, offer_id } = req.params;

    const bo = await prisma.bookletOffer.findUnique({
      where: { bookletId_offerId: { bookletId: booklet_id, offerId: offer_id } },
      include: { offer: true },
    });

    await prisma.bookletOffer.delete({
      where: { bookletId_offerId: { bookletId: booklet_id, offerId: offer_id } },
    });

    if (bo?.offer?.placeId) {
      const remaining = await prisma.bookletOffer.findFirst({
        where: {
          bookletId: booklet_id,
          offer: { placeId: bo.offer.placeId },
        },
      });
      if (!remaining) {
        await prisma.bookletPlace.deleteMany({
          where: {
            bookletId: booklet_id,
            placeId: bo.offer.placeId,
          },
        });
      }
    }

    res.json({ success: true, message: 'Offer removed from booklet' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

// Toggles whether this coupon is handed out to NEW booklet buyers, without
// unlinking it. Users who already purchased the booklet keep it either way.
export const setBookletOfferVisibility = async (req, res) => {
  try {
    const { booklet_id, offer_id } = req.params;
    const { hidden_for_new_users } = req.body;

    const updated = await prisma.bookletOffer.update({
      where: { bookletId_offerId: { bookletId: booklet_id, offerId: offer_id } },
      data: { hiddenForNewUsers: !!hidden_for_new_users },
    });

    res.json({
      success: true,
      message: hidden_for_new_users ? 'Offer hidden from new users' : 'Offer visible to new users',
      data: updated,
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};
