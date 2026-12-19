export interface PricedLineInput {
  unitPrice: number;
  quantity: number;
}

export interface OrderPricingBreakdown {
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  deliveryFee: number;
  totalAmount: number;
}

/**
 * Computes authoritative order totals in INR whole rupees on the server.
 * Never trusts client-supplied totals or discounts.
 */
export function calculateOrderTotals(
  lines: PricedLineInput[],
  discountPercent = 0,
  isDelivery = true,
): OrderPricingBreakdown {
  const subtotal = lines.reduce((sum, line) => {
    const qty = Math.max(0, Math.floor(line.quantity));
    const unit = Math.max(0, Math.round(line.unitPrice));
    return sum + unit * qty;
  }, 0);

  const boundedDiscount = Math.min(Math.max(discountPercent, 0), 75);
  const discountAmount = Math.round((subtotal * boundedDiscount) / 100);
  const taxable = Math.max(0, subtotal - discountAmount);
  const taxAmount = Math.round(taxable * 0.05); // 5% GST for restaurant food service
  const deliveryFee = isDelivery && subtotal > 0 ? (taxable >= 249 ? 0 : 18) : 0;
  const totalAmount = taxable + taxAmount + deliveryFee;

  return {
    subtotal,
    discountAmount,
    taxAmount,
    deliveryFee,
    totalAmount,
  };
}

/**
 * Rule-based BudgetBite recommendation scorer using real database prices, ratings, and prep time.
 */
export interface ScoreableFoodItem {
  id: number;
  price: number;
  discountedPrice: number | null;
  rating: string | number;
  prepTimeMins: number;
  dietaryType: string;
  isAvailable: boolean;
  offerLabel: string | null;
}

export function rankBudgetBiteItems<T extends ScoreableFoodItem>(
  items: T[],
  options: {
    budget: number;
    dietaryType?: string;
    sortBy?: 'recommended' | 'price' | 'rating' | 'eta';
  },
): Array<T & { effectivePrice: number; savings: number; matchScore: number }> {
  const filtered = items
    .filter((item) => item.isAvailable)
    .filter((item) => {
      if (!options.dietaryType || options.dietaryType === 'all') return true;
      if (options.dietaryType === 'veg') {
        return item.dietaryType === 'veg' || item.dietaryType === 'vegan' || item.dietaryType === 'jain';
      }
      return item.dietaryType === options.dietaryType;
    })
    .map((item) => {
      const effectivePrice = item.discountedPrice ?? item.price;
      const savings = Math.max(0, item.price - effectivePrice);
      const numericRating = Number(item.rating) || 4.0;
      const withinBudget = effectivePrice <= options.budget;
      const budgetHeadroom = options.budget > 0 ? (options.budget - effectivePrice) / options.budget : 0;
      const valueScore = withinBudget ? 40 + Math.min(20, budgetHeadroom * 25) : -30;
      const ratingScore = numericRating * 6;
      const speedScore = Math.max(0, 20 - item.prepTimeMins * 0.6);
      const offerBonus = savings > 0 ? 8 : 0;
      const matchScore = Math.round(Math.max(0, valueScore + ratingScore + speedScore + offerBonus));
      return { ...item, effectivePrice, savings, matchScore };
    })
    .filter((item) => item.effectivePrice <= options.budget);

  switch (options.sortBy) {
    case 'price':
      return filtered.sort((a, b) => a.effectivePrice - b.effectivePrice);
    case 'rating':
      return filtered.sort((a, b) => Number(b.rating) - Number(a.rating));
    case 'eta':
      return filtered.sort((a, b) => a.prepTimeMins - b.prepTimeMins);
    default:
      return filtered.sort((a, b) => b.matchScore - a.matchScore);
  }
}

/**
 * CampusFeast transparent demand-estimation algorithm.
 * Includes a 10% buffer for walk-ins / seconds on snacks and main servings.
 */
export interface EventEstimateInput {
  expectedAttendance: number;
  vegRatioPercent: number;
  budgetPerStudent: number;
  categories: string[];
}

export interface EventEstimateResult {
  estimatedQuantityBreakdown: Record<string, number>;
  estimatedTotalCost: number;
  calculationSummary: string;
}

export function estimateCampusFeastDemand(input: EventEstimateInput): EventEstimateResult {
  const attendance = Math.max(10, Math.min(10000, Math.floor(input.expectedAttendance)));
  const vegRatio = Math.max(0, Math.min(100, Math.round(input.vegRatioPercent)));
  const budget = Math.max(40, Math.round(input.budgetPerStudent));
  const bufferFactor = 1.1; // 10% planning buffer

  const totalPlatesWithBuffer = attendance + Math.ceil((attendance * 10) / 100);
  const vegMeals = Math.round((totalPlatesWithBuffer * vegRatio) / 100);
  const nonVegMeals = Math.max(0, totalPlatesWithBuffer - vegMeals);
  const beverageCups = Math.ceil(attendance * 1.25);
  const snackPortions = input.categories.some((c) => c.toLowerCase().includes('snack'))
    ? Math.ceil(attendance * 1.15)
    : 0;

  const estimatedTotalCost = Math.round(attendance * budget + (totalPlatesWithBuffer - attendance) * budget * 0.5);

  const breakdown: Record<string, number> = {
    vegMeals,
    nonVegMeals,
    beverageCups,
    backupBufferPlates: totalPlatesWithBuffer - attendance,
  };
  if (snackPortions > 0) {
    breakdown['snackPortions'] = snackPortions;
  }

  const calculationSummary = [
    `Attendance: ${attendance} students with a 10% serving buffer (${totalPlatesWithBuffer} meal plates total).`,
    `Dietary split: ${vegRatio}% Veg (${vegMeals} plates) / ${100 - vegRatio}% Non-Veg (${nonVegMeals} plates).`,
    `Beverages estimated at 1.25 cups/student (${beverageCups} cups).`,
    `Budget estimate: ${attendance} × ₹${budget} plus 50% marginal cost on ${totalPlatesWithBuffer - attendance} buffer plates = ₹${estimatedTotalCost.toLocaleString('en-IN')}.`,
  ].join(' ');

  return {
    estimatedQuantityBreakdown: breakdown,
    estimatedTotalCost,
    calculationSummary,
  };
}

/**
 * Evaluates whether a CrowdCrave group deal has reached its threshold.
 */
export function evaluateGroupDealStatus(params: {
  currentParticipants: number;
  minParticipants: number;
  restaurantApproved: boolean;
  expiresAt: Date;
  currentStatus: string;
  now?: Date;
}): 'requested' | 'approved' | 'active' | 'threshold_reached' | 'expired' | 'cancelled' {
  if (params.currentStatus === 'cancelled') return 'cancelled';
  const now = params.now ?? new Date();
  if (params.expiresAt.getTime() <= now.getTime()) return 'expired';
  if (!params.restaurantApproved) return 'requested';
  if (params.currentParticipants >= params.minParticipants) return 'threshold_reached';
  return 'active';
}

/**
 * Haversine distance in kilometers between two real GPS coordinates.
 */
export function haversineDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function estimateEtaMinutes(distanceKm: number, prepMinsRemaining = 0): number {
  // Campus courier average speed ~12 km/h (walking/bicycle/e-cart)
  const travelMins = Math.ceil((Math.max(0, distanceKm) / 12) * 60);
  return Math.max(2, travelMins + Math.max(0, prepMinsRemaining));
}
