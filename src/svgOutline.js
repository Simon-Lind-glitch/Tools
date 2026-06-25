// Text-as-outline SVG back-end.
//
// PDF.js's stock SVGGraphics renders text as <text>/<tspan> elements backed by
// an @font-face rule that base64-embeds the subset OpenType font, with every
// glyph addressed through a Private Use Area codepoint. Many SVG rasterizers
// (preview/thumbnail generators in particular) choke on those embedded subset
// fonts and drop or mangle the text. PyMuPDF could sidestep this with
// text_as_path=True; the PDF.js SVG back-end has no such option, so we add one.
//
// This subclass overrides showText to convert each glyph to a <path> using the
// font's own outline data (font.getPathGenerator), so the result is pure vector
// geometry with no font dependency at all — the @font-face block is gone. It
// also routes element creation through a factory that drops the "svg:" prefix,
// so the whole document lives in the default SVG namespace.
//
// Requirements on the caller (see convert.js):
//   - getDocument({ disableFontFace: true }) so the worker emits the per-glyph
//     "<loadedName>_path_<char>" outline objects that getPathGenerator reads.
//   - embedFonts stays false (the default) so no @font-face rule is written.

import * as pdfjsLib from 'pdfjs-dist';

const SVG_NS = 'http://www.w3.org/2000/svg';

// SVGGraphics talks to its factory via create()/createElement(). This one is a
// drop-in that builds every node in the default namespace (no "svg:" prefix),
// so XMLSerializer emits <g>/<path>/… with a single xmlns on the root instead
// of an xmlns:svg prefix smeared across every tag.
const defaultNsSvgFactory = {
  create(width, height, skipDimensions = false) {
    if (width <= 0 || height <= 0) throw new Error('Invalid SVG dimensions');
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('version', '1.1');
    if (!skipDimensions) {
      svg.setAttribute('width', `${width}px`);
      svg.setAttribute('height', `${height}px`);
    }
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    return svg;
  },
  createElement(type) {
    if (typeof type !== 'string') throw new Error('Invalid SVG element type');
    return document.createElementNS(SVG_NS, type.replace(/^svg:/, ''));
  },
};

