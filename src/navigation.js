// Index helpers for stepping through the results gallery with the ◀ ▶ arrows.

/** Wrap an index into [0, len) so navigation cycles past either end. */
export function wrapIndex(i, len) {
  return ((i % len) + len) % len;
}
