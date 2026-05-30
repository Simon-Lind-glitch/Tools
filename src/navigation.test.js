import { describe, it, expect } from 'vitest';
import { wrapIndex } from './navigation.js';

describe('wrapIndex — arrow navigation through results', () => {
  it('wraps past the last result back to the first', () => {
    // 3 results, currently on the last (index 2), pressing "next" -> index 3
    expect(wrapIndex(3, 3)).toBe(0);
  });
});
