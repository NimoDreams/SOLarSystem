// Draws candidate constellation shapes as one SVG sheet for the owner to judge. A tool for authoring only: nothing
// here is part of the built site.
//
//   node web/scripts/constellation-sheet.mjs <candidates.json> <out.svg>
//
// The input is a file in the shape of content/constellations.json ({ "constellations": [...] }). Each candidate gets
// one labelled panel: its points and lines on the paper colour, elevation up and azimuth to the right, with the
// 12 by 9 degree box around its centre drawn faintly. Numbers enter the markup only as formatted numbers; ids and
// names pass through xml().
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// docs/visual-direction.md section 3.
const PAPER = '#0f1a2b';
const INK = '#e9dfc6';
const GOLD = '#d0a95c';

/** Pixels per degree. */
const SCALE = 30;
/** The box a constellation must fit, in degrees, centred on its centre. */
const BOX_AZ = 12;
const BOX_EL = 9;
/** Degrees shown around the box on each side, so a point outside it is still seen. */
const MARGIN_DEG = 1;
const LABEL_H = 28;
const GAP = 16;
const COLUMNS = 3;

const PANEL_W = (BOX_AZ + 2 * MARGIN_DEG) * SCALE;
const PANEL_H = LABEL_H + (BOX_EL + 2 * MARGIN_DEG) * SCALE;

/** @param {string} s */
export function xml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** The value, when it is a finite number. @param {unknown} v @returns {number} */
function finite(v) {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new TypeError('not a finite number: ' + String(v));
  return v;
}

/** A finite number as markup text, to two decimals. @param {unknown} v */
function num(v) {
  return String(Math.round(finite(v) * 100) / 100);
}

/**
 * @typedef {{ az: number; el: number }} Offset
 * @typedef {{ id: string; name: string; vertices: Offset[]; lines: Array<[number, number]> }} Candidate
 */

/** One candidate's panel, its top left corner at (x, y). @param {Candidate} c @param {number} x @param {number} y */
function panel(c, x, y) {
  // The panel's origin (the constellation's centre) in sheet pixels.
  const ox = x + PANEL_W / 2;
  const oy = y + LABEL_H + (PANEL_H - LABEL_H) / 2;
  /** @param {Offset} p */
  const px = (p) => ox + finite(p.az) * SCALE;
  /** @param {Offset} p */
  const py = (p) => oy - finite(p.el) * SCALE;

  let out = '<g>';
  out += '<text x="' + num(x + 8) + '" y="' + num(y + 19) + '">';
  out += xml(c.id) + ' - ' + xml(c.name) + ' - ' + num(c.vertices.length) + ' vertices</text>';
  out += '<rect class="box" x="' + num(ox - (BOX_AZ / 2) * SCALE) + '" y="' + num(oy - (BOX_EL / 2) * SCALE);
  out += '" width="' + num(BOX_AZ * SCALE) + '" height="' + num(BOX_EL * SCALE) + '"/>';
  for (const [a, b] of c.lines) {
    const p = c.vertices[a];
    const q = c.vertices[b];
    if (p === undefined || q === undefined) throw new RangeError('line names a missing vertex in ' + c.id);
    out += '<line x1="' + num(px(p)) + '" y1="' + num(py(p)) + '" x2="' + num(px(q)) + '" y2="' + num(py(q)) + '"/>';
  }
  for (const p of c.vertices) out += '<circle cx="' + num(px(p)) + '" cy="' + num(py(p)) + '" r="4"/>';
  return out + '</g>';
}

/** The sheet for a list of candidates, as SVG markup. @param {Candidate[]} candidates @returns {string} */
export function renderSheet(candidates) {
  const rows = Math.max(1, Math.ceil(candidates.length / COLUMNS));
  const cols = Math.max(1, Math.min(COLUMNS, candidates.length));
  const width = GAP + cols * (PANEL_W + GAP);
  const height = GAP + rows * (PANEL_H + GAP);
  let out = '<svg xmlns="http://www.w3.org/2000/svg" width="' + num(width) + '" height="' + num(height);
  out += '" viewBox="0 0 ' + num(width) + ' ' + num(height) + '">';
  out += '<defs><style>';
  out += 'text{fill:' + INK + ';font:15px serif}';
  out += '.box{fill:none;stroke:' + INK + ';stroke-opacity:0.25;stroke-dasharray:4 4}';
  out += 'line{stroke:' + GOLD + ';stroke-width:1.5}';
  out += 'circle{fill:' + INK + ';stroke:' + GOLD + ';stroke-width:1}';
  out += '</style></defs>';
  out += '<rect width="100%" height="100%" fill="' + PAPER + '"/>';
  candidates.forEach((c, k) => {
    out += panel(c, GAP + (k % COLUMNS) * (PANEL_W + GAP), GAP + Math.floor(k / COLUMNS) * (PANEL_H + GAP));
  });
  return out + '</svg>\n';
}

/** @param {string[]} argv */
function main(argv) {
  const [input, output] = argv;
  if (input === undefined || output === undefined) {
    process.stderr.write('usage: node web/scripts/constellation-sheet.mjs <candidates.json> <out.svg>\n');
    process.exit(2);
  }
  const json = JSON.parse(readFileSync(input, 'utf8'));
  const list = Array.isArray(json) ? json : json.constellations;
  if (!Array.isArray(list)) throw new TypeError('no "constellations" list in ' + input);
  writeFileSync(output, renderSheet(list));
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
