import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { ExpenseDb } from './db';
import { ensureSeeded } from './seed';
import * as txns from './repositories/transactions';
import * as categories from './repositories/categories';
import * as accounts from './repositories/accounts';
import * as settings from './repositories/settings';
import { TRANSFER_ID, UNCATEGORIZED_ID } from '@/domain/types';

let db: ExpenseDb;
let counter = 0;

beforeEach(async () => {
  db = new ExpenseDb(`test-db-${counter++}`);
  await db.open();
  await ensureSeeded(db);
});

afterEach(async () => {
  await db.delete();
});

async function firstAccountId(): Promise<string> {
  const list = await accounts.listActive(db);
  return list[0]!.id;
}

describe('seed', () => {
  it('creates the reserved categories with stable ids', async () => {
    const all = await categories.list(db);
    expect(all.find((c) => c.id === UNCATEGORIZED_ID)).toBeDefined();
    expect(all.find((c) => c.id === TRANSFER_ID)?.kind).toBe('transfer');
  });

  it('creates a default account and points settings at it', async () => {
    const s = await settings.get(db);
    const account = await accounts.get(s.defaultAccountId!, db);
    expect(account).toBeDefined();
  });

  it('is idempotent — repeated calls do not duplicate anything', async () => {
    const before = await categories.list(db);
    await ensureSeeded(db);
    await ensureSeeded(db);
    const after = await categories.list(db);
    expect(after.length).toBe(before.length);
    expect(await db.accounts.count()).toBe(1);
  });

  it('restores a missing reserved category on a populated database', async () => {
    await db.categories.delete(UNCATEGORIZED_ID);
    await ensureSeeded(db);
    expect(await db.categories.get(UNCATEGORIZED_ID)).toBeDefined();
  });
});

describe('transactions repository', () => {
  it('creates a transaction with a derived merchant key and dedup key', async () => {
    const accountId = await firstAccountId();
    const t = await txns.create(
      {
        accountId,
        postedDate: '2026-03-15',
        amountMinor: -475,
        descriptionRaw: 'SQ *BLUE BOTTLE COFF SAN FRANCISCO CA',
      },
      db,
    );
    expect(t.merchantKey).toBe('BLUE BOTTLE COFFEE');
    expect(t.merchantName).toBe('Blue Bottle Coffee');
    expect(t.dedupKey).toBe('2026-03-15|-475|BLUE BOTTLE COFFEE|0');
    expect(t.categoryId).toBe(UNCATEGORIZED_ID);
    expect(t.categorySource).toBe('default');
  });

  it('allows two identical same-day charges by incrementing the ordinal', async () => {
    // Two real $4.75 coffees on the same day are not duplicates. The unique
    // [accountId+dedupKey] index would reject the second without the ordinal.
    const accountId = await firstAccountId();
    const input = {
      accountId,
      postedDate: '2026-03-15',
      amountMinor: -475,
      descriptionRaw: 'BLUE BOTTLE',
    };
    const a = await txns.create(input, db);
    const b = await txns.create(input, db);
    expect(a.dedupKey.endsWith('|0')).toBe(true);
    expect(b.dedupKey.endsWith('|1')).toBe(true);
    expect(await db.transactions.count()).toBe(2);
  });

  it('enforces dedup uniqueness at the storage layer', async () => {
    const accountId = await firstAccountId();
    const t = await txns.create(
      { accountId, postedDate: '2026-03-15', amountMinor: -475, descriptionRaw: 'BLUE BOTTLE' },
      db,
    );
    // Writing a second row with the same key must fail, so a pipeline bug
    // surfaces as an error rather than as silent duplicate rows.
    await expect(db.transactions.add({ ...t, id: 'other-id' })).rejects.toThrow();
  });

  it('scopes dedup per account — the same charge on two cards is two rows', async () => {
    const a = await firstAccountId();
    const second = await accounts.create({ name: 'Visa', type: 'credit' }, db);
    const base = { postedDate: '2026-03-15', amountMinor: -5000, descriptionRaw: 'TARGET' };
    await txns.create({ ...base, accountId: a }, db);
    await txns.create({ ...base, accountId: second.id }, db);
    expect(await db.transactions.count()).toBe(2);
  });

  it('marks a user category change as sticky', async () => {
    const accountId = await firstAccountId();
    const t = await txns.create(
      { accountId, postedDate: '2026-03-15', amountMinor: -475, descriptionRaw: 'BLUE BOTTLE' },
      db,
    );
    const groceries = (await categories.list(db)).find((c) => c.name === 'Groceries')!;
    await txns.setCategory(t.id, groceries.id, db);
    const updated = await txns.get(t.id, db);
    expect(updated?.categoryId).toBe(groceries.id);
    expect(updated?.categorySource).toBe('user');
  });

  it('soft-deletes, lists and restores from the trash', async () => {
    const accountId = await firstAccountId();
    const t = await txns.create(
      { accountId, postedDate: '2026-03-15', amountMinor: -475, descriptionRaw: 'BLUE BOTTLE' },
      db,
    );
    await txns.softDelete(t.id, db);

    expect(await txns.search({}, db)).toHaveLength(0);
    expect(await txns.listDeleted(db)).toHaveLength(1);
    expect(await txns.search({ includeDeleted: true }, db)).toHaveLength(1);

    await txns.restore(t.id, db);
    expect(await txns.search({}, db)).toHaveLength(1);
    expect(await txns.listDeleted(db)).toHaveLength(0);
  });

  it('keeps the merchant key in step when the description is edited', async () => {
    const accountId = await firstAccountId();
    const t = await txns.create(
      { accountId, postedDate: '2026-03-15', amountMinor: -475, descriptionRaw: 'BLUE BOTTLE' },
      db,
    );
    await txns.update(t.id, { descriptionRaw: 'STARBUCKS #123' }, db);
    expect((await txns.get(t.id, db))?.merchantKey).toBe('STARBUCKS');
  });
});

