import { describe, it, expect } from 'vitest';
import { allFiles, resultFiles, resultZipName, filesForFile, fileZipName } from './bundle.js';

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

describe('asset omission — outputs that failed to generate are skipped', () => {
  it('resultFiles skips svg/svgz when null (SVG generation failed)', () => {
    const r = { fileBase: 'A', pageName: 'A', png: 'A-png', svg: null, svgz: null, xml: 'A-xml' };
    expect(resultFiles(r)).toEqual([
      { path: 'A.png', data: 'A-png' },
      { path: 'A.xml', data: 'A-xml' },
    ]);
  });

  it('allFiles skips the null assets too', () => {
    const r = { fileBase: 'A', pageName: 'A', png: 'A-png', svg: null, svgz: null, xml: 'A-xml' };
    expect(allFiles([r])).toEqual([
      { path: 'A/A.png', data: 'A-png' },
      { path: 'A/A.xml', data: 'A-xml' },
    ]);
  });
});

describe('filesForFile — per-file (table row) download', () => {
  it('includes every page of the named file, flat, and excludes other files', () => {
    const results = [
      result('A', 'A_p1'),
      result('A', 'A_p2'),
      result('B', 'B'),
    ];
    const files = filesForFile(results, 'A');
    expect(files).toEqual([
      { path: 'A_p1.png', data: 'A_p1-png' },
      { path: 'A_p1.svg', data: 'A_p1-svg' },
      { path: 'A_p1.svgz', data: 'A_p1-svgz' },
      { path: 'A_p1.xml', data: 'A_p1-xml' },
      { path: 'A_p2.png', data: 'A_p2-png' },
      { path: 'A_p2.svg', data: 'A_p2-svg' },
      { path: 'A_p2.svgz', data: 'A_p2-svgz' },
      { path: 'A_p2.xml', data: 'A_p2-xml' },
    ]);
  });
});

describe('fileZipName — filename for a per-file download', () => {
  it('is the file base with a .zip extension', () => {
    expect(fileZipName('A')).toBe('A.zip');
  });
});