// 2D affine helpers, matching pdfjs Util.transform conventions (column vectors,
// m = [a, b, c, d, e, f]). compose(m, n) is "apply n in m's local space",
// i.e. the equivalent of ctx.transform(n) when the CTM is m.
function compose(m, n) {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

function round(n) {
  if (!Number.isFinite(n)) return 0;
  // 4 decimals is plenty at PDF point precision and keeps the path data small.
  return Math.round(n * 1e4) / 1e4;
}

// A "canvas context" stand-in that records the path-drawing calls a glyph
// generator makes (getPathGenerator emits save/restore/transform/scale/
// translate/moveTo/lineTo/quadraticCurveTo/bezierCurveTo/closePath) and turns
// them into an SVG path "d" string. Points are baked through the current matrix
// so the output needs no per-glyph transform attribute.
function makePathRecorder() {
  let m = pdfjsLib.IDENTITY_MATRIX ?? [1, 0, 0, 1, 0, 0];
  const stack = [];
  let d = '';
  const pt = (x, y) => `${round(m[0] * x + m[2] * y + m[4])} ${round(m[1] * x + m[3] * y + m[5])}`;
  return {
    get d() {
      return d;
    },
    setMatrix(init) {
      m = init;
    },
    save() {
      stack.push(m);
    },
    restore() {
      m = stack.pop();
    },
    transform(a, b, c, dd, e, f) {
      m = compose(m, [a, b, c, dd, e, f]);
    },
    scale(sx, sy) {
      m = compose(m, [sx, 0, 0, sy, 0, 0]);
    },
    translate(tx, ty) {
      m = compose(m, [1, 0, 0, 1, tx, ty]);
    },
    moveTo(x, y) {
      d += `M${pt(x, y)}`;
    },
    lineTo(x, y) {
      d += `L${pt(x, y)}`;
    },
    quadraticCurveTo(cx, cy, x, y) {
      d += `Q${pt(cx, cy)} ${pt(x, y)}`;
    },
    bezierCurveTo(c1x, c1y, c2x, c2y, x, y) {
      d += `C${pt(c1x, c1y)} ${pt(c2x, c2y)} ${pt(x, y)}`;
    },
    closePath() {
      d += 'Z';
    },
  };
}

const FILL_STROKE_MASK = 3; // pdfjs TextRenderingMode.FILL_STROKE_MASK
const MODE_STROKE = 1; //       TextRenderingMode.STROKE
const MODE_FILL_STROKE = 2; //  TextRenderingMode.FILL_STROKE
const MODE_INVISIBLE = 3; //    TextRenderingMode.INVISIBLE

export class OutlineSVGGraphics extends pdfjsLib.SVGGraphics {
  constructor(commonObjs, objs, forceDataSchema = false) {
    super(commonObjs, objs, forceDataSchema);
    // Never emit @font-face; we draw outlines instead.
    this.embedFonts = false;
    // Default-namespace output (no svg: prefixes).
    this.svgFactory = defaultNsSvgFactory;
  }

  // Replaces the stock <text>/<tspan> emitter. Mirrors the coordinate math of
  // CanvasGraphics.showText/paintChar exactly (the SVG back-end always has
  // fontSizeScale === 1, which simplifies it), but writes a single <path> of
  // glyph outlines instead of font-backed text.
  showText(glyphs) {
    const current = this.current;
    const font = current.font;
    const fontSize = current.fontSize;
    if (fontSize === 0) return;

    // No embedded program -> no outline data was sent by the worker. Fall back
    // to the stock tspan rendering (no @font-face is written since embedFonts is
    // off, so the text just references a generic family name). Rare for the
    // technical drawings this tool targets, where fonts are subset-embedded.
    if (!font || font.isType3Font || !font.data) {
      super.showText(glyphs);
      return;
    }

    const charSpacing = current.charSpacing;
    const wordSpacing = current.wordSpacing;
    const fontDirection = current.fontDirection;
    const textHScale = current.textHScale * fontDirection;
    const vertical = font.vertical;
    const spacingDir = vertical ? 1 : -1;
    const defaultVMetrics = font.defaultVMetrics;
    const widthAdvanceScale = fontSize * current.fontMatrix[0];

    // Base text transform, relative to the transform group (which already
    // carries the page CTM). Equivalent to the canvas sequence:
    //   transform(textMatrix); translate(x, y + rise); scale(textHScale, -1)
    const yFlip = fontDirection > 0 ? -1 : 1;
    let base = current.textMatrix;
    base = compose(base, [1, 0, 0, 1, current.x, current.y + current.textRise]);
    base = compose(base, [textHScale, 0, 0, yFlip, 0, 0]);

    const fillStrokeMode = current.textRenderingMode & FILL_STROKE_MASK;
    const invisible = fillStrokeMode === MODE_INVISIBLE;
    const rec = makePathRecorder();

    const drawGlyph = (fontChar, gx, gy) => {
      const gen = font.getPathGenerator(this.commonObjs, fontChar);
      rec.setMatrix(compose(base, [1, 0, 0, 1, gx, gy]));
      gen(rec, fontSize); // emits save; transform(fontMatrix); scale(size,-size); …; restore
    };

    let x = 0;
    for (const glyph of glyphs) {
      if (glyph === null) {
        x += fontDirection * wordSpacing;
        continue;
      } else if (typeof glyph === 'number') {
        x += spacingDir * glyph * fontSize / 1000;
        continue;
      }

      const spacing = (glyph.isSpace ? wordSpacing : 0) + charSpacing;
      let width = glyph.width;
      let scaledX;
      let scaledY;
      if (vertical) {
        const vmetric = glyph.vmetric || defaultVMetrics;
        const vx = -(glyph.vmetric ? vmetric[1] : width * 0.5) * widthAdvanceScale;
        const vy = vmetric[2] * widthAdvanceScale;
        width = vmetric ? -vmetric[0] : width;
        scaledX = vx;
        scaledY = x + vy;
      } else {
        scaledX = x;
        scaledY = 0;
      }

      if (!invisible && (glyph.isInFont || font.missingFile)) {
        drawGlyph(glyph.fontChar, scaledX, scaledY);
        const accent = glyph.accent;
        if (accent?.fontChar) {
          drawGlyph(accent.fontChar, scaledX + fontSize * accent.offset.x, scaledY - fontSize * accent.offset.y);
        }
      }

      const charWidth = vertical
        ? width * widthAdvanceScale - spacing * fontDirection
        : width * widthAdvanceScale + spacing * fontDirection;
      x += charWidth;
    }

    // Advance the pen exactly as the stock back-end does, so subsequent text
    // ops line up.
    if (vertical) current.y -= x;
    else current.x += x * textHScale;

    const d = rec.d;
    if (!d) return;
    const path = this.svgFactory.createElement('svg:path');
    path.setAttributeNS(null, 'd', d);
    if (fillStrokeMode === MODE_STROKE) {
      path.setAttributeNS(null, 'fill', 'none');
      path.setAttributeNS(null, 'stroke', current.strokeColor);
    } else {
      path.setAttributeNS(null, 'fill', current.fillColor);
      if (current.fillAlpha < 1) path.setAttributeNS(null, 'fill-opacity', current.fillAlpha);
      if (fillStrokeMode === MODE_FILL_STROKE) {
        path.setAttributeNS(null, 'stroke', current.strokeColor);
      }
    }
    this._ensureTransformGroup().append(path);
  }
}
