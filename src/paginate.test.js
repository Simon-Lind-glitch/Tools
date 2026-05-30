import { describe, it, expect } from 'vitest';
import { paginate } from './paginate.js';

const items = Array.from({ length: 23 }, (_, i) => i);

describe('paginate', () => {
  it('returns the slice for the requested page plus the page count', () => {
    const r = paginate(items, 1, 10);
    expect(r.items).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
    expect(r.pageCount).toBe(3);
    expect(r.page).toBe(1);
  });

  it('clamps an out-of-range page to the last page', () => {
    const r = paginate(items, 99, 10);
    expect(r.page).toBe(2);
    expect(r.items).toEqual([20, 21, 22]);
  });

  it('treats size <= 0 as "all on one page"', () => {
    const r = paginate(items, 0, 0);
    expect(r.items).toHaveLength(23);
    expect(r.pageCount).toBe(1);
    expect(r.size).toBe(23);
  });

  it('reports a single page for an empty list', () => {
    const r = paginate([], 0, 10);
    expect(r.items).toEqual([]);
    expect(r.pageCount).toBe(1);
    expect(r.page).toBe(0);
  });
});
