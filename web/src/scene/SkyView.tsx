import { FACTORIES } from '@solarsystem/shared';
import { useCallback, useEffect, useMemo, useRef, useState, type JSX, type KeyboardEvent, type PointerEvent } from 'react';
import { closeOpenDisclosure } from '../cards/disclosure.js';
import { launchpadSummaryOf } from '../cards/launchpad.js';
import { CONSTELLATIONS } from '../constellations/defs.js';
import { issuerName } from '../cards/IssuerChip.js';
import { useData, useStore } from '../data/store.js';
import { count, money } from '../format.js';
import { hourText, Scrubber } from '../replay/Scrubber.js';
import { useReplayLife, useReplaying } from '../replay/store.js';
import { useReplaySky } from '../replay/useReplaySky.js';
import { useMediaQuery } from '../state/media.js';
import { FEATURES } from '../state/scene.js';
import { useView } from '../state/useView.js';
import { Compass, type CompassConstellation, type CompassPing, type CompassPlanet, type FollowCamera } from '../shell/Compass.js';
import { issuerColour, orderIssuers, otherIssuerOrder } from '../table/issuers.js';
import { createController, type Controller, type ControllerKey } from './controller.js';
import { createArrivalWatcher } from './events.js';
import { SCENE } from './legend.js';
import { insideSystem, pick, systemRadius } from './pick.js';
import { BURST, BURST_EVERY_SEC, GLIDE_BEAT_SEC, hottestOf, REPLAY_EVERY_SEC, replayCompanies, replayLabel, replayMode, replayOrder, retime, TURN_EVERY_SEC } from './replay.js';
import { memberIds } from './sky/constellations.js';
import { coinName, planetLabel, sceneLabel } from './sky/labels.js';
import { buildSky } from './sky/model.js';
import { viewportOf } from './sky/project.js';
import { AT_REST } from './sky/stance.js';
import { moonsTarget, repeatBodies, repeatMoons, stressTarget, testSceneNote } from './stress.js';
import type { BeltPieces, Camera, Dir, Highlight, Hit, RendererFactory, SceneEvent, Selection, SkyModel, SkyPlanet, SkyRenderer, Viewport } from './types.js';
import { ZoomRule } from './ZoomRule.js';
import '../cards/cards.css';
import './scene.css';

/** Never more device pixels per css pixel than this: a sharper canvas costs more than it shows. */
const MAX_DPR = 2;
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';
/** A belt with nothing in it, for looking past a belt whose pieces cannot be picked yet. */
const NO_PIECES: BeltPieces = { mints: [], t: new Float32Array(0), phase: new Float32Array(0), size: new Float32Array(0), alpha: new Float32Array(0), kind: new Uint8Array(0), glow: new Uint8Array(0) };
const KEYS: ReadonlySet<string> = new Set<ControllerKey>(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);
/** The keys that turn a selected planet's moons and belt (round-two design, 5): the wide sky only. */
const TURN_KEYS: ReadonlySet<string> = new Set<ControllerKey>(['[', ']']);
/** The keys that zoom a selected planet, or a selected crowded constellation, in and out (round-two design, 5): the wide sky only. `=` is + unshifted. */
const ZOOM_KEYS: ReadonlyMap<string, 1 | -1> = new Map([
  ['+', 1],
  ['=', 1],
  ['-', -1],
]);
/** Pixels in a wheel event's line, for a wheel that counts in lines rather than pixels. */
const WHEEL_LINE_PX = 16;
/** The keys that step through the planets (call 9), and which way. */
const PAGE_KEYS: ReadonlyMap<string, 1 | -1> = new Map([
  ['PageDown', 1],
  ['PageUp', -1],
]);

/** The wall clock the re-rank beat and the glide run on, in ms. */
const wallMs = (): number => performance.now();

const pixelRatio = (): number => {
  const dpr = window.devicePixelRatio;
  return Number.isFinite(dpr) && dpr > 0 ? Math.min(MAX_DPR, Math.max(1, dpr)) : 1;
};

const plural = (n: number, one: string, many = `${one}s`): string => `${count(n)} ${n === 1 ? one : many}`;

/** Where a selection is in `m`: its planet's place, its star, its constellation's centre or its launchpad; undefined when none is there. */
function facing(s: Selection, m: SkyModel): Dir | undefined {
  if (s.planet !== null) return m.planets.find((x) => x.id === s.planet)?.place.dir;
  if (s.star !== null) return m.stars.find((x) => x.id === s.star)?.dir;
  if (s.constellation !== null) return m.constellations.find((x) => x.id === s.constellation)?.centre;
  if (s.launchpad !== null) return m.factories.find((x) => x.dex === s.launchpad)?.dir;
  return undefined;
}

/** A company, coin, constellation and launchpad as one string, to tell one URL selection from another. */
const keyOf = (company: string | null, coin: string | null, constellation: string | null, launchpad: string | null): string =>
  JSON.stringify([company, coin, constellation, launchpad]);

/** The launchpads' names, in the order the Page keys reach them after the planets (FACTORIES' order). */
const PAD_NAMES = FACTORIES.map((f) => sceneLabel(f.name)).join(', ');

/** The constellations the sky draws: the approved ones, when the build shows them. */
const SHOWN_CONSTELLATIONS = FEATURES.constellations ? CONSTELLATIONS : [];

