import { roundMoney } from '../common/utils/money.js';

export interface DeliverySettingsValues {
  mileageKmPerLiter: number;
  operatingFactor: number;
  baseFare: number;
  minFare: number;
  roadDistanceFactor: number;
}

export interface Coordinates {
  latitude: number;
  longitude: number;
}

const EARTH_RADIUS_KM = 6371;

export function haversineKm(from: Coordinates, to: Coordinates): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(to.latitude - from.latitude);
  const dLon = toRad(to.longitude - from.longitude);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(from.latitude)) * Math.cos(toRad(to.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(a));
}

/**
 * The one delivery fee formula (Stage 2 section 4.1, unchanged):
 *   road km = straight-line km x roadDistanceFactor
 *   fee     = max(minFare, baseFare + road km / mileage x diesel price x operatingFactor)
 */
export function computeDeliveryFee(
  straightKm: number,
  dieselPricePerLiter: number,
  settings: DeliverySettingsValues,
): { fee: number; distanceKm: number } {
  const distanceKm = roundMoney(straightKm * settings.roadDistanceFactor);
  const fuelCost = (distanceKm / settings.mileageKmPerLiter) * dieselPricePerLiter;
  const fee = Math.max(settings.minFare, settings.baseFare + fuelCost * settings.operatingFactor);
  return { fee: roundMoney(fee), distanceKm };
}
