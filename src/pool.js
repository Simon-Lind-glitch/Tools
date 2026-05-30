// Bounded-concurrency async map. Runs at most `limit` workers at once, pulling
// the next item as each finishes, and returns results in input order.

/**
 * @template T, R
 * @param {T[]} items
 * @param {number} limit  max tasks in flight at once (>= 1)
 * @param {(item:T, index:number) => Promise<R>} worker
 * @returns {Promise<R[]>} results in the same order as `items`
 */
export async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;

  async function runner() {
    while (next < items.length) {
      const i = next++;
      results[i] = await worker(items[i], i);
    }
  }

  const count = Math.max(1, Math.min(limit, items.length));
  await Promise.all(Array.from({ length: count }, runner));
  return results;
}
