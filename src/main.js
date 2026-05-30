// UI wiring for the Hotspot Tool web app: file selection, conversion fan-out,
// a result preview gallery (PNG + hotspot overlay), and zip downloads.

import JSZip from 'jszip';
import { convertPdf } from './convert.js';
import { wrapIndex } from './navigation.js';
import { mapLimit } from './pool.js';
import { paginate } from './paginate.js';
import {
  allFiles,
  resultFiles,
  resultZipName,
  filesForFile,
  fileZipName,
} from './bundle.js';
import './style.css';

const dropzone = document.getElementById('dropzone');
const fileInput = document.getElementById('fileInput');
const fileTable = document.getElementById('fileTable');
const fileTableBody = document.getElementById('fileTableBody');
const tableControls = document.getElementById('tableControls');
const pageSizeSelect = document.getElementById('pageSizeSelect');
const tablePager = document.getElementById('tablePager');
const pagePrevBtn = document.getElementById('pagePrevBtn');
const pageNextBtn = document.getElementById('pageNextBtn');
const pageInfo = document.getElementById('pageInfo');
const convertBtn = document.getElementById('convertBtn');
const clearBtn = document.getElementById('clearBtn');
const viewResultsBtn = document.getElementById('viewResultsBtn');
const actionBar = document.getElementById('actionBar');
const downloadAllMainBtn = document.getElementById('downloadAllMainBtn');
const progress = document.getElementById('progress');
const errorBox = document.getElementById('errorBox');
const errorText = document.getElementById('errorText');

const appEl = document.querySelector('.app');
const stage = document.getElementById('stage');
const inputPanel = document.getElementById('inputPanel');
const preview = document.getElementById('preview');
const backBtn = document.getElementById('backBtn');
const prevBtn = document.getElementById('prevBtn');
const nextBtn = document.getElementById('nextBtn');
const previewPrevBtn = document.getElementById('previewPrevBtn');
const previewNextBtn = document.getElementById('previewNextBtn');
const previewLabel = document.getElementById('previewLabel');
const previewNotice = document.getElementById('previewNotice');
const previewSlide = document.getElementById('previewSlide');
const previewImg = document.getElementById('previewImg');
const previewOverlay = document.getElementById('previewOverlay');
const downloadOneBtn = document.getElementById('downloadOneBtn');

/** @type {Array<{file:File, status:string, row:HTMLTableRowElement}>} */
let entries = [];

/** Flat list of PageResult objects across every converted file. */
let results = [];
let current = 0;
/** Object URL backing the currently-shown preview image (revoked on swap). */
let currentImgUrl = null;

/** File-table pagination state. pageSize 0 = show all. */
let pageSize = 10;
let tablePage = 0;

function setStatus(entry, status) {
  entry.status = status;
  if (entry.row) entry.row.querySelector('.status-cell').textContent = status;
}

/** Per-file progress fraction (0..1), painted as the row background fill. */
function setProgress(entry, fraction) {
  entry.progress = fraction;
  if (entry.row) entry.row.style.setProperty('--p', fraction);
}

/** Row lifecycle: 'pending' | 'processing' | 'done' | 'error' (colors the fill). */
function setState(entry, state) {
  entry.state = state;
  if (entry.row) {
    entry.row.classList.toggle('row--done', state === 'done');
    entry.row.classList.toggle('row--error', state === 'error');
  }
}

function fileBaseOf(entry) {
  return entry.file.name.replace(/\.pdf$/i, '');
}

