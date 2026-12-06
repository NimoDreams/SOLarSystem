// The replay scrubber (visual direction 7.6), inside the compass box under a hairline: a play button and the speed at
// the left, the ruler of the last 30 days in the middle (one bar per day of launches, the launches-only stretch hatched
// under it, the playhead as the slider), LIVE or REPLAY over the date at the right, and under the ruler one line
// saying what the replayed sky shows. It is the only reader of the whole replay clock; everything that moves is an
// SVG attribute, never a style. The launch record (the tables) and the state file are asked for the first time the
// visitor reaches for it.
import { span } from '@solarsystem/shared';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type JSX, type KeyboardEvent, type PointerEvent } from 'react';
import { useData, useStore } from '../data/store.js';
import { MONTHS, shortAddress } from '../format.js';
import { sceneLabel } from '../scene/sky/labels.js';
import { REPLAY } from './config.js';
import { dayBars, isReconstructed } from './history.js';
import type { ClockAction } from './clock.js';
import { useReplayClock, useReplayDispatch } from './store.js';
import { useReplayHistory } from './useHistory.js';
import './scrubber.css';

const DAY = 86400;
const ELLIPSIS = '\u2026';

// The ruler's geometry, in css px: it is drawn at its measured width, so its lines and type keep the theme's sizes.
const HEIGHT = 24;
const BASE_Y = 12;
const BAR_MAX = 9;
const BAR_GAP = 2;
const TICK_DAY = 3;
const TICK_FIFTH = 5;
const KNOB_R = 3.5;
const END_INSET = 2;
const TEXT_Y = HEIGHT - 3;
/** The band's words are shown only where the band is this wide. */
const BAND_LABEL_MIN = 80;
/** The width drawn before the ruler is measured (and where nothing measures it, as in tests). */
const UNMEASURED = 760;

const pad = (n: number): string => String(n).padStart(2, '0');

