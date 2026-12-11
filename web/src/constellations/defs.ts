// The sky's tribute constellations as authored in content/constellations.json, read defensively. Free of any
// renderer code: the page's entry script imports this.
import { cleanText } from '@solarsystem/shared';
import FILE from '../content/constellations.json';

export interface ConstellationDef {
  id: string;
  name: string;
  /** Printed as "a tribute to <tribute>". */
  tribute: string;
  approved: boolean;
  centre: { az: number; el: number };
  /** Offsets from the centre in degrees, added directly to its azimuth and elevation. */
  vertices: Array<{ az: number; el: number }>;
  lines: Array<[number, number]>;
  /** One company id per vertex. */
  stars: string[];
  reserves: string[];
}

const ID = /^[a-z]{1,20}$/;
const MAX_TEXT = 40;
// Room for a cloud of stars with no lines (Theo - NIO has 700), not only a line drawing.
const MAX_VERTICES = 720;
const MAX_LINES = 48;
const MAX_RESERVES = 12;
const MAX_ID_LENGTH = 200;
const MAX_CENTRE_EL = 60;
const MAX_OFFSET = 90;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function angle(v: unknown, limit: number): number | null {
  return typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= limit ? v : null;
}

function pair(v: unknown, elLimit: number, azLimit: number): { az: number; el: number } | null {
  if (!isRecord(v)) return null;
  const az = angle(v.az, azLimit);
  const el = angle(v.el, elLimit);
  return az === null || el === null ? null : { az, el };
}

/**
 * A list of company ids as written, repeats kept (`readOne` drops a repeated reserve; seating leaves a repeated star's
 * later vertex to the reserves); null when it is not a list of ids.
 */
function ids(v: unknown, max: number): string[] | null {
  if (!Array.isArray(v) || v.length > max) return null;
  const out: string[] = [];
  for (const x of v) {
    if (typeof x !== 'string' || x === '' || x.length > MAX_ID_LENGTH) return null;
    out.push(x);
  }
  return out;
}

function readOne(v: unknown): ConstellationDef | null {
  if (!isRecord(v)) return null;
  if (typeof v.id !== 'string' || !ID.test(v.id) || typeof v.approved !== 'boolean') return null;
  const name = cleanText(v.name, MAX_TEXT);
  const tribute = cleanText(v.tribute, MAX_TEXT);
  if (name === null || tribute === null) return null;
  const centre = pair(v.centre, MAX_CENTRE_EL, 180);
  if (centre === null) return null;

  if (!Array.isArray(v.vertices) || v.vertices.length < 2 || v.vertices.length > MAX_VERTICES) return null;
  const vertices: Array<{ az: number; el: number }> = [];
  for (const x of v.vertices) {
    const p = pair(x, MAX_OFFSET, MAX_OFFSET);
    if (p === null) return null;
    vertices.push(p);
  }

  if (!Array.isArray(v.lines) || v.lines.length > MAX_LINES) return null;
  const lines: Array<[number, number]> = [];
  const drawn = new Set<string>();
  for (const l of v.lines) {
    if (!Array.isArray(l) || l.length !== 2) return null;
    const [a, b] = l as unknown[];
    if (!Number.isInteger(a) || !Number.isInteger(b) || a === b) return null;
    const [i, j] = [a as number, b as number];
    if (i < 0 || j < 0 || i >= vertices.length || j >= vertices.length) return null;
    // A line that repeats an earlier one, either way round, is dropped.
    const key = i < j ? `${i}-${j}` : `${j}-${i}`;
    if (drawn.has(key)) continue;
    drawn.add(key);
    lines.push([i, j]);
  }

  const stars = ids(v.stars, MAX_VERTICES);
  const reserves = ids(v.reserves, MAX_RESERVES);
  if (stars === null || reserves === null || stars.length !== vertices.length) return null;

  // A stock keeps its first place only: a reserve already named as a star or as an earlier reserve is dropped. A
  // repeated star leaves its later vertex to the reserves when the constellation is seated.
  const seen = new Set<string>(stars);
  const kept = reserves.filter((s) => (seen.has(s) ? false : (seen.add(s), true)));
  return { id: v.id, name, tribute, approved: v.approved, centre, vertices, lines, stars, reserves: kept };
}

/** The entries of a constellations file that are well formed; a bad entry or a repeated id is dropped. Never throws. */
export function readConstellations(json: unknown): ConstellationDef[] {
  if (!isRecord(json) || !Array.isArray(json.constellations)) return [];
  const out: ConstellationDef[] = [];
  const seen = new Set<string>();
  for (const e of json.constellations) {
    const d = readOne(e);
    if (d === null || seen.has(d.id)) continue;
    seen.add(d.id);
    out.push(d);
  }
  return out;
}

/** The shipped file's approved entries. An unapproved shape is never drawn, listed or linked. */
export const CONSTELLATIONS: readonly ConstellationDef[] = readConstellations(FILE).filter((d) => d.approved);

/** An approved constellation's id. */
export function isConstellationId(id: string | null): id is string {
  return id !== null && CONSTELLATIONS.some((d) => d.id === id);
}
