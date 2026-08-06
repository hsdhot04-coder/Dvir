import { describe, it, expect, afterEach } from 'vitest';
import Dexie from 'dexie';
import { ExpenseDb } from './db';
import * as balances from './repositories/balances';
import * as goals from './repositories/goals';
import * as holdings from './repositories/holdings';
import * as accounts from './repositories/accounts';

let counter = 0;
const opened: Dexie[] = [];

afterEach(async () => {
  await Promise.all(opened.splice(0).map((d) => d.delete()));
});

/**
 * A database created with ONLY the v1 schema, exactly as a user who last opened
 * the app before this release has on disk. Written out by hand rather than by
 * reusing ExpenseDb, because ExpenseDb now declares v2 — opening it would
 * migrate immediately and there would be nothing left to test.
 */
function openV1(name: string): Dexie {
  const db = new Dexie(name);
  db.version(1).stores({
    accounts: 'id, name, type, archived, externalId',
    categories: 'id, parentId, kind, archived, sortOrder',
    transactions:
      'id, accountId, postedDate, categoryId, merchantKey, amountMinor, ' +
      'recurringSeriesId, importBatchId, deletedAt, *tags, ' +
      '&[accountId+dedupKey], [accountId+externalId], ' +
      '[accountId+postedDate], [categoryId+postedDate], [merchantKey+postedDate]',
    rules: 'id, priority, matchType, value, categoryId, enabled',
    budgets: 'id, categoryId, effectiveFrom, effectiveTo',
    budgetPeriods: 'id, budgetId, month',
    recurring: 'id, merchantKey, status, userState, nextExpectedDate, isSubscription',
    importProfiles: 'id, headerFingerprint, format, lastUsedAt',
    importBatches: 'id, accountId, importedAt, fileHash',
    alerts: 'id, kind, subjectId, month, createdAt, readAt, dismissedAt',
    settings: 'id',
  });
  opened.push(db);
  return db;
}

describe('version 1 → 2', () => {
  it('keeps the data that was already there', async () => {
    const name = `migrate-db-${counter++}`;

    const v1 = openV1(name);
    await v1.open();
    await v1.table('accounts').put({
      id: 'acc-1',
      name: 'Checking',
      type: 'checking',
      currency: 'USD',
      archived: false,
      createdAt: 1,
      updatedAt: 1,
    });
    await v1.close();

    const v2 = new ExpenseDb(name);
    opened.push(v2);
    await v2.open();

    expect(v2.verno).toBe(2);
    expect((await accounts.get('acc-1', v2))?.name).toBe('Checking');
  });

  /*
   * The point of the upgrade hook. Without it, every existing user's net-worth
   * chart opens empty even though the app already knew their balances — the
   * numbers were on the account row, just not in a store the series can read.
   */
  it('turns each account’s last reported balance into a snapshot', async () => {
    const name = `migrate-db-${counter++}`;

    const v1 = openV1(name);
    await v1.open();
    await v1.table('accounts').bulkPut([
      {
        id: 'acc-1',
        name: 'Checking',
        type: 'checking',
        currency: 'USD',
        balanceMinor: 250000,
        balanceAsOf: '2026-02-28',
        archived: false,
        createdAt: 1,
        updatedAt: 1,
      },
      // No balance was ever reported for this one, so there is nothing to carry.
      {
        id: 'acc-2',
        name: 'Cash',
        type: 'cash',
        currency: 'USD',
        archived: false,
        createdAt: 1,
        updatedAt: 1,
      },
    ]);
    await v1.close();

    const v2 = new ExpenseDb(name);
    opened.push(v2);
    await v2.open();

    const rows = await balances.list(v2);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: 'acc-1:2026-02-28',
      accountId: 'acc-1',
      asOf: '2026-02-28',
      balanceMinor: 250000,
    });
  });

  it('creates the new stores empty and usable', async () => {
    const name = `migrate-db-${counter++}`;
    const v1 = openV1(name);
    await v1.open();
    await v1.close();

    const v2 = new ExpenseDb(name);
    opened.push(v2);
    await v2.open();

    expect(await goals.list(v2)).toEqual([]);
    expect(await holdings.list(v2)).toEqual([]);

    await v2.accounts.put({
      id: 'acc-9',
      name: 'Savings',
      type: 'savings',
      currency: 'USD',
      archived: false,
      createdAt: 1,
      updatedAt: 1,
    });
    const goal = await goals.create(
      { name: 'Fund', kind: 'savings', targetMinor: 100000, accountIds: ['acc-9'] },
      v2,
    );
    expect((await goals.get(goal.id, v2))?.name).toBe('Fund');
  });
});

