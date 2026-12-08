# Plan 9: Orbit Cut and Cap Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** No orbit line or moon of one planet is drawn inside a smaller neighbour's system, and a planet with many moons packs its orbits closer so its reach stops growing.

**Architecture:** The cap is one spacing rule in `web/src/scene/sky/moons.ts`; everything that reads `SkyMoon.orbit` follows. The cut is a pure module (`web/src/scene/sky/reach.ts`: who gives way to whom, and a system's edge as an ellipse) used by the 2D overlay, which draws orbit lines widest system first and clears each kept system's ellipse before drawing its lines. Nothing in WebGL, the layout or the data changes.

**Tech Stack:** TypeScript, Node 24, React, Vite, three.js, 2D canvas overlay, vitest.

**Spec:** `docs/superpowers/specs/2026-12-08-orbit-cut-and-cap-design.md` (approved 8 Dec 2026). Round one's clearing, which stays underneath: `docs/superpowers/specs/2026-12-07-polish-design.md`.

## Global Constraints

- The repository is public: no API keys, real names, emails, `/Users/` paths, AWS ids, IP addresses, bucket names or the site address in files, commit messages, branch names, pull requests or fixtures. Run `npm run check:sensitive` before every commit. Never change the repo's git identity.
- No CoinGecko API call. Do not read `../.env`. Nothing from `../` is copied in. Never run `aws` or `cdk`.
- Nothing in `recorder/`, `infra/`, `shared/` or the published file shapes changes.
- No logo artwork is added or changed.
- Nothing is drawn or counted that is not in the data this minute. The dev-only switch of Task 2 is behind `import.meta.env.DEV` and says on the page that it is on.
- Published text is rendered as text only.
- The built site passes the live Content-Security-Policy unchanged and keeps exactly three scripts.
- Node 24: run `source ~/.nvm/nvm.sh && nvm use` at the start of every shell.
- No raw control, bidi or zero-width characters in files; use `\u` escapes.
- Never force-push; never rewrite pushed history. Implementers commit and never push.
- Every number that shapes the scene is in `SCENE` (`web/src/scene/legend.ts`), and "How it works" quotes it from there.
- 60 fps headless at 1600 x 900, 1280 x 720 and 375 x 812. No allocation per frame in the overlay's draw path.
- Belts are not cut. Planets, rows and planet sizes do not move.
- Feature freeze is 13 Dec 2026: no task starts on or after that day.

## Review Focus

1. A planet with no belt pieces and no moons (reach 0): it cuts nothing beyond its globe, and nothing is NaN. (Task 3)
2. Three systems overlapping in a chain, widest to smallest: the smallest is whole, the middle is cut only by the smallest, the widest by both. (Task 3)
3. Two systems of equal reach: the same one gives way on every frame and at every camera position, so nothing flickers while the sky turns. (Task 3)
4. A planet with 12, 30 or 200 moons: every orbit is distinct and finite, and the order by seniority holds. (Task 1)
5. A neighbour behind the viewer or not seen this frame (`placed.seen` 0): it clears nothing and hides no moon. (Task 4)
6. A launchpad highlight or a selection veil is on: the clearing removes lines fully, and the dimming of what is left is as before. (Task 4)
7. A selected, zoomed planet: its system edge scales with the zoom, its own orbits and moons are whole, and its neighbours' lines are cut inside it. (Task 4)

---

## File Structure

- `web/src/scene/legend.ts`: two new `SCENE` numbers; two new sentences in the `moons` entry of "How it works".
- `web/src/scene/sky/moons.ts`: `moonOrbitStep(count)`; `buildMoons` uses it.
- `web/src/scene/sky/reach.ts` (new): pure geometry of the cut. No canvas, no three.js.
- `web/src/scene/render/overlay.ts`: draw order, ellipse clearing, the wider `hidden` rule.
- `web/src/scene/stress.ts`, `web/src/scene/SkyView.tsx`: the dev-only `?moons=N` switch.
- `docs/visual-direction.md`, both design documents, `docs/runbook.md`: Task 5.

---

### Task 1: The cap

**Files:**
- Modify: `web/src/scene/legend.ts` (the `SCENE` moon block near `moonOrbitStep`; the `moons` text)
- Modify: `web/src/scene/sky/moons.ts` (`buildMoons`)
- Modify: `docs/visual-direction.md` (the line "Orbits start at 2.95 r and step out 0.48 r per moon")
- Test: `web/test/scene/moons.test.ts`, `web/test/scene/legend.test.ts`

**Interfaces:**
- Produces: `SCENE.moonOrbitFull: 6`, `SCENE.moonOrbitStepMin: 0.24`; `export function moonOrbitStep(count: number, s = SCENE): number` in `moons.ts`. `SkyMoon.orbit` keeps its meaning (planet radii).

- [ ] **Step 1: Write the failing tests** in `moons.test.ts`

```ts
describe('moonOrbitStep', () => {
  it('is today’s step up to the full count', () => {
    for (const n of [0, 1, 2, 6]) expect(moonOrbitStep(n)).toBe(0.48);
  });
  it('packs orbits so the outermost stays where the sixth was', () => {
    for (const n of [7, 9, 11]) expect(2.95 + moonOrbitStep(n) * (n - 1)).toBeCloseTo(5.35, 10);
  });
  it('never goes below the smallest step, so the reach grows again past it', () => {
    for (const n of [12, 30, 200]) expect(moonOrbitStep(n)).toBe(0.24);
    expect(2.95 + moonOrbitStep(12) * 11).toBeCloseTo(5.59, 10);
  });
  it('reads its numbers from the scene it is given', () => {
    expect(moonOrbitStep(5, { ...SCENE, moonOrbitFull: 3 })).toBeCloseTo(0.24, 10);
  });
});

it('buildMoons spaces 9 moons evenly from 2.95 to 5.35, in seniority order', () => {
  const [bodies, rows] = both(Array.from({ length: 9 }, (_, i) => [`m${i}`, 100 + i, 1]));
  const ms = buildMoons(bodies, rows, 40);
  expect(ms.map((m) => m.mint)).toEqual(Array.from({ length: 9 }, (_, i) => `m${i}`));
  expect(ms[0]!.orbit).toBeCloseTo(2.95, 10);
  expect(ms[8]!.orbit).toBeCloseTo(5.35, 10);
  expect(ms[4]!.orbit - ms[3]!.orbit).toBeCloseTo(0.3, 10);
});
it('buildMoons gives 200 moons 200 distinct, finite orbits', () => {
  const [bodies, rows] = both(Array.from({ length: 200 }, (_, i) => [`m${String(i).padStart(3, '0')}`, i, 1]));
  const orbits = buildMoons(bodies, rows, 40).map((m) => m.orbit);
  expect(new Set(orbits).size).toBe(200);
  expect(orbits.every(Number.isFinite)).toBe(true);
});
```

In `legend.test.ts`: the `moons` text contains `6` and changes when `moonOrbitFull` is set to 4 (follow the file's existing pattern for `highlightDim`).

- [ ] **Step 2: Run** `npx vitest run web/test/scene/moons.test.ts web/test/scene/legend.test.ts`. Expected: FAIL, `moonOrbitStep` is not exported.

- [ ] **Step 3: Implement.** Add the two numbers to `SCENE` with a comment naming this design. `moonOrbitStep(count, s)`: `count <= s.moonOrbitFull` gives `s.moonOrbitStep`; otherwise `Math.max(s.moonOrbitStepMin, (s.moonOrbitStep * (s.moonOrbitFull - 1)) / (count - 1))`. `buildMoons` computes the step once from the number of moons and sets `orbit: SCENE.moonOrbitStart + step * k`.

- [ ] **Step 4: Words.** In the `moons` text, after the seniority sentence, add exactly (numbers from `s`):
  `` `A planet with more than ${s.moonOrbitFull} moons packs their orbits closer together, so it reaches little or no further than one with ${s.moonOrbitFull}; there a moon arriving or leaving shifts the other orbits a little. ` ``
  Update the visual-direction line to state the rule and the two numbers.

- [ ] **Step 5: Run** the two test files, then `npm test`, `npm run typecheck`. Expected: PASS. Fix any existing test that pinned an orbit beyond the sixth moon by stating the new value, never by loosening it.

- [ ] **Step 6: Commit** `feat(web): orbits pack closer past six moons (plan 9, task 1)` after `npm run check:sensitive`.

---

### Task 2: A dev-only scene with crowded moons

The sample data has no two systems that overlap, so the cut cannot be seen with it.

**Files:**
- Modify: `web/src/scene/stress.ts`, `web/src/scene/SkyView.tsx` (beside the existing `stress` state and its on-page label)
- Test: `web/test/scene/stress.test.ts`

**Interfaces:**
- Produces: `export function moonsTarget(search: string): number | null` (reads `?moons=`, 1 to 40, same validation style as `stressTarget`); `export function repeatMoons(companies: ReadonlyArray<CompanyView>, perPlanet: number): CompanyView[]`; `export const MOONS_LABEL = 'Test scene: sample moons repeated'`.

- [ ] **Step 1: Write the failing tests**: `moonsTarget('?moons=12')` is 12; `''`, `'?moons=0'`, `'?moons=41'`, `'?moons=1e1'` are null. `repeatMoons(companies, 9)`: a planet with 2 moon bodies ends with 9 moon bodies whose mints are unique (`mint~round`, as `repeatBodies` does); a planet with no moon body is returned unchanged (same object); belt bodies are untouched; a planet that already has 9 or more is unchanged.
- [ ] **Step 2: Run** `npx vitest run web/test/scene/stress.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** both functions in `stress.ts`. In `SkyView.tsx` apply `repeatMoons` under `import.meta.env.DEV` only, after `repeatBodies` when both are asked for, and show `MOONS_LABEL` where `STRESS_LABEL` is shown.
- [ ] **Step 4: Run** the test file, `npm run typecheck`, then `npm run build` and confirm the built scripts do not contain the label: `grep -rc "sample moons repeated" web/dist/assets` prints 0 for every file.
- [ ] **Step 5: Commit** `feat(web): dev-only scene with repeated moons (plan 9, task 2)`.

---

### Task 3: The geometry of the cut

**Files:**
- Create: `web/src/scene/sky/reach.ts`
- Test: `web/test/scene/reach.test.ts`

**Interfaces:**
- Consumes: `outermostOrbit(p)` from `web/src/scene/sky/stance.ts` (planet radii; 0 when the planet has neither belt pieces nor moons).
- Produces:

```ts
/** A planet's reach in scene units: outermostOrbit(p) * p.place.radius. Camera-independent. 0: no system. */
export function systemReach(p: Pick<SkyPlanet, 'belt' | 'pieces' | 'moons' | 'place'>): number;

/**
 * Indices of `planets`, the system that gives way most first and the one kept whole last: by reach, widest first;
 * equal reaches by heat rank, unranked first, then the larger rank number first; then by id, descending.
 * Planet i gives way to planet j exactly when j comes after i here and systemReach(j) > 0.
 * Written into `out` (grown if short) and returned; no other allocation.
 */
export function cutOrder(planets: ReadonlyArray<SkyPlanet>, out?: Int32Array): Int32Array;

/** A kept system's edge on screen: its outermost orbit, tilted and squashed, grown by `margin` css px all round. */
export interface SystemEdge { x: number; y: number; a: number; b: number; tilt: number }
export function systemEdge(p: SkyPlanet, x: number, y: number, px: number, margin: number, into: SystemEdge): SystemEdge | null; // null when reach is 0
export function insideEdge(e: Readonly<SystemEdge>, x: number, y: number): boolean;
```

`a = outermostOrbit(p) * p.place.radius * px + margin`, `b = outermostOrbit(p) * p.place.radius * px * p.belt.squash + margin`, `tilt = p.belt.tilt`.

- [ ] **Step 1: Write the failing tests** in `reach.test.ts`, with a small `planet(id, radius, moons, pieces, heatRank)` helper built on `buildMoons`-shaped moons:
  - `systemReach` is 0 for no pieces and no moons; is `belt.outer * radius` with pieces and no moons; is the last moon's orbit times the radius with moons.
  - chain: reaches 300, 200, 100 give `cutOrder` `[widest, middle, smallest]` whatever the input order.
  - ties: equal reaches, heat ranks 2 and 5: the planet ranked 5 comes first (gives way). Rank null against rank 9: null first. Equal ranks: the greater id first.
  - a reach-0 planet may sit anywhere, and `systemEdge` for it is null.
  - `cutOrder` is the same for the same planets called twice, and reuses `out` when it is long enough (`toBe` the same array).
  - `systemEdge`: for squash 0.5, tilt 0, reach 100 scene units, px 1, margin 3: `a` 103, `b` 53. `insideEdge` is true at the centre and at `(x + 102, y)`, false at `(x + 104, y)` and `(x, y + 54)`; with tilt `Math.PI / 2` the long axis is vertical: true at `(x, y + 102)`, false at `(x + 54, y)`.
  - nothing returned is NaN when `px` is 0 or a planet's radius is 0.
- [ ] **Step 2: Run** `npx vitest run web/test/scene/reach.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `reach.ts`.** `cutOrder` sorts indices in place in `out` (insertion sort; the sky has tens of planets).
- [ ] **Step 4: Run** the test file and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): which system gives way, and a system's edge (plan 9, task 3)`.

---

### Task 4: The cut in the overlay

**Files:**
- Modify: `web/src/scene/render/overlay.ts` (the `hidden` closure and the orbit block at the top of `draw`; `clearDisc` gains an ellipse sibling)
- Modify: `web/src/scene/legend.ts` (the `moons` text)
- Test: `web/test/scene/overlay.test.ts`, `web/test/scene/legend.test.ts`

**Interfaces:**
- Consumes: `cutOrder`, `systemEdge`, `insideEdge`, `SystemEdge` from Task 3; `SCENE.orbitClear`.
- Produces: no new export. `OverlayScene` is unchanged.

The draw order of the orbit block becomes:

1. For each index in `cutOrder(model.planets)`, skipping the selected planet and planets with `placed.seen !== 1`: clear its system edge (when it has one) at full strength, then draw its orbit lines at the alpha it has today (veil and highlight).
2. Every seen planet clears its globe disc, as today.
3. The selected planet, when seen: clear its system edge, draw its orbits whole, clear its globe disc, as today's step with the edge clearing added in front.
4. Moons, as today.

The margin passed to `systemEdge` is `SCENE.orbitClear * px` for that planet (`px = placed.px[i] * placed.k[i]`), the scaling the globe clearing uses.

The order is by reach in scene units, not screen pixels, so it does not change as the camera moves (Review Focus 3); the design's "on screen" is met by the edge, which is drawn in screen pixels.

Picking needs no change: a moon is pickable only on the selected planet (`onSelected` in `web/src/scene/pick.ts`), and a selected planet's moons are all drawn. Do not add picking of unselected moons.

`hidden(mx, my)` for a moon of planet `owner` is also true when the point is inside the edge of a seen planet `j` that comes after `owner` in the cut order. A selected planet's moons are never hidden, as today. Edges and each planet's position in the order are worked out when `s.changed` is true and kept in reused arrays; the per-moon check allocates nothing.

- [ ] **Step 1: Write the failing tests** in `overlay.test.ts`, using the file's recording canvas and two overlapping planets, wide `W` (9 moons) and small `S` (1 moon) placed so `S`'s centre is inside `W`'s outermost orbit:
  - the recorded ops show, in order: `W`'s orbit ellipses; a `destination-out` ellipse at `S` with `S`'s edge axes; `S`'s orbit ellipse; then the globe discs. `globalAlpha` is 1 at every `destination-out` fill.
  - a moon of `W` whose position at the test's `timeSec` is inside `S`'s edge is not drawn; one outside is; `S`'s own moon is drawn even though it is inside `W`'s system.
  - with `W` selected: `W`'s orbit ellipses come after a `destination-out` ellipse at `W`, all 9 moons of `W` are drawn, and `S`'s line is still drawn before `W`'s clearing.
  - with `S` not seen (`placed.seen` 0): no ellipse is cleared at `S` and no moon of `W` is hidden by it.
  - with a launchpad highlight that dims `W`: the clearing at `S` is still at alpha 1 and `W`'s lines are still at `SCENE.highlightDim`.
  - a planet with no pieces and no moons adds no `destination-out` ellipse.
  - two draws with `changed: false` after one with `changed: true` record the same ops (the kept arrays are used, not stale).
  - the existing `highlight: null` recording test still passes for the sample scene, where no systems overlap, apart from the added clearing ops; update its expectation by stating them, not by loosening it.
- [ ] **Step 2: Run** `npx vitest run web/test/scene/overlay.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the draw order and `hidden` as above. `clearEllipse(ctx, e: SystemEdge)` mirrors `clearDisc` with `ctx.ellipse(e.x, e.y, e.a, e.b, e.tilt, 0, TAU)`.
- [ ] **Step 4: Words.** Replace the sentence "A moon passing behind another planet is not drawn until it comes out; selecting its planet shows all its moons and its orbits whole." with exactly:
  `'Where two planets’ systems overlap, the one that reaches less far is kept whole: the wider one’s orbit lines stop at its edge, and a moon passing through it, or behind any planet, is not drawn until it comes out; selecting a planet shows all its moons and its orbits whole. '`
  Add a `legend.test.ts` assertion that the `moons` text contains "kept whole".
- [ ] **Step 5: Run** `npm test`, `npm run typecheck`, `npm run build`, `npm run check:sensitive`. Expected: PASS, 0 findings, three scripts in `web/dist/assets`.
- [ ] **Step 6: Commit** `feat(web): orbits and moons stay out of a smaller neighbour's system (plan 9, task 4)`.

**After the task review, the controller (not the implementer):**

- Looks in a real browser. The crowded scene exists only in `vite dev`, so this one look runs `npm run dev -w web` from a background shell with `/?moons=9` and `/?moons=14`; the normal look at the built site runs the preview on port 4173 with the sample as it is. Stop each server when done. Check: no line of a wide system inside a smaller neighbour; a thin clear border; the smaller system whole; a selected planet whole; the strip at 375 x 812; reduced motion.
- Measures frame rates headless at the three sizes, on the built preview and on the dev server with `?moons=14`, and deletes the scratch browser profile after each run.
- Tunes `moonOrbitFull`, `moonOrbitStepMin` and the margin only if the look calls for it, as a small reviewed change, with a `Ruling:` line in the ledger.

---

### Task 5: Documents, release and tag

**Files:**
- Modify: `docs/superpowers/specs/2026-12-08-orbit-cut-and-cap-design.md` (add "As built")
- Modify: `docs/superpowers/specs/2026-12-03-solarsystem-design.md` (its list of changes since approval), `docs/visual-direction.md` (the moons section: the cut)
- Modify: `docs/runbook.md` (new section 21)
- Rebuild, never commit: `docs/runbook.pdf`

- [ ] **Step 1: "As built".** State the final values of the numbers, whether orbits step or glide when a moon arrives on a planet over the cap (step, unless the scene's existing arrival animation already moves them), every ruling from the ledger, and anything left for the owner's eye.
- [ ] **Step 2: Runbook section 21**, "Orbits that stay out of a neighbour's system (release site-v9)", shaped like section 20: 21.1 what changes and what does not (site only; no server step; no `cdk deploy`); 21.2 build and upload, by reference to 17.2 and 17.3 with `site-v9`, ending with the stored-copy check and its cure; 21.3 checks in the browser (a wide system beside a smaller one: lines stop at the smaller one's edge; select the wide planet: orbits and moons whole; a planet with more than six moons: orbits closer together; "How it works", Moons, has the two new sentences), with "things that look wrong and are not" (a moon missing while it crosses a neighbour) and "if not"; 21.4 going back to `site-v8`. Never write the site address.
- [ ] **Step 3: Commit** `docs: orbit cut and cap as built; runbook section 21 (plan 9, task 5)`.
- [ ] **Step 4 (controller): the whole-plan review**, one fix wave, a scoped re-review.
- [ ] **Step 5 (controller): rebuild `docs/runbook.pdf`** and send it to the owner.
- [ ] **Step 6 (controller): the full gate on main**: `npm ci`, `npm run build`, `npm run typecheck`, `npm test`, `npm run check:sensitive`, then `npm run rehearse`. Expected: all pass, 0 findings, "REHEARSAL OK".
- [ ] **Step 7 (controller): tag** `site-v9` (annotated) on main and push the tag. The upload is the owner's.
