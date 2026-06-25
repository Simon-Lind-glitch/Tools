// Core PDF -> PNG + SVG + XML conversion, ported from the legacy PyMuPDF tool.
//
// Legacy behaviour we mirror (see pdf_util.py / image_util.py):
//   PNG  - page rendered at 300 DPI (scale = 300/72), saved as image/png.
//          Legacy also palette-quantized to 64 colors (PIL); not yet ported.
//   XML  - numeric callouts (str all-digits, length < 4) with bounding boxes
//          in PNG pixel coords, ltrb = "left;top;right;bottom".
//   SVG  - vector render at native scale (legacy used fitz.Identity), plus a
//          gzipped .svgz copy.
//
// Legacy multi-page bug (last page overwrites the rest) is fixed here by
// suffixing per-page output when a PDF has more than one page.

import * as pdfjsLib from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.js?url';

import { SCALE, hotspotsFromItems, buildXml } from './hotspots.js';
import { OutlineSVGGraphics } from './svgOutline.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

/** gzip a string in-browser via CompressionStream, returning a Uint8Array. */
async function gzip(str) {
  const cs = new CompressionStream('gzip');
  const writer = cs.writable.getWriter();
  writer.write(new TextEncoder().encode(str));
  writer.close();
  const buf = await new Response(cs.readable).arrayBuffer();
  return new Uint8Array(buf);
}

/**
 * Extract numeric hotspots from a page's text content. The numeric/bbox rules
 * live in hotspots.js (hotspotsFromItems) so they can be unit-tested in Node.
 *
 * @returns {Promise<Array<{text:string,l:number,t:number,r:number,b:number}>>}
 */
async function extractHotspots(page) {
  const textContent = await page.getTextContent();
  const pageHeight = page.getViewport({ scale: 1 }).height; // points, y-up origin
  return hotspotsFromItems(textContent.items, pageHeight);
}

/**
 * Render a page to a PNG at 300 DPI.
 * @returns {Promise<{blob:Blob, width:number, height:number}>} pixel dims match
 *   the hotspot bbox coordinate space, so the preview overlay can scale to them.
 */
async function renderPng(page) {
  const viewport = page.getViewport({ scale: SCALE });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const ctx = canvas.getContext('2d');
  await page.render({ canvasContext: ctx, viewport }).promise;
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  const { width, height } = canvas;
  // Free the backing store proactively (large drawings at 300 DPI are heavy).
  canvas.width = canvas.height = 0;
  if (!blob) {
    // Browsers silently return null from toBlob when the canvas exceeds their
    // max area (~268 MP in Chrome). A large-format drawing at 300 DPI can hit it.
    throw new Error(
      `PNG encode failed at ${width}×${height}px (${(width * height / 1e6).toFixed(0)} MP) ` +
        `— canvas likely exceeds the browser's max size.`
    );
  }
  return { blob, width, height };
}

/** Render a page to an SVG string at native (1:1) scale. */
async function renderSvg(page) {
  const viewport = page.getViewport({ scale: 1 });
  const opList = await page.getOperatorList();
  // OutlineSVGGraphics converts all text to vector <path> outlines (using the
  // font's own glyph data) instead of emitting <text> backed by a base64
  // @font-face subset. That subset font, with glyphs mapped through Private Use
  // Area codepoints, is what made downstream SVG rasterizers fail on preview
  // generation — outlines remove the font dependency entirely. It also emits
  // everything in the default SVG namespace (no svg: prefixes).
  //
  // forceDataSchema:true still inlines any *raster images* as base64 data URIs
  // instead of blob: URLs, which die once the SVG is saved/reopened.
  const svgGfx = new OutlineSVGGraphics(page.commonObjs, page.objs, /* forceDataSchema */ true);
  const svgElement = await svgGfx.getSVG(opList, viewport);
  return new XMLSerializer().serializeToString(svgElement);
}