function renderTable() {
  fileTableBody.replaceChildren();
  // Detach all row refs; only the rows on the current page get rebuilt below, so
  // off-page entries keep updating their stored state without touching the DOM.
  entries.forEach((e) => (e.row = null));

  const view = paginate(entries, tablePage, pageSize);
  tablePage = view.page;

  view.items.forEach((entry) => {
    const row = document.createElement('tr');
    const nameCell = document.createElement('td');
    nameCell.textContent = entry.file.name;
    nameCell.title = entry.file.name; // full name on hover when truncated
    const statusCell = document.createElement('td');
    statusCell.className = 'status-cell';
    statusCell.textContent = entry.status;

    const dlCell = document.createElement('td');
    const dlBtn = document.createElement('button');
    dlBtn.className = 'btn btn--sm';
    dlBtn.title = 'Download (zip)';
    dlBtn.innerHTML =
      '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">' +
      '<path d="M12 3v12m0 0 4-4m-4 4-4-4M5 21h14" /></svg>' +
      '<span class="btn__label">Download</span>';
    const fileBase = fileBaseOf(entry);
    dlBtn.disabled = !results.some((r) => r.fileBase === fileBase);
    dlBtn.addEventListener('click', () => downloadFile(fileBase));
    dlCell.append(dlBtn);

    row.append(nameCell, statusCell, dlCell);
    // Restore the progress fill / state so a table re-render doesn't reset it.
    row.style.setProperty('--p', entry.progress || 0);
    row.classList.toggle('row--done', entry.state === 'done');
    row.classList.toggle('row--error', entry.state === 'error');
    fileTableBody.append(row);
    entry.row = row;
  });
  fileTable.hidden = entries.length === 0;
  tableControls.hidden = entries.length === 0;
  tablePager.hidden = view.pageCount <= 1;
  pageInfo.textContent = `Page ${view.page + 1} of ${view.pageCount}`;
  pagePrevBtn.disabled = view.page === 0;
  pageNextBtn.disabled = view.page >= view.pageCount - 1;
  convertBtn.disabled = entries.length === 0;
  clearBtn.disabled = entries.length === 0;
  updateFooter();
  if (!inPreview()) fitStage();
}

/**
 * The footer persists across both views; its buttons swap by mode:
 *   upload  → [Clear]                       [Download all · Preview ▶ · Create hotspots]
 *   preview → [◀ Back to upload]  ◀ label ▶  [Download this · Download all]
 * Download all / Preview appear only once there are results.
 */
function updateFooter() {
  const has = results.length > 0;
  const preview = inPreview();
  actionBar.hidden = entries.length === 0; // visible in both modes while files exist

  // Left
  backBtn.hidden = !preview;
  clearBtn.hidden = preview;

  // Center — page navigation (preview only)
  prevBtn.hidden = !preview;
  nextBtn.hidden = !preview;

  // Right
  downloadOneBtn.hidden = !preview;
  downloadAllMainBtn.hidden = !has;
  viewResultsBtn.hidden = preview || !has;
  convertBtn.hidden = preview;
}

function addFiles(fileList) {
  const pdfs = Array.from(fileList).filter(
    (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name)
  );
  for (const file of pdfs) {
    entries.push({ file, status: 'Pending', state: 'pending', progress: 0, row: null });
  }
  renderTable();
}

