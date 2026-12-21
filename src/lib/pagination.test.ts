import { describe, expect, it } from 'vitest';
import { paginate } from './pagination';

describe('paginate', () => {
  const items = Array.from({ length: 10 }, (_, index) => index + 1);

  it('slices the requested page', () => {
    expect(paginate(items, 4, 0)).toMatchObject({ page: 0, totalPages: 3, pageSize: 4 });
    expect(paginate(items, 4, 0).items).toEqual([1, 2, 3, 4]);
    expect(paginate(items, 4, 1).items).toEqual([5, 6, 7, 8]);
    expect(paginate(items, 4, 2).items).toEqual([9, 10]);
  });

  it('clamps out-of-range and non-finite page numbers', () => {
    expect(paginate(items, 4, 99).page).toBe(2);
    expect(paginate(items, 4, -3).page).toBe(0);
    expect(paginate(items, 4, Number.NaN).page).toBe(0);
  });

  it('returns one empty page for no items', () => {
    const empty = paginate([], 35, 0);
    expect(empty).toMatchObject({ page: 0, totalPages: 1, items: [] });
  });

  it('treats invalid page sizes defensively', () => {
    expect(paginate(items, 0, 0).pageSize).toBe(1);
    expect(paginate(items, 2.9, 0).pageSize).toBe(2);
    expect(paginate(items, 2.9, 1).items).toEqual([3, 4]);
  });

  it('shrinks page count and clamps when the page size grows', () => {
    const grown = paginate(items, 8, 2);
    expect(grown.page).toBe(1);
    expect(grown.totalPages).toBe(2);
    expect(grown.items).toEqual([9, 10]);
  });
});