/** A moment to the hour, in UTC: 5 Dec 2026, 14:00 UTC. The sky's label says the replayed moment the same way. */
export function hourText(t: number): string {
  const d = new Date(Math.floor(t / 3600) * 3600 * 1000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${pad(d.getUTCHours())}:00 UTC`;
}

/** A day in UTC: 5 Dec 2026 UTC. */
function dayText(t: number): string {
  const d = new Date(t * 1000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()} UTC`;
}

const TODAY = "Belts, launches and moons as they were. Planets, panels and tables are today's.";
const LOADING = `Loading the launch record${ELLIPSIS}`;
const UNAVAILABLE = 'Replay is unavailable: the launch record could not be loaded.';
const FAST = `${REPLAY.rulerDays} days in ${REPLAY.playSec} s`;
const SLOW = `${span(REPLAY.slowRate)} a second`;
const LIFE_FAST = `This life in ${REPLAY.playSec} s`;

export function Scrubber(): JSX.Element {
  const data = useData();
  const store = useStore();
  const clock = useReplayClock();
  const dispatch = useReplayDispatch();
  const history = useReplayHistory();
  const hatchId = `scrub-hatch-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const svg = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(UNMEASURED);
  const asked = useRef(false);
  const dragging = useRef<number | null>(null);

  // The data's time moves the live ruler on; while replaying the clock keeps its ruler (Review Focus 6).
  const generatedAt = data.meta?.generatedAt ?? null;
  useEffect(() => {
    if (generatedAt !== null) dispatch({ type: 'now', at: generatedAt });
  }, [generatedAt, dispatch]);

  // When the scrubber leaves the page (the window narrows, the sky fails or loses its context), a replay on screen
  // ends: nothing else could bring the page back to live, and the feed would stay dimmed. Live already at a mount, so
  // StrictMode's mount, unmount and mount again changes nothing.
  useEffect(() => () => dispatch({ type: 'live' }), [dispatch]);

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

  /** The first reach for the scrubber asks for the launch record and the state file, once. */
  const reach = (): void => {
    if (asked.current) return;
    asked.current = true;
    store.needReplay();
  };

  // Replay moves only once the launch record is there; until then the sky stays live.
  const ready = history !== null;
  // A life started from a card before the record was in plays from its launch once it is (unless the visitor has
  // paused, moved or stopped it meanwhile: that ends the wait).
  useEffect(() => {
    if (ready && clock.waiting) dispatch({ type: 'play' });
  }, [ready, clock.waiting, dispatch]);
  const { from, to, life } = clock;
  // The coin whose life is on the ruler, looked up once per life (or new tables), not at every frame of its play.
  const lifeCompany = life?.companyId ?? null;
  const lifeMint = life?.mint ?? null;
  const lifeCoin = useMemo(
    () => (lifeMint === null ? undefined : data.coins.find((c) => c.companyId === lifeCompany && c.mint === lifeMint)),
    [data.coins, lifeCompany, lifeMint],
  );
  const live = clock.t === null;
  const t = clock.t ?? to;
  const length = to - from;
  const xOf = (time: number): number => (length > 0 ? Math.min(width, Math.max(0, ((time - from) / length) * width)) : width);

  // The launches-only stretch: up to the recorder's start, or the whole ruler when the server has no state file.
  // Not drawn until the state file has been answered for.
  const status = data.replay.status;
  let bandEnd: number | null = null;
  if (history !== null && (status === 'none' || status === 'unavailable')) bandEnd = to;
  else if (history !== null && status === 'ready') bandEnd = history.recordedFrom ?? to;
  const bandW = bandEnd === null ? 0 : xOf(bandEnd);

  const bars = ready && life === null ? dayBars(history, to, REPLAY.rulerDays) : [];
  const tallest = Math.max(0, ...bars);
  const barStep = bars.length > 0 ? width / bars.length : 0;

  const seekAt = (clientX: number): void => {
    const box = svg.current?.getBoundingClientRect();
    if (box === undefined || !(box.width > 0)) return;
    const share = Math.min(1, Math.max(0, (clientX - box.left) / box.width));
    dispatch({ type: 'seek', t: from + share * length });
  };

  const onPointerDown = (e: PointerEvent<SVGSVGElement>): void => {
    if (!ready || e.button > 0) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // Not every pointer can be captured; the press still seeks, and the drag works while it stays over the ruler.
    }
    dragging.current = e.pointerId;
    // A drag places the playhead; play does not run under it.
    if (clock.playing) dispatch({ type: 'pause' });
    seekAt(e.clientX);
  };
  const onPointerMove = (e: PointerEvent<SVGSVGElement>): void => {
    if (dragging.current === e.pointerId) seekAt(e.clientX);
  };
  const onPointerUp = (e: PointerEvent<SVGSVGElement>): void => {
    if (dragging.current !== e.pointerId) return;
    seekAt(e.clientX);
    dragging.current = null;
  };
  const endDrag = (): void => {
    dragging.current = null;
  };

  const playOrPause = (): void => dispatch({ type: clock.playing ? 'pause' : 'play' });

  const onKeyDown = (e: KeyboardEvent<SVGGElement>): void => {
    let action: ClockAction;
    switch (e.key) {
      case 'ArrowLeft':
        action = { type: 'step', bySec: -(e.shiftKey ? REPLAY.keyBigStepSec : REPLAY.keyStepSec) };
        break;
      case 'ArrowRight':
        action = { type: 'step', bySec: e.shiftKey ? REPLAY.keyBigStepSec : REPLAY.keyStepSec };
        break;
      case 'Home':
        action = { type: 'seek', t: from };
        break;
      case 'End':
        action = { type: 'live' };
        break;
      case ' ':
        action = { type: clock.playing ? 'pause' : 'play' };
        break;
      default:
        return;
    }
    e.preventDefault();
    if (ready) dispatch(action);
  };

  const dateText = live ? 'Live' : hourText(t);

  // The line under the ruler while replaying: whose life it is, or what the sky shows and whether only launches were recorded then.
  let line: JSX.Element | null = null;
  if (life !== null) {
    const label = sceneLabel(lifeCoin?.symbol ?? null) || sceneLabel(lifeCoin?.name ?? null) || sceneLabel(shortAddress(life.mint));
    const rebuilt = history !== null && isReconstructed(history, life.companyId, life.mint);
    line = (
      <p className="scrub-line">
        {`The life of ${label} `}
        <button type="button" className="text-button scrub-back" onClick={() => dispatch({ type: 'live' })}>
          {`Back to ${REPLAY.rulerDays} days`}
        </button>
        {rebuilt && <span className="scrub-rebuilt"> Includes reconstructed history</span>}
      </p>
    );
  } else if (!live) {
    let launchesOnly = '';
    if (bandEnd !== null && t < bandEnd) {
      launchesOnly =
        bandEnd === to
          ? " Over this ruler only launches were recorded: bodies appear at today's state."
          : ` Before ${hourText(bandEnd)} only launches were recorded: bodies appear at today's state.`;
    }
    line = <p className="scrub-line">{TODAY + launchesOnly}</p>;
  }
  const headX = xOf(t);

  let right: JSX.Element;
  if (!ready && data.tablesState === 'unavailable') right = <span className="scrub-note">{UNAVAILABLE}</span>;
  else if (!ready && data.tablesState === 'loading') right = <span className="scrub-note">{LOADING}</span>;
  else if (live) right = <span className="scrub-live">LIVE</span>;
  else
    right = (
      <>
        <span className="scrub-replay">REPLAY</span>
        <span className="scrub-date">{dateText}</span>
      </>
    );

  return (
    <div className="scrubber" onPointerEnter={reach} onFocus={reach} onClick={reach}>
      <div className="scrub-left">
        <button
          type="button"
          className="scrub-play"
          aria-label={live ? `Play the last ${REPLAY.rulerDays} days` : clock.playing ? 'Pause' : 'Play'}
          disabled={!ready}
          onClick={playOrPause}
        >
          <svg className="scrub-play-icon" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" focusable="false">
            {clock.playing ? <path d="M1.5 1h2.5v8H1.5zM6 1h2.5v8H6z" /> : <path d="M2 0.8L9 5L2 9.2z" />}
          </svg>
        </button>
        <button
          type="button"
          className="text-button scrub-speed"
          aria-pressed={clock.speed === 'slow'}
          onClick={() => dispatch({ type: 'speed', speed: clock.speed === 'slow' ? 'fast' : 'slow' })}
        >
          {clock.speed === 'slow' ? SLOW : life !== null ? LIFE_FAST : FAST}
        </button>
      </div>
      <div className="scrub-centre">
        <svg
          ref={svg}
          className="scrub-ruler"
          width="100%"
          height={HEIGHT}
          viewBox={`0 0 ${width} ${HEIGHT}`}
          preserveAspectRatio="none"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={endDrag}
          onLostPointerCapture={endDrag}
        >
          <defs>
            <pattern id={hatchId} width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <line className="scrub-hatch" x1="0" y1="0" x2="0" y2="4" />
            </pattern>
          </defs>
          {bandEnd !== null && bandW > 0 && (
            <>
              <rect className="scrub-band" x={0} y={BASE_Y + 1} width={bandW} height={HEIGHT - BASE_Y - 2} fill={`url(#${hatchId})`} />
              {bandW >= BAND_LABEL_MIN && (
                <text className="scrub-band-label" x={bandW / 2} y={TEXT_Y} textAnchor="middle">
                  launches only
                </text>
              )}
            </>
          )}
          {bars.map((n, d) => {
            const h = tallest > 0 ? (n / tallest) * BAR_MAX : 0;
            const start = to - (bars.length - d) * DAY;
            return (
              <rect
                key={d}
                className={live || start < t ? 'scrub-bar' : 'scrub-bar scrub-bar-dim'}
                x={d * barStep + BAR_GAP / 2}
                y={BASE_Y - 1 - h}
                width={Math.max(0, barStep - BAR_GAP)}
                height={h}
              />
            );
          })}
          <line className="scrub-base" x1={0} x2={width} y1={BASE_Y} y2={BASE_Y} />
          {life === null && (
            <path
              className="scrub-ticks"
              d={Array.from({ length: REPLAY.rulerDays + 1 }, (_, d) => {
                const x = ((d / REPLAY.rulerDays) * width).toFixed(2);
                return `M${x} ${BASE_Y}V${BASE_Y + (d % 5 === 0 ? TICK_FIFTH : TICK_DAY)}`;
              }).join('')}
            />
          )}
          {life !== null && (
            <>
              <text className="scrub-end scrub-end-from" x={END_INSET} y={TEXT_Y} textAnchor="start">
                {dayText(from)}
              </text>
              <text className="scrub-end scrub-end-to" x={width - END_INSET} y={TEXT_Y} textAnchor="end">
                now
              </text>
            </>
          )}
          <g
            className="scrub-head"
            role="slider"
            tabIndex={0}
            aria-label="Replay time"
            aria-valuemin={from}
            aria-valuemax={to}
            aria-valuenow={t}
            aria-valuetext={dateText}
            aria-disabled={ready ? undefined : true}
            onKeyDown={onKeyDown}
          >
            <line className="scrub-head-line" x1={headX} x2={headX} y1={1} y2={HEIGHT - 1} />
            <circle className="scrub-knob" cx={headX} cy={BASE_Y} r={KNOB_R} />
          </g>
        </svg>
      </div>
      <div className="scrub-status">{right}</div>
      <div className="scrub-foot">{line}</div>
    </div>
  );
}