function clearAll() {
  entries = [];
  results = [];
  current = 0;
  renderTable();
  showInput();
  if (currentImgUrl) {
    URL.revokeObjectURL(currentImgUrl);
    currentImgUrl = null;
  }
  progress.hidden = true;
  errorBox.hidden = true;
  errorText.textContent = '';
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// --- Stage (sliding panels) -------------------------------------------------

const inPreview = () => stage.classList.contains('stage--preview');

/** Size the stage to whichever panel is showing so the height animates too. */
function fitStage() {
  const panel = inPreview() ? preview : inputPanel;
  stage.style.height = `${panel.offsetHeight}px`;
}

function showPreview() {
  stage.classList.add('stage--preview');
  appEl.classList.add('app--preview'); // collapses the header
  updateFooter();
  fitStage();
}

function showInput() {
  stage.classList.remove('stage--preview');
  appEl.classList.remove('app--preview');
  updateFooter();
  fitStage();
}

// --- Preview ---------------------------------------------------------------

/** Draw the hotspot boxes for a result, positioned in % of the PNG pixel space
 *  so they scale with the displayed image at any size. */
function renderOverlay(result) {
  previewOverlay.replaceChildren();
  for (const h of result.hotspots) {
    const box = document.createElement('div');
    box.className = 'hotspot-box';
    box.style.left = `${(h.l / result.pngWidth) * 100}%`;
    box.style.top = `${(h.t / result.pngHeight) * 100}%`;
    box.style.width = `${((h.r - h.l) / result.pngWidth) * 100}%`;
    box.style.height = `${((h.b - h.t) / result.pngHeight) * 100}%`;

    const label = document.createElement('span');
    label.className = 'hotspot-box__label';
    label.textContent = h.text;
    box.append(label);
    previewOverlay.append(box);
  }
}

function showCurrent() {
  if (results.length === 0) return;
  const result = results[current];

  if (currentImgUrl) URL.revokeObjectURL(currentImgUrl);
  currentImgUrl = URL.createObjectURL(result.png);
  previewImg.src = currentImgUrl;

  renderOverlay(result);

  const pageInfo = result.totalPages > 1 ? ` — page ${result.pageNum}/${result.totalPages}` : '';
  previewLabel.textContent =
    `${current + 1} / ${results.length}: ${result.fileBase}${pageInfo} · ${result.hotspots.length} hotspots`;

  // Per-result warning (e.g. SVG missing) shown inline, scoped to this file.
  const warns = result.warnings || [];
  previewNotice.textContent = warns.length ? `⚠️ ${warns.join('; ')}` : '';
  previewNotice.hidden = warns.length === 0;

  const single = results.length <= 1;
  prevBtn.disabled = single;
  nextBtn.disabled = single;
  previewPrevBtn.disabled = single;
  previewNextBtn.disabled = single;

  // Height depends on the (async-loading) image; refit now and again on load.
  fitStage();
}

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let animating = false;

function step(delta) {
  if (results.length <= 1 || animating) return;

  if (reducedMotion) {
    current = wrapIndex(current + delta, results.length);
    showCurrent();
    return;
  }

  const dir = delta > 0 ? 1 : -1; // forward slides content out to the left
  const dist = 48;
  animating = true;

  // Phase 1: slide the current page out + fade.
  previewSlide.style.transition = 'transform 0.16s ease, opacity 0.16s ease';
  previewSlide.style.transform = `translateX(${-dir * dist}px)`;
  previewSlide.style.opacity = '0';

  setTimeout(() => {
    // Swap content while hidden, jump to the opposite side, then slide in.
    current = wrapIndex(current + delta, results.length);
    showCurrent();
    previewSlide.style.transition = 'none';
    previewSlide.style.transform = `translateX(${dir * dist}px)`;
    requestAnimationFrame(() => {
      previewSlide.style.transition = 'transform 0.2s ease, opacity 0.2s ease';
      previewSlide.style.transform = 'translateX(0)';
      previewSlide.style.opacity = '1';
      setTimeout(() => {
        animating = false;
      }, 200);
    });
  }, 160);
}

// --- Downloads -------------------------------------------------------------

async function zipAndDownload(fileList, filename) {
  const zip = new JSZip();
  for (const { path, data } of fileList) zip.file(path, data);
  const blob = await zip.generateAsync({ type: 'blob' });
  triggerDownload(blob, filename);
}

function downloadOne() {
  if (results.length === 0) return;
  const result = results[current];
  zipAndDownload(resultFiles(result), resultZipName(result));
}

function downloadAll() {
  if (results.length === 0) return;
  zipAndDownload(allFiles(results), 'hotspots.zip');
}

function downloadFile(fileBase) {
  const files = filesForFile(results, fileBase);
  if (files.length === 0) return;
  zipAndDownload(files, fileZipName(fileBase));
}

// --- Conversion ------------------------------------------------------------

async function run() {
  if (entries.length === 0) return;

  convertBtn.disabled = true;
  clearBtn.disabled = true;
  errorBox.hidden = true;
  errorText.textContent = '';
  progress.hidden = false;
  progress.value = 0;
  progress.max = entries.length;

  results = [];
  current = 0;
  const issues = [];

  // Process several files at once. The heavy SVG/canvas work still runs on the
  // main thread, but PDF parsing/text extraction (PDF.js worker) and gzip
  // overlap across files. Cap concurrency so memory (300-DPI canvases) stays sane.
  const concurrency = Math.min(4, navigator.hardwareConcurrency || 4);

  const perFile = await mapLimit(entries, concurrency, async (entry) => {
    setStatus(entry, 'Processing…');
    setState(entry, 'processing');
    setProgress(entry, 0);
    try {
      const { results: pageResults, warnings } = await convertPdf(
        entry.file,
        (fraction, label) => {
          setProgress(entry, fraction);
          setStatus(entry, `Processing… (${label})`);
        }
      );
      issues.push(...warnings);
      // A page that produced output but with a warning (e.g. missing SVG) is a
      // partial success, not a failure.
      setStatus(entry, warnings.length > 0 ? 'Done ⚠️' : 'Done ✔️');
      setProgress(entry, 1);
      setState(entry, 'done');
      progress.value += 1;
      return pageResults;
    } catch (err) {
      console.error(err);
      setStatus(entry, 'Error ❌');
      setProgress(entry, 1);
      setState(entry, 'error');
      issues.push(`${entry.file.name}: ${err?.stack || err}`);
      progress.value += 1;
      return [];
    }
  });

  // Flatten in file order (mapLimit preserves it) so the preview is ordered.
  results = perFile.flat();

  if (issues.length > 0) {
    errorText.textContent = issues.join('\n\n');
    errorBox.hidden = false;
  }

  // Re-render so each row's Download button reflects its now-available results.
  renderTable();
  updateFooter();

  // Stay on the upload view; prep the preview so the "Preview ▶" button is
  // ready, but let the user choose when to slide over.
  if (results.length > 0) showCurrent();

  convertBtn.disabled = false;
  clearBtn.disabled = false;
}

// --- Event wiring -----------------------------------------------------------

dropzone.addEventListener('click', () => fileInput.click());
dropzone.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    fileInput.click();
  }
});

