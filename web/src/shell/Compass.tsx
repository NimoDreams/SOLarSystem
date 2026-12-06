// The compass strip (visual direction 7.5): the whole circle of the sky flattened into a ruled strip, azimuth 0 (the
// hottest planet) in the middle and the point behind the viewer at both ends. One dot per planet, the view as a pair of
// brackets, a gold mark per constellation that selects it, and a click turns the sky there. The brackets follow the camera every frame without React: the sky calls
// the function the strip gives it, which moves a few attributes; while planets glide to new ranks it moves their dots
// the same way. A launch sends a gold ring out from its planet's dot.
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type JSX, type MouseEvent, type ReactNode } from 'react';
import { SCENE } from '../scene/legend.js';
import type { Camera, Viewport } from '../scene/types.js';
import './shell.css';

/** A planet as the strip draws it. `colour` is its first issuer's colour property (`--issuer-…`); `label` its name for assistive technology. */
export interface CompassPlanet {
  id: string;
  az: number;
  radius: number;
  colour: string;
  surging: boolean;
  label: string;
}

/**
 * Where a gliding planet's dot is now, by planet id: its azimuth, or null when it is where the strip's props put it.
 * Given only while a glide is under way.
 */
export type AzNow = (id: string) => number | null;

/**
 * Gives the strip a function to call at every frame with the camera, the drawing area and, while planets glide, where
 * they are; returns a function that stops it.
 */
export type FollowCamera = (fn: (camera: Camera, vp: Viewport | null, azNow?: AzNow | null) => void) => () => void;

/** A constellation as the strip marks it: at its centre's azimuth. */
export interface CompassConstellation {
  id: string;
  name: string;
  az: number;
}

/** A launch's ring on the compass: `key` tells one from another, `id` is its planet. */
export interface CompassPing {
  key: number;
  id: string;
}

// The strip's own geometry, in css px (it is page chrome: its type is the theme's, and only its width follows the window).
const HEIGHT = 58;
const LABEL_Y = 11;
const VIEW_TOP = 18;
const DOT_Y = 33;
const BASE_Y = 46;
const TICK = { every: 3, fifteen: 6, fortyFive: 9 } as const;
const BRACKET_ARM = 5;
/** A surging planet's gold glow, as a multiple of its dot's radius; the selected one's white ring, outside its dot. */
const SURGE_GLOW = 2.6;
const SELECTED_GAP = 2.5;
/** A launch's ring starts this far outside its planet's dot. */
const PING_GAP = 1.5;
const QUIET_INSET = 2;
/** A constellation's mark: its box's side, and its centre's height (above the dots' row and under the view's top). */
const MARK_SIDE = 12;
const MARK_Y = 22;
/** The width drawn for before the strip is measured (and where nothing measures it, as in tests). */
const UNMEASURED = 1200;
const RAD = Math.PI / 180;

/** A dot's radius: `1.3 + planetRadius × 0.13` (visual direction 7.5). */
export const dotRadius = (planetRadius: number): number => 1.3 + planetRadius * 0.13;

/** Azimuth to x across a strip `w` wide: -180 at the left end, 0 in the middle, 180 at the right end. */
const xOf = (az: number, w: number): number => ((az + 180) / 360) * w;

/** An azimuth wrapped into [-180, 180). */
const wrap = (az: number): number => az - 360 * Math.floor((az + 180) / 360);

/** Half the field of view across, in degrees: where the edge of the screen is from the centre. */
export function halfViewDeg(camera: Camera, vp: Viewport): number {
  const focal = SCENE.focalRef * vp.scale * camera.zoom;
  return focal > 0 ? Math.atan(vp.w / 2 / focal) / RAD : 180;
}

/** An eight-point star round (0, 0) as a path: points `outer` out on the axes and diagonals, `inner` between them. */
function eightPoint(outer: number, inner: number): string {
  const parts: string[] = [];
  for (let k = 0; k < 16; k++) {
    const r = k % 2 === 0 ? outer : inner;
    const a = (k * Math.PI) / 8 - Math.PI / 2;
    parts.push(`${k === 0 ? 'M' : 'L'}${(r * Math.cos(a)).toFixed(2)} ${(r * Math.sin(a)).toFixed(2)}`);
  }
  return `${parts.join('')}Z`;
}

const MARK_PATH = eightPoint(5.5, 1.9);

/** The ticks along the baseline as one path: every 5 degrees, longer at 15 and longer still at 45. */
function ticksPath(w: number): string {
  const parts: string[] = [];
  for (let az = -180; az <= 180; az += 5) {
    const len = az % 45 === 0 ? TICK.fortyFive : az % 15 === 0 ? TICK.fifteen : TICK.every;
    const x = xOf(az, w).toFixed(2);
    parts.push(`M${x} ${BASE_Y}V${BASE_Y + len}`);
  }
  return parts.join('');
}

/**
 * The strip. `foot` is drawn under it after a hairline: the replay scrubber. `note` is a line of text under it; only a
 * dev build's stress and replay switches give one.
 */
