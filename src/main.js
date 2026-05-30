// UI wiring for the Hotspot Tool web app: file selection, conversion fan-out,
// a result preview gallery (PNG + hotspot overlay), and zip downloads.

import JSZip from 'jszip';
import { convertPdf } from './convert.js';
import { wrapIndex } from './navigation.js';
import { allFiles, resultFiles, resultZipName } from './bundle.js';
import './style.css';

const dropzone = document.getElementById('dropzone');
const fileInput = document.getElementById('fileInput');
const fileTable = document.getElementById('fileTable');
const fileTableBody = document.getElementById('fileTableBody');
const convertBtn = document.getElementById('convertBtn');
const clearBtn = document.getElementById('clearBtn');
const progress = document.getElementById('progress');
const errorBox = document.getElementById('errorBox');
const errorText = document.getElementById('errorText');

const preview = document.getElementById('preview');
const prevBtn = document.getElementById('prevBtn');
const nextBtn = document.getElementById('nextBtn');
const previewLabel = document.getElementById('previewLabel');
const previewImg = document.getElementById('previewImg');
const previewOverlay = document.getElementById('previewOverlay');
const downloadOneBtn = document.getElementById('downloadOneBtn');
const downloadAllBtn = document.getElementById('downloadAllBtn');

/** @type {Array<{file:File, status:string, row:HTMLTableRowElement}>} */
let entries = [];

/** Flat list of PageResult objects across every converted file. */
let results = [];
let current = 0;
/** Object URL backing the currently-shown preview image (revoked on swap). */
let currentImgUrl = null;

function setStatus(entry, status) {
  entry.status = status;
  entry.row.querySelector('.status-cell').textContent = status;
}

function renderTable() {
  fileTableBody.replaceChildren();
  entries.forEach((entry) => {
    const row = document.createElement('tr');
    const nameCell = document.createElement('td');
    nameCell.textContent = entry.file.name;
    const statusCell = document.createElement('td');
    statusCell.className = 'status-cell';
    statusCell.textContent = entry.status;
    row.append(nameCell, statusCell);
    fileTableBody.append(row);
    entry.row = row;
  });
  fileTable.hidden = entries.length === 0;
  convertBtn.disabled = entries.length === 0;
  clearBtn.disabled = entries.length === 0;
}

function addFiles(fileList) {
  const pdfs = Array.from(fileList).filter(
    (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name)
  );
  for (const file of pdfs) {
    entries.push({ file, status: 'Pending', row: null });
  }
  renderTable();
}

function clearAll() {
  entries = [];
  results = [];
  current = 0;
  renderTable();
  preview.hidden = true;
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

  const single = results.length <= 1;
  prevBtn.disabled = single;
  nextBtn.disabled = single;
}

function step(delta) {
  current = wrapIndex(current + delta, results.length);
  showCurrent();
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

// --- Conversion ------------------------------------------------------------

async function run() {
  if (entries.length === 0) return;

  convertBtn.disabled = true;
  clearBtn.disabled = true;
  errorBox.hidden = true;
  errorText.textContent = '';
  preview.hidden = true;
  progress.hidden = false;
  progress.value = 0;
  progress.max = entries.length;

  results = [];
  current = 0;
  const errors = [];

  for (const entry of entries) {
    setStatus(entry, 'Processing…');
    try {
      const { results: pageResults } = await convertPdf(entry.file, (msg) =>
        setStatus(entry, `Processing… (${msg})`)
      );
      results.push(...pageResults);
      setStatus(entry, 'Done ✔️');
    } catch (err) {
      console.error(err);
      setStatus(entry, 'Error ❌');
      errors.push(`${entry.file.name}: ${err?.stack || err}`);
    }
    progress.value += 1;
  }

  if (errors.length > 0) {
    errorText.textContent = errors.join('\n\n');
    errorBox.hidden = false;
  }

  if (results.length > 0) {
    preview.hidden = false;
    showCurrent();
  }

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

prevBtn.addEventListener('click', () => step(-1));
nextBtn.addEventListener('click', () => step(1));
// Arrow-key navigation when the preview is visible.
document.addEventListener('keydown', (e) => {
  if (preview.hidden) return;
  if (e.key === 'ArrowLeft') step(-1);
  else if (e.key === 'ArrowRight') step(1);
});

downloadOneBtn.addEventListener('click', downloadOne);
downloadAllBtn.addEventListener('click', downloadAll);