/** The planets in the order the Page keys visit them: heat rank ascending, then the unranked ones by id. */
const byHeat = (planets: ReadonlyArray<SkyPlanet>): SkyPlanet[] =>
  [...planets].sort((a, b) => (a.heatRank ?? Infinity) - (b.heatRank ?? Infinity) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

/** Whether the star `company` is seated in the constellation `id` of the model. */
const isMember = (m: SkyModel, id: string | null, company: string): boolean => {
  const c = id === null ? undefined : m.constellations.find((x) => x.id === id);
  return c !== undefined && memberIds(c).includes(company);
};

type Life = { companyId: string; mint: string } | null;

/**
 * The coin the sky rings for a selection: its own coin, or, with its company selected and no coin (its card closed),
 * the coin whose life is replaying, so the eye can follow it until the life ends.
 */
const ringedCoin = (company: string | null, coin: string | null, life: Life): string | null =>
  coin ?? (life !== null && company !== null && life.companyId === company ? life.mint : null);

/** The tooltip: text only, next to the pointer, on the side of it with room. */
interface Tip {
  x: number;
  y: number;
  left: boolean;
  up: boolean;
  title: string;
  sub: string | null;
  issuers: Array<{ id: string; name: string; colourClass: string }>;
}

/** The renderer of this build, fetched when a sky is first shown: three.js is in its chunk and nowhere else. */
const loadRenderer = (): Promise<RendererFactory> => import('./render/renderer.js').then((m) => m.createRenderer);

/** What the page gives the sky: a renderer for tests, and whom to tell when the sky cannot draw any more. */
export interface SkyViewProps {
  createRenderer?: RendererFactory;
  /** Called once when the WebGL context is lost or no renderer can be made: the page falls back to the tables. */
  onContextLost?: () => void;
  /**
   * The strip over the tables under 900 px (call 10): no compass (so no scrubber), no hover tip; it lands at
   * SCENE.stripZoom, never zooms in, and the visitor cannot tilt it (a vertical drag and the Up and Down keys are the
   * page's, which scrolls). A selection turns it to the selection's azimuth and elevation; stepping back levels it.
   * A tap picks planets, stars and constellations, never a moon or a belt piece.
   */
  compact?: boolean;
}

/**
 * The sky: a host element the renderer draws into, which the visitor turns by dragging or with the arrow keys and
 * picks from by clicking, and the compass strip under it. A selection is the URL's `company` and `coin`, as the
 * tables use them, and its `constellation`: the sky writes them when something is clicked and turns to whatever they
 * name when they change from elsewhere. A constellation stays while no company is selected or the company is one of
 * its stars; any other company clears it (call 6). The picture is described by its label; the tables hold everything
 * in it as text.
 */
export function SkyView(p: SkyViewProps): JSX.Element {
  const compact = p.compact === true;
  const data = useData();
  const { moons, meta } = data;
  const store = useStore();
  const { view, set } = useView();
  // Dev only: `?stress=N` repeats the belt bodies until N exist, and `?replaySample=` replays the sample's launches
  // (a production build drops both and their labels).
  const [stress] = useState(() => (import.meta.env.DEV ? stressTarget(window.location.search) : null));
  const [crowded] = useState(() => (import.meta.env.DEV ? moonsTarget(window.location.search) : null));
  const [replay] = useState(() => (import.meta.env.DEV ? replayMode(window.location.search) : null));
  const [turns, setTurns] = useState(0);
  const generatedAt = meta?.generatedAt ?? null;
  // Today's data while live; while replaying, each planet's bodies and the moons of the replayed moment, and the
  // things that happened since the last step. The same arrays until the sky time or the data changes.
  const sky = useReplaySky({ companies: data.companies, moons, nowSec: generatedAt });
  const companies = useMemo(() => {
    let base = sky.companies;
    if (import.meta.env.DEV && stress !== null) base = repeatBodies(base, stress);
    else if (import.meta.env.DEV && replay !== null) base = replayCompanies(base, hottestOf(base), turns);
    if (import.meta.env.DEV && crowded !== null) base = repeatMoons(base, crowded);
    return base;
  }, [sky.companies, stress, crowded, replay, turns]);
  // The data's own time (the replayed moment while replaying), so the same files give the same picture; read only
  // when the arrays change. A replayed launch is then fresh at its own time, as a live one is.
  const at = useRef(sky.nowSec);
  at.current = sky.nowSec;
  const model = useMemo(
    () => buildSky({ companies, moons: sky.moons, nowSec: at.current ?? Math.floor(Date.now() / 1000), constellations: SHOWN_CONSTELLATIONS }),
    [companies, sky.moons],
  );
  const others = useMemo(() => otherIssuerOrder(companies), [companies]);
  // The model on screen: the newest content at the places of the layout last applied (the re-rank beat).
  const [shown, setShown] = useState<SkyModel | null>(null);
  const onScreen = shown ?? model;
  // The compass's dots: each planet in ink, named by its ticker, where it is on screen.
  const dots = useMemo(
    (): CompassPlanet[] =>
      onScreen.planets.map((pl) => ({
        id: pl.id,
        az: pl.place.dir.az,
        radius: pl.place.radius,
        surging: pl.surging,
        label: planetLabel(pl.ticker, pl.name) || sceneLabel(pl.id),
      })),
    [onScreen],
  );
  // The compass's constellation marks, at each centre's azimuth.
  const marks = useMemo(
    (): CompassConstellation[] => onScreen.constellations.map((c) => ({ id: c.id, name: sceneLabel(c.name), az: c.centre.az })),
    [onScreen],
  );
  // The launches whose rings are showing on the compass.
  const [pings, setPings] = useState<CompassPing[]>([]);
  // Whom each frame tells where the camera is: the compass's brackets, moved without React.
  const followers = useRef(new Set<Parameters<FollowCamera>[0]>());
  const lostRef = useRef(p.onContextLost);
  lostRef.current = p.onContextLost;

  // Followed while the page is open: a change of the setting makes a renderer for the new one.
  const still = useMediaQuery(REDUCED_MOTION, false);
  const made = useRef<Controller | null>(null);
  made.current ??= createController({
    reducedMotion: still,
    rerankEverySec: import.meta.env.DEV && replay === 'glide' ? GLIDE_BEAT_SEC : undefined,
    landingZoom: compact ? SCENE.stripZoom : undefined,
  });
  const controller = made.current;

  const host = useRef<HTMLDivElement>(null);
  const live = useRef<{
    renderer: SkyRenderer | null;
    vp: Viewport | null;
    /** The newest model from the data. */
    model: SkyModel;
    /** The model the renderer has (mid-glide, the one it is gliding from). */
    drawn: SkyModel | null;
    /** The model on screen last told to React, for the compass. */
    reported: SkyModel | null;
    /** The scene time of the last frame drawn: picking looks where that frame drew. */
    time: number;
    /** The event clock: seconds of frames drawn, running on under reduced motion (flights and rings use it). */
    clock: number;
    /** The selection the renderer has; a new one is handed over at the next frame. */
    shown: Selection | null;
    /** The open launchpad's highlight, handed to every renderer made. */
    highlight: Highlight | null;
    push(): void;
  }>({ renderer: null, vp: null, model, drawn: null, reported: null, time: 0, clock: 0, shown: null, highlight: null, push: () => {} });
  // The URL selection the sky last applied or wrote, and whether its company was missing from the model then.
  // `stale` is the selection the URL held before a clear the sky wrote itself: a render that still shows it is not
  // a selection from elsewhere, and must not turn the camera.
  const applied = useRef<{ key: string; pending: boolean; model: SkyModel | null; stale: string | null }>({ key: '', pending: false, model: null, stale: null });
  // How far in the selected planet is zoomed, for its rule (round-two design, 5): null with none; kept off its focus (close-up round, 3).
  const [zoom, setZoom] = useState<number | null>(null);
  const zoomShown = useRef<number | null>(null);
  const [zoomMax, setZoomMax] = useState<number>(SCENE.selectZoomMax);
  const zoomMaxShown = useRef<number>(SCENE.selectZoomMax);
  // The selected planet's memecoin names from its planet file, once loaded: belt pieces are picked and named only then.
  const rows = useRef<{ id: string; names: Map<string, string | null> } | null>(null);
  const latestView = useRef(view);
  latestView.current = view;
  // While the replay clock is off live no launchpad is open (round-two design, "Settled details"): the side panel
  // clears one from the URL, and until then the sky takes it as none.
  const replaying = useReplaying();
  const launchpad = replaying ? null : view.launchpad;
  const latestPad = useRef(launchpad);
  latestPad.current = launchpad;
  // The open launchpad's highlight (round-two design, 4): only once its figures are in (the tables ready), and never in a
  // replay (`launchpad` is null then). Selecting anything else closes the launchpad in the URL, which ends it. The
  // summary is the card's own, summed once for both (launchpadSummaryOf), and only when one of these changes.
  const { coins: tableCoins, companies: tableCompanies, tablesState } = data;
  const highlight = useMemo((): Highlight | null => {
    if (launchpad === null || tablesState !== 'ready') return null;
    const s = launchpadSummaryOf(launchpad, tableCoins, tableCompanies);
    return s === null ? null : { dex: s.dex, counts: s.counts, mints: s.mints };
  }, [launchpad, tablesState, tableCoins, tableCompanies]);
  // The coin whose life is on the ruler: it stays ringed with its card closed (see ringedCoin).
  const life = useReplayLife();
  const lifeNow = useRef(life);
  lifeNow.current = life;
  /** The selection key and coin the sky applies for a URL selection, with the life now on the ruler. */
  const ringFor = (company: string | null, coin: string | null, constellation: string | null, launchpad: string | null): { key: string; coin: string | null } => {
    const c = ringedCoin(company, coin, lifeNow.current);
    return { key: keyOf(company, c, constellation, launchpad), coin: c };
  };
  /**
   * The strip's turn (compact only): to the selection's azimuth and elevation, centred, at the zoom it has (the strip
   * never zooms in); with nothing selected, level, facing the way it faces.
   */
  const turnStrip = (): void => {
    const s = controller.state().selection;
    // A planet is centred and followed while it glides: a selection made mid-glide stays in the middle of the strip.
    if (s.planet !== null) {
      controller.centreOn(s.planet);
      return;
    }
    const dir = facing(s, controller.drawn() ?? live.current.model);
    if (dir !== undefined) controller.turnTo(dir.az, dir.el);
    else if (s.planet === null && s.star === null && s.constellation === null && s.launchpad === null) controller.turnTo(controller.state().target.az);
  };
  const { createRenderer } = p;
  const [tip, setTip] = useState<Tip | null>(null);
  // The launchpad the Page keys put in focus, until a choice, Enter, the pointer taking the hover, or a replay.
  const padFocus = useRef<string | null>(null);
  /** The pointer is over `hit` now: a launchpad in focus that it is not over is no longer in focus. */
  const hoverBy = (hit: Hit | null): void => {
    if (padFocus.current !== null && !(hit?.kind === 'launchpad' && hit.dex === padFocus.current)) padFocus.current = null;
    controller.hover(hit);
  };
  // What the last Page key selected, for the live region.
  const [announced, setAnnounced] = useState('');

  useEffect(() => {
    const el = host.current;
    if (el === null) return;
    const state = live.current;
    controller.setReducedMotion(still);
    let gone = false;
    let lost = false;
    let request = 0;
    // The scene's clock: seconds of frames drawn. It stands still while nothing is drawn, and under reduced motion.
    let sceneSec = 0;
    state.time = 0;
    let lastMs: number | null = null;

    const drawing = (): boolean => !gone && !lost && state.renderer !== null && state.vp !== null && !document.hidden;
    const azNow = (id: string): number | null => controller.azNow(id);
    const tell = (): void => {
      const camera = controller.state().camera;
      const gliding = controller.glide() === null ? null : azNow;
      for (const fn of followers.current) fn(camera, state.vp, gliding);
    };
    /** The sky can draw no more: nothing more is drawn here, and the page is told once. */
    const loseSky = (): void => {
      if (lost || gone) return;
      lost = true;
      sync();
      lostRef.current?.();
    };
    state.push = () => {
      const shownNow = controller.shown();
      if (shownNow !== state.reported) {
        state.reported = shownNow;
        if (!gone) setShown(shownNow);
      }
      const s = controller.state();
      // The memecoin card beside the planet card (close-up round, 7 and 8): where its left edge is while a planet and
      // one of its coins are open on the wide sky, at least sideBySideMinWidth wide; told again at every size.
      const v = latestView.current;
      const vp = state.vp;
      const cardLeft =
        !compact && vp !== null && vp.w >= SCENE.sideBySideMinWidth && v.coin !== null && v.company !== null && s.selection.planet === v.company
          ? vp.w - SCENE.sideEdge - SCENE.sideWidth - SCENE.sideGap - SCENE.coinCardWidth
          : null;
      controller.setSideCard(cardLeft);
      if (state.renderer === null) return;
      state.renderer.setCardLeft(cardLeft);
      // Mid-glide the renderer draws the newest content at the old places, moved part of the way; otherwise the
      // model on screen. A glide's end hands it the model it was going to.
      const glide = controller.glide();
      if (glide !== null) {
        state.renderer.setLayoutBlend(glide.from, glide.to, glide.k);
        state.drawn = glide.from;
      } else if (shownNow !== null && shownNow !== state.drawn) {
        state.renderer.setModel(shownNow);
        state.drawn = shownNow;
      }
      // A zoom on the selected planet is not a turn: the edge veil does not rise for it.
      state.renderer.setCamera(s.camera, s.zooming);
      // The hint shows on the wide sky until the selected planet is first turned (the overlay looks for the planet).
      state.renderer.setTurnHint(!compact && !s.turned);
      // The zoom rule, told to React only when it changes.
      const extra = compact ? null : (s.zoom?.extra ?? null);
      if (extra !== zoomShown.current) {
        zoomShown.current = extra;
        if (!gone) setZoom(extra);
      }
      const max = s.zoom?.max ?? zoomMaxShown.current;
      if (max !== zoomMaxShown.current) {
        zoomMaxShown.current = max;
        if (!gone) setZoomMax(max);
      }
      if (s.selection !== state.shown) {
        state.renderer.setSelection(s.selection);
        state.shown = s.selection;
      }
    };
    const frame = (ms: number): void => {
      request = 0;
      if (!drawing()) return;
      // A long gap (a throttled tab, a breakpoint) moves the scene by one frame's worth, not by the gap.
      const dt = lastMs === null ? 0 : Math.min(0.1, Math.max(0, (ms - lastMs) / 1000));
      if (!still) sceneSec += dt;
      state.clock += dt;
      lastMs = ms;
      state.time = sceneSec;
      controller.tick(dt, sceneSec);
      controller.update(wallMs());
      state.push();
      state.renderer!.frame(sceneSec, state.clock);
      tell();
      request = requestAnimationFrame(frame);
    };
    /** Starts the loop when there is something to draw and stops it when there is not. */
    const sync = (): void => {
      if (drawing()) {
        if (request === 0) {
          lastMs = null;
          request = requestAnimationFrame(frame);
        }
      } else if (request !== 0) {
        cancelAnimationFrame(request);
        request = 0;
      }
    };

    const size = (w: number, h: number): void => {
      if (gone) return;
      state.vp = viewportOf(w, h);
      if (state.vp === null) tell();
      if (state.vp !== null) {
        controller.setSize(state.vp);
        if (state.renderer !== null) {
          state.renderer.resize(state.vp, pixelRatio());
          state.push();
        }
      }
      sync();
    };
    const start = (make: RendererFactory): void => {
      if (gone) return;
      try {
        state.renderer = make(el, {
          reducedMotion: still,
          onContextLost: loseSky,
          compact,
        });
      } catch {
        // No WebGL after all: nothing is drawn, and the page falls back to the tables.
        loseSky();
        return;
      }
      state.shown = null;
      state.drawn = null;
      state.renderer.setHighlight(state.highlight);
      state.renderer.setStances((id) => controller.stance(id));
      if (state.vp !== null) state.renderer.resize(state.vp, pixelRatio());
      state.push();
      sync();
    };

    if (createRenderer !== undefined) start(createRenderer);
    else void loadRenderer().then(start, loseSky);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver === 'undefined') {
      const box = el.getBoundingClientRect();
      size(box.width, box.height);
    } else {
      observer = new ResizeObserver((entries) => {
        const box = entries.at(-1)?.contentRect;
        if (box !== undefined) size(box.width, box.height);
      });
      observer.observe(el);
    }
    document.addEventListener('visibilitychange', sync);

    return () => {
      gone = true;
      sync();
      document.removeEventListener('visibilitychange', sync);
      observer?.disconnect();
      state.renderer?.dispose();
      state.renderer = null;
      state.vp = null;
      state.shown = null;
      state.drawn = null;
      state.push = () => {};
    };
  }, [createRenderer, still, controller, compact]);

  useEffect(() => {
    // The wheel and a trackpad pinch (a wheel event with ctrlKey) zoom a selected planet or crowded constellation on the wide sky, and then
    // neither scrolls nor zooms the page: the listener is not passive. With none selected the wheel is left alone.
    const el = host.current;
    if (el === null || compact) return;
    const onWheel = (e: WheelEvent): void => {
      if (controller.state().zoom === null) return;
      e.preventDefault();
      const unit = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? WHEEL_LINE_PX : e.deltaMode === WheelEvent.DOM_DELTA_PAGE ? (live.current.vp?.h ?? 0) : 1;
      controller.zoomBy(Math.exp(-e.deltaY * unit * SCENE.wheelZoomRate));
      live.current.push();
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [controller, compact]);

  useEffect(() => {
    // Every renderer made is handed the highlight as it starts; this hands over a change.
    const state = live.current;
    if (state.highlight === highlight) return;
    state.highlight = highlight;
    state.renderer?.setHighlight(highlight);
  }, [highlight]);
  // The compass's dots of planets with none of the open launchpad's coins, dimmed as the sky dims them.
  const dimmed = useMemo(() => (highlight === null ? undefined : new Set(dots.filter((d) => !highlight.counts.has(d.id)).map((d) => d.id))), [highlight, dots]);

  // A new model is offered to the controller, which shows its content at once and its layout on the beat, and the
  // renderer draws what the controller shows. What the controller had to let go of (a company gone from the data, a
  // coin no longer the planet's) leaves the URL too, replacing the entry: the data moved, not the visitor.
  // While a replayed moment is drawn, a selected coin it does not have is held, not dropped: the URL keeps it and its
  // card stays open (call 5); it is ringed again when a later moment, or the live sky, has it.
  const replayedNow = useRef(sky.replaying);
  replayedNow.current = sky.replaying;
  useEffect(() => {
    const state = live.current;
    const before = controller.state().selection;
    const was = facing(before, controller.drawn() ?? state.model);
    state.model = model;
    controller.holdCoins(replayedNow.current);
    controller.holdPlaces(replayedNow.current);
    controller.offerModel(model, wallMs());
    const after = controller.state().selection;
    // The data let go of all that was selected: the strip steps back level, as from Esc. The data moved what is
    // still selected (a planet now a star, a star seated elsewhere): the strip turns to its new place. A selected
    // planet's place is held until it is let go, so a re-rank alone moves nothing and turns nothing.
    const nothing = (x: Selection): boolean => x.planet === null && x.star === null && x.constellation === null && x.launchpad === null;
    if (compact && !nothing(before) && nothing(after)) controller.turnTo(controller.state().target.az);
    else if (compact && !nothing(after)) {
      const now = facing(after, controller.drawn() ?? model);
      // With no place before (nothing of it was in the model), turning to it is at worst a repeat of the turn that
      // selected it: the same target again.
      if (now !== undefined && (was === undefined || was.az !== now.az || was.el !== now.el)) turnStrip();
    }
    state.push();
    const v = latestView.current;
    const patch: { company?: null; coin?: null; constellation?: null; launchpad?: null } = {};
    const had = before.planet ?? before.star;
    if (had !== null && v.company === had) {
      if ((after.planet ?? after.star) === null) {
        patch.company = null;
        patch.coin = null;
      } else if (before.coin !== null && after.coin === null && v.coin === before.coin && controller.heldCoin() !== before.coin) {
        patch.coin = null;
      }
    }
    // A constellation let go (gone from the sky, or the selected star no longer one of its stars) leaves the URL too.
    if (before.constellation !== null && after.constellation === null && v.constellation === before.constellation) patch.constellation = null;
    if (before.launchpad !== null && after.launchpad === null && v.launchpad === before.launchpad) patch.launchpad = null;
    if (Object.keys(patch).length === 0) return;
    const next = ringFor(
      'company' in patch ? null : v.company,
      'coin' in patch ? null : v.coin,
      'constellation' in patch ? null : v.constellation,
      'launchpad' in patch ? null : v.launchpad,
    );
    applied.current = { key: next.key, pending: false, model, stale: ringFor(v.company, v.coin, v.constellation, v.launchpad).key };
    set(patch, { push: false });
  }, [model, controller, set, compact]);

  // A life starting or ending changes what is ringed on the selected planet; the sky does not turn for it. Only when
  // the URL holds what was last applied: a URL that changed too is the next effect's, which turns to it.
  const lifeBefore = useRef(life);
  useEffect(() => {
    const prev = lifeBefore.current;
    lifeBefore.current = life;
    if (prev === life) return;
    const v = latestView.current;
    const last = applied.current;
    const pad = latestPad.current;
    if (last.pending || last.key !== keyOf(v.company, ringedCoin(v.company, v.coin, prev), v.constellation, pad)) return;
    const coin = ringedCoin(v.company, v.coin, life);
    const key = keyOf(v.company, coin, v.constellation, pad);
    if (key === last.key) return;
    controller.select({ company: v.company, coin, constellation: v.constellation, launchpad: pad }, { turn: false });
    applied.current = { ...last, key, stale: null };
    live.current.push();
  }, [life, controller]);

  // A selection that arrives in the URL from elsewhere (a table or feed row, a shared link, Back) turns the sky to
  // it. One the sky wrote itself is already applied. A company the data does not have yet is tried again with the
  // next model; before any data, nothing is tried.
  // A constellation with a company that is not one of its stars is cleared, replacing the entry: the company wins.
  useEffect(() => {
    if (model.planets.length === 0 && model.stars.length === 0) return;
    const { key, coin } = ringFor(view.company, view.coin, view.constellation, launchpad);
    const last = applied.current;
    if (last.key === key) {
      // The URL now holds what the sky wrote: the selection it replaced is history like any other.
      last.stale = null;
      if (!(last.pending && last.model !== model)) return;
    } else if (key === last.stale) return;
    controller.select({ company: view.company, coin, constellation: view.constellation, launchpad }, { turn: !compact });
    padFocus.current = null;
    if (compact) turnStrip();
    const s = controller.state().selection;
    const found = view.company === null || (s.planet ?? s.star) === view.company;
    if (found && view.company !== null && view.constellation !== null && s.constellation === null) {
      applied.current = { key: ringFor(view.company, view.coin, null, null).key, pending: false, model, stale: key };
      live.current.push();
      set({ constellation: null }, { push: false });
      return;
    }
    applied.current = { key, pending: !found, model, stale: null };
    live.current.push();
  }, [view.company, view.coin, view.constellation, launchpad, model, controller, set, compact]);

  // The selected planet's names, from the store's planet file. Until they arrive its pieces are not pickable.
  const selectedPlanet = view.company !== null && model.planets.some((x) => x.id === view.company) ? view.company : null;
  const planetHash = selectedPlanet !== null && meta !== null && Object.hasOwn(meta.files.planets, selectedPlanet) ? meta.files.planets[selectedPlanet]! : null;
  useEffect(() => {
    if (rows.current?.id !== selectedPlanet) rows.current = null;
    if (selectedPlanet === null) return;
    let current = true;
    store.loadPlanet(selectedPlanet).then(
      (loaded) => {
        if (current && loaded !== null) rows.current = { id: selectedPlanet, names: new Map(loaded.file.memecoins.map((r) => [r.mint, r.name])) };
      },
      () => {},
    );
    return () => {
      current = false;
    };
  }, [selectedPlanet, planetHash, store]);

  // A replay starting takes a launchpad's keyboard focus away, and its ring with it: none is a control in a replay.
  useEffect(() => {
    if (!replaying || padFocus.current === null) return;
    const hover = controller.state().selection.hover;
    padFocus.current = null;
    if (hover?.kind === 'launchpad') {
      controller.hover(null);
      live.current.push();
    }
  }, [replaying, controller]);

  // Things that happen (visual direction 5.8, 7.5): each arrival the watcher has not seen, for a planet on screen, is
  // played by the renderer; each launch also rings on the compass, flight or not: when it lands, so at once for one
  // that does not fly. An event for a company the sky does not have as a planet is dropped.
  const pingTimers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const pingKey = useRef(0);
  const stillNow = useRef(still);
  stillNow.current = still;
  const later = useCallback((ms: number, run: () => void): void => {
    const timer = setTimeout(() => {
      pingTimers.current.delete(timer);
      run();
    }, ms);
    pingTimers.current.add(timer);
  }, []);
  const ring = useCallback(
    (fresh: CompassPing[]): void => {
      if (fresh.length === 0) return;
      setPings((now) => [...now, ...fresh]);
      later(SCENE.traceFadeSec * 1000, () => setPings((now) => now.filter((x) => !fresh.includes(x))));
    },
    [later],
  );
  const showEvents = useCallback(
    (events: ReadonlyArray<SceneEvent>): void => {
      const onSky = controller.shown();
      if (events.length === 0 || onSky === null) return;
      const planets = new Set(onSky.planets.map((p) => p.id));
      const state = live.current;
      const atOnce: CompassPing[] = [];
      const onLanding: CompassPing[] = [];
      for (const e of events) {
        if (!planets.has(e.companyId)) continue;
        state.renderer?.play(e, state.clock);
        if (e.kind !== 'launch') continue;
        (e.flight && !stillNow.current ? onLanding : atOnce).push({ key: (pingKey.current += 1), id: e.companyId });
      }
      ring(atOnce);
      if (onLanding.length > 0) later(SCENE.flightSec * 1000, () => ring(onLanding));
    },
    [controller, ring, later],
  );
  useEffect(() => {
    const timers = pingTimers.current;
    return () => {
      for (const t of timers) clearTimeout(t);
      timers.clear();
    };
  }, []);

  // The arrivals list, watched from the first one loaded (which is what came before: nothing is replayed), against the
  // data's own time. It is shown the list on every poll (each brings a new data time), not only when the list changes,
  // so its gap rule measures the time since the list was last seen. While the replay clock is off live (whether or not
  // the launch record is in to draw it) it is shown nothing, and it is let go: back to live, the list there is a first
  // list however short the replay was, so nothing old flies.
  const watcher = useRef<ReturnType<typeof createArrivalWatcher> | null>(null);
  const arrivalsLoaded = data.publishedAt.arrivals !== null;
  const { arrivals } = data;
  useEffect(() => {
    if (import.meta.env.DEV && replay !== null) return;
    if (replaying) {
      watcher.current = null;
      return;
    }
    if (!arrivalsLoaded || generatedAt === null) return;
    watcher.current ??= createArrivalWatcher();
    showEvents(watcher.current(arrivals, generatedAt));
  }, [arrivals, generatedAt, arrivalsLoaded, showEvents, replay, replaying]);

  // What a replay step played (call 8), each event once: the same array is never played twice, whatever renders or
  // effects run again (StrictMode included). After the model effect above, so the sky already shows the step.
  const played = useRef(sky.events);
  useEffect(() => {
    if (played.current === sky.events) return;
    played.current = sky.events;
    showEvents(sky.events);
  }, [sky.events, showEvents]);

  // Dev only: the sample's own launches replayed, re-timed to the moment they are replayed; the ranks turned in `glide`.
  const arrivalsRef = useRef(arrivals);
  arrivalsRef.current = arrivals;
  useEffect(() => {
    if (!import.meta.env.DEV || replay === null || !arrivalsLoaded || at.current === null) return;
    const start = at.current;
    const began = Date.now();
    const base = arrivalsRef.current;
    const order = replayOrder(base);
    if (order.length === 0) return;
    const watch = createArrivalWatcher();
    watch(base, start);
    let list = [...base];
    let next = 0;
    const play = (): void => {
      const nowSec = start + Math.floor((Date.now() - began) / 1000);
      const batch = replay === 'burst' ? order.slice(0, BURST) : [order[next++ % order.length]!];
      list = [...batch.map((e) => retime(e, nowSec)), ...list].slice(0, base.length + BURST);
      showEvents(watch(list, nowSec));
    };
    const timer = setInterval(play, (replay === 'burst' ? BURST_EVERY_SEC : REPLAY_EVERY_SEC) * 1000);
    const turner = replay === 'glide' ? setInterval(() => setTurns((n) => n + 1), TURN_EVERY_SEC * 1000) : null;
    return () => {
      clearInterval(timer);
      if (turner !== null) clearInterval(turner);
    };
  }, [replay, arrivalsLoaded, showEvents]);

  const follow = useCallback<FollowCamera>(
    (fn) => {
      followers.current.add(fn);
      fn(controller.state().camera, live.current.vp);
      return () => void followers.current.delete(fn);
    },
    [controller],
  );
  const turnTo = useCallback((az: number) => controller.turnTo(az), [controller]);

  /** The point in the host's own css px. */
  const local = (e: PointerEvent): { x: number; y: number } => {
    const box = host.current?.getBoundingClientRect();
    return { x: e.clientX - (box?.left ?? 0), y: e.clientY - (box?.top ?? 0) };
  };

  /**
   * What is under a point, as far as the sky can act on it. A belt piece counts only once its planet's names are in;
   * until then the point is looked at as if the planet had no belt, so what lies under the piece is found instead.
   */
  const hitAt = (x: number, y: number): Hit | null => {
    const state = live.current;
    if (state.vp === null) return null;
    const s = controller.state();
    // What is drawn: the held places, or mid-glide the planets on their way. The strip picks no moon or belt piece:
    // a tap there is a tap on what lies under them.
    // During a replay the launchpads are drawn but are not controls: a point on one looks past it.
    const all = controller.drawn() ?? state.model;
    const seen = replaying ? { ...all, factories: [] } : all;
    const drawn = compact ? { ...seen, planets: seen.planets.map((p) => ({ ...p, moons: [], pieces: NO_PIECES })) } : seen;
    // The selected planet's moons and pieces are where its stance puts them: held, and turned by hand.
    const stance = s.selection.planet === null ? AT_REST : controller.stance(s.selection.planet);
    // The names the overlay drew last frame are targets too (close-up round, 6).
    const names = state.renderer?.names();
    const hit = pick(drawn, s.camera, state.vp, x, y, s.selection.planet, state.time, stance, names);
    if (hit?.kind !== 'body' || rows.current?.id === hit.companyId) return hit;
    const beltless = { ...drawn, planets: drawn.planets.map((p) => (p.id === hit.companyId ? { ...p, pieces: NO_PIECES } : p)) };
    return pick(beltless, s.camera, state.vp, x, y, s.selection.planet, state.time, stance, names);
  };

  const tipFor = (hit: Hit, x: number, y: number): Tip | null => {
    const state = live.current;
    const vp = state.vp;
    if (vp === null) return null;
    const base = { x, y, left: x > vp.w / 2, up: y > vp.h / 2, sub: null, issuers: [] };
    if (hit.kind === 'star') {
      const c = companies.find((x) => x.id === hit.id);
      if (c === undefined) return null;
      return {
        ...base,
        title: planetLabel(c.symbol, c.name),
        issuers: orderIssuers(c.issuers, others).map((i) => ({
          id: i.id,
          name: sceneLabel(issuerName(i)),
          colourClass: `chip-${issuerColour(i, others.get(i.id) ?? -1).slice(2)}`,
        })),
        sub: c.priceUsd === null ? 'no market data' : money(c.priceUsd),
      };
    }
    if (hit.kind === 'constellation') {
      const c = (controller.drawn() ?? state.model).constellations.find((x) => x.id === hit.id);
      if (c === undefined) return null;
      // A selected crowd is picked anywhere among its stars: its tip would follow the pointer all over it, so it has none.
      if (c.vertices.length > SCENE.tickerCrowd && controller.state().selection.constellation === c.id) return null;
      return { ...base, title: sceneLabel(c.name), sub: 'Constellation' };
    }
    if (hit.kind === 'launchpad') {
      const f = (controller.drawn() ?? state.model).factories.find((x) => x.dex === hit.dex);
      return f === undefined ? null : { ...base, title: sceneLabel(f.name), sub: 'Launchpad' };
    }
    const planet = (controller.drawn() ?? state.model).planets.find((x) => x.id === (hit.kind === 'planet' ? hit.id : hit.companyId));
    if (planet === undefined) return null;
    if (hit.kind === 'planet') return { ...base, title: planetLabel(planet.ticker, planet.name), sub: plural(planet.bodies, 'body', 'bodies') };
    if (hit.kind === 'moon') return { ...base, title: coinName(planet.moons.find((m) => m.mint === hit.mint)?.name ?? null, hit.mint) };
    return { ...base, title: coinName(rows.current?.names.get(hit.mint) ?? null, hit.mint) };
  };

  /**
   * Selects what was clicked (nothing: step back), and writes it to the URL as one history entry. A star of the
   * selected constellation keeps it; anything else clears it. A launchpad opens its card, and closes the rest.
   */
  const choose = (hit: Hit | null): void => {
    padFocus.current = null;
    const lit = latestView.current.constellation;
    const none = { company: null, coin: null, constellation: null, launchpad: null };
    let what: { company: string | null; coin: string | null; constellation: string | null; launchpad: string | null } = none;
    let turn = false;
    if (hit?.kind === 'planet') {
      what = { ...none, company: hit.id };
      turn = true;
    } else if (hit?.kind === 'moon' || hit?.kind === 'body') what = { ...none, company: hit.companyId, coin: hit.mint };
    else if (hit?.kind === 'star') {
      const keep = isMember(controller.shown() ?? live.current.model, lit, hit.id);
      what = { ...none, company: hit.id, constellation: keep ? lit : null };
    } else if (hit?.kind === 'constellation') {
      what = { ...none, constellation: hit.id };
      turn = true;
    } else if (hit?.kind === 'launchpad') what = { ...none, launchpad: hit.dex };
    const sel = ringFor(what.company, what.coin, what.constellation, what.launchpad);
    controller.select({ company: what.company, coin: sel.coin, constellation: what.constellation, launchpad: what.launchpad }, { turn: turn && !compact });
    if (compact) turnStrip();
    applied.current = { key: sel.key, pending: false, model: live.current.model, stale: null };
    live.current.push();
    set(what);
  };
  const selectConstellation = (id: string): void => choose({ kind: 'constellation', id });

  // The hand over a selected planet's system (round-two design, 5), on the wide sky only: a grab hand while the pointer
  // is in its turn area, a grabbing hand while a press there turns it.
  const [hand, setHand] = useState<'grab' | 'grabbing' | null>(null);
  // The press being followed turns the selected planet's system, not the sky.
  const turning = useRef(false);
  /**
   * The long radius in css px of the selected planet's outermost orbit when (x, y) is in its turn area (close-up
   * round, 2): inside that orbit grown by a moon's or a piece's reach, or on one of its moons or belt pieces. Null
   * otherwise, and on the strip.
   */
  const turnRadiusAt = (x: number, y: number): number | null => {
    const state = live.current;
    const s = controller.state();
    if (compact || state.vp === null || s.selection.planet === null) return null;
    const planet = (controller.drawn() ?? state.model).planets.find((q) => q.id === s.selection.planet);
    if (planet === undefined) return null;
    const inside = insideSystem(planet, s.camera, state.vp, x, y);
    if (inside !== null) return inside.r;
    const hit = hitAt(x, y);
    return (hit?.kind === 'moon' || hit?.kind === 'body') && hit.companyId === planet.id ? systemRadius(planet, s.camera, state.vp) : null;
  };

  // One press is followed at a time; a second finger is ignored.
  const pressing = useRef<number | null>(null);
  // Where the press went down: the strip turns only sideways, and a press that went up or down is not a tap.
  const pressedAt = useRef({ x: 0, y: 0 });

  const onPointerDown = (e: PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return;
    if (pressing.current !== null) {
      if (!e.isPrimary) return;
      // A new first finger or mouse press while one is still followed: the old one's release was lost (it ended away
      // from the sky, uncaptured). Its press ends here, and this one starts afresh.
      controller.dragEnd();
    }
    pressing.current = e.pointerId;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Not every pointer can be captured; the press still works while it stays over the sky.
    }
    const { x, y } = local(e);
    pressedAt.current = { x, y };
    // A press in the selected planet's turn area turns its system once it moves past clickPx; under that it
    // is a click, and picks what it always did.
    const turnR = turnRadiusAt(x, y);
    turning.current = turnR !== null;
    controller.dragStart(x, y, turnR === null ? undefined : { turnR });
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>): void => {
    const { x, y } = local(e);
    if (pressing.current !== null) {
      if (e.pointerId !== pressing.current) return;
      // The strip is not tilted by the visitor: only the sideways part of a drag turns it.
      controller.dragMove(x, compact ? pressedAt.current.y : y);
      if (controller.state().dragging) {
        hoverBy(null);
        setTip(null);
        if (turning.current) setHand('grabbing');
      }
      return;
    }
    if (e.pointerType === 'touch') return;
    setHand(turnRadiusAt(x, y) === null ? null : 'grab');
    const hit = hitAt(x, y);
    hoverBy(hit);
    if (!compact) setTip(hit === null ? null : tipFor(hit, x, y));
  };

  const release = (e: PointerEvent<HTMLDivElement>, click: boolean): void => {
    if (pressing.current !== e.pointerId) return;
    pressing.current = null;
    const wasDrag = controller.state().dragging;
    controller.dragEnd();
    turning.current = false;
    const { x, y } = local(e);
    if (click && !wasDrag && !(compact && Math.abs(y - pressedAt.current.y) >= SCENE.clickPx)) choose(hitAt(x, y));
    setHand(e.pointerType === 'touch' || turnRadiusAt(x, y) === null ? null : 'grab');
  };

  /**
   * Steps to the next planet by heat (`step` 1) or the previous one (-1), and past the last planet to the launchpads
   * in FACTORIES' order (not while replaying), wrapping at both ends, and says which. A planet is selected as a click
   * on it would select it; a launchpad is put in focus (ringed as when hovered), and Enter opens it. From neither (nothing,
   * a star, a constellation) the first step is the hottest planet, or the last stop.
   */
  const stepPlanet = (step: 1 | -1): void => {
    const shownModel = controller.shown() ?? live.current.model;
    const planets = shownModel.planets;
    const order = byHeat(planets);
    const pads = replaying ? [] : shownModel.factories;
    const stops = order.length + pads.length;
    if (stops === 0) return;
    const v = latestView.current;
    const focused = padFocus.current === null ? -1 : pads.findIndex((f) => f.dex === padFocus.current);
    const open = pads.findIndex((f) => f.dex === v.launchpad);
    const pad = focused !== -1 ? focused : open;
    const at = pad !== -1 ? order.length + pad : order.findIndex((x) => x.id === v.company);
    const to = at === -1 ? (step === 1 ? 0 : stops - 1) : (at + step + stops) % stops;
    if (to >= order.length) {
      const f = pads[to - order.length]!;
      padFocus.current = f.dex;
      controller.hover({ kind: 'launchpad', dex: f.dex });
      // Turned to, as a planet stepped to is, at the zoom the view has: the ring alone is often off screen.
      controller.turnTo(f.dir.az, f.dir.el);
      live.current.push();
      setAnnounced(`${sceneLabel(f.name)}, launchpad ${to - order.length + 1} of ${pads.length}. Enter opens it.`);
      return;
    }
    const next = order[to]!;
    choose({ kind: 'planet', id: next.id });
    const name = planetLabel(next.ticker, next.name) || sceneLabel(next.id);
    const ranked = planets.filter((x) => x.heatRank !== null).length;
    setAnnounced(next.heatRank === null ? `${name}, no heat rank` : `${name}, heat rank ${next.heatRank} of ${ranked}`);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (KEYS.has(e.key)) {
      // The strip is not tilted by the visitor: Up and Down are the page's, which scrolls.
      if (compact && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) return;
      e.preventDefault();
      controller.key(e.key as ControllerKey);
      return;
    }
    if (TURN_KEYS.has(e.key)) {
      // [ and ] turn a selected planet's moons and belt; the strip is never turned by hand.
      if (compact) return;
      e.preventDefault();
      controller.key(e.key as ControllerKey);
      return;
    }
    const zoomStep = ZOOM_KEYS.get(e.key);
    if (zoomStep !== undefined) {
      // + and - zoom a selected planet or crowded constellation in and out; the strip never zooms, and with neither selected they are left alone.
      if (compact || controller.state().zoom === null) return;
      e.preventDefault();
      controller.zoomBy(SCENE.keyZoomStep ** zoomStep);
      live.current.push();
      return;
    }
    const step = PAGE_KEYS.get(e.key);
    if (step !== undefined) {
      // Behind How it works the sky is inert; this holds even where it is not.
      if (latestView.current.how !== null) return;
      e.preventDefault();
      stepPlanet(step);
      return;
    }
    if (e.key === 'Enter') {
      // The launchpad the Page keys put in focus, while it still is (a pointer moved elsewhere takes the focus away).
      const hover = controller.state().selection.hover;
      if (padFocus.current === null || replaying || hover?.kind !== 'launchpad' || hover.dex !== padFocus.current) return;
      e.preventDefault();
      choose(hover);
      return;
    }
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    // The page's own Esc (the panel's) leaves this one alone; an open popover still closes first.
    e.preventDefault();
    if (closeOpenDisclosure()) return;
    // One level at a time: an open coin closes and its planet stays in view; then the company goes, leaving its
    // constellation selected and the camera where it is; then the constellation.
    const v = latestView.current;
    if (v.coin === null && (v.company === null || v.constellation === null)) {
      choose(null);
      return;
    }
    const company = v.coin === null ? null : v.company;
    const sel = ringFor(company, null, v.constellation, null);
    controller.select({ company, coin: sel.coin, constellation: v.constellation }, { turn: false });
    applied.current = { key: sel.key, pending: false, model: live.current.model, stale: null };
    live.current.push();
    set(v.coin === null ? { company: null } : { coin: null });
  };

  // Dev only: said on the page by the compass; the strip has none, and the tables page says it there (App.tsx).
  const note = import.meta.env.DEV ? testSceneNote(stress, replay !== null ? replayLabel(replay) : null, crowded) : null;
  const replayed = sky.replaying && sky.nowSec !== null ? ` Replaying ${hourText(sky.nowSec)}.` : '';
  const label =
    `The sky: ${plural(model.planets.length, 'planet')}, ${plural(model.stars.length, 'star')}.${replayed} ` +
    (compact ? 'The left and right arrow keys turn it. ' : 'The arrow keys turn it. With a planet selected, the [ and ] keys turn its moons and belt, and the + and - keys zoom in and out. ') +
    (replaying
      ? 'Page Down and Page Up step through the planets, hottest first. '
      : `Page Down and Page Up step through the planets, hottest first, then the launchpads: ${PAD_NAMES}; Enter opens the launchpad in focus. `) +
    'Search and the tables reach everything else.';
  return (
    <div className="sky-view">
      <div
        ref={host}
        className={`sky${hand === 'grab' ? ' sky-grab' : hand === 'grabbing' ? ' sky-grabbing' : ''}`}
        role="application"
        aria-roledescription="sky map"
        aria-label={label}
        tabIndex={0}
        // A planet clicked here opens its panel without taking the focus: the arrow keys keep turning the sky.
        data-keeps-focus=""
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => release(e, true)}
        onPointerCancel={(e) => release(e, false)}
        onLostPointerCapture={(e) => release(e, false)}
        onPointerLeave={() => {
          if (pressing.current !== null) return;
          hoverBy(null);
          setTip(null);
          setHand(null);
        }}
        onKeyDown={onKeyDown}
      />
      <p className="visually-hidden" aria-live="polite">
        {announced}
      </p>
      {tip !== null && tip.title !== '' && (
        <div
          className={`sky-tip${tip.left ? ' sky-tip-left' : ''}${tip.up ? ' sky-tip-up' : ''}`}
          // Geometry computed from the pointer, set through the style object.
          style={{ left: tip.x, top: tip.y }}
          aria-hidden="true"
        >
          <span className="sky-tip-title">{tip.title}</span>
          {tip.issuers.map((i) => (
            <span key={i.id} className={`sky-tip-issuer ${i.colourClass}`}>
              {i.name}
            </span>
          ))}
          {tip.sub !== null && <span className="sky-tip-sub">{tip.sub}</span>}
        </div>
      )}
      {!compact && zoom !== null && <ZoomRule extra={zoom} max={zoomMax} />}
      {/* The strip has no compass, and so no scrubber: the replay clock is never started there. */}
      {!compact && (
        <Compass
          planets={dots}
          selected={view.company}
          dimmed={dimmed}
          turnTo={turnTo}
          follow={follow}
          pings={pings}
          constellations={marks}
          selectConstellation={selectConstellation}
          selectedConstellation={view.constellation}
          foot={FEATURES.replay ? <Scrubber /> : null}
          note={note}
        />
      )}
    </div>
  );
}
