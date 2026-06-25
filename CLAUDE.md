# CLAUDE.md

Guidance for working in this repo.

## What this is

**Hotspot Tool** — converts PDF technical drawings into web assets: a **PNG** raster,
an **SVG** vector, and an **XML** file of numeric "hotspots" (the short 1–3 digit
part-number callouts on the drawing, with bounding boxes).

The repo is mid-migration from a Windows desktop app to a browser app:

- **Legacy (reference):** Python + Tkinter desktop tool using PyMuPDF. Windows-only.
- **Target (in progress):** a fully client-side static web app (no server) that does the
  same conversion in-browser and is deployable free to GitHub Pages.

The legacy Python files are kept as the source of truth for the conversion behavior — match
their output when porting.

## Web app (target)

Stack: **Vite** + **PDF.js** (`pdfjs-dist` pinned to `3.11.174`, the last version that ships
the `SVGGraphics` SVG back-end) + **JSZip** for the download bundle. Pure client-side — PDFs
never leave the browser.

Pipeline mapping (browser ⟵ legacy):
- **PNG** — render page to canvas at 300 DPI (`scale = 300/72`), `canvas.toBlob('image/png')`.
  Legacy also palette-quantized to 64 colors (PIL); not yet ported.
- **SVG** — `OutlineSVGGraphics.getSVG(operatorList, viewport)` (a `SVGGraphics` subclass in
  `src/svgOutline.js`), serialized to string. All text is converted to vector `<path>`
  outlines instead of `<text>` backed by a base64 `@font-face` subset — the stock back-end's
  subset font (glyphs addressed through Private Use Area codepoints) made downstream SVG
  rasterizers fail on preview generation, and outlines drop the font dependency entirely. This
  requires `getDocument({ disableFontFace: true })` so the worker emits per-glyph outline data
  (`<loadedName>_path_<char>`) that `font.getPathGenerator` reads. Output is emitted in the
  default SVG namespace (no `svg:` prefixes). Legacy used `scour` to minify; the regex
  quote-escaping hack in `image_util.py` is not needed with `XMLSerializer` output.
- **XML hotspots** — `page.getTextContent()`; keep only tokens where `str` is all digits and
  length < 4; bbox in PNG pixel coords (`ltrb`). PDF.js gives per-run text items (not
  per-word like PyMuPDF's `get_text_words`), so multi-token runs are split with proportional
  widths — an approximation.

Output layout per file (mirrors legacy): `name/name.png`, `name/name.svg`, `name/name.svgz`,
`name/name.xml`, delivered as a single zip.

> Known legacy bug: multi-page PDFs overwrite the same `name.*` files each page (only the last
> page survives). The port fixes this — multi-page PDFs get per-page suffixes (`name_p1.*`,
> `name_p2.*`, …); single-page PDFs keep the plain `name.*` names.

### Web app source layout

- `src/hotspots.js` — **pure, side-effect-free** conversion rules (numeric token filter,
  bbox scaling, proportional run-splitting, XML serialization). No PDF.js/DOM imports, so it
  is unit-testable in Node. This is the module that must stay byte-compatible with the legacy
  Python; pin behavior here with tests before changing it.
- `src/convert.js` — PDF.js orchestration: render PNG (300 DPI), SVG (`OutlineSVGGraphics`,
  native scale) + gzipped svgz, and call `hotspotsFromItems` / `buildXml` from `hotspots.js`.
- `src/svgOutline.js` — `OutlineSVGGraphics`, a `SVGGraphics` subclass that draws text as
  vector `<path>` outlines (no embedded font) in the default SVG namespace. PDF.js-internal
  and DOM-bound, so verify in the browser rather than unit tests.
- `src/main.js` — UI wiring (dropzone, file table, progress, JSZip download bundle).
- `src/style.css` — styles, imported by `main.js`.

## Develop (inside the devcontainer)

`.devcontainer/devcontainer.json` provides Node 20 + GitHub CLI. After "Reopen in Container":

```bash
npm install      # runs automatically via postCreateCommand
npm run dev        # Vite dev server on :5173 (forwarded)
npm run build      # static build -> dist/
npm run preview    # serve the build on :4173
npm test           # Vitest, single run (CI)
npm run test:watch # Vitest in watch mode (TDD)
```

Testing is **Vitest**. The legacy-critical logic lives in `src/hotspots.js` and is covered by
`src/hotspots.test.js`. Work test-first: when changing conversion behavior, add/adjust a test
in `hotspots.test.js` first, then make it pass. PDF.js/DOM-bound code in `convert.js`/`main.js`
is not unit-tested — verify it in the browser via `npm run dev`.

## Deploy

GitHub Pages from `dist/` (Vite `base: './'` so it works under a project path). CI workflow
to be added under `.github/workflows/`.

## Legacy Python files (reference only — do not run on Linux)

Moved under `legacy/` as the source of truth for conversion behavior:
`legacy/main.py` (Tkinter entry), `legacy/gui_components.py` (GUI + `ProcessPoolExecutor`
fan-out), `legacy/pdf_util.py` (core conversion), `legacy/image_util.py` (PNG/SVG optimize),
`legacy/lang_util.py` (Windows-only language detection via `ctypes.windll`). `legacy/*.spec`
/ `legacy/build.bat` build a Windows `.exe` with PyInstaller; `legacy/theme/` is the Tkinter
Sun-Valley theme. The `*:Zone.Identifier` files are harmless Windows download-metadata clutter.
