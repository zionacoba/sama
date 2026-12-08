// Application-layer commission bounds. The DB CHECK constraint
// organizers_commission_rate_bounds (0 to 0.20) stays wider on purpose as a
// defense-in-depth backstop; these constants are the operative policy.
export const COMMISSION_RATE_MIN_PERCENT = 1;
export const COMMISSION_RATE_MAX_PERCENT = 10;

// Stored as a decimal rate (0.05 = 5%), matching organizers.commission_rate.
export const DEFAULT_COMMISSION_RATE = 0.05;

// Admin rate inputs move in half-percent steps (2.5%, 7.5%).
export const COMMISSION_RATE_STEP_PERCENT = 0.5;

/**
 * Convert a stored decimal rate to a percent for display and form inputs,
 * kept to 2 decimal places and never rounded to a whole number
 * (0.025 -> 2.5, 0.07 -> 7 without float noise).
 */
export function commissionRateToPercent(rate: number): number {
  return Math.round(rate * 10000) / 100;
}

/**
 * Parse a commission rate expressed in whole-percent units (e.g. 4 means 4%).
 *
 * Accepts finite numbers and non-empty numeric strings (form values arrive as
 * strings). Everything else (null, undefined, empty or non-numeric strings,
 * booleans, objects, NaN, Infinity) returns null, as does any value outside
 * [COMMISSION_RATE_MIN_PERCENT, COMMISSION_RATE_MAX_PERCENT]. Decimal percents
 * inside the bounds (e.g. 7.5) are accepted and returned unchanged.
 */
export function parseCommissionRatePercent(raw: unknown): number | null {
  let value: number;
  if (typeof raw === "number") {
    value = raw;
  } else if (typeof raw === "string" && raw.trim() !== "") {
    value = Number(raw);
  } else {
    return null;
  }
  if (!Number.isFinite(value)) return null;
  if (value < COMMISSION_RATE_MIN_PERCENT || value > COMMISSION_RATE_MAX_PERCENT) return null;
  return value;
}

/**
 * Resolve the commission rate to persist on a new booking from the organizer
 * fetch result. Booking creation must fail loudly when the rate cannot be
 * determined, so there is deliberately no default here: a fetch error or a
 * missing rate returns a failure the caller must surface, never a fallback.
 */
export function resolveBookingCommissionRate(
  organizer: { commission_rate: unknown } | null,
  fetchError: unknown,
): { rate: number } | { failure: "fetch-error" | "missing-rate" } {
  if (fetchError != null) return { failure: "fetch-error" };
  if (organizer == null || organizer.commission_rate == null) return { failure: "missing-rate" };
  return { rate: Number(organizer.commission_rate) };
}
