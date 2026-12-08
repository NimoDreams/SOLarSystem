// A launchpad in the sky (round-two design, goal 4 and its appendix): a slender finned rocket on the left, a lattice
// tower with two arms on the right, on a platform over the ground. An original line drawing, approved by the owner
// on 8 Dec 2026, in a 100 x 100 box with y downward. The paths are constants; `strokeLaunchpad` walks them and
// allocates nothing, and knows nothing of the scene, so any caller can draw one in any colour. `launchpadSize` is the
// box's size where it is drawn: the overlay draws it at that size and the picking finds it there, at any zoom.

/** One step of a path: move, line, cubic curve (two control points, then the end) or close. */
type Step = readonly ['M' | 'L' | 'C' | 'Z', ...number[]];

/** Thin lines are this share of the others' weight. */
const THIN = 2 / 3;

/**
 * The drawing, exactly the appendix. The nose rises from each shoulder (36, 34) and (48, 34) to its point at
 * (42, 12) on a cubic curve that leaves the shoulder straight up and narrows to the point: a slender ogive.
 */
export const LAUNCHPAD_ICON: ReadonlyArray<{ thin: boolean; path: ReadonlyArray<Step> }> = [
  // The ground.
  { thin: false, path: [['M', 6, 94], ['L', 94, 94]] },
  // The platform, and its three legs down to the ground.
  {
    thin: false,
    path: [['M', 14, 84], ['L', 86, 84], ['L', 86, 90], ['L', 14, 90], ['Z'], ['M', 22, 90], ['L', 22, 94], ['M', 50, 90], ['L', 50, 94], ['M', 78, 90], ['L', 78, 94]],
  },
  // The tower: two uprights joined across the top.
  { thin: false, path: [['M', 64, 84], ['L', 64, 20], ['L', 76, 20], ['L', 76, 84]] },
  // Its rungs.
  { thin: true, path: [['M', 64, 36], ['L', 76, 36], ['M', 64, 48], ['L', 76, 48], ['M', 64, 60], ['L', 76, 60], ['M', 64, 72], ['L', 76, 72]] },
  // Its zigzag brace.
  { thin: true, path: [['M', 76, 84], ['L', 64, 72], ['L', 76, 60], ['L', 64, 48], ['L', 76, 36], ['L', 64, 24]] },
  // The mast and its crossbar.
  { thin: false, path: [['M', 70, 20], ['L', 70, 9], ['M', 67, 13], ['L', 73, 13]] },
  // The two arms from the tower to the rocket.
  { thin: false, path: [['M', 64, 40], ['L', 48, 40], ['M', 64, 62], ['L', 48, 62]] },
  // The rocket's body and nose.
  { thin: false, path: [['M', 36, 76], ['L', 36, 34], ['C', 36, 24, 38.5, 16.5, 42, 12], ['C', 45.5, 16.5, 48, 24, 48, 34], ['L', 48, 76], ['Z']] },
  // The band across it at the shoulders.
  { thin: true, path: [['M', 36, 34], ['L', 48, 34]] },
  // Two fins, each from the body out and down, and back to the base corner.
  { thin: false, path: [['M', 36, 60], ['L', 28, 80], ['L', 36, 76], ['M', 48, 60], ['L', 56, 80], ['L', 48, 76]] },
  // The nozzle, closed along the bottom.
  { thin: false, path: [['M', 39, 76], ['L', 38, 82], ['L', 46, 82], ['L', 45, 76]] },
];

/** The rocket's round window, stroked. */
export const LAUNCHPAD_WINDOW = { x: 42, y: 48, r: 2.6 } as const;

/** Adds the paths of one weight to the context's current path, the box `size` wide with its top left at (left, top). */
function trace(ctx: CanvasRenderingContext2D, thin: boolean, left: number, top: number, k: number): void {
  for (const part of LAUNCHPAD_ICON) {
    if (part.thin !== thin) continue;
    for (const s of part.path) {
      switch (s[0]) {
        case 'M':
          ctx.moveTo(left + s[1]! * k, top + s[2]! * k);
          break;
        case 'L':
          ctx.lineTo(left + s[1]! * k, top + s[2]! * k);
          break;
        case 'C':
          ctx.bezierCurveTo(left + s[1]! * k, top + s[2]! * k, left + s[3]! * k, top + s[4]! * k, left + s[5]! * k, top + s[6]! * k);
          break;
        case 'Z':
          ctx.closePath();
          break;
      }
    }
  }
}

/**
 * Strokes a launchpad: its square box `size` css px wide, centred on `x` and standing on `y` (the box's bottom
 * edge), in `colour`, lines `line` css px wide and thin ones two thirds of that, with round caps and joins.
 */
export function strokeLaunchpad(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, colour: string, line: number): void {
  const k = size / 100;
  const left = x - size / 2;
  const top = y - size;
  ctx.save();
  ctx.strokeStyle = colour;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = line;
  ctx.beginPath();
  trace(ctx, false, left, top, k);
  const w = LAUNCHPAD_WINDOW;
  ctx.moveTo(left + (w.x + w.r) * k, top + w.y * k);
  ctx.arc(left + w.x * k, top + w.y * k, w.r * k, 0, 2 * Math.PI);
  ctx.stroke();
  ctx.lineWidth = line * THIN;
  ctx.beginPath();
  trace(ctx, true, left, top, k);
  ctx.stroke();
  ctx.restore();
}

/** A launchpad's square box, in reference px (round-two design, 4: the width of the factory it replaced). */
export const LAUNCHPAD_SIZE = 34;

/** The side of a launchpad's box in css px, where `px` is css px per reference px at its place (`planetOnScreen`). */
export const launchpadSize = (px: number): number => LAUNCHPAD_SIZE * px;
