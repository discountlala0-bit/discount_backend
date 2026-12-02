import { prisma } from '../../../lib/prisma.js';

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

async function cleanupOrphanedBookletPlacesTx(tx, bookletIds, placeId) {
  if (!placeId || !bookletIds || bookletIds.length === 0) return;
  for (const bookletId of [...new Set(bookletIds)]) {
    const remaining = await tx.bookletOffer.findFirst({
      where: { bookletId, offer: { placeId } },
    });
    if (!remaining) {
      await tx.bookletPlace.deleteMany({
        where: { bookletId, placeId },
      });
    }
  }
}

async function resolveTargetBookletTx(tx, targetBookletId, candidateCityIds) {
  if (targetBookletId) {
    return tx.booklet.findUnique({ where: { id: targetBookletId } });
  }
  for (const cityId of candidateCityIds) {
    const match = await tx.booklet.findFirst({
      where: { cityId },
      orderBy: [{ status: 'asc' }, { popularity: 'asc' }, { createdAt: 'desc' }],
    });
    if (match) return match;
  }
  return null;
}

async function resolveTargetAddOnTx(tx, targetAddOnId, candidateCityIds) {
  if (targetAddOnId) {
    return tx.addOn.findUnique({ where: { id: targetAddOnId } });
  }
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

async function upsertBookletOfferTx(tx, bookletId, offerId, quantity) {
  const existing = await tx.bookletOffer.findUnique({
    where: { bookletId_offerId: { bookletId, offerId } },
  });
  if (existing) {
    return tx.bookletOffer.update({
      where: { bookletId_offerId: { bookletId, offerId } },
      data: { quantity },
    });
  }
  return tx.bookletOffer.create({
    data: { bookletId, offerId, quantity },
  });
}

async function upsertAddOnOfferTx(tx, addOnId, offerId, quantity) {
  const existing = await tx.addOnOffer.findUnique({
    where: { addOnId_offerId: { addOnId, offerId } },
  });
  if (existing) {
    return tx.addOnOffer.update({
      where: { addOnId_offerId: { addOnId, offerId } },
      data: { quantity },
    });
  }
  return tx.addOnOffer.create({
    data: { addOnId, offerId, quantity },
  });
}

export const createOffer = async (req, res) => {
  try {
    const {
      title,
      description,
      price,
      timing,
      place_id,
      offer_type,
      target_booklet_id,
      target_add_on_id,
      status,
      terms_and_conditions,
      popularity,
    } = req.body;

    if (!place_id) {
      return res.status(400).json({ success: false, error: 'Place ID is required' });
    }

    const place = await prisma.place.findUnique({
      where: { id: place_id },
      include: { category: true, placeCities: true },
    });

    if (!place) {
      return res.status(404).json({ success: false, error: 'Place not found' });
    }

    const candidateCityIds = collectCandidateCityIds(place);

    if (offer_type === 'both') {
      const bookletOffer = await prisma.$transaction(async (tx) => {
        const targetBooklet = target_booklet_id
          ? await resolveTargetBookletTx(tx, target_booklet_id, candidateCityIds)
          : null;
        const targetAddOn = target_add_on_id
          ? await resolveTargetAddOnTx(tx, target_add_on_id, candidateCityIds)
          : null;

        const createdBookletOffer = await tx.offer.create({
          data: {
            title,
            description,
            price,
            timing,
            validity: targetBooklet?.validity ?? 365,
            placeId: place_id,
            offerType: 'booklet',
            status: status || 'active',
            ...(terms_and_conditions !== undefined && { termsAndConditions: terms_and_conditions }),
            popularity: popularity !== undefined ? (parseInt(popularity) || 0) : 0,
          },
          include: { place: { include: { category: true } } },
        });

        if (targetBooklet) {
          await upsertBookletOfferTx(tx, targetBooklet.id, createdBookletOffer.id, 1);
          await ensureBookletPlaceTx(tx, targetBooklet.id, place_id);
        }

        const createdAddOnOffer = await tx.offer.create({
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

        if (targetAddOn) {
          await upsertAddOnOfferTx(tx, targetAddOn.id, createdAddOnOffer.id, 1);
        }

        return createdBookletOffer;
      });

      return res.status(201).json({
        success: true,
        message: 'Created 2 separate offers for Booklet and Add-On',
        data: bookletOffer,
      });
    }

    const resolvedOfferType = offer_type || 'add_on';
    const offer = await prisma.$transaction(async (tx) => {
      const targetBooklet =
        resolvedOfferType === 'booklet' && target_booklet_id
          ? await resolveTargetBookletTx(tx, target_booklet_id, candidateCityIds)
          : null;
      const targetAddOn =
        resolvedOfferType === 'add_on' && target_add_on_id
          ? await resolveTargetAddOnTx(tx, target_add_on_id, candidateCityIds)
          : null;

      const validity = resolvedOfferType === 'booklet' ? (targetBooklet?.validity ?? 365) : null;

      const created = await tx.offer.create({
        data: {
          title,
          description,
          price,
          timing,
          validity,
          placeId: place_id,
          offerType: resolvedOfferType,
          status: status || 'active',
          ...(terms_and_conditions !== undefined && { termsAndConditions: terms_and_conditions }),
          popularity: popularity !== undefined ? (parseInt(popularity) || 0) : 0,
        },
        include: { place: { include: { category: true } } },
      });

      if (targetBooklet) {
        await upsertBookletOfferTx(tx, targetBooklet.id, created.id, 1);
        await ensureBookletPlaceTx(tx, targetBooklet.id, place_id);
      }
      if (targetAddOn) {
        await upsertAddOnOfferTx(tx, targetAddOn.id, created.id, 1);
      }

      return created;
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
        bookletOffers: {
          select: {
            bookletId: true,
            quantity: true,
            booklet: { select: { id: true, title: true, cityId: true } },
          },
        },
        addOnOffers: {
          select: {
            addOnId: true,
            quantity: true,
            addOn: { select: { id: true, title: true, cityId: true } },
          },
        },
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
      target_booklet_id,
      target_add_on_id,
      quantity,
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
    const effectiveOfferType = ['booklet', 'add_on', 'both'].includes(offer_type)
      ? offer_type
      : offer.offerType;
    const candidateCityIds = collectCandidateCityIds(
      targetPlace,
      offer.bookletOffers,
      offer.addOnOffers
    );
    const parsedQty = parseInt(quantity, 10);
    const defaultQty =
      offer.bookletOffers?.[0]?.quantity ?? offer.addOnOffers?.[0]?.quantity ?? 1;
    const qty = Number.isInteger(parsedQty) && parsedQty >= 1 ? Math.min(100, parsedQty) : defaultQty;

    const updatedOffer = await prisma.$transaction(async (tx) => {
      let resolvedValidity = validity;

      if (effectiveOfferType === 'booklet') {
        await tx.addOnOffer.deleteMany({ where: { offerId: id } });

        let targetBooklet = null;
        if (target_booklet_id) {
          targetBooklet = await resolveTargetBookletTx(tx, target_booklet_id, candidateCityIds);
          if (targetBooklet) {
            const removedIds = offer.bookletOffers
              .filter((bo) => bo.bookletId !== targetBooklet.id)
              .map((bo) => bo.bookletId);
            if (removedIds.length > 0) {
              await tx.bookletOffer.deleteMany({
                where: { offerId: id, bookletId: { in: removedIds } },
              });
              await cleanupOrphanedBookletPlacesTx(tx, removedIds, offer.placeId);
            }
            await upsertBookletOfferTx(tx, targetBooklet.id, id, qty);
            await ensureBookletPlaceTx(tx, targetBooklet.id, effectivePlaceId);
          }
        } else if (offer.bookletOffers.length === 0) {
          targetBooklet = await resolveTargetBookletTx(tx, null, candidateCityIds);
          if (targetBooklet) {
            await upsertBookletOfferTx(tx, targetBooklet.id, id, qty);
            await ensureBookletPlaceTx(tx, targetBooklet.id, effectivePlaceId);
          }
        } else {
          targetBooklet = offer.bookletOffers[0].booklet;
          for (const bo of offer.bookletOffers) {
            await ensureBookletPlaceTx(tx, bo.bookletId, effectivePlaceId);
          }
        }

        if (resolvedValidity === undefined) {
          resolvedValidity = targetBooklet?.validity ?? offer.validity ?? 365;
        }
      } else if (effectiveOfferType === 'add_on') {
        const linkedBookletIds = offer.bookletOffers.map((bo) => bo.bookletId);
        if (linkedBookletIds.length > 0) {
          await tx.bookletOffer.deleteMany({ where: { offerId: id } });
          await cleanupOrphanedBookletPlacesTx(tx, linkedBookletIds, offer.placeId);
        }

        if (target_add_on_id) {
          const targetAddOn = await resolveTargetAddOnTx(tx, target_add_on_id, candidateCityIds);
          if (targetAddOn) {
            await tx.addOnOffer.deleteMany({
              where: { offerId: id, addOnId: { not: targetAddOn.id } },
            });
            await upsertAddOnOfferTx(tx, targetAddOn.id, id, qty);
          }
        } else if (offer.addOnOffers.length === 0) {
          const targetAddOn = await resolveTargetAddOnTx(tx, null, candidateCityIds);
          if (targetAddOn) {
            await upsertAddOnOfferTx(tx, targetAddOn.id, id, qty);
          }
        }

        if (resolvedValidity === undefined && offer.offerType !== 'add_on') {
          resolvedValidity = null;
        }
      } else if (effectiveOfferType === 'both') {
        let targetBooklet = offer.bookletOffers[0]?.booklet ?? null;
        if (target_booklet_id || offer.bookletOffers.length === 0) {
          const resolved = await resolveTargetBookletTx(tx, target_booklet_id, candidateCityIds);
          if (resolved) {
            targetBooklet = resolved;
            await upsertBookletOfferTx(tx, resolved.id, id, qty);
            await ensureBookletPlaceTx(tx, resolved.id, effectivePlaceId);
          }
        } else {
          for (const bo of offer.bookletOffers) {
            await ensureBookletPlaceTx(tx, bo.bookletId, effectivePlaceId);
          }
        }

        if (target_add_on_id || offer.addOnOffers.length === 0) {
          const targetAddOn = await resolveTargetAddOnTx(tx, target_add_on_id, candidateCityIds);
          if (targetAddOn) {
            await upsertAddOnOfferTx(tx, targetAddOn.id, id, qty);
          }
        }

        if (resolvedValidity === undefined) {
          resolvedValidity = targetBooklet?.validity ?? offer.validity ?? 365;
        }
      }

      if (place_id && place_id !== offer.placeId && offer.bookletOffers.length > 0 && effectiveOfferType !== 'add_on') {
        await cleanupOrphanedBookletPlacesTx(
          tx,
          offer.bookletOffers.map((bo) => bo.bookletId),
          offer.placeId
        );
      }

      return tx.offer.update({
        where: { id },
        data: {
          ...(title && { title }),
          ...(description !== undefined && { description }),
          ...(price !== undefined && { price }),
          ...(resolvedValidity !== undefined && { validity: resolvedValidity }),
          ...(timing !== undefined && { timing }),
          ...(place_id && { placeId: place_id }),
          ...(effectiveOfferType && { offerType: effectiveOfferType }),
          ...(status && { status }),
          ...(terms_and_conditions !== undefined && { termsAndConditions: terms_and_conditions }),
          ...(popularity !== undefined && { popularity: parseInt(popularity) || 0 }),
        },
        include: {
          place: { include: { category: true, city: true, placeCities: { include: { city: true } } } },
          bookletOffers: {
            select: {
              bookletId: true,
              quantity: true,
              booklet: { select: { id: true, title: true, cityId: true } },
            },
          },
          addOnOffers: {
            select: {
              addOnId: true,
              quantity: true,
              addOn: { select: { id: true, title: true, cityId: true } },
            },
          },
        },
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

async function linkOfferToBookletTx(tx, { booklet, offer, quantity, moveFromAddOn = false }) {
  const shouldMoveFromAddOn = moveFromAddOn || offer.offerType === 'add_on';
  if (shouldMoveFromAddOn) {
    await tx.addOnOffer.deleteMany({ where: { offerId: offer.id } });
  }

  await tx.offer.update({
    where: { id: offer.id },
    data: {
      validity: booklet.validity,
      ...(shouldMoveFromAddOn ? { offerType: 'booklet' } : {}),
    },
  });

  const existingBO = await tx.bookletOffer.findUnique({
    where: { bookletId_offerId: { bookletId: booklet.id, offerId: offer.id } },
  });

  const bookletOffer = existingBO
    ? await tx.bookletOffer.update({
        where: { bookletId_offerId: { bookletId: booklet.id, offerId: offer.id } },
        data: { quantity },
      })
    : await tx.bookletOffer.create({
        data: { bookletId: booklet.id, offerId: offer.id, quantity },
      });

  if (offer.placeId) {
    const existingBP = await tx.bookletPlace.findUnique({
      where: {
        bookletId_placeId: {
          bookletId: booklet.id,
          placeId: offer.placeId,
        },
      },
    });
    if (!existingBP) {
      const lastBP = await tx.bookletPlace.findFirst({
        where: { bookletId: booklet.id },
        orderBy: { priority: 'desc' },
      });
      await tx.bookletPlace.create({
        data: {
          bookletId: booklet.id,
          placeId: offer.placeId,
          priority: (lastBP?.priority ?? 0) + 1,
        },
      });
    }
  }

  return bookletOffer;
}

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

    const [booklet, offer] = await Promise.all([
      prisma.booklet.findUnique({ where: { id: booklet_id } }),
      prisma.offer.findUnique({ where: { id: offer_id } }),
    ]);

    if (!booklet) {
      return res.status(404).json({ success: false, error: 'Booklet not found' });
    }

    if (!offer) {
      return res.status(404).json({ success: false, error: 'Offer not found' });
    }

    const bookletOffer = await prisma.$transaction((tx) =>
      linkOfferToBookletTx(tx, { booklet, offer, quantity, moveFromAddOn: offer.offerType === 'add_on' })
    );

    res.status(201).json({ success: true, message: 'Offer added to booklet', data: bookletOffer });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

export const moveOfferToBooklet = async (req, res) => {
  try {
    const { booklet_id, offer_id } = req.body;
    let quantity = parseInt(req.body.quantity, 10);
    if (!Number.isInteger(quantity) || quantity < 1) quantity = 1;
    if (quantity > 100) quantity = 100;

    if (!booklet_id || !offer_id) {
      return res.status(400).json({ success: false, error: 'Booklet ID and Offer ID are required' });
    }

    const [booklet, offer] = await Promise.all([
      prisma.booklet.findUnique({ where: { id: booklet_id } }),
      prisma.offer.findUnique({ where: { id: offer_id } }),
    ]);

    if (!booklet) {
      return res.status(404).json({ success: false, error: 'Booklet not found' });
    }

    if (!offer) {
      return res.status(404).json({ success: false, error: 'Offer not found' });
    }

    const bookletOffer = await prisma.$transaction((tx) =>
      linkOfferToBookletTx(tx, { booklet, offer, quantity, moveFromAddOn: true })
    );

    res.json({ success: true, message: 'Offer moved to booklet', data: bookletOffer });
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
