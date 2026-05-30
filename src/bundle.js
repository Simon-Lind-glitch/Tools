// Pure helpers that compute download contents from conversion results.
// No JSZip / DOM here so the path layout (which must mirror the legacy output
// structure) can be unit-tested in Node. The actual zipping/download lives in
// main.js.

// The four output assets per page, in legacy order, mapped to result fields.
const EXTS = [
  ['png', 'png'],
  ['svg', 'svg'],
  ['svgz', 'svgz'],
  ['xml', 'xml'],
];

/**
 * File list for the "download all" zip: every result's four assets, grouped
 * under a folder named after its source PDF (<fileBase>/<pageName>.<ext>).
 *
 * @param {Array<{fileBase:string, pageName:string, png:*, svg:*, svgz:*, xml:*}>} results
 * @returns {Array<{path:string, data:*}>}
 */
export function allFiles(results) {
  const files = [];
  for (const r of results) {
    for (const [field, ext] of EXTS) {
      if (r[field] == null) continue; // asset failed to generate (e.g. SVG)
      files.push({ path: `${r.fileBase}/${r.pageName}.${ext}`, data: r[field] });
    }
  }
  return files;
}

/**
 * File list for a single-result zip: the four assets at the page name, with no
 * folder prefix (the zip itself is named after the page — see resultZipName).
 *
 * @param {{pageName:string, png:*, svg:*, svgz:*, xml:*}} r
 * @returns {Array<{path:string, data:*}>}
 */
export function resultFiles(r) {
  return EXTS.filter(([field]) => r[field] != null).map(([field, ext]) => ({
    path: `${r.pageName}.${ext}`,
    data: r[field],
  }));
}

/** Download filename for a single result's zip. */
export function resultZipName(r) {
  return `${r.pageName}.zip`;
}

/**
 * File list for one source file's zip (a table-row download): every page of
 * that file, flat (page names are already unique across pages).
 *
 * @param {Array<{fileBase:string}>} results
 * @param {string} fileBase
 * @returns {Array<{path:string, data:*}>}
 */
export function filesForFile(results, fileBase) {
  return results.filter((r) => r.fileBase === fileBase).flatMap(resultFiles);
}

/** Download filename for a per-file zip. */
export function fileZipName(fileBase) {
  return `${fileBase}.zip`;
}