describe('balance snapshots', () => {
  async function fresh() {
    const db = new ExpenseDb(`snap-db-${counter++}`);
    opened.push(db);
    await db.open();
    await db.accounts.put({
      id: 'acc-1',
      name: 'Checking',
      type: 'checking',
      currency: 'USD',
      archived: false,
      createdAt: 1,
      updatedAt: 1,
    });
    return db;
  }

  // Same-day re-entry is a correction, not a second observation.
  it('replaces a same-day reading instead of stacking one', async () => {
    const db = await fresh();
    await balances.record({ accountId: 'acc-1', asOf: '2026-03-31', balanceMinor: 100000 }, db);
    await balances.record({ accountId: 'acc-1', asOf: '2026-03-31', balanceMinor: 120000 }, db);

    const rows = await balances.listForAccount('acc-1', db);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.balanceMinor).toBe(120000);
  });

  it('keeps the account’s convenience fields in step', async () => {
    const db = await fresh();
    await balances.record({ accountId: 'acc-1', asOf: '2026-03-31', balanceMinor: 100000 }, db);
    expect(await accounts.get('acc-1', db)).toMatchObject({
      balanceMinor: 100000,
      balanceAsOf: '2026-03-31',
    });
  });

  /*
   * Back-filling last month must not clobber the latest known figure — the
   * account row is "what it is now", not "the last thing typed".
   */
  it('does not let a back-filled balance overwrite a newer one', async () => {
    const db = await fresh();
    await balances.record({ accountId: 'acc-1', asOf: '2026-03-31', balanceMinor: 100000 }, db);
    await balances.record({ accountId: 'acc-1', asOf: '2026-01-31', balanceMinor: 5000 }, db);

    expect(await accounts.get('acc-1', db)).toMatchObject({
      balanceMinor: 100000,
      balanceAsOf: '2026-03-31',
    });
    expect(await balances.listForAccount('acc-1', db)).toHaveLength(2);
  });
});

describe('deleting an account', () => {
  it('takes its snapshots, holdings and goal membership with it', async () => {
    const db = new ExpenseDb(`cascade-db-${counter++}`);
    opened.push(db);
    await db.open();

    await db.accounts.bulkPut([
      { id: 'acc-1', name: 'A', type: 'savings', currency: 'USD', archived: false, createdAt: 1, updatedAt: 1 },
      { id: 'acc-2', name: 'B', type: 'savings', currency: 'USD', archived: false, createdAt: 1, updatedAt: 1 },
    ]);
    await balances.record({ accountId: 'acc-1', asOf: '2026-03-31', balanceMinor: 100000 }, db);
    await holdings.create(
      { accountId: 'acc-1', name: 'Fund', quantityMilli: 1000, priceMinor: 1000, priceAsOf: '2026-03-31' },
      db,
    );
    const goal = await goals.create(
      { name: 'Both', kind: 'savings', targetMinor: 100, accountIds: ['acc-1', 'acc-2'] },
      db,
    );

    expect(await accounts.remove('acc-1', db)).toBe('deleted');

    expect(await balances.listForAccount('acc-1', db)).toEqual([]);
    expect(await holdings.listForAccount('acc-1', db)).toEqual([]);
    expect((await goals.get(goal.id, db))?.accountIds).toEqual(['acc-2']);
  });
});
