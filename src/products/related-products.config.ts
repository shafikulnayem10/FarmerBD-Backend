import { ProductStatus } from '../common/enums/product-status.enum.js';

/**
 * Rule weights for GET /products/:id/related (Stage 2 section 7.4). Change a
 * weight here and both the SQL and the unit-tested scorer follow.
 */
export const RELATED_RULES = {
  sameCategory: 3,
  sameFirstWord: 2,
  sameFarmerDistrict: 1,
  priceWithinBand: 1,
  inStock: 1,
  priceBand: 0.25,
  minScore: 3,
  defaultLimit: 8,
  maxLimit: 12,
} as const;

export interface RelatedCandidate {
  categoryId: string;
  name: string;
  farmerDistrict: string | null;
  unit: string;
  pricePerUnit: number;
  status: ProductStatus;
}

export function firstWord(name: string): string {
  return name.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
}

/** Pure version of the SQL score, used by unit tests and documentation. */
export function relatedScore(base: RelatedCandidate, candidate: RelatedCandidate): number {
  let score = 0;
  if (candidate.categoryId === base.categoryId) score += RELATED_RULES.sameCategory;
  if (firstWord(candidate.name) !== '' && firstWord(candidate.name) === firstWord(base.name)) {
    score += RELATED_RULES.sameFirstWord;
  }
  if (base.farmerDistrict && candidate.farmerDistrict === base.farmerDistrict) {
    score += RELATED_RULES.sameFarmerDistrict;
  }
  const low = base.pricePerUnit * (1 - RELATED_RULES.priceBand);
  const high = base.pricePerUnit * (1 + RELATED_RULES.priceBand);
  if (candidate.unit === base.unit && candidate.pricePerUnit >= low && candidate.pricePerUnit <= high) {
    score += RELATED_RULES.priceWithinBand;
  }
  if (candidate.status === ProductStatus.ACTIVE) score += RELATED_RULES.inStock;
  return score;
}
