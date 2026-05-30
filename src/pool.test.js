import { describe, it, expect } from 'vitest';
import { mapLimit } from './pool.js';

describe('mapLimit — bounded-concurrency map', () => {
  it('maps every item and preserves input order', async () => {
    const out = await mapLimit([1, 2, 3, 4], 2, async (x) => x * 10);
    expect(out).toEqual([10, 20, 30, 40]);
  });

  it('runs at most `limit` workers concurrently, and reaches it', async () => {
    let active = 0;
    let max = 0;
    const worker = async () => {
      active++;
      max = Math.max(max, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
    };
    await mapLimit([1, 2, 3, 4, 5, 6], 2, worker);
    expect(max).toBe(2);
  });
});
