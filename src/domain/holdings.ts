/**
 * Investment holdings. Pure.
 *
 * Two rules this module enforces, both of them about not overstating what the
 * app knows:
 *
 *   1. **Value is computed, never stored.** quantity × price, every time. A
 *      stored product would go stale the moment either factor changed.
 *   2. **There are no live prices.** This app has no network by design, so every
 *      price is one you typed on some date. Nothing here is called "market
 *      value", and `priceAsOf` travels with every figure so the UI can date it.
 */

import type { Holding, IsoDate, Minor } from './types';
import { diffDays, todayIso } from './dates';

/** Quantity is integer thousandths of a share. */
export const QUANTITY_SCALE = 1000;

export function parseQuantity(input: string): number | null {
  const trimmed = input.trim();
  if (trimmed === '') return null;
  if (!/^\d*\.?\d*$/.test(trimmed)) return null;

  /*
   * Parsed as a string, not via parseFloat × 1000.
   *
   * `parseFloat('0.007') * 1000` is 7.000000000000001. The same reason money is
   * parsed digit-wise: a float that is almost an integer is still not one, and
   * rounding it later hides which digit was lost.
   */
  const [whole = '', frac = ''] = trimmed.split('.');
  const milli = `${frac}000`.slice(0, 3);
  const value = Number(whole || '0') * QUANTITY_SCALE + Number(milli || '0');
  return Number.isFinite(value) ? value : null;
}

export function formatQuantity(quantityMilli: number): string {
  const whole = Math.trunc(quantityMilli / QUANTITY_SCALE);
  const frac = Math.abs(quantityMilli % QUANTITY_SCALE);
  if (frac === 0) return String(whole);
  return `${whole}.${String(frac).padStart(3, '0').replace(/0+$/, '')}`;
}

/**
 * Value of a position, in minor units.
 *
 * Rounded half-up at the end rather than per-factor: quantity is thousandths and
 * price is minor units, so the product is thousandths of a minor unit and
 * rounding early would compound across a portfolio.
 */
export function holdingValueMinor(holding: Pick<Holding, 'quantityMilli' | 'priceMinor'>): Minor {
  return Math.round((holding.quantityMilli * holding.priceMinor) / QUANTITY_SCALE);
}

export interface PortfolioTotals {
  valueMinor: Minor;
  /** Sum of cost bases, but only over holdings that have one. */
  costBasisMinor: Minor;
  /**
   * Gain against cost basis — null unless EVERY holding has a basis.
   *
   * A partial figure would compare the whole portfolio's value against part of
   * its cost and report a wildly overstated gain. Better to show nothing.
   */
  gainMinor: Minor | null;
  /** Oldest priceAsOf in the set: the portfolio is only as fresh as its stalest price. */
  asOf: IsoDate | null;
  count: number;
}

export function portfolioTotals(holdings: readonly Holding[]): PortfolioTotals {
  let valueMinor = 0;
  let costBasisMinor = 0;
  let withBasis = 0;
  let asOf: IsoDate | null = null;

  const live = holdings.filter((h) => !h.archived);

  for (const h of live) {
    valueMinor += holdingValueMinor(h);
    if (h.costBasisMinor !== undefined) {
      costBasisMinor += h.costBasisMinor;
      withBasis += 1;
    }
    if (asOf === null || h.priceAsOf < asOf) asOf = h.priceAsOf;
  }

  return {
    valueMinor,
    costBasisMinor,
    gainMinor: live.length > 0 && withBasis === live.length ? valueMinor - costBasisMinor : null,
    asOf,
    count: live.length,
  };
}

/** Days since the stalest price in the set, or null when there are none. */
export function priceAgeDays(holdings: readonly Holding[], today: IsoDate = todayIso()): number | null {
  const { asOf } = portfolioTotals(holdings);
  return asOf === null ? null : Math.max(0, diffDays(asOf, today));
}

/** Largest position first — the one ordering that answers "what am I exposed to". */
export function byValueDesc(a: Holding, b: Holding): number {
  return (
    holdingValueMinor(b) - holdingValueMinor(a) ||
    a.name.localeCompare(b.name) ||
    a.id.localeCompare(b.id)
  );
}
