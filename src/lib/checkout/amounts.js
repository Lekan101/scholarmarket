/**
 * Exact checkout amount arithmetic in stroops.
 *
 * Stellar amounts have 7 decimal places (1 unit = 10^7 stroops). Doing
 * discount maths on JavaScript floats produces values such as
 * 8.099999999999998 that disagree with the amount actually paid, so amounts
 * are converted to integer stroops (BigInt) at the edge, discounted in basis
 * points, rounded once, and converted back to 7-decimal strings.
 *
 * Rounding rule: the discount is rounded half-up to the nearest stroop and the
 * discounted amount is the base minus that discount, so
 * discount + final === base holds exactly for every input.
 */

export const STROOPS_PER_UNIT = 10_000_000n;
export const BPS_PER_WHOLE = 10_000n;

const DECIMAL_PATTERN = /^\d+(\.\d{1,7})?$/;

/**
 * Convert a non-negative amount to integer stroops.
 *
 * Numbers are taken to 7 decimal places; strings must be plain decimals with
 * at most 7 fractional digits.
 *
 * @param {number | string} value
 * @returns {bigint}
 */
export function toStroops(value) {
  let text;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) {
      throw new Error(`Invalid amount: ${value}`);
    }
    text = value.toFixed(7);
  } else if (typeof value === 'string' && DECIMAL_PATTERN.test(value.trim())) {
    text = value.trim();
  } else {
    throw new Error(`Invalid amount: ${JSON.stringify(value)}`);
  }

  const [whole, fraction = ''] = text.split('.');
  return BigInt(whole) * STROOPS_PER_UNIT + BigInt(fraction.padEnd(7, '0'));
}

/**
 * Format integer stroops as a 7-decimal string, e.g. 81000000n → "8.1000000".
 *
 * @param {bigint} stroops
 * @returns {string}
 */
export function formatStroops(stroops) {
  if (typeof stroops !== 'bigint' || stroops < 0n) {
    throw new Error(`Invalid stroop amount: ${String(stroops)}`);
  }
  const whole = stroops / STROOPS_PER_UNIT;
  const fraction = stroops % STROOPS_PER_UNIT;
  return `${whole}.${String(fraction).padStart(7, '0')}`;
}

/**
 * Convert a discount percentage (e.g. 33.33) to whole basis points (3333),
 * clamped to [0, 10000].
 *
 * @param {number} percent
 * @returns {bigint}
 */
export function percentToBps(percent) {
  const value = Number(percent);
  if (!Number.isFinite(value) || value <= 0) return 0n;
  if (value >= 100) return BPS_PER_WHOLE;
  return BigInt(Math.round(value * 100));
}

/**
 * Apply a basis-point discount to a stroop amount.
 *
 * @param {bigint} baseStroops
 * @param {bigint} discountBps  0–10000
 * @returns {{ discountStroops: bigint, finalStroops: bigint }}
 */
export function applyDiscountBps(baseStroops, discountBps) {
  if (discountBps < 0n || discountBps > BPS_PER_WHOLE) {
    throw new Error(`Invalid discount: ${String(discountBps)} bps`);
  }
  // Half-up: floor((base × bps + 5000) / 10000).
  const discountStroops = (baseStroops * discountBps + BPS_PER_WHOLE / 2n) / BPS_PER_WHOLE;
  return { discountStroops, finalStroops: baseStroops - discountStroops };
}