export function Compass(p: {
  planets: ReadonlyArray<CompassPlanet>;
  selected: string | null;
  turnTo: (az: number) => void;
  follow: FollowCamera;
  note?: string | null;
  /** What sits in the box's foot, under a hairline: the replay scrubber. */
  foot?: ReactNode;
  /** The launches whose rings are showing; each ring grows from its planet's dot and fades (it stays still under reduced motion). */
  pings?: ReadonlyArray<CompassPing>;
  /** The constellations, each a gold mark above the dots; pressing one calls `selectConstellation` with its id. */
  constellations: ReadonlyArray<CompassConstellation>;
  selectConstellation: (id: string) => void;
  /** The constellation selected, whose mark is pressed. */
  selectedConstellation?: string | null;
}): JSX.Element {
  const { planets, selected, turnTo, follow } = p;
  const pings = p.pings ?? [];
  // An id usable in `url(#…)`: React's own ids carry characters a url reference does not take.
  const glowId = `compass-glow-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const svg = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(UNMEASURED);
  const view = useRef<{ fillA: SVGRectElement | null; fillB: SVGRectElement | null; left: SVGPathElement | null; right: SVGPathElement | null }>({ fillA: null, fillB: null, left: null, right: null });
  const last = useRef<{ camera: Camera; vp: Viewport | null } | null>(null);
  const shown = useRef('');
  /** Each planet's dot, ring and glow, moved together while it glides; and whether any is moved now. */
  const dotGroups = useRef(new Map<string, SVGGElement>());
  const shifted = useRef(false);
  const azOf = useRef(new Map<string, number>());
  azOf.current = new Map(planets.map((d) => [d.id, d.az]));

  // The strip's width in css px: the drawing is made at that size, so its type and lines keep the theme's sizes.
  useLayoutEffect(() => {
    const el = svg.current;
    if (el === null) return;
    const measure = (w: number): void => {
      if (Number.isFinite(w) && w > 0) setWidth(w);
    };
    measure(el.getBoundingClientRect().width);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => measure(entries.at(-1)?.contentRect.width ?? 0));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  /** Moves the brackets and the fill between them to the camera's view; the same view twice moves nothing. */
  /** Moves the dots of gliding planets to where they are now; with none gliding, puts every dot back. */
  const glide = useCallback(
    (azNow: AzNow | null): void => {
      if (azNow === null) {
        if (!shifted.current) return;
        shifted.current = false;
        for (const g of dotGroups.current.values()) g.removeAttribute('transform');
        return;
      }
      shifted.current = true;
      for (const [id, g] of dotGroups.current) {
        const az = azNow(id);
        const at = azOf.current.get(id);
        if (az === null || at === undefined) g.removeAttribute('transform');
        else g.setAttribute('transform', `translate(${(xOf(wrap(az), width) - xOf(wrap(at), width)).toFixed(2)} 0)`);
      }
    },
    [width],
  );

  const place = useCallback(
    (camera: Camera, vp: Viewport | null, azNow: AzNow | null = null): void => {
      glide(azNow);
      last.current = { camera, vp };
      const v = view.current;
      if (v.fillA === null || v.fillB === null || v.left === null || v.right === null) return;
      const ok = vp !== null && [camera.az, camera.zoom, vp.w, vp.scale].every(Number.isFinite);
      const half = ok ? Math.min(180, halfViewDeg(camera, vp)) : 0;
      const x0 = xOf(wrap(camera.az - half), width);
      const x1 = xOf(wrap(camera.az + half), width);
      const key = ok ? `${x0.toFixed(1)}|${x1.toFixed(1)}` : 'none';
      if (key === shown.current) return;
      shown.current = key;
      const hide = !ok;
      for (const el of [v.fillA, v.fillB, v.left, v.right]) el.setAttribute('visibility', hide ? 'hidden' : 'visible');
      if (hide) return;
      const h = BASE_Y - VIEW_TOP;
      if (x0 <= x1) {
        v.fillA.setAttribute('x', x0.toFixed(2));
        v.fillA.setAttribute('width', (x1 - x0).toFixed(2));
        v.fillB.setAttribute('width', '0');
      } else {
        // The view wraps round the ends: one part runs to the right end, the other from the left end.
        v.fillA.setAttribute('x', x0.toFixed(2));
        v.fillA.setAttribute('width', (width - x0).toFixed(2));
        v.fillB.setAttribute('x', '0');
        v.fillB.setAttribute('width', x1.toFixed(2));
      }
      v.fillA.setAttribute('height', String(h));
      v.fillB.setAttribute('height', String(h));
      v.left.setAttribute('d', `M${(x0 + BRACKET_ARM).toFixed(2)} ${VIEW_TOP}H${x0.toFixed(2)}V${BASE_Y}H${(x0 + BRACKET_ARM).toFixed(2)}`);
      v.right.setAttribute('d', `M${(x1 - BRACKET_ARM).toFixed(2)} ${VIEW_TOP}H${x1.toFixed(2)}V${BASE_Y}H${(x1 - BRACKET_ARM).toFixed(2)}`);
    },
    [width, glide],
  );

  useEffect(() => follow(place), [follow, place]);
  // A new width redraws the view where it was.
  useLayoutEffect(() => {
    shown.current = '';
    if (last.current !== null) place(last.current.camera, last.current.vp);
  }, [place]);

  const onClick = (e: MouseEvent<SVGSVGElement>): void => {
    const dot = e.target instanceof Element ? e.target.closest('[data-az]') : null;
    const az = Number(dot?.getAttribute('data-az'));
    if (dot !== null && Number.isFinite(az)) {
      turnTo(az);
      return;
    }
    const box = e.currentTarget.getBoundingClientRect();
    if (!(box.width > 0)) return;
    const share = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
    turnTo(wrap(share * 360 - 180));
  };

  // Biggest first, so a small planet's dot is never hidden under a big one's.
  const order = [...planets].sort((a, b) => b.radius - a.radius || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const mid = width / 2;
  return (
    <div className="compass">
      <svg
        ref={svg}
        className="compass-strip"
        width="100%"
        height={HEIGHT}
        viewBox={`0 0 ${width} ${HEIGHT}`}
        preserveAspectRatio="none"
        role="group"
        aria-label="Compass: the whole sky flattened, the hottest planet in the middle. Click to turn there."
        onClick={onClick}
      >
        <defs>
          <radialGradient id={glowId}>
            <stop offset="0" className="compass-glow-core" />
            <stop offset="1" className="compass-glow-edge" />
          </radialGradient>
        </defs>
        <rect ref={(el) => void (view.current.fillA = el)} className="compass-view-fill" y={VIEW_TOP} visibility="hidden" />
        <rect ref={(el) => void (view.current.fillB = el)} className="compass-view-fill" y={VIEW_TOP} visibility="hidden" />
        <text className="compass-hot" x={mid} y={LABEL_Y} textAnchor="middle">
          HOTTEST NOW
        </text>
        <text className="compass-quiet" x={QUIET_INSET} y={LABEL_Y} textAnchor="start">
          QUIET
        </text>
        <text className="compass-quiet" x={width - QUIET_INSET} y={LABEL_Y} textAnchor="end">
          QUIET
        </text>
        <line className="compass-base" x1={0} x2={width} y1={BASE_Y} y2={BASE_Y} />
        <path className="compass-ticks" d={ticksPath(width)} />
        <g role="list" aria-label="Planets">
          {order.map((d) => {
            const x = xOf(wrap(d.az), width);
            const r = dotRadius(d.radius);
            return (
              <g
                key={d.id}
                ref={(el) => {
                  if (el === null) dotGroups.current.delete(d.id);
                  else dotGroups.current.set(d.id, el);
                }}
              >
                {d.surging && <circle className="compass-surge" cx={x} cy={DOT_Y} r={r * SURGE_GLOW} fill={`url(#${glowId})`} />}
                <circle className={`compass-dot compass-${d.colour.slice(2)}`} cx={x} cy={DOT_Y} r={r} role="listitem" aria-label={d.label} data-az={d.az}>
                  <title>{d.label}</title>
                </circle>
                {d.id === selected && <circle className="compass-selected" cx={x} cy={DOT_Y} r={r + SELECTED_GAP} />}
                {/* A launch's ring goes out from the dot as it is drawn, moving with it mid-glide. */}
                {pings
                  .filter((ping) => ping.id === d.id)
                  .map((ping) => (
                    <circle key={ping.key} className="compass-ping" aria-hidden="true" cx={x} cy={DOT_Y} r={r + PING_GAP} />
                  ))}
              </g>
            );
          })}
        </g>
        {/* A constellation is a button, placed as the dots are, by SVG attributes. Its press is not the strip's. */}
        {p.constellations.length > 0 && (
          <g className="compass-marks">
            {p.constellations.map((c) => (
              <foreignObject key={c.id} x={xOf(wrap(c.az), width) - MARK_SIDE / 2} y={MARK_Y - MARK_SIDE / 2} width={MARK_SIDE} height={MARK_SIDE}>
                <button
                  type="button"
                  className="compass-mark"
                  aria-label={`Constellation ${c.name}`}
                  aria-pressed={p.selectedConstellation === c.id}
                  title={c.name}
                  onClick={(e) => {
                    e.stopPropagation();
                    p.selectConstellation(c.id);
                  }}
                >
                  <svg width={MARK_SIDE} height={MARK_SIDE} viewBox={`${-MARK_SIDE / 2} ${-MARK_SIDE / 2} ${MARK_SIDE} ${MARK_SIDE}`} aria-hidden="true" focusable="false">
                    <path className="compass-mark-star" d={MARK_PATH} />
                  </svg>
                </button>
              </foreignObject>
            ))}
          </g>
        )}
        <path ref={(el) => void (view.current.left = el)} className="compass-bracket" visibility="hidden" />
        <path ref={(el) => void (view.current.right = el)} className="compass-bracket" visibility="hidden" />
      </svg>
      {p.foot != null && <div className="compass-foot">{p.foot}</div>}
      {p.note != null && <p className="notice">{p.note}</p>}
    </div>
  );
}
