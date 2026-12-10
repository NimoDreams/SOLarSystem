// The intro's timeline (design 7.2, 7.3): five shots read from timing.json, so re-fitting the picture to a new
// narrator take is an edit of that file and a re-run. Development only; nothing here is part of the site.

/** Frames a second, of the intro and of the finished video. */
export const FPS = 30;
/** The longest the intro may run, in seconds. */
export const MAX_SECONDS = 27;

export type ShotId = 'pads' | 'columns' | 'climb' | 'belt' | 'reveal';
/** A shot: its start and end in seconds, and the narrator's line over it. */
export interface Shot {
  id: ShotId;
  start: number;
  end: number;
  line: string;
}
export interface Timeline {
  shots: Shot[];
  frames: number;
}

/** The shots, in the only order they run. */
const ORDER: readonly ShotId[] = ['pads', 'columns', 'climb', 'belt', 'reveal'];
/** How far apart two times may be and still count as the same instant (float noise in a hand-edited file). */
const EPS = 1e-6;

/** A timing file as a timeline; throws, naming the problem, on anything but five known shots end to end from 0 within 27 s. */
export function parseTimeline(json: unknown): Timeline {
  if (typeof json !== 'object' || json === null || !Array.isArray((json as { shots?: unknown }).shots)) {
    throw new Error('timing: expected an object with a list of shots');
  }
  const raw = (json as { shots: unknown[] }).shots;
  if (raw.length !== ORDER.length) throw new Error(`timing: expected ${ORDER.length} shots, found ${raw.length}`);
  const shots: Shot[] = raw.map((s, i) => {
    if (typeof s !== 'object' || s === null) throw new Error(`timing: shot ${i} is not an object`);
    const { id, start, end, line } = s as Record<string, unknown>;
    if (typeof id !== 'string' || !(ORDER as readonly string[]).includes(id)) throw new Error(`timing: unknown shot ${JSON.stringify(id)}`);
    if (id !== ORDER[i]) throw new Error(`timing: shot ${i} is ${id}, expected ${ORDER[i]}`);
    if (typeof start !== 'number' || typeof end !== 'number' || !Number.isFinite(start) || !Number.isFinite(end)) {
      throw new Error(`timing: shot ${id} needs a numeric start and end`);
    }
    if (end <= start) throw new Error(`timing: shot ${id} ends at ${end}, not after its start ${start}`);
    if (typeof line !== 'string' || line.trim() === '') throw new Error(`timing: shot ${id} has no narration line`);
    return { id: id as ShotId, start, end, line };
  });
  let at = 0;
  for (const s of shots) {
    if (s.start > at + EPS) throw new Error(`timing: a gap before ${s.id}, from ${at} s to ${s.start} s`);
    if (s.start < at - EPS) throw new Error(`timing: ${s.id} starts at ${s.start} s, an overlap with the shot ending at ${at} s`);
    at = s.end;
  }
  if (at > MAX_SECONDS + EPS) throw new Error(`timing: the intro runs ${at} s, over ${MAX_SECONDS} s`);
  return { shots, frames: Math.round(at * FPS) };
}

/** The shot a frame falls in and how far through it, 0..1; the frame is clamped to the timeline. */
export function at(t: Timeline, frame: number): { shot: Shot; k: number } {
  const f = Math.min(Math.max(frame, 0), t.frames - 1);
  const sec = f / FPS;
  const shot = t.shots.find((s) => sec < s.end) ?? (t.shots.at(-1) as Shot);
  const k = Math.min(Math.max((sec - shot.start) / (shot.end - shot.start), 0), 1);
  return { shot, k };
}

/** The shot by id. A parsed timeline always has all five. */
export function shotOf(t: Timeline, id: ShotId): Shot {
  return t.shots.find((s) => s.id === id) as Shot;
}

/** In 'pads', which of the four pads is on screen at k through the shot: a quarter of the shot each, in order. */
export function padOnScreen(k: number): number {
  return Math.min(3, Math.max(0, Math.floor(k * 4)));
}
