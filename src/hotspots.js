// Pure, side-effect-free conversion logic — the part that must match the legacy
// PyMuPDF tool (legacy/pdf_util.py). Kept free of PDF.js / DOM imports so it can
// be unit-tested in a plain Node environment.

export const DPI = 300;
export const SCALE = DPI / 72; // PDF user space is 72 DPI

/** Escape a string for safe use inside an XML attribute / text node. */
export function xmlEscape(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * A token is a hotspot iff it is all digits and shorter than 4 characters,
 * mirroring legacy: `l[4].isnumeric() and len(l[4]) < 4`.
 */
export function isHotspotToken(token) {
  return /^\d+$/.test(token) && token.length < 4;
}

/**
 * Convert PDF.js text items into numeric hotspots with bounding boxes in PNG
 * pixel coordinates (origin top-left, y-down), matching legacy scaled word boxes.
 *
 * PDF.js yields per-run items (not per-word like PyMuPDF), so a run holding
 * several space-separated tokens is split, allocating width proportionally by
 * character offset within the run — an approximation.
 *
 * @param {Array<{str:string, width:number, height:number, transform:number[]}>} items
 * @param {number} pageHeight  page height in PDF points (unscaled viewport)
 * @param {number} [scale]     points -> pixel factor (defaults to 300/72)
 * @returns {Array<{text:string,l:number,t:number,r:number,b:number}>}
 */
export function hotspotsFromItems(items, pageHeight, scale = SCALE) {
  const hotspots = [];

  for (const item of items) {
    const str = item.str;
    if (!str || !str.trim()) continue;

    const e = item.transform[4];
    const f = item.transform[5];
    const runWidth = item.width || Math.hypot(item.transform[0], item.transform[1]);
    const runHeight = item.height || Math.hypot(item.transform[2], item.transform[3]);
    const perChar = runWidth / Math.max(str.length, 1);

    const tokenRe = /\S+/g;
    let m;
    while ((m = tokenRe.exec(str)) !== null) {
      const token = m[0];
      if (!isHotspotToken(token)) continue;

      const startChar = m.index;
      const x0 = e + startChar * perChar;
      const x1 = x0 + token.length * perChar;
      // f is the text baseline; glyphs span baseline .. baseline+height (y-up),
      // which flips to (pageHeight - top) .. (pageHeight - baseline) in y-down.
      const yTop = pageHeight - (f + runHeight);
      const yBottom = pageHeight - f;

      hotspots.push({
        text: token,
        l: Math.round(x0 * scale),
        t: Math.round(yTop * scale),
        r: Math.round(x1 * scale),
        b: Math.round(yBottom * scale),
      });
    }
  }

  return hotspots;
}

/**
 * Build the hotspot XML document for one page. Follows the legacy `_create_xml`
 * format (same header, tab indentation, `ltrb="l;t;r;b"`) and adds the PNG pixel
 * dimensions as `width`/`height` attributes on the top-level `<drawing>`.
 */
export function buildXml(drawingName, pngSrc, hotspots, pngWidth, pngHeight) {
  let xml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<drawing name="${xmlEscape(drawingName)}" width="${pngWidth}" height="${pngHeight}">\n` +
    `\t<shapes>\n\t\t<page src="${xmlEscape(pngSrc)}">\n`;
  for (const h of hotspots) {
    xml += `\t\t\t<t ltrb="${h.l};${h.t};${h.r};${h.b}">${xmlEscape(h.text)}</t>\n`;
  }
  xml += `\t\t</page>\n\t</shapes>\n</drawing>`;
  return xml;
}