describe('transaction search', () => {
  beforeEach(async () => {
    const accountId = await firstAccountId();
    const rows = [
      { postedDate: '2026-01-05', amountMinor: -1000, descriptionRaw: 'KROGER' },
      { postedDate: '2026-02-10', amountMinor: -2500, descriptionRaw: 'TARGET' },
      { postedDate: '2026-02-20', amountMinor: 250000, descriptionRaw: 'NAVY FEDERAL DIRECT DEP' },
      { postedDate: '2026-03-01', amountMinor: -800, descriptionRaw: 'STARBUCKS' },
      { postedDate: '2026-03-15', amountMinor: -12000, descriptionRaw: 'AMAZON' },
    ];
    for (const r of rows) await txns.create({ accountId, ...r }, db);
  });

  it('filters by month', async () => {
    expect(await txns.search({ month: '2026-02' }, db)).toHaveLength(2);
    expect(await txns.search({ month: '2026-03' }, db)).toHaveLength(2);
  });

  it('filters by date range', async () => {
    const r = await txns.search({ from: '2026-02-01', to: '2026-03-05' }, db);
    expect(r).toHaveLength(3);
  });

  it('filters by direction', async () => {
    expect(await txns.search({ direction: 'in' }, db)).toHaveLength(1);
    expect(await txns.search({ direction: 'out' }, db)).toHaveLength(4);
  });

  it('filters by amount range', async () => {
    const r = await txns.search({ maxAmountMinor: -2000 }, db);
    expect(r.map((t) => t.descriptionRaw).sort()).toEqual(['AMAZON', 'TARGET']);
  });

  it('searches free text case-insensitively', async () => {
    expect(await txns.search({ search: 'amazon' }, db)).toHaveLength(1);
    expect(await txns.search({ search: 'starbucks' }, db)).toHaveLength(1);
    expect(await txns.search({ search: 'nothing here' }, db)).toHaveLength(0);
  });

  it('returns newest first', async () => {
    const r = await txns.search({}, db);
    expect(r[0]?.postedDate).toBe('2026-03-15');
    expect(r.at(-1)?.postedDate).toBe('2026-01-05');
  });

  it('honours a limit', async () => {
    expect(await txns.search({ limit: 2 }, db)).toHaveLength(2);
  });
});

describe('categories repository', () => {
  it('archives a category that is in use instead of deleting it', async () => {
    const accountId = await firstAccountId();
    const custom = await categories.create({ name: 'Hobbies' }, db);
    await txns.create(
      {
        accountId,
        postedDate: '2026-03-15',
        amountMinor: -1000,
        descriptionRaw: 'HOBBY SHOP',
        categoryId: custom.id,
      },
      db,
    );
    expect(await categories.remove(custom.id, db)).toBe('archived');
    expect((await categories.get(custom.id, db))?.archived).toBe(true);
  });

  it('deletes an unused category outright', async () => {
    const custom = await categories.create({ name: 'Temporary' }, db);
    expect(await categories.remove(custom.id, db)).toBe('deleted');
    expect(await categories.get(custom.id, db)).toBeUndefined();
  });

  it('refuses to remove the reserved categories', async () => {
    await expect(categories.remove(UNCATEGORIZED_ID, db)).rejects.toThrow();
    await expect(categories.remove(TRANSFER_ID, db)).rejects.toThrow();
  });

  it('inherits kind and colour from a parent', async () => {
    const parent = await categories.create({ name: 'Pets', color: '#123456' }, db);
    const child = await categories.create({ name: 'Vet', parentId: parent.id }, db);
    expect(child.color).toBe('#123456');
    expect(child.kind).toBe('expense');
  });

  it('rolls descendants up under a parent', async () => {
    const parent = await categories.create({ name: 'Pets' }, db);
    const child = await categories.create({ name: 'Vet', parentId: parent.id }, db);
    const all = await categories.list(db);
    expect(categories.withDescendants(all, parent.id).sort()).toEqual([parent.id, child.id].sort());
  });
});

describe('accounts repository', () => {
  it('archives an account holding transactions', async () => {
    const accountId = await firstAccountId();
    await txns.create(
      { accountId, postedDate: '2026-03-15', amountMinor: -100, descriptionRaw: 'X' },
      db,
    );
    expect(await accounts.remove(accountId, db)).toBe('archived');
  });

  it('finds an account by its provider external id', async () => {
    const created = await accounts.create({ name: 'NFCU Checking', externalId: 'acct-1234' }, db);
    expect((await accounts.findByExternalId('acct-1234', db))?.id).toBe(created.id);
  });
});

describe('settings repository', () => {
  it('reports days since the last export', async () => {
    const s = await settings.get(db);
    expect(settings.daysSinceExport(s)).toBeNull();
    const updated = await settings.update({ lastExportAt: Date.now() - 5 * 86_400_000 }, db);
    expect(settings.daysSinceExport(updated)).toBe(5);
  });
});
