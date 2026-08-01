import { db as defaultDb, type ExpenseDb } from '../db';
import type { Category, Uuid } from '@/domain/types';
import { TRANSFER_ID, UNCATEGORIZED_ID } from '@/domain/types';
import { newId, now } from '@/lib/id';

export async function list(database: ExpenseDb = defaultDb): Promise<Category[]> {
  const rows = await database.categories.toArray();
  return rows.sort((a, b) => a.sortOrder - b.sortOrder);
}

export async function listActive(database: ExpenseDb = defaultDb): Promise<Category[]> {
  return (await list(database)).filter((c) => !c.archived);
}

export async function get(id: Uuid, database: ExpenseDb = defaultDb): Promise<Category | undefined> {
  return database.categories.get(id);
}

export interface NewCategoryInput {
  name: string;
  kind?: Category['kind'];
  parentId?: Uuid;
  color?: string;
  icon?: string;
}

export async function create(
  input: NewCategoryInput,
  database: ExpenseDb = defaultDb,
): Promise<Category> {
  const timestamp = now();
  const parent = input.parentId ? await get(input.parentId, database) : undefined;
  const maxOrder = (await database.categories.toArray()).reduce((m, c) => Math.max(m, c.sortOrder), 0);
  const category: Category = {
    id: newId(),
    name: input.name.trim(),
    parentId: input.parentId,
    kind: input.kind ?? parent?.kind ?? 'expense',
    color: input.color ?? parent?.color ?? '#64748b',
    icon: input.icon ?? parent?.icon,
    sortOrder: maxOrder + 1,
    isSystem: false,
    archived: false,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  await database.categories.add(category);
  return category;
}

export async function update(
  id: Uuid,
  changes: Partial<Category>,
  database: ExpenseDb = defaultDb,
): Promise<void> {
  await database.categories.update(id, { ...changes, updatedAt: now() });
}

/**
 * Archive rather than delete where the category is in use, so historical
 * transactions never end up pointing at a category that no longer exists.
 * The two reserved categories can only ever be archived, never removed.
 */
export async function remove(id: Uuid, database: ExpenseDb = defaultDb): Promise<'deleted' | 'archived'> {
  if (id === UNCATEGORIZED_ID || id === TRANSFER_ID) {
    throw new Error('The Uncategorized and Transfer categories cannot be removed.');
  }
  return database.transaction('rw', database.categories, database.transactions, database.budgets, async () => {
    const inUse = await database.transactions.where('categoryId').equals(id).count();
    const children = await database.categories.where('parentId').equals(id).count();
    const budgeted = await database.budgets.where('categoryId').equals(id).count();

    if (inUse > 0 || children > 0 || budgeted > 0) {
      await database.categories.update(id, { archived: true, updatedAt: now() });
      return 'archived' as const;
    }
    await database.categories.delete(id);
    return 'deleted' as const;
  });
}

/** A category plus every descendant id — budgets and charts roll children up. */
export function withDescendants(categories: readonly Category[], id: Uuid): Uuid[] {
  const ids = [id];
  for (const c of categories) if (c.parentId === id) ids.push(c.id);
  return ids;
}

/** Index for fast lookups in render paths. */
export function indexById(categories: readonly Category[]): Map<Uuid, Category> {
  return new Map(categories.map((c) => [c.id, c]));
}

/** Categories that participate in spend math — excludes transfers. */
export function spendCategoryIds(categories: readonly Category[]): Set<Uuid> {
  return new Set(categories.filter((c) => c.kind === 'expense').map((c) => c.id));
}

export async function reorder(orderedIds: Uuid[], database: ExpenseDb = defaultDb): Promise<void> {
  await database.transaction('rw', database.categories, async () => {
    const timestamp = now();
    for (let i = 0; i < orderedIds.length; i++) {
      await database.categories.update(orderedIds[i]!, { sortOrder: i, updatedAt: timestamp });
    }
  });
}
