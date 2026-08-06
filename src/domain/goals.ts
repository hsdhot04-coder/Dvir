/**
 * Goal progress. Pure, and computed on every read — never stored.
 *
 * Mirrors budgetProgress's shape deliberately, so the two read the same way in
 * the UI. Unlike a budget there is no monthly close to materialise, so there is
 * no GoalPeriod store: a goal's state is entirely a function of the balances it
 * points at, and storing a copy would just be a cache to get wrong.
 */

import type { Account, BalanceSnapshot, Goal, IsoDate, Minor } from './types';
import { balancesAsOf } from './accounts';
import { diffDays, todayIso } from './dates';

export interface GoalProgress {
  goal: Goal;
  /** Current amount saved, or amount already paid off. Floored at 0. */
  currentMinor: Minor;
  targetMinor: Minor;
  remainingMinor: Minor;
  /** 0..1, clamped. null when the target is 0 and a ratio would be undefined. */
  ratio: number | null;
  done: boolean;
  /** Accounts contributing that have no snapshot at all. */
  missingCount: number;
  /** Days until the target date; negative once it has passed. */
  daysLeft: number | null;
  /**
   * What you would have to put aside each month to land on the target date.
   * null when there is no date, when it has passed, or when the goal is done.
   */
  perMonthMinor: Minor | null;
}

/** Balance of a goal's accounts on a date, as the positive statement figure. */
function balanceOf(
  goal: Goal,
  accounts: readonly Account[],
  snapshots: readonly BalanceSnapshot[],
  asOf: IsoDate,
): { total: Minor; missing: number } {
  const latest = balancesAsOf(snapshots, asOf);
  const ids = new Set(goal.accountIds);
  let total = 0;
  let missing = 0;

  for (const account of accounts) {
    if (!ids.has(account.id)) continue;
    const snap = latest.get(account.id);
    if (!snap) {
      missing += 1;
      continue;
    }
    total += snap.balanceMinor;
  }
  return { total, missing };
}

export function goalProgress(
  goal: Goal,
  accounts: readonly Account[],
  snapshots: readonly BalanceSnapshot[],
  today: IsoDate = todayIso(),
): GoalProgress {
  const { total, missing } = balanceOf(goal, accounts, snapshots, today);

  /*
   * Savings counts up to the target; debt payoff counts the balance DOWN to it.
   *
   * Both are expressed as "how much of the job is done", so one progress bar
   * serves both and neither ever renders backwards. For a payoff, that means
   * measuring from where the debt started — without a starting point there is
   * no denominator, so it falls back to the target as the origin.
   */
  const currentMinor =
    goal.kind === 'savings'
      ? Math.max(0, total)
      : Math.max(0, (goal.startingMinor ?? total) - total);

  const targetMinor =
    goal.kind === 'savings'
      ? goal.targetMinor
      : Math.max(0, (goal.startingMinor ?? total) - goal.targetMinor);

  const remainingMinor = Math.max(0, targetMinor - currentMinor);
  const ratio = targetMinor === 0 ? null : Math.min(1, currentMinor / targetMinor);
  const done = targetMinor > 0 && currentMinor >= targetMinor;

  const daysLeft = goal.targetDate ? diffDays(today, goal.targetDate) : null;

  let perMonthMinor: Minor | null = null;
  if (!done && daysLeft !== null && daysLeft > 0 && remainingMinor > 0) {
    // Whole months remaining, floored at one: a target 10 days out asks for the
    // whole remainder now rather than reporting a suspiciously small monthly
    // figure.
    const months = Math.max(1, Math.round(daysLeft / 30.44));
    perMonthMinor = Math.ceil(remainingMinor / months);
  }

  return {
    goal,
    currentMinor,
    targetMinor,
    remainingMinor,
    ratio,
    done,
    missingCount: missing,
    daysLeft,
    perMonthMinor,
  };
}

/** Active goals first, then declared order. Finished goals sink to the bottom. */
export function byGoalOrder(a: GoalProgress, b: GoalProgress): number {
  return (
    Number(a.done) - Number(b.done) ||
    a.goal.sortOrder - b.goal.sortOrder ||
    a.goal.name.localeCompare(b.goal.name) ||
    a.goal.id.localeCompare(b.goal.id)
  );
}
