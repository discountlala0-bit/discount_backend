export function placeBelongsToCity(place, cityId) {
  if (!place || !cityId) return false;
  if (place.cityId === cityId) return true;
  return Array.isArray(place.placeCities)
    ? place.placeCities.some((pc) => pc.cityId === cityId)
    : false;
}
