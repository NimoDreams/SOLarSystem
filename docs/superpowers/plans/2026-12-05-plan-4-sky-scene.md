# Plan 4: The Sky Scene Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The site opens on the sky: planets with rings, belts and moons in a band the visitor turns through, stars around them, factories that fire each new launch at its planet, a compass strip, and the tables in a drawer, all drawn from the files the site already reads.

**Architecture:** Everything that decides where a thing sits, how big and how bright it is lives in pure TypeScript under `web/src/scene/sky/` and is tested without a browser. A thin renderer (`web/src/scene/render/`, three.js plus two 2D canvases) draws that model and is loaded as its own chunk, only when the browser has WebGL and the window is 900 px wide or more. React keeps the page chrome; the URL stays the state. No server change: the release is `site-v3` alone.

**Tech Stack:** TypeScript, React 19.3.1, Vite 8.4.0, three.js 0.187.0 (exact; released 30 Oct 2026), vitest with jsdom. No other new run-time dependency.

**Spec:** `docs/superpowers/specs/2026-12-03-solarsystem-design.md` (sections 5, 6, 6a, 8.3) and `docs/visual-direction.md` (the whole file; it wins on look, layout and motion). Executors read both.

## Calls made in writing this plan, and what each costs if wrong

1. **The band keeps the approved spacing rule although there are now about 105 planets, not 44.** The rule (arc proportional to `radius × 3.4 + 34`, normalised to the circle) was tuned on 44; at 105 each planet gets roughly half the room of the approved mockup, and the count is still rising. Built as approved, plus one addition: a planet's label is hidden when it would overlap the label of a bigger planet, and shows on hover and selection. The owner's first look (after Task 5) decides whether sizes or rows must change; every layout number is in one file so that is an edit, not a rebuild. *Cost if wrong:* one tuning round after the first look, about half a day.
2. **No recorder release.** The scene reads `system.json`, `moons.json`, `arrivals.json` and planet files as they are. *Cost:* two things the visual direction asks for cannot be drawn truthfully and are left out: dust fading over its last days (a body in `system.json` has no last-active time), and a smaller per-minute file for visitors (data use stays as in plan 3).
3. **Under 900 px wide the site stays as it is today: tables only, no sky.** The design gives small screens to plan 6. *Cost:* phone visitors do not see the scene until then.
4. **Constellations, the replay scrubber and search are not in this plan** (plans 5 and 6 in the design's order). Their "How it works" entries stay hidden. *Cost:* the compass strip's box has no scrubber yet, and the top right is empty.
5. **One belt particle is one memecoin, nothing else.** No decorative particles, as there are no decorative stars. A planet with three memecoins has a belt of three points. *Cost:* thin belts look thin; that is the data.
6. **A launch is "fresh" (gold, outer 14% of the belt) for 24 hours**, the same window as the panel's "launched in 24h". *Cost:* a number to change in one place.
7. **Scales the documents leave open** (all in `web/src/scene/legend.ts`, all printed on "How it works"): asteroid brightness runs from 30% at $1 to 100% at $100,000 of 24h volume, by logarithm; particle size from 0.6 px at $500 to 2.5 px at $25,000 of liquidity; a moon's radius from 3 px at $1,000 to a quarter of its planet's radius at $1,000,000 of 24h volume; a star's core and glow from $10 million to $1 trillion of market cap; non-fresh belt position by age from 1 day (outside) to 180 days (inner edge). *Cost:* tuning numbers after the first look.
8. **Heat ranks and sizes are applied every 5 minutes** ("every few minutes" in the visual direction), never while the pointer is down or a planet is selected. *Cost:* one number.
9. **Unlisted stand-ins (one today) are drawn as planets at the quiet end of the band, after the last heat rank, in grey.** The design does not rank them. *Cost:* if the owner would rather not see them, a filter.
10. **Planet body colours:** a hand-made file of brand hues for today's planets; any company not in it is grey, as the visual direction says. *Cost:* new planets are grey until the file is edited. The owner reviews the colours as one image sheet.
11. **Moons keep their orbit by seniority** (longest a moon innermost), so orbits do not swap when volumes change. *Cost:* none known.
12. **At most 12 launch flights at once.** In a burst the rest land with the gold ring and no flight. *Cost:* a burst looks less busy than it is; the feed and the compass still show every launch.
13. **Links from before this release still work:** `/?tab=moons` and the like open the sky with that tab remembered; `view=tables` opens the drawer. *Cost:* an old shared link lands on the sky instead of the table.
14. **The sky is not keyboard-reachable object by object.** Arrow keys turn it and Esc steps back; the tables remain the complete, accessible way to every body, one switch away. *Cost:* a keyboard-only visitor reads the sky through the tables.
15. **The sample snapshot is replaced** with a new capture (a 30-minute local run of the released recorder code, about 2,750 API calls), so the scene is built against today's planet count and rules. *Cost:* those calls. Heat in a fresh capture has no history, so every ratio is 1 and ranks follow activity alone; the page already says "Sample data".
16. **Left for plan 6:** source and age on table cells, on the panel's moon list and on feed rows; "how this works" links on launch and new-planet reasons.

## Global Constraints

- The repository is public. Nothing personal or secret in files, commit messages, branch names, pull requests or fixtures: no API keys, real names, emails, `/Users/` paths, AWS account ids, instance ids, IP addresses, bucket names or the real CloudFront address. Run `npm run check:sensitive` before every commit. The git identity is a GitHub no-reply address; check it, never change it.
- The CoinGecko key is in `../.env` as `COINGECKO-API-KEY`. Never print it, never commit it. Nothing from `../` is copied into the repo. Implementers make no API calls; the one capture in Task 1 is the controller's.
- Never run `aws` or `cdk deploy`. Nothing in `infra/` or `recorder/` changes in this plan.
- No fabricated results: every mark in the scene is a real company or memecoin from the published files. A value the files do not carry is "not available", never zero or a guess.
- Everything from the published files is untrusted text: draw it with canvas `fillText` or as React text, never as HTML; cap its length; never build a link from it. Links come only from `shared/src/links.ts`.
- The browser never calls CoinGecko: it reads only the published files and the site's own assets.
- The built site must pass the live Content-Security-Policy unchanged (`web/vite.config.ts`, `CSP`): no inline script, no `<style>` element, no `style` attribute in markup, no `eval`, no worker, no data: or blob: script. three.js is imported by name from `three`, never from `three/examples` or `three/addons`.
- Node 24: `source ~/.nvm/nvm.sh && nvm use` at the start of every shell.
- Never write raw control, bidi or zero-width characters into files; use `\u` escapes and scan new files.
- Dependencies: `three` at exactly `0.187.0` and `@types/three` at an exact `0.187.x` release at least a week old, both in `web/`. Nothing else is added.
- Colours come from `docs/visual-direction.md` section 3. Gold is for events only. No number that explains the scene is typed into interface text: it comes from `SCENE` in `web/src/scene/legend.ts` or from `RULES`.
- "Data by CoinGecko API" stays visible on every view.
- `prefers-reduced-motion`: camera moves and panels cut; belt drift, twinkle and pulses stop; a launch shows its ring without the flight.
- All scene pixel sizes are for the 1600 × 900 reference frame and scale by `min(width / 1600, height / 900)`.
- Every task ends with `npm run build && npm run typecheck && npm test && npm run check:sensitive` clean, and every web change gets a look in a real browser by the controller (`npm run preview -w web -- --port 4173 --strictPort` from a background shell; jsdom cannot see layout or drawing).

## Review Focus

1. **A hostile or enormous token name reaches a scene label or tooltip** (bidi controls, 300 characters, an HTML tag). Expected: drawn as plain text, at most 24 characters, ending in an ellipsis when cut, nothing else on screen moves. Test in Task 3 (`sceneLabel`).
2. **Degenerate layouts:** no planets yet, one planet, every weight equal, a planet whose memecoins have all faded (no belt), a planet with 2,000 bodies, a body created "in the future". Expected: finite positions, no NaN, the future body sits at the outer edge. Tests in Tasks 1 and 2.
3. **The data changes under a selection:** the selected planet's file reloads, its moon is demoted while the card is open, or the selected company disappears from `system.json`. Expected: the selection stays if the body still exists, otherwise the view steps back to the landing zoom; no error. Test in Task 4 (controller).
4. **The WebGL context is lost** (driver reset, a laptop waking). Expected: the page falls back to the tables with the existing notice and stays usable; a reload restores the sky. Test in Task 5 with the fake renderer.
5. **A zero-sized or tiny canvas** (window minimised, the drawer animating, a resize to 0). Expected: no frame is drawn, nothing divides by zero, drawing resumes at the next real size. Test in Task 3 (`viewportOf`) and Task 5.
6. **A burst of several hundred launches in one poll, or the first load with 200 old events.** Expected: nothing is replayed on first load; a burst shows at most 12 flights and a ring for the rest. Test in Task 6.

---

## File structure

```
shared/src/factories.ts            the five launchpads as data (dex id, display name)
web/src/content/planet-colours.json  company id -> body colour (hand-made, owner reviews)
web/src/scene/
  legend.ts          SCENE constants + LEGEND entries printed on "How it works"
  palette.ts         the colours of theme/tokens.css as TypeScript, for canvases
  types.ts           SkyModel, SkyPlanet, SkyMoon, SkyStar, Camera, Hit, SceneEvent, SkyRenderer
  sky/hash.ts        hash01: deterministic numbers from an id
  sky/project.ts     gnomonic projection, viewport, planet scale
  sky/camera.ts      easing, tilt limit, focus target, shortest turn
  sky/layout.ts      planets on the band, stars, factories
  sky/rings.ts       issuer ring radii and widths
  sky/colour.ts      body and dark colours of a planet
  sky/belt.ts        belt shape and each body's place, size and brightness
  sky/moons.ts       orbit, radius and speed of each moon
  sky/model.ts       buildSky(data) -> SkyModel
  sky/labels.ts      sceneLabel, label declutter
  pick.ts            what is under the pointer
  controller.ts      selection, camera target, re-rank beat (no React, no three)
  events.ts          arrivals -> launch, promotion, demotion, new planet events
  render/            three.js and 2D drawing; loaded as its own chunk
    renderer.ts  paper.ts  globe.ts  belts.ts  stars.ts  overlay.ts  effects.ts
  SkyView.tsx        the React host: canvases, pointer and keys, tooltip
web/src/shell/
  ViewSwitch.tsx  Drawer.tsx  Compass.tsx  shell.css
```

Modified: `web/src/App.tsx`, `web/src/state/url.ts`, `web/src/state/scene.ts`, `web/src/how/HowItWorks.tsx`, `web/src/cards/ArrivalsFeed.tsx`, `web/src/cards/cards.css`, `web/src/theme/base.css`, `shared/src/glossary.ts`, `shared/src/index.ts`, `web/package.json`, `web/sample/`, `docs/runbook.md`, the design document, `README.md`.

---

### Task 1: Sky geometry (projection, camera, layout)

**Files:**
- Create: `web/src/scene/types.ts`, `web/src/scene/legend.ts` (the `SCENE` constants only), `web/src/scene/sky/hash.ts`, `project.ts`, `camera.ts`, `layout.ts`, `rings.ts`; `shared/src/factories.ts`
- Modify: `shared/src/index.ts`, `web/sample/` (controller, before dispatch)
- Test: `web/test/scene/project.test.ts`, `camera.test.ts`, `layout.test.ts`, `rings.test.ts`, `shared/test/factories.test.ts`

**Controller, before dispatch:** capture the new sample. In a scratch worktree at tag `recorder-v6`, run the recorder for 30 minutes and the publisher once (as the plan 3b live run did), gzip the published tree into `web/sample/data/v1/`, update the date in `web/sample/README.md`, run `npm run check:sensitive`, commit on the task branch. Record the API calls in the ledger.

**Interfaces (Produces):**

```ts
// types.ts
export interface Dir { az: number; el: number }                 // degrees; az in (-180, 180], right positive
export interface Camera { az: number; tilt: number; zoom: number } // zoom 1 = landing
export interface Viewport { w: number; h: number; scale: number }  // css px; scale = min(w/1600, h/900)

// legend.ts
export const SCENE = {
  focalRef: 953, tiltLimitDeg: 30, easeRate: 4.2,
  radiusMin: 7, radiusMax: 46, arcPerRadius: 3.4, arcBase: 34,
  bigPlanetRadius: 28, bigElevationDeg: 1.5, smallElevationMinDeg: 3, smallElevationMaxDeg: 9,
  focusZoomMax: 3.4, focusZoomRadius: 150, focusOffsetX: 0.13,
  starElevationDeg: 55, factoryFirstAzDeg: 6, factoryStepDeg: 72, factoryElevationDeg: -15,
  rerankEverySec: 300, rerankGlideSec: 3,
  freshHours: 24, freshBand: 0.14, ageInnerDays: 180,
  brightVolumeUsd: 100_000, sizeLiquidityMinUsd: 500, sizeLiquidityMaxUsd: 25_000,
  moonVolumeMinUsd: 1_000, moonVolumeMaxUsd: 1_000_000,
  starCapMinUsd: 10_000_000, starCapMaxUsd: 1_000_000_000_000,
  maxFlights: 12, labelMaxChars: 24,
} as const;

// sky/hash.ts
export function hash01(id: string, salt: string): number;        // FNV-1a over `${salt}:${id}`, in [0, 1)

// sky/project.ts
export function viewportOf(w: number, h: number): Viewport | null;   // null when w or h is under 2 or not finite
export function project(d: Dir, cam: Camera, vp: Viewport): { x: number; y: number; z: number } | null; // null when z <= 0.05 (behind or edge-on)
export function unproject(x: number, y: number, cam: Camera, vp: Viewport): Dir;
export function planetScale(zoom: number, z: number): number;        // zoom * (0.55 + 0.45 / z)

// sky/camera.ts
export function turnDelta(fromAz: number, toAz: number): number;     // shortest way, in (-180, 180]
export function clampCamera(c: Camera): Camera;                      // tilt within +-30, az wrapped, zoom >= 1
export function stepCamera(cur: Camera, target: Camera, dtSec: number, reducedMotion: boolean): Camera;
export function focusTarget(planet: Dir, radius: number, vp: Viewport): Camera;

// sky/layout.ts
export interface PlanetPlace { dir: Dir; radius: number; slot: number }
export function layoutPlanets(ps: ReadonlyArray<{ id: string; weight: number | null; heatRank: number | null }>): Map<string, PlanetPlace>;
export function starDir(id: string): Dir;
export function factoryDirs(): Array<{ dex: string; name: string; dir: Dir }>;

// sky/rings.ts
export function issuerRings(radius: number, n: number): Array<{ radius: number; width: number }>;

// shared/src/factories.ts
export const FACTORIES: ReadonlyArray<{ dex: string; name: string }>; // pump-fun "pump.fun", stonkfun "StonkFun", letsbonk-fun "LetsBonk", raydium-launchlab "Raydium LaunchLab", meteora-dbc "Meteora"
```

Rules the tests pin:

- **Projection** (visual direction 2.1): the camera looks along `cam.az` at elevation `cam.tilt`; focal length is `953 × vp.scale × cam.zoom` css px. A direction equal to the camera's projects to the viewport centre with `z = 1`. Screen y grows downward.
- **Planet order:** planets with a heat rank by rank; then planets without one (stand-ins), by id. Slot 0 sits at azimuth 0; slot 1 to its right, slot 2 to its left, alternating outward.
- **Arcs:** each planet claims `radius × 3.4 + 34`; arcs are scaled so they sum to 360°; a planet sits at the middle of its arc.
- **Radius:** linear from the smallest weight (7) to the largest (46); a null weight counts as the smallest; when all weights are equal every radius is 26.5.
- **Elevation:** slots 0 and 1 up, 2 and 3 down, 4 and 5 up, and so on; magnitude 1.5° when `radius > 28`, else `3 + 6 × hash01(id, 'el')`.
- **Stars:** `az = 360 × hash01(id, 'az') − 180`, `el = 110 × hash01(id, 'el') − 55`.
- **Factories:** `FACTORIES[k]` at azimuth `6 + 72k` (wrapped), elevation −15.
- **Rings** (visual direction 5.2): one ring at `r + 5`, width `max(1.6, r × 0.045)`; two: the second at `r + 8 + r × 0.07`; three or more share the band from `r + 5` to `r + 8 + r × 0.115`, cut into `n` rings and `n − 1` gaps of width `band / (2n − 1)`, never thinner than 1 (the band grows outward).

- [ ] **Step 1: Write the failing tests**

```ts
// project.test.ts
const vp = viewportOf(1600, 900)!;
it('puts the direction the camera faces at the centre', () => {
  expect(project({ az: 25, el: 10 }, { az: 25, tilt: 10, zoom: 1 }, vp)).toEqual({ x: 800, y: 450, z: expect.closeTo(1, 6) });
});
it('shows 80 degrees across the reference frame', () => {
  expect(project({ az: 40, el: 0 }, { az: 0, tilt: 0, zoom: 1 }, vp)!.x).toBeCloseTo(800 + 953 * Math.tan((40 * Math.PI) / 180), 3);
});
it('puts up at the top and returns null behind the viewer', () => {
  expect(project({ az: 0, el: 10 }, { az: 0, tilt: 0, zoom: 1 }, vp)!.y).toBeLessThan(450);
  expect(project({ az: 180, el: 0 }, { az: 0, tilt: 0, zoom: 1 }, vp)).toBeNull();
});
it('unproject undoes project', () => {
  const cam = { az: -100, tilt: -12, zoom: 1.7 };
  const p = project({ az: -80, el: 5 }, cam, vp)!;
  const d = unproject(p.x, p.y, cam, vp);
  expect(d.az).toBeCloseTo(-80, 6); expect(d.el).toBeCloseTo(5, 6);
});
it('refuses a viewport with no size', () => {
  for (const [w, h] of [[0, 900], [1600, 0], [1, 1], [NaN, 900], [Infinity, 900]]) expect(viewportOf(w!, h!)).toBeNull();
  expect(viewportOf(800, 900)!.scale).toBe(0.5);
});

// camera.test.ts
it('turns the shorter way', () => { expect(turnDelta(170, -170)).toBe(20); expect(turnDelta(-170, 170)).toBe(-20); });
it('limits tilt to 30 degrees and zoom to 1 or more', () => {
  expect(clampCamera({ az: 190, tilt: 45, zoom: 0.2 })).toEqual({ az: -170, tilt: 30, zoom: 1 });
});
it('is mostly there in half a second, and there at once under reduced motion', () => {
  const s = stepCamera({ az: 0, tilt: 0, zoom: 1 }, { az: 40, tilt: 0, zoom: 1 }, 0.5, false);
  expect(s.az).toBeCloseTo(40 * (1 - Math.exp(-4.2 * 0.5)), 6);
  expect(stepCamera({ az: 0, tilt: 0, zoom: 1 }, { az: 40, tilt: 10, zoom: 2 }, 0.016, true)).toEqual({ az: 40, tilt: 10, zoom: 2 });
});
it('focuses a planet 13% of the width left of centre, zoomed by min(3.4, 150 / radius)', () => {
  const cam = focusTarget({ az: 30, el: 4 }, 20, vp);
  expect(cam.zoom).toBe(3.4);
  expect(project({ az: 30, el: 4 }, cam, vp)!.x).toBeCloseTo(800 - 0.13 * 1600, 3);
  expect(focusTarget({ az: 30, el: 4 }, 100, vp).zoom).toBe(1.5);
});

// layout.test.ts
it('faces the hottest planet and alternates right, left', () => {
  const m = layoutPlanets([{ id: 'a', weight: 2, heatRank: 1 }, { id: 'b', weight: 2, heatRank: 2 }, { id: 'c', weight: 2, heatRank: 3 }]);
  expect(m.get('a')!.dir.az).toBe(0);
  expect(m.get('b')!.dir.az).toBeGreaterThan(0);
  expect(m.get('c')!.dir.az).toBeLessThan(0);
});
it('fills the circle exactly and gives big planets more room', () => { /* 40 planets, weights 1..40: arcs sum to 360 within 1e-9; arc of the largest > arc of the smallest; radii span 7..46 */ });
it('puts unranked planets after ranked ones, by id', () => { /* heatRank null for 'zz' and 'yy': slots are the last two, 'yy' first */ });
it('survives none, one, and all equal', () => {
  expect(layoutPlanets([]).size).toBe(0);
  expect(layoutPlanets([{ id: 'a', weight: null, heatRank: null }]).get('a')).toEqual({ dir: { az: 0, el: expect.any(Number) }, radius: 26.5, slot: 0 });
  /* 5 planets of weight 3: every radius 26.5, every az and el finite */
});
it('is the same picture for the same data', () => { /* two calls with the input shuffled give deep-equal maps */ });
it('keeps every star and factory inside the reachable sky', () => { /* 500 ids: |el| <= 55; factoryDirs() has FACTORIES.length entries at az 6, 78, 150, -138, -66 and el -15 */ });

// rings.test.ts
it('follows the approved radii for one and two issuers', () => {
  expect(issuerRings(40, 1)).toEqual([{ radius: 45, width: expect.closeTo(1.8, 9) }]);
  expect(issuerRings(40, 2)[1]!.radius).toBeCloseTo(40 + 8 + 2.8, 9);
});
it('fits any number of issuers into the band, never thinner than 1', () => { /* n = 3, 4, 8 at r = 40 and r = 7: n rings, ascending, widths >= 1, equal gaps */ });
```

- [ ] **Step 2: Run them and see them fail** (`npx vitest run web/test/scene shared/test/factories.test.ts`; modules missing).
- [ ] **Step 3: Implement** the modules to the signatures and rules above. `hash01` must not use `Math.random`.
- [ ] **Step 4: Run the tests; all pass.** Then the full gate.
- [ ] **Step 5: Commit** `feat(web): sky geometry: projection, camera, band layout, rings (plan 4, task 1)`.

---

### Task 2: The sky model (belts, moons, stars, colours) and its legend

**Files:**
- Create: `web/src/scene/palette.ts`, `web/src/scene/sky/colour.ts`, `belt.ts`, `moons.ts`, `model.ts`, `web/src/content/planet-colours.json`
- Modify: `web/src/scene/legend.ts` (add `LEGEND`), `web/src/scene/types.ts`, `shared/src/glossary.ts`, `web/src/state/scene.ts`, `web/src/how/HowItWorks.tsx`
- Test: `web/test/scene/belt.test.ts`, `moons.test.ts`, `model.test.ts`, `colour.test.ts`, `legend.test.ts`, `palette.test.ts`; update `shared/test/glossary.test.ts`, `web/test/HowItWorks.test.tsx`, `web/test/scene.test.ts`

**Interfaces:**
- Consumes: Task 1; `CompanyView`, `CoinView` from `web/src/data/merge.ts`; `issuerColour`, `orderIssuers`, `otherIssuerOrder` from `web/src/table/issuers.ts`; `Body` from `shared`.
- Produces:

```ts
// types.ts
export interface BeltShape { inner: number; outer: number; squash: number; tilt: number }  // inner/outer in planet radii
export interface BeltPieces {           // one entry per non-moon body, in the planet's body order
  mints: string[];
  t: Float32Array;        // 0 inner edge .. 1 outer edge
  phase: Float32Array;    // radians at time 0
  size: Float32Array;     // css px at landing zoom
  alpha: Float32Array;    // 0..1
  kind: Uint8Array;       // 0 dust, 1 asteroid, 2 fresh
  glow: Uint8Array;       // 1 for the brightest fifth of asteroids and every fresh piece
}
export interface SkyMoon { mint: string; name: string | null; orbit: number; radius: number; speed: number; phase: number }  // orbit in planet radii
export interface SkyPlanet {
  id: string; ticker: string | null; name: string | null; unlisted: boolean; heatRank: number | null; surging: boolean;
  place: PlanetPlace; body: string; dark: string;
  rings: Array<{ colour: string; issuer: string | null; radius: number; width: number }>;
  bodies: number; belt: BeltShape; pieces: BeltPieces; moons: SkyMoon[];
}
export interface SkyStar { id: string; ticker: string | null; dir: Dir; colour: string; lit: boolean; core: number; glow: number }
export interface SkyModel { planets: SkyPlanet[]; stars: SkyStar[]; factories: Array<{ dex: string; name: string; dir: Dir }> }

// sky/belt.ts
export function beltShape(id: string, radius: number): BeltShape;
export function pieceT(createdAt: number | null, mint: string, nowSec: number): number;
export function pieceSpeed(shape: BeltShape, t: number): number;                    // rad/s
export function piecePoint(shape: BeltShape, t: number, angle: number): { x: number; y: number; near: boolean };  // in planet radii, tilt applied
export function buildPieces(bodies: ReadonlyArray<Body>, nowSec: number): BeltPieces;

// sky/moons.ts
export function buildMoons(moons: ReadonlyArray<CoinView>, planetRadius: number): SkyMoon[];

// sky/colour.ts
export function planetColours(companyId: string): { body: string; dark: string };
export function darkOf(hex: string): string;

// sky/model.ts
export function buildSky(i: { companies: ReadonlyArray<CompanyView>; moons: ReadonlyArray<CoinView>; nowSec: number }): SkyModel;

// legend.ts
export const LEGEND: ReadonlyArray<{ id: string; title: string; text: () => string }>;

// state/scene.ts
export const FEATURES = { sky: false, constellations: false, replay: false } as const;   // Task 5 sets sky to true
```

Rules the tests pin:

- **Belt shape** (5.4): `inner = 1.55`; `outer = 2.7` when `radius > 30`, else `2.45`; `squash = 0.34 + 0.08 × hash01(id, 'squash')`; `tilt = 0.35 × (2 × hash01(id, 'tilt') − 1)`.
- **Which bodies:** tier code 1 (asteroid) and 2 (dust) are pieces; tier code 0 (moon) is not.
- **Radial place.** Age is `nowSec − createdAt`, clamped at 0; a null `createdAt` is treated as the oldest. Fresh (age under 24 h): `t = 1 − 0.14 × age / 24h`. Older: `u = clamp(ln(ageDays) / ln(180), 0, 1)`, `t = 0.86 × (1 − u)`; then, when `hash01(mint, 'ring') < 0.7`, the piece moves to the nearest of `0.12, 0.38, 0.60, 0.86` plus `0.05 × (2 × hash01(mint, 'spread') − 1)`, and is clamped to `[0, 0.86]`.
- **Kind:** fresh when age under 24 h, whatever its tier; else asteroid for tier 1, dust for tier 2.
- **Brightness:** dust `alpha = 0.32`; asteroid and fresh `alpha = 0.3 + 0.7 × clamp(log10(1 + volume) / log10(1 + 100000), 0, 1)`, a null volume counting as 0.
- **Size:** dust 0.9; others `0.6 + 1.9 × clamp((ln L − ln 500) / (ln 25000 − ln 500), 0, 1)`, a null or zero liquidity giving 0.6.
- **Glow:** every fresh piece, and the asteroids whose alpha is in the top fifth of that planet's asteroids.
- **Motion:** `phase = 2π × hash01(mint, 'phase')`; `pieceSpeed = 0.045 × (ρ / inner)^−1.5` with `ρ = inner + t × (outer − inner)`; the angle at time `s` is `phase + speed × s`. `piecePoint` gives the ellipse point `(ρ cos a, ρ sin a × squash)` rotated by `tilt`; `near` is `sin a > 0`.
- **Moons** (5.3): ordered by `tierSince` ascending (null last), then mint; moon `k` has `orbit = 2.95 + 0.48k`; `radius = 3 + (planetRadius / 4 − 3) × clamp((log10 V − 3) / 3, 0, 1)`, never under 3, a null volume giving 3; `speed` falls linearly from 0.12 (k = 0) to 0.05 (k = 7 and beyond); `phase` from the hash.
- **Colours:** `planetColours` reads `planet-colours.json`; a company not in it gets `#9aa0a8` / `#4a4f58`. `darkOf` keeps the hue and saturation and sets lightness to 25%. Every value in the file is `#rrggbb`, with HSL saturation 30 to 50% and lightness 42 to 58%.
- **Rings:** a planet's issuers in `orderIssuers` order, each with its `issuerColour` resolved to the hex in `palette.ts`, on the radii of `issuerRings`.
- **Stars:** every company of kind `star`; `lit` when `marketCapUsd` or `priceUsd` is not null; lit stars: `core = 0.75 + 1.25 × s`, `glow = 3 + 9 × s`, `s = clamp((log10 cap − 7) / 5, 0, 1)`, a null cap giving `s = 0`; colour = its first issuer's colour in `orderIssuers` order. Unlit: colour `#7d8798`, core 0.75, glow 0.
- **Model:** planets are companies of kind `planet` (stand-ins included), sorted smallest radius first, then id.
- **`palette.ts`** exports each colour of `web/src/theme/tokens.css` section 3 as a hex or rgba string; a test reads the CSS file and fails on any difference.
- **Glossary gates:** `shownIn` becomes `'tables' | 'sky' | 'constellations' | 'replay'`; the constellation entry and the "constellations are tributes" limit move to `'constellations'`, the replay-start limit to `'replay'`. The factory entry's text is built from `FACTORIES` (their count and dex ids), no number or name typed.
- **`LEGEND`** has one entry each for: planet size; planet direction and the re-rank beat; the gold halo; rings; body colour (hand-made, grey when not chosen); belt position; belt brightness and size; gold pieces; moons (orbit order and size); stars (glow and the grey unlit point); factories and flights; what is not drawn (faded memecoins, and memecoins of planets behind the viewer are still there). Every number in a text is interpolated from `SCENE` or `RULES`. "How it works" gains a section "Reading the sky" that prints `LEGEND` when `FEATURES.sky`.

- [ ] **Step 1: Write the failing tests.** One test per rule above with the exact numbers, for example:

```ts
it('places a launch of this minute at the outer edge and a 12-hour-old one half-way through the fresh band', () => {
  expect(pieceT(1000, MINT, 1000)).toBe(1);
  expect(pieceT(1000 - 12 * 3600, MINT, 1000)).toBeCloseTo(0.93, 9);
});
it('clamps a body created in the future to the outer edge', () => { expect(pieceT(2000, MINT, 1000)).toBe(1); });
it('keeps every older piece inside 0..0.86 and puts about 70% on the four ringlets', () => { /* 2,000 synthetic mints aged 2..400 days */ });
it('never lets a moon be a belt piece, and never divides by a missing figure', () => { /* bodies with tier 0, null liquidity, null volume, null createdAt: lengths, finite arrays */ });
it('marks the brightest fifth of asteroids and every fresh piece as glowing', () => { /* 10 asteroids with volumes 1..10k, 2 fresh */ });
it('builds a model from the sample snapshot', () => {
  // read web/sample/data/v1 through the validators, companyViews and the moons rows
  const sky = buildSky({ companies, moons, nowSec: meta.generatedAt });
  expect(sky.planets.length).toBe(companies.filter((c) => c.kind === 'planet').length);
  expect(sky.stars.length).toBe(companies.filter((c) => c.kind === 'star').length);
  expect(sky.planets.reduce((n, p) => n + p.pieces.mints.length + p.moons.length, 0)).toBe(/* the sum of every planet's bodies */);
  for (const p of sky.planets) for (const v of [p.place.dir.az, p.place.dir.el, p.place.radius, ...p.pieces.t]) expect(Number.isFinite(v)).toBe(true);
});
it('prints no number that SCENE or RULES does not hold', () => { /* each LEGEND text, with SCENE values doubled, changes wherever a digit appears */ });
```

- [ ] **Step 2: Run them; they fail.**
- [ ] **Step 3: Implement.** Author `planet-colours.json` for every planet in the sample snapshot from each company's well-known brand hue, muted to the rule; leave a company out when it has no clear brand colour.
- [ ] **Step 4: Tests pass; full gate.**
- [ ] **Step 5: Commit** `feat(web): the sky model: belts, moons, stars, colours and the legend (plan 4, task 2)`.

---

### Task 3: The renderer and the static scene

**Files:**
- Create: `web/src/scene/render/renderer.ts`, `paper.ts`, `globe.ts`, `belts.ts`, `stars.ts`, `overlay.ts`; `web/src/scene/sky/labels.ts`; `web/src/scene/SkyView.tsx`; `web/src/scene/scene.css`
- Modify: `web/package.json` (three, @types/three), `web/src/scene/types.ts`
- Test: `web/test/scene/labels.test.ts`, `web/test/scene/SkyView.test.tsx`, `web/test/dist.test.ts` (the scene is its own chunk), `web/test/policy.test.ts` if it lists files

**Interfaces:**
- Consumes: Tasks 1 and 2.
- Produces:

```ts
// types.ts
export type Hit =
  | { kind: 'planet'; id: string }
  | { kind: 'moon'; companyId: string; mint: string }
  | { kind: 'body'; companyId: string; mint: string }
  | { kind: 'star'; id: string };
export interface Selection { planet: string | null; coin: string | null; star: string | null; hover: Hit | null }
export interface SkyRenderer {
  setModel(m: SkyModel): void;
  setCamera(c: Camera): void;
  setSelection(s: Selection): void;
  resize(vp: Viewport, dpr: number): void;
  frame(timeSec: number): void;           // draws one frame; belts, moons and twinkle take their angle from timeSec
  dispose(): void;
}
export type RendererFactory = (host: HTMLElement, o: { reducedMotion: boolean; onContextLost: () => void }) => SkyRenderer;

// sky/labels.ts
export function sceneLabel(text: string | null, max?: number): string;   // cleanText, then at most SCENE.labelMaxChars characters, the last one "\u2026" when cut; '' for null
export function visibleLabels(boxes: ReadonlyArray<{ id: string; x: number; y: number; w: number; h: number; radius: number }>, always: ReadonlySet<string>): Set<string>;

// SkyView.tsx
export function SkyView(p: { createRenderer?: RendererFactory }): JSX.Element;   // default: a dynamic import of ./render/renderer.js
```

What is drawn, and where (visual direction 5 and 9):

- **Three stacked canvases** in one host, all `pointer-events: none` except the host: (1) *under*, 2D: the paper (flat colour, about 70 blotches, grain, vignette; drawn once per size from a seeded generator) and the graticule (5.1), redrawn when the camera moves; (2) *gl*, three.js, transparent: stars, belts, planet globes, glows; (3) *over*, 2D: moon orbits and moons, labels, the double frame, selection and hover rings.
- **three.js:** one `WebGLRenderer` (`alpha: true`, `antialias: true`), an orthographic camera in css pixels, no lights, no post-processing. Device pixel ratio capped at 2. Additive sprites blend `ONE, ONE` on colour and `ZERO, ONE` on alpha, so they add to the paper beneath.
- **Belts:** one `Points` per planet in view with a `ShaderMaterial`; attributes are the `BeltPieces` arrays; uniforms are the planet's screen centre, its scale, the `BeltShape` and the time. The vertex shader computes the ellipse point exactly as `piecePoint` does. Drawn twice: the far half before the globe, the near half after. Asteroids `#dfe6f2`, dust `rgba(150,165,190,0.32)`, fresh `#f3cf86`; glowing pieces also draw the shared soft sprite at 3.3 times their size.
- **Globes** (5.2): each planet's engraved globe is drawn once with the 2D canvas API into a texture (body, latitude lines, three band lines, crescent shadow with hatching, outline) at twice its largest landing size, and shown as one quad. Issuer discs and rings are part of the same texture. A finer texture is made for the selected planet. Planets draw smallest first; planets behind the viewer or wholly off screen are skipped.
- **Stars** (5.6): one `Points` for cores and one for glows, positions projected in the vertex shader from azimuth and elevation; twinkle ±12% unless reduced motion.
- **Labels:** ticker in the display face below the belt, then an italic "N bodies" line; sizes 16 px when radius is over 28, else 12 px, both divided by `zoom^0.75`; line widths divided by `zoom^0.6`. `visibleLabels` hides a label that overlaps the label of a planet with a larger radius; the hovered and the selected planet are always labelled. Factories are drawn here too: the 34 px glyph and its name in italic.
- **`SkyView`** owns the host element, a `ResizeObserver`, the `requestAnimationFrame` loop (paused while `document.hidden`, or while `viewportOf` returns null), and passes `useData()` through `buildSky` (memoised on the companies and moons arrays). It has `role="img"` and an `aria-label` built from counts: "The sky: N planets, M stars. The tables hold the same data." In this task it is mounted only when the URL has `scene=1` and the build is a dev build, so the public page is unchanged.

- [ ] **Step 1: Write the failing tests**

```ts
// labels.test.ts
it('draws a hostile name as short plain text', () => {
  expect(sceneLabel('\u202Egnp.exe' + 'A'.repeat(300))).toBe('gnp.exe' + 'A'.repeat(16) + '\u2026');
  expect(sceneLabel('<img src=x onerror=alert(1)>')).toBe('<img src=x onerror=aler\u2026');
  expect(sceneLabel(null)).toBe('');
});
it('hides the smaller of two overlapping labels, never the hovered or selected one', () => { /* three boxes, two overlapping */ });

// SkyView.test.tsx (fake renderer factory recording calls)
it('gives the renderer a model, a camera and a size, and disposes it on unmount', () => { /* setModel once per data change; dispose called */ });
it('draws nothing while the host has no size, and resumes when it has one', () => { /* ResizeObserver stub: 0x0 then 1200x700; frame not called, then called */ });
it('stops the loop while the page is hidden', () => { /* visibilitychange */ });
it('describes itself to assistive technology', () => { /* role img, label with the counts of the sample */ });

// dist.test.ts
it('keeps three.js out of the entry script', () => { /* the entry chunk does not contain "WebGLRenderer"; another chunk under assets/ does */ });
```

- [ ] **Step 2: Run them; they fail.**
- [ ] **Step 3: Add the dependency** (`npm install -w web --save-exact three@0.187.0` and the matching exact `@types/three` as a dev dependency) **and implement.**
- [ ] **Step 4: Tests pass; full gate; `npm audit --audit-level=high` clean.**
- [ ] **Step 5: Look at it.** `npm run dev -w web`, open `/?scene=1` in a real browser at 1600 × 900 and 1280 × 720: paper, graticule, frame, stars, planets with rings, belts in two halves, moons on orbits, labels, factories. Put four screenshots in the report: the landing view, a view turned 90°, the hottest planet close up, a planet with three or more issuers. No console error; no Content-Security-Policy report under `npm run preview`.
- [ ] **Step 6: Commit** `feat(web): the sky renderer and the static scene (plan 4, task 3)`.

---

### Task 4: Turning, picking and the focused planet

**Files:**
- Create: `web/src/scene/pick.ts`, `web/src/scene/controller.ts`
- Modify: `web/src/scene/SkyView.tsx`, `web/src/scene/render/overlay.ts`, `web/src/scene/render/renderer.ts`, `web/src/scene/scene.css`
- Test: `web/test/scene/pick.test.ts`, `controller.test.ts`, `web/test/scene/SkyView.test.tsx`

**Interfaces:**
- Consumes: Tasks 1 to 3; `useView` (`view.company`, `view.coin`, `set`); `useStore().loadPlanet` for the selected planet's rows.
- Produces:

```ts
// pick.ts
export function pick(m: SkyModel, cam: Camera, vp: Viewport, x: number, y: number, selectedPlanet: string | null, timeSec: number): Hit | null;

// controller.ts
export interface ControllerState { camera: Camera; target: Camera; selection: Selection; dragging: boolean }
export function createController(o: { reducedMotion: boolean }): {
  state(): ControllerState;
  setModel(m: SkyModel, vp: Viewport): void;                                   // keeps or drops the selection (Review Focus 3)
  select(what: { company: string | null; coin: string | null }, o: { turn: boolean }): void;
  stepBack(): void;                                                             // landing zoom, same direction
  dragStart(x: number, y: number): void; dragMove(x: number, y: number): void; dragEnd(): void;
  key(k: 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown' | 'Escape'): void;
  turnTo(az: number): void;                                                     // levels the tilt
  hover(h: Hit | null): void;
  tick(dtSec: number): void;
};
```

Behaviour (visual direction 6, 6.1, 6.2; design 6):

- **Drag** turns the sky so the point under the pointer stays under it; release eases out. A press that moves less than 4 px is a click.
- **Arrow keys** turn by 6° and tilt by 3°, divided by the zoom. **Esc** or a click on empty sky steps back.
- **Pick order:** a moon of the selected planet, an asteroid or dust piece of the selected planet (within 5 px, nearest first), a planet (inside its outermost ring), a star (within 9 px). Belts of unselected planets are not pickable.
- **Selecting a planet** sets `company` in the URL (and clears `coin`), turns and zooms to `focusTarget`, veils every other planet at 72% paper, doubles the latitude lines, names every moon in italic, and draws the leader-line notes: "new arrivals" at the belt's outer edge in gold, "oldest" at its inner edge, each issuer's name beside its ring in its colour.
- **Selecting a moon or a belt piece** of the selected planet sets `coin`; the existing token card opens; the body gets a white ring.
- **Selecting a star** sets `company` to the star; the existing star card opens; a white ring and an italic ticker appear; the camera does not move.
- **A selection that arrives from the URL** (a table row, a feed row, a shared link, Back) turns the camera to it, a star included.
- **Hover:** planets, moons, stars and (on the selected planet) pieces show a thin ink ring and one tooltip, a page element next to the pointer, with text only: a planet's ticker and "N bodies"; a moon's or piece's `sceneLabel` name, or its shortened address when the name is unknown; a star's ticker, its issuer and its price or "no market data".
- **When the model changes:** a selected planet or star that is still in the model stays selected; a selected coin that is no longer one of the planet's bodies or moons is cleared from the URL; a selected company that is gone steps the view back and clears `company`.

- [ ] **Step 1: Write the failing tests** for: the pick order with overlapping targets; no belt pick on an unselected planet; a click versus a drag at 3 px and 5 px; drag keeps the grabbed direction under the pointer; tilt stops at ±30°; arrow keys slow down when zoomed; `select` with `turn: false` leaves the target camera alone; the three "model changes" cases; reduced motion reaches the target in one tick; SkyView writes `company` and `coin` through `useView().set` and reacts to a `company` set from outside by turning.
- [ ] **Step 2: Run them; they fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Tests pass; full gate.**
- [ ] **Step 5: Look at it** (`/?scene=1`): drag a full circle; select the hottest planet, a moon, a belt piece, a star; Esc. Screenshots of the focused view with its notes and of a hovered piece's tooltip go in the report.
- [ ] **Step 6: Commit** `feat(web): turning, picking and the focused planet (plan 4, task 4)`.

---

### Task 5: The page around the sky

**Files:**
- Create: `web/src/shell/ViewSwitch.tsx`, `Drawer.tsx`, `Compass.tsx`, `shell.css`
- Modify: `web/src/App.tsx`, `web/src/state/url.ts`, `web/src/state/useView.ts`, `web/src/state/scene.ts` (`FEATURES.sky = true`; `SCENE_BUILT` removed in favour of it), `web/src/cards/ArrivalsFeed.tsx`, `web/src/cards/cards.css`, `web/src/table/table.css`, `web/src/theme/base.css`, `web/src/scene/SkyView.tsx` (the `scene=1` gate goes)
- Test: `web/test/url.test.ts`, `web/test/App.test.tsx`, `web/test/shell/Drawer.test.tsx`, `Compass.test.tsx`, `ViewSwitch.test.tsx`, `web/test/scene.test.ts`, `web/test/css.test.ts`

**Interfaces:**
- Consumes: Tasks 1 to 4.
- Produces: `View.mode: 'sky' | 'tables'` (URL `view=tables`; `sky` is the default and is not written); `pageMode(features, webgl, narrow, contextLost): { mode: 'tables-only' | 'sky'; notice: string | null }` in `state/scene.ts`, replacing `viewMode`.

Behaviour (visual direction 7.1, 7.4, 7.5, 7.7):

- **Page mode.** `tables-only` (exactly today's page) when the window is under 900 px, when WebGL is missing, or after the context was lost; the notice appears for the last two. Otherwise `sky`.
- **Sky layout:** the sky fills the frame. Over it: the wordmark and freshness label top left; the view switch top centre ("Sky", "Tables"; the active segment ink-filled); the arrivals feed top left, 232 px wide, tall enough for six rows and scrolling inside for the rest; the side panel and token card on the right, 300 px; the compass strip bottom centre; "How it works" and "Data by CoinGecko API" bottom right.
- **Tables drawer:** with `view=tables` the existing tables rise from the bottom over 0.5 s (`cubic-bezier(.2, .7, .2, 1)`) to cover the lower two-thirds, with the double rule on three sides; the sky stays live above. Choosing a row sets `mode: 'sky'` together with `company` (and `coin`), so the drawer closes and the sky turns to the body. The skip link becomes "Skip to the tables" and opens the drawer.
- **Feed rows** already set `company` and `coin`; in sky mode that turns the camera (Task 4). 
- **Compass strip** (SVG, 1,200 px wide at the reference scale): the whole circle flattened, azimuth 0 in the centre under "HOTTEST NOW" in gold small caps, "QUIET" at both ends; ticks every 5°, longer at 15° and 45°; one dot per planet in its first issuer's colour with radius `1.3 + planetRadius × 0.13`; a gold glow on surging planets; a white ring on the selected one; white brackets with a faint fill for the current view, wrapping round the ends. A click turns to that direction and levels the tilt. Each dot's accessible name is the planet's ticker. The box leaves room below for the replay scrubber of plan 5 but draws none.
- **Old links:** a URL without `view` opens the sky; `tab`, `sort` and the filters are kept for when the drawer opens.
- **"How it works"** now shows the sky glossary entries and "Reading the sky".

- [ ] **Step 1: Write the failing tests** for: `parseView`/`toSearch` round trips with `view=tables` and its absence, and a hostile `view` value falling back to sky; `pageMode` in all four cases; the App renders today's page unchanged under 900 px (snapshot of roles and labels); the drawer is `inert` when closed and focusable when open; a row click in the drawer writes `mode: 'sky'` and the selection in one history entry; the context-lost callback switches to tables with the notice (Review Focus 4) and a zero-size host draws nothing (Review Focus 5); the compass has one named dot per planet, a click at 75% of its width calls `turnTo(90)`; the attribution is present in both modes; the feed list keeps `overflow-x: hidden`.
- [ ] **Step 2: Run them; they fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Tests pass; full gate.**
- [ ] **Step 5: Look at it** under `npm run preview` (real policy): 1600 × 900, 1280 × 720, 1000 × 700 and 800 × 900 (tables only). Open and close the drawer; pick a row; click the compass; open "How it works". Nothing scrolls sideways; no console or policy error. Screenshots of each size go in the report.
- [ ] **Step 6: Measure.** In `vite dev` only, `/?stress=20000` repeats the sample's bodies until 20,000 pieces exist and labels the page "Stress test: sample bodies repeated". With the browser pane in view, record the frame rate over 10 seconds at 1600 × 900 (target: 50 or better) and the time from navigation to the first drawn frame (target: under 3 s). A test proves the stress code and its label are absent from `web/dist`. Put both numbers in the report, with the machine named only as "the controller's laptop".
- [ ] **Step 7: Commit** `feat(web): the sky is the page: switch, drawer, compass (plan 4, task 5)`.

**Owner checkpoint (first look, and colours).** The controller sends screenshots of the landing view, a turned view, a focused planet, the drawer and the compass, plus one image sheet of every planet's body colour with its ticker. The owner can also run it: `npm run dev:web`, then open the address it prints. The owner answers three things: is the band too crowded (call 1); are the colours right; anything that looks wrong. What comes back is fixed before Task 6 as one fix round.

---

### Task 6: Things that happen (launches, re-ranking, the surge)

**Files:**
- Create: `web/src/scene/events.ts`, `web/src/scene/render/effects.ts`
- Modify: `web/src/scene/controller.ts`, `web/src/scene/render/renderer.ts`, `overlay.ts`, `web/src/scene/SkyView.tsx`, `web/src/shell/Compass.tsx`, `web/src/scene/types.ts`
- Test: `web/test/scene/events.test.ts`, `controller.test.ts`, `web/test/shell/Compass.test.tsx`

**Interfaces:**
- Consumes: Tasks 1 to 5; `Data.arrivals`.
- Produces:

```ts
// types.ts
export type SceneEvent =
  | { kind: 'launch'; companyId: string; mint: string; factory: string | null; flight: boolean }
  | { kind: 'promoted' | 'demoted'; companyId: string; mint: string }
  | { kind: 'newPlanet'; companyId: string };
// SkyRenderer gains: play(e: SceneEvent, timeSec: number): void;  setLayoutBlend(from: SkyModel, to: SkyModel, k: number): void

// events.ts
export function createArrivalWatcher(): (events: ReadonlyArray<ArrivalEvent>, nowSec: number) => SceneEvent[];

// controller.ts gains
//   offerModel(m, nowMs): 'applied' | 'held'    applies ranks and sizes on the beat
```

Behaviour (visual direction 2.4, 5.2, 5.8, 7.5; design 5):

- **The watcher** returns nothing for the first list it sees. After that it returns one event per arrival it has not seen (keyed by kind, mint, company and time) that is no older than 180 seconds. A launch whose `originDex` is one of `FACTORIES` names that factory; any other origin has `factory: null`. At most 12 launches of one call have `flight: true`, the newest first; the rest have `flight: false`. `star_to_planet` becomes `newPlanet`.
- **A launch with a flight:** a gold point with a soft glow leaves the factory and reaches the outer edge of its planet's belt in 2.5 s, easing out, a dashed gold line (3 on, 4 off) drawing behind it; on arrival a thin gold ring expands from the landing point while the trace fades over 1.8 s. The part of the trace in view is drawn even when the planet is not. **Without a flight**, or under reduced motion, only the ring.
- **The compass** sends an expanding gold ring from the planet's dot for every launch, flight or not.
- **The feed's** new-row flash already exists; it is not changed.
- **Re-ranking:** a new model whose ranks or radii differ from the one on screen is held until 300 s have passed since the last one was applied, the pointer is up and no planet is selected; the first model applies at once. When applied, planets glide to their new places and sizes over 3 s, ease-in-out, the shorter way round; under reduced motion they cut. Belts, moons, stars and figures always follow the newest data; only places and sizes wait.
- **Surging planets** get the soft gold halo about 3.4 radii wide, pulsing slowly, and "surging" in gold before the sub-label.
- **`promoted`, `demoted` and `newPlanet`** are delivered to the renderer, which in this task only redraws (Task 7 animates them).

- [ ] **Step 1: Write the failing tests** for: nothing on the first list; one event per unseen arrival; nothing older than 180 s; 300 launches in one call give exactly 12 flights, the newest, and 288 without (Review Focus 6); an unknown origin has no factory; a repeated list gives nothing; `offerModel` holds while dragging, while selected and inside the beat, and applies at once on first data; the glide's midpoint is half-way by the shorter way; a compass ring is asked for on every launch.
- [ ] **Step 2: Run them; they fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Tests pass; full gate.**
- [ ] **Step 5: Look at it.** In `vite dev`, the sample's newest launches can be replayed with `/?replaySample=1` (dev only, labelled "Sample launches replayed", proven absent from `web/dist` by a test): flights from each factory, a launch with no factory, a burst, the compass rings, reduced motion. Screenshots of a flight in progress and of a landing ring go in the report.
- [ ] **Step 6: Commit** `feat(web): launches fly, planets re-rank, surges glow (plan 4, task 6)`.

---

### Task 7: Promotion, demotion and a star becoming a planet (may be cut)

This task is last on purpose: it animates three rare events the visual direction marks "call, not mocked". If the first look or the calendar says so, it is dropped whole and the events keep their plain redraw from Task 6.

**Files:**
- Modify: `web/src/scene/render/effects.ts`, `renderer.ts`, `overlay.ts`
- Test: `web/test/scene/effects.test.ts`

**Interfaces:** `export function spiralPoint(shape: BeltShape, fromT: number, toOrbit: number, angle0: number, k: number): { x: number; y: number }` (planet radii; `k` from 0 to 1) in a new pure file `web/src/scene/sky/spiral.ts`.

- **Promoted** (5.5): the piece brightens, leaves the belt outward along a spiral over 2.5 s while its new ruled orbit draws itself behind it, then becomes the moon glyph. **Demoted:** the reverse; the orbit fades and the body spirals into the outer belt. **New planet** (5.6): the star swells, an ink outline and its ring draw on, and it glides to its place in the band over 3 s. Each runs only when its planet (or star) is in view; under reduced motion none runs.

- [ ] **Step 1: Failing tests:** `spiralPoint` starts on the belt at `fromT` (k = 0), ends on the orbit radius (k = 1), its distance from the planet never decreases on the way out, and every point is finite for a one-piece belt.
- [ ] **Step 2: Fail. Step 3: Implement. Step 4: Pass; full gate.**
- [ ] **Step 5: Look at it** with a dev-only trigger (`/?demoEvent=promoted|demoted|newPlanet`, labelled on screen "Demonstration of an animation, not an event", absent from `web/dist` by test).
- [ ] **Step 6: Commit** `feat(web): promotions, demotions and new planets are animated (plan 4, task 7)`.

---

### Task 8: Documents, whole-plan review, release `site-v3`

**Files:**
- Modify: `docs/runbook.md` (new section 17), `docs/superpowers/specs/2026-12-03-solarsystem-design.md` ("Changes since approval (plan 4)" and the as-built notes in 5, 6, 6a and 8.3), `docs/visual-direction.md` (section 10: what is settled), `README.md` (the scene, three.js among the dependencies)

- [ ] **Step 1: Documents.** Runbook section 17: what `site-v3` changes (the page only; no server update, no deploy); build and upload exactly as 16.2 with the tag `site-v3`; checks in the browser (the sky opens, turning, a planet, the drawer, the compass, "How it works" has "Reading the sky", a phone-width window shows the tables, the attribution); going back (upload `site-v2`); the compatibility table gains a row: `site-v3` reads `recorder-v5` and `recorder-v6` data. The design document records every call at the top of this plan as built, and what was left out (dust fading, constellations, replay, search, small screens).
- [ ] **Step 2: Whole-plan review** on the most capable model, against both documents, with the sample and a real browser; one fix wave.
- [ ] **Step 3: Gate.** On `main`: `npm ci && npm run build && npm run typecheck && npm test && npm run check:sensitive && npm audit --audit-level=high`, all clean; `npm run rehearse` ends with `REHEARSAL OK` (the server build still installs the web workspace's dev dependencies).
- [ ] **Step 4: Final look** at the built site under `npm run preview`: every check of runbook section 17, at 1600 × 900 and 1280 × 720, with reduced motion on and off; frame rate and time to first frame measured again.
- [ ] **Step 5:** Tag `site-v3` (annotated) on `main`, push the tag, rebuild `docs/runbook.pdf`, hand the owner section 17.

### Owner steps

- Approve this plan.
- After Task 5: the first look and the colour sheet (about 15 minutes).
- After Task 8: runbook section 17, one upload, about 15 minutes. No server command, no deploy.