fileInput.addEventListener('change', () => {
  addFiles(fileInput.files);
  fileInput.value = '';
});

['dragenter', 'dragover'].forEach((evt) =>
  dropzone.addEventListener(evt, (e) => {
    e.preventDefault();
    dropzone.classList.add('dropzone--active');
  })
);
['dragleave', 'drop'].forEach((evt) =>
  dropzone.addEventListener(evt, (e) => {
    e.preventDefault();
    dropzone.classList.remove('dropzone--active');
  })
);
dropzone.addEventListener('drop', (e) => {
  if (e.dataTransfer?.files) addFiles(e.dataTransfer.files);
});

convertBtn.addEventListener('click', run);
clearBtn.addEventListener('click', clearAll);

pageSizeSelect.addEventListener('change', () => {
  pageSize = parseInt(pageSizeSelect.value, 10) || 0;
  tablePage = 0;
  renderTable();
});
pagePrevBtn.addEventListener('click', () => {
  tablePage -= 1;
  renderTable();
});
pageNextBtn.addEventListener('click', () => {
  tablePage += 1;
  renderTable();
});

prevBtn.addEventListener('click', () => step(-1));
nextBtn.addEventListener('click', () => step(1));
previewPrevBtn.addEventListener('click', () => step(-1));
previewNextBtn.addEventListener('click', () => step(1));
// Arrow-key navigation when the preview is showing.
document.addEventListener('keydown', (e) => {
  if (!inPreview()) return;
  if (e.key === 'ArrowLeft') step(-1);
  else if (e.key === 'ArrowRight') step(1);
});

backBtn.addEventListener('click', showInput);
viewResultsBtn.addEventListener('click', showPreview);
downloadAllMainBtn.addEventListener('click', downloadAll);
downloadOneBtn.addEventListener('click', downloadOne);

// The preview image loads asynchronously; refit the stage once it has dimensions.
previewImg.addEventListener('load', () => {
  if (inPreview()) fitStage();
});

// Keep the stage height correct when the viewport (and thus panel height) changes.
window.addEventListener('resize', fitStage);

// Establish the initial stage height now (module scripts run after the DOM is
// parsed, so the input panel already has a measurable height) and again once
// fonts/images settle on full load.
fitStage();
window.addEventListener('load', fitStage);
