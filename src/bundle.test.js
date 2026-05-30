import { describe, it, expect } from 'vitest';
import { allFiles, resultFiles, resultZipName } from './bundle.js';

// Minimal result-shaped fixtures; data payloads are just markers here since
// allFiles only arranges paths, it doesn't transform the bytes.
function result(fileBase, pageName) {
  return {
    fileBase,
    pageName,
    png: `${pageName}-png`,
    svg: `${pageName}-svg`,
    svgz: `${pageName}-svgz`,
    xml: `${pageName}-xml`,
  };
}

describe('allFiles — "download all" zip layout (per-file folders)', () => {
  it('places one page under its file folder as 4 files', () => {
    const files = allFiles([result('DRAW', 'DRAW')]);
    expect(files).toEqual([
      { path: 'DRAW/DRAW.png', data: 'DRAW-png' },
      { path: 'DRAW/DRAW.svg', data: 'DRAW-svg' },
      { path: 'DRAW/DRAW.svgz', data: 'DRAW-svgz' },
      { path: 'DRAW/DRAW.xml', data: 'DRAW-xml' },
    ]);
  });
});

describe('resultFiles — single-result zip layout (flat, no folder)', () => {
  it('lays the 4 assets at the page name with no folder prefix', () => {
    const files = resultFiles(result('DRAW', 'DRAW_p2'));
    expect(files).toEqual([
      { path: 'DRAW_p2.png', data: 'DRAW_p2-png' },
      { path: 'DRAW_p2.svg', data: 'DRAW_p2-svg' },
      { path: 'DRAW_p2.svgz', data: 'DRAW_p2-svgz' },
      { path: 'DRAW_p2.xml', data: 'DRAW_p2-xml' },
    ]);
  });
});

describe('resultZipName — filename for a single-result download', () => {
  it('is the page name with a .zip extension', () => {
    expect(resultZipName(result('DRAW', 'DRAW_p2'))).toBe('DRAW_p2.zip');
  });
});
