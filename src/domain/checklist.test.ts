import { describe, expect, it } from 'vitest';
import {
  categoriesFor,
  CHECKLIST_ITEMS,
  itemById,
  itemLabel,
  itemsFor,
  OTHER_ITEM_ID,
} from './checklist';

describe('checklist catalog', () => {
  it('has globally unique, stable-looking slug ids', () => {
    const ids = CHECKLIST_ITEMS.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9-]+$/);
  });

  it('gives every item a category and a label', () => {
    for (const item of CHECKLIST_ITEMS) {
      expect(item.category.length).toBeGreaterThan(0);
      expect(item.label.length).toBeGreaterThan(0);
    }
  });

  it('keeps the "Other" catch-all present on both unit kinds', () => {
    expect(itemsFor('power').some((i) => i.id === OTHER_ITEM_ID)).toBe(true);
    expect(itemsFor('trailer').some((i) => i.id === OTHER_ITEM_ID)).toBe(true);
  });

  it('excludes power-only items from the trailer walk-through and vice versa', () => {
    const trailer = itemsFor('trailer');
    expect(trailer.length).toBeGreaterThan(0);
    expect(trailer.some((i) => i.appliesTo === 'power')).toBe(false);
    expect(trailer.some((i) => i.id === 'brakes-trailer')).toBe(true);

    const power = itemsFor('power');
    expect(power.some((i) => i.appliesTo === 'trailer')).toBe(false);
    expect(power.some((i) => i.id === 'steering-mechanism')).toBe(true);
  });

  it('round-trips ids through itemById', () => {
    for (const item of CHECKLIST_ITEMS) {
      expect(itemById(item.id)).toBe(item);
    }
    expect(itemById('nope')).toBeUndefined();
  });

  it('labels unknown ids defensively instead of throwing', () => {
    expect(itemLabel('brakes-service')).toBe('Service brakes');
    expect(itemLabel('from-a-future-version')).toBe('Unknown item');
  });

  it('groups items by category preserving catalog order', () => {
    const groups = categoriesFor('power');
    expect(groups[0]!.category).toBe('Brakes');
    const flattened = groups.flatMap((g) => g.items.map((i) => i.id));
    expect(flattened).toEqual(itemsFor('power').map((i) => i.id));
    // No category appears twice.
    const names = groups.map((g) => g.category);
    expect(new Set(names).size).toBe(names.length);
  });
});
