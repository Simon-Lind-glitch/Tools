// Pure pagination helper. Slices items into a page, clamping the requested page
// into range and reporting the total page count. A size of 0 (or less) means
// "all on one page".

/**
 * @template T
 * @param {T[]} items
 * @param {number} page  requested 0-based page (clamped into range)
 * @param {number} size  items per page; <= 0 means all
 * @returns {{items: T[], page: number, pageCount: number, size: number, total: number}}
 */
export function paginate(items, page, size) {
  const total = items.length;
  if (!size || size <= 0) {
    return { items: items.slice(), page: 0, pageCount: 1, size: total, total };
  }
  const pageCount = Math.max(1, Math.ceil(total / size));
  const clamped = Math.min(Math.max(page, 0), pageCount - 1);
  const start = clamped * size;
  return { items: items.slice(start, start + size), page: clamped, pageCount, size, total };
}