/**
 * @typedef {Object} PageResult
 * @property {string} fileBase   source PDF name without extension
 * @property {string} pageName   per-page base name (suffixed when multi-page)
 * @property {number} pageNum
 * @property {number} totalPages
 * @property {Blob} png
 * @property {string} svg
 * @property {Uint8Array} svgz
 * @property {string} xml
 * @property {Array<{text:string,l:number,t:number,r:number,b:number}>} hotspots
 * @property {number} pngWidth   PNG pixel width (= hotspot coordinate space)
 * @property {number} pngHeight
 */

/**
 * Convert one PDF file into one result object per page.
 *
 * @param {File|Blob} file
 * @param {(msg:string)=>void} [onProgress] per-page status callback
 * @returns {Promise<{fileBase:string, results:PageResult[]}>}
 */
export async function convertPdf(file, onProgress) {
  const fileBase = (file.name || 'drawing').replace(/\.pdf$/i, '');
  const data = new Uint8Array(await file.arrayBuffer());
  // disableFontFace:true makes the worker emit per-glyph outline objects
  // ("<loadedName>_path_<char>") alongside the operator list. OutlineSVGGraphics
  // reads those via font.getPathGenerator to draw text as vector <path>s, so no
  // @font-face subset is embedded in the SVG. (It also stops PDF.js installing
  // FontFace objects in the document, which we don't need here.)
  //
  // fontExtraProperties exposes the embedded font binary on each font object;
  // OutlineSVGGraphics checks font.data to decide whether outline data exists
  // (and falls back to plain <text> for non-embedded fonts).
  //
  // isOffscreenCanvasSupported:false forces images to decode to raw pixel data
  // instead of ImageBitmaps. The deprecated SVG back-end only handles raw data
  // (ImageBitmap support was never implemented) and otherwise throws
  // "bytes is null" when encoding embedded rasters.
  const doc = await pdfjsLib.getDocument({
    data,
    disableFontFace: true,
    fontExtraProperties: true,
    isOffscreenCanvasSupported: false,
  }).promise;

  const results = [];
  const totalPages = doc.numPages;
  const multi = totalPages > 1;

  const warnings = [];

  // Progress is reported as a 0..1 fraction across all pages' steps so the UI
  // can show a per-file bar. ~4 steps/page: PNG, SVG, SVGZ, hotspots+XML.
  const STEPS_PER_PAGE = 4;
  const totalSteps = totalPages * STEPS_PER_PAGE || 1;
  let stepsDone = 0;
  const tick = (label) => onProgress?.(stepsDone / totalSteps, label);

  try {
    for (let n = 1; n <= totalPages; n++) {
      const label = `page ${n}/${totalPages}`;
      tick(label);
      const page = await doc.getPage(n);

      // Per-page name avoids the legacy bug where every page overwrote name.*
      const pageName = multi ? `${fileBase}_p${n}` : fileBase;

      const { blob: png, width: pngWidth, height: pngHeight } = await renderPng(page);
      stepsDone++;
      tick(label);

      // PDF.js's SVG back-end can throw on some embedded raster images. Don't let
      // that sink the whole page — keep the PNG + XML and just skip the SVG.
      let svg = null;
      let svgz = null;
      const pageWarnings = [];
      try {
        svg = await renderSvg(page);
      } catch (err) {
        pageWarnings.push(`SVG could not be generated (${err?.message || err})`);
      }
      warnings.push(...pageWarnings.map((w) => `${pageName}: ${w}`));
      stepsDone++;
      tick(label);

      if (svg != null) svgz = await gzip(svg);
      stepsDone++;
      tick(label);

      const hotspots = await extractHotspots(page);
      const xml = buildXml(pageName, `${pageName}.png`, hotspots, pngWidth, pngHeight);
      stepsDone++;
      tick(label);

      results.push({
        fileBase,
        pageName,
        pageNum: n,
        totalPages,
        png,
        svg,
        svgz,
        xml,
        hotspots,
        pngWidth,
        pngHeight,
        warnings: pageWarnings,
      });

      page.cleanup();
    }
  } finally {
    await doc.destroy();
  }

  return { fileBase, results, warnings };
}
