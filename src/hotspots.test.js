import { describe, it, expect } from 'vitest';
import {
  SCALE,
  xmlEscape,
  isHotspotToken,
  hotspotsFromItems,
  buildXml,
} from './hotspots.js';

// A PDF.js-shaped text item. transform is [a, b, c, d, e, f]; e,f is the
// baseline origin in PDF points (y-up from the page bottom).
function item(str, { x = 0, baseline = 0, width = 10, height = 12 } = {}) {
  return { str, width, height, transform: [1, 0, 0, 1, x, baseline] };
}

describe('isHotspotToken — legacy rule: all digits AND length < 4', () => {
  it('accepts 1–3 digit numbers', () => {
    expect(isHotspotToken('1')).toBe(true);
    expect(isHotspotToken('42')).toBe(true);
    expect(isHotspotToken('123')).toBe(true);
  });

  it('rejects 4+ digit numbers', () => {
    expect(isHotspotToken('1234')).toBe(false);
  });

  it('rejects non-numeric tokens', () => {
    expect(isHotspotToken('12a')).toBe(false);
    expect(isHotspotToken('A1')).toBe(false);
    expect(isHotspotToken('')).toBe(false);
    expect(isHotspotToken('1.5')).toBe(false);
    expect(isHotspotToken('-3')).toBe(false);
  });
});

describe('hotspotsFromItems — filtering', () => {
  const pageHeight = 100;

  it('keeps only numeric, <4-digit tokens', () => {
    const items = [
      item('12'),
      item('9999'),
      item('NOTE'),
      item('7'),
    ];
    const result = hotspotsFromItems(items, pageHeight);
    expect(result.map((h) => h.text)).toEqual(['12', '7']);
  });

  it('ignores empty / whitespace-only runs', () => {
    expect(hotspotsFromItems([item(''), item('   ')], pageHeight)).toEqual([]);
  });
});

describe('hotspotsFromItems — bbox scaling (matches legacy multiplication_factor)', () => {
  it('scales PDF points to 300-DPI pixels with y flipped to top-left origin', () => {
    // token "12" at x=10, baseline=20, width=10, height=12 on a 100pt-tall page.
    const [h] = hotspotsFromItems([item('12', { x: 10, baseline: 20, width: 10, height: 12 })], 100);
    // y-up box: left=10, right=20, bottom(baseline)=20, top=20+12=32
    // y-down: top = 100-32 = 68, bottom = 100-20 = 80
    expect(h).toEqual({
      text: '12',
      l: Math.round(10 * SCALE),
      r: Math.round(20 * SCALE),
      t: Math.round(68 * SCALE),
      b: Math.round(80 * SCALE),
    });
  });

  it('SCALE is the legacy 300/72 factor', () => {
    expect(SCALE).toBeCloseTo(300 / 72, 10);
  });
});

describe('hotspotsFromItems — proportional split of multi-token runs', () => {
  it('splits a run into per-token boxes by character offset', () => {
    // "12 7" : 4 chars, width 40 => perChar = 10. "12" at chars 0-1, "7" at char 3.
    const result = hotspotsFromItems(
      [item('12 7', { x: 0, baseline: 0, width: 40, height: 12 })],
      100
    );
    expect(result.map((h) => h.text)).toEqual(['12', '7']);
    // "12": x0 = 0, x1 = 2*10 = 20
    expect(result[0].l).toBe(Math.round(0 * SCALE));
    expect(result[0].r).toBe(Math.round(20 * SCALE));
    // "7": starts at char index 3 => x0 = 30, x1 = 40
    expect(result[1].l).toBe(Math.round(30 * SCALE));
    expect(result[1].r).toBe(Math.round(40 * SCALE));
  });
});

describe('xmlEscape', () => {
  it('escapes XML-significant characters', () => {
    expect(xmlEscape('a&b<c>d"e')).toBe('a&amp;b&lt;c&gt;d&quot;e');
  });
});

describe('buildXml — legacy format plus PNG pixel dimensions', () => {
  it('matches the legacy header/indentation/ltrb and carries width+height on <drawing>', () => {
    const xml = buildXml(
      'DRAW',
      'DRAW.png',
      [
        { text: '12', l: 1, t: 2, r: 3, b: 4 },
        { text: '7', l: 5, t: 6, r: 7, b: 8 },
      ],
      2480,
      3508
    );
    const expected =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<drawing name="DRAW" width="2480" height="3508">\n\t<shapes>\n\t\t<page src="DRAW.png">\n' +
      '\t\t\t<t ltrb="1;2;3;4">12</t>\n' +
      '\t\t\t<t ltrb="5;6;7;8">7</t>\n' +
      '\t\t</page>\n\t</shapes>\n</drawing>';
    expect(xml).toBe(expected);
  });

  it('escapes the drawing name', () => {
    const xml = buildXml('A&B', 'a.png', [], 100, 200);
    expect(xml).toContain('<drawing name="A&amp;B" width="100" height="200">');
  });
});
