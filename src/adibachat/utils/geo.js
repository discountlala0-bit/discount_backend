const EARTH_RADIUS_KM = 6371;

export function parseCoords(query = {}) {
  const lat = Number(query.lat ?? query.latitude);
  const lng = Number(query.lng ?? query.longitude);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return null;
  }
  if (lat === 0 && lng === 0) return null;
  return { lat, lng };
}

export function hasValidShopCoords(shop) {
  const sLat = Number(shop?.latitude);
  const sLng = Number(shop?.longitude);
  return (
    shop?.latitude != null &&
    shop?.longitude != null &&
    Number.isFinite(sLat) &&
    Number.isFinite(sLng) &&
    !(sLat === 0 && sLng === 0)
  );
}

export function haversineDistanceKm(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_KM * c * 10) / 10;
}

export function computeShopDistanceKm(shop, userCoords, fallbackKm = 0.6) {
  if (userCoords) {
    if (!hasValidShopCoords(shop)) return 9999;
    return haversineDistanceKm(
      userCoords.lat,
      userCoords.lng,
      Number(shop.latitude),
      Number(shop.longitude),
    );
  }
  const num = parseFloat(String(shop?.distance || fallbackKm).replace(/[^0-9.]/g, ''));
  return Number.isFinite(num) ? Math.round(num * 10) / 10 : fallbackKm;
}

/**
 * Builds a lookup map of plan identifiers (`planId` lowercase + `_id`) to `radiusKm`.
 * Includes inactive plans so shops already subscribed to an archived/hidden plan
 * keep their plan's visibility radius cleanly.
 */
export function buildPlanRadiusMap(plans = []) {
  const map = new Map();
  let defaultFreeRadius = 3;
  for (const p of plans) {
    const r = Number(p?.radiusKm);
    const validR = Number.isFinite(r) && r > 0 ? r : 3;
    if (p?.isFree || String(p?.planId || '').trim().toLowerCase() === 'free') {
      defaultFreeRadius = validR;
    }
    if (p?.planId) {
      map.set(String(p.planId).trim().toLowerCase(), validR);
    }
    if (p?._id) {
      map.set(p._id.toString().toLowerCase(), validR);
    }
  }
  if (!map.has('free')) map.set('free', defaultFreeRadius);
  return map;
}

/**
 * Evaluates shop distance and strict visibility against its subscription plan's radiusKm.
 * When `userCoords` is available, shops without valid coordinates are excluded (`withinPlanRadius: false`)
 * so out-of-city shops cannot leak into another city's feed.
 */
export function evaluateShopRadius(shop, planRadiusByPlanId, userCoords) {
  const planKey = String(shop?.plan || 'free').trim().toLowerCase();
  const visibleWithinKm =
    planRadiusByPlanId.get(planKey) ?? planRadiusByPlanId.get('free') ?? 3;
  const distanceKm = computeShopDistanceKm(shop, userCoords);
  if (!userCoords) {
    return { distanceKm, visibleWithinKm, withinPlanRadius: true };
  }
  if (!hasValidShopCoords(shop)) {
    return { distanceKm: 9999, visibleWithinKm, withinPlanRadius: false };
  }
  return {
    distanceKm,
    visibleWithinKm,
    withinPlanRadius: distanceKm <= visibleWithinKm,
  };
}
