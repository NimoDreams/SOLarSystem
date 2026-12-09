# Plan 10: Systems That Never Overlap, in Four Rows: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** At rest and not held, no planet's system touches another's: planets sit in four fixed rows, each claiming the room its system needs now, and neighbours in a row glide aside when a system grows.

**Architecture:** The cap becomes hard in `web/src/scene/sky/moons.ts`, so the tallest possible system is known. `web/src/scene/sky/layout.ts` gains a system's box (`systemBox`) and one placing core used two ways: `layoutPlanets` (newest order and sizes, as now) and `relayout` (the order and globe sizes on screen, the newest systems). The controller puts a `relayout` on screen at once when only systems changed; order and globe sizes still wait for the beat. The cut of plan 9 is untouched and remains the safety net.

**Tech Stack:** TypeScript, Node 24, React, Vite, three.js, 2D canvas overlay, vitest.

**Spec:** `docs/superpowers/specs/2026-12-08-no-overlap-rows-design.md` (approved 8 Dec 2026). The cut and cap it builds on: `docs/superpowers/specs/2026-12-08-orbit-cut-and-cap-design.md`.

## Global Constraints

- The repository is public: no API keys, real names, emails, `/Users/` paths, AWS ids, IP addresses, bucket names or the site address in files, commit messages, branch names, pull requests or fixtures. Run `npm run check:sensitive` before every commit. Never change the repo's git identity.
- No CoinGecko API call. Do not read `../.env`. Nothing from `../` is copied in. Never run `aws` or `cdk`.
- Nothing in `recorder/`, `infra/`, `shared/` or the published file shapes changes.
- No logo artwork is added or changed.
- Nothing is drawn or counted that is not in the data this minute. The dev-only `?moons=N` scene stays behind `import.meta.env.DEV` and says on the page that it is on.
- Published text is rendered as text only.
- The built site passes the live Content-Security-Policy unchanged and keeps exactly three scripts.
- Node 24: run `source ~/.nvm/nvm.sh && nvm use` at the start of every shell.
- No raw control, bidi or zero-width characters in files; use `\u` escapes.
- Never force-push; never rewrite pushed history. Implementers commit and never push.
- Every number that shapes the scene is in `SCENE` (`web/src/scene/legend.ts`), and "How it works" quotes it from there.
- 60 fps headless at 1600 x 900, 1280 x 720 and 375 x 812. The layout runs per model, never per frame.
- The hottest planet stays at azimuth 0 exactly. Slot k goes to row k mod 4. Planet sizes, moon sizes, belts and the heat order do not change.
- The cut's code and tests (`reach.ts`, the overlay) do not change.
- Feature freeze is 13 Dec 2026: no task starts on or after that day.

## Review Focus

1. A row whose claims add to more than 360 degrees (hundreds of large systems): claims are scaled to fit, nothing is NaN or thrown, and other rows are still clear. (Task 2)
2. One planet, two planets, and fewer planets than rows: empty rows divide nothing by zero, and the hottest is at azimuth 0. (Task 2)
3. Two boxes that are clear in angle are also clear on screen wherever the camera looks at the landing zoom, not only at the centre of the view. (Task 2)
4. A system grows while a planet is selected or the pointer is down: nothing moves until the hold ends, then the room is made. (Task 3)
5. A system grows while a change of order is waiting for the beat: room is made at once in the order on screen, and the new order still arrives at the beat, not sooner. (Task 3)
6. A system grows while a glide is under way: the glide ends at the new places without a jump. (Task 3)
7. A planet arrives or leaves in the same minute a system grows: the existing "new planet goes on at once" path is used, and `relayout` returning null is not treated as "nothing changed". (Task 3)
8. A planet with 40 or 200 moons: every orbit distinct, finite and in seniority order, the outermost at 5.35 radii. (Task 1)

---

## File Structure

- `web/src/scene/legend.ts`: `SCENE` loses `moonOrbitStepMin`; rows, launchpad elevation, `systemGap`, `rowStartShiftLowest`; the `moons` and `planet-direction` texts.
- `web/src/scene/sky/moons.ts`: `moonOrbitStep` without the floor; new `outermostMoonOrbit(count)`.
- `web/src/scene/sky/layout.ts`: `systemBox`, the placing core, `layoutPlanets` (wider input), `relayout`.
- `web/src/scene/sky/model.ts`: `buildSky` feeds the layout each planet's moon count and whether its belt has pieces; new `systemsOf(model)`.
- `web/src/scene/controller.ts`: a size-only layout goes on screen at once.
- `docs/visual-direction.md`, `docs/demo-script.md`, both design documents, `docs/runbook.md`: Task 4.

---

### Task 1: The hard cap

**Files:**
- Modify: `web/src/scene/legend.ts` (remove `moonOrbitStepMin` and its comment; the `moons` text)
- Modify: `web/src/scene/sky/moons.ts`
- Modify: `docs/visual-direction.md` (the spacing rule plan 9 wrote)
- Test: `web/test/scene/moons.test.ts`, `web/test/scene/legend.test.ts`, any test that names `moonOrbitStepMin` or a reach of 5.59 or 6.07

**Interfaces:**
- Produces: `moonOrbitStep(count: number, s?: SceneValues): number` (same name, no floor); `export function outermostMoonOrbit(count: number, s: SceneValues = SCENE): number` in `moons.ts`: 0 for `count <= 0`, else `moonOrbitStart + moonOrbitStep(count) * (count - 1)`. `SCENE.moonOrbitStepMin` no longer exists.

- [ ] **Step 1: Replace the floor tests** in `moons.test.ts`

```ts
it('packs orbits so the outermost stays where the sixth was, however many moons', () => {
  for (const n of [7, 11, 12, 20, 40, 200]) expect(outermostMoonOrbit(n)).toBeCloseTo(5.35, 10);
});
it('is today’s spacing up to six moons', () => {
  expect(outermostMoonOrbit(0)).toBe(0);
  expect(outermostMoonOrbit(1)).toBe(2.95);
  expect(outermostMoonOrbit(6)).toBeCloseTo(5.35, 10);
});
it('keeps every orbit distinct, finite and in seniority order at 40 and 200 moons', () => {
  // buildMoons with 40 and 200 moon bodies: orbits strictly increasing, all finite, last toBeCloseTo(5.35).
});
```

- [ ] **Step 2: Run** `npm test -w web -- moons` and see them fail.
- [ ] **Step 3: Implement.** `moonOrbitStep` past `moonOrbitFull` returns `s.moonOrbitStep * (s.moonOrbitFull - 1) / (count - 1)`; add `outermostMoonOrbit`; delete `moonOrbitStepMin` from `SCENE` and everywhere it is read.
- [ ] **Step 4: The words.** In the `moons` entry replace the cap sentence with exactly: "A planet with more than 6 moons packs their orbits closer together, so it reaches no further than one with 6 however many it has; there a moon arriving or leaving shifts the other orbits a little." (the 6 from `SCENE.moonOrbitFull`). Update `legend.test.ts` to expect it and to expect the text no longer contains "little or no further".
- [ ] **Step 5: `docs/visual-direction.md`:** the spacing rule says the reach never passes that of six moons; the 0.24 floor is gone as of plan 10.
- [ ] **Step 6: Run** `npm run typecheck && npm test && npm run check:sensitive`. All pass.
- [ ] **Step 7: Commit** `feat(web): a planet's reach never passes that of six moons (plan 10, task 1)`.

---

### Task 2: Four rows spaced by reach

**Files:**
- Modify: `web/src/scene/legend.ts`, `web/src/scene/sky/layout.ts`, `web/src/scene/sky/model.ts`
- Test: `web/test/scene/layout.test.ts`, `web/test/scene/model.test.ts`, `web/test/scene/legend.test.ts`

**Interfaces:**
- Consumes: `outermostMoonOrbit(count)` (Task 1); `beltShape(id, radius)` (`belt.ts`); `issuerRing(radius, n)` (`rings.ts`); `planetOnScreen(dir, cam, vp)` (`project.ts`, tests only).
- Produces, in `SCENE`: `rowElevationsDeg: [2.5, 14, -9, -20.5]`, `factoryElevationDeg: -29`, `systemGap: 6` (reference px), `rowStartShiftLowest: 1 / 6`. `rowStartShift`, `rowAzJitter`, `rowElJitterDeg`, `arcPerRadius`, `arcBase` keep their values.
- Produces, in `layout.ts`:

```ts
/** What the layout must know of a planet's system: how many moons it has and whether its belt has pieces. */
export interface SystemIn { id: string; moons: number; belt: boolean }
export interface PlanetIn extends SystemIn { weight: number | null; heatRank: number | null }
/** Half the width and half the height the layout keeps clear round a planet, in scene units. */
export interface SystemBox { halfWidth: number; halfHeight: number }
export function systemBox(id: string, radius: number, moons: number, belt: boolean): SystemBox;
export function layoutPlanets(ps: ReadonlyArray<PlanetIn>): Map<string, PlanetPlace>;
/** The same planets in the slots and at the radii of `onScreen`, with these systems; null unless `ps` has exactly onScreen's ids. */
export function relayout(ps: ReadonlyArray<SystemIn>, onScreen: ReadonlyMap<string, PlanetPlace>): Map<string, PlanetPlace> | null;
```

- Produces, in `model.ts`: `export function systemsOf(m: SkyModel): SystemIn[]` (`moons: p.moons.length`, `belt: p.pieces.mints.length > 0`).

**The rule (what the body must do; the tests below pin it):**

- `systemBox`: with `shape = beltShape(id, radius)`, `reach = radius * max(belt ? shape.outer : 0, outermostMoonOrbit(moons))`, `moon = moons > 0 ? max(SCENE.moonRadiusMin, radius * SCENE.moonRadiusShare) : 0`, `ring` = the outer edge of `issuerRing(radius, SCENE.issuerRingWidest)` (its radius plus half its width), `k = hypot(sin(shape.tilt), shape.squash * cos(shape.tilt))`: `halfWidth = max(reach + moon, ring)`, `halfHeight = max(reach * k + moon, ring)`.
- An angle for scene units: `deg(atan(units / SCENE.focalRef))`.
- One private core places seats `{ id, slot, radius, moons, belt }`: row `slot % rows`; within a row the order and the right/left alternation as now; a planet's claim in azimuth is `(2 * angle(halfWidth) + angle(systemGap)) / cos(|row elevation| + rowElJitterDeg)` (the furthest from eye level a planet of that row can be nudged, so the claim is never too small); if a row's claims exceed 360 they are scaled to sum to 360 and its spare is 0; otherwise the spare `360 - sum` is shared in proportion to `radius * arcPerRadius + arcBase`; a planet's arc is claim plus share and it sits in the middle; its sideways nudge is `(2 * hash01(id, 'row-az') - 1) * min(rowAzJitter * arc, share / 2)`, 0 for slot 0; its up-and-down nudge is `(2 * hash01(id, 'row-el') - 1) * min(rowElJitterDeg, slack)` where `slack = max(0, half the distance to the nearest row - angle(systemGap) / 2 - angle(halfHeight))`. Row starts: middle 0, upper `+rowStartShift`, lower `-rowStartShift`, lowest `+rowStartShiftLowest`, each times `360 / count in the row`.
- `layoutPlanets` works out order and radii exactly as now, then calls the core. `relayout` takes slot and radius from `onScreen` and calls the core.
- `buildSky` passes each planet `moons` (its count of tier-0 bodies) and `belt` (`buildPieces(bodies, nowSec).mints.length > 0`); build the pieces once and reuse them.

- [ ] **Step 1: Write the failing tests** in `layout.test.ts` (rewrite the tests that pin three rows, the old arcs and the old nudge bounds; keep the ones on order, radii, the hottest at 0 and determinism)

```ts
const box = (id: string, place: PlanetPlace, s: SystemIn) => systemBox(id, place.radius, s.moons, s.belt);
const ang = (u: number) => (Math.atan(u / SCENE.focalRef) * 180) / Math.PI;

it('the rows fit two of the tallest possible boxes plus the gap', () => {
  // tallest: radiusMax, 6 moons, the id-independent worst case k = hypot(sin(beltTiltMax), (beltSquashMin + beltSquashRange) * cos(beltTiltMax))
  const tallest = ang(SCENE.radiusMax * 5.35 * k + SCENE.radiusMax * SCENE.moonRadiusShare);
  const rows = [...SCENE.rowElevationsDeg].sort((a, b) => a - b);
  for (let i = 1; i < rows.length; i++) expect(rows[i]! - rows[i - 1]!).toBeGreaterThanOrEqual(2 * tallest + ang(SCENE.systemGap));
});
it('keeps the band between the launchpads and the constellations', () => {
  expect(Math.max(...SCENE.rowElevationsDeg) + tallest).toBeLessThan(19.7);
  expect(Math.min(...SCENE.rowElevationsDeg) - tallest).toBeGreaterThan(SCENE.factoryElevationDeg + 2);
});
it('no two boxes are closer than the gap, for generated skies', () => {
  // 200 seeds; 1..80 planets; weights and ranks mixed, some null; moons 0..20; belt true/false.
  // For every pair: clear in azimuth (|wrapAz(az1 - az2)| * cos(the larger of |el1|, |el2|) >= ang(hw1) + ang(hw2) + ang(gap) - 1e-9)
  // OR clear in elevation (|el1 - el2| >= ang(hh1) + ang(hh2) + ang(gap) - 1e-9).
});
it('is clear on screen wherever the camera looks at the landing zoom', () => {
  // One generated sky of 40 planets, moons 0..12. Viewport 1600 x 900. For camera az in steps of 15 and tilt in [-30, 0, 30]:
  // every pair with both planetOnScreen(...) non-null has screen boxes (halfWidth * px, halfHeight * px round x, y) that do not intersect.
  // If this fails the angle rule is too small somewhere in the view: widen the claim, never weaken this test.
});
it('deals slots to four rows in turn and keeps the hottest at azimuth 0', () => { /* slot % 4; Object.is(az, 0) */ });
it('scales a row that cannot fit and throws nothing', () => { /* 2,000 planets of 20 moons: every place finite */ });
it('survives 1, 2 and 3 planets', () => { /* finite places, hottest at 0 */ });
it('a system growing moves only its own row, sideways', () => {
  // layoutPlanets(ps) vs the same with one planet's moons 0 -> 6: other rows identical; in its row only az differs.
});
it('relayout keeps slots and radii and gives layoutPlanets’ places when nothing else changed', () => {
  // relayout(ps, layoutPlanets(ps)) deep-equals layoutPlanets(ps); with one planet's moons changed, slot and radius of all are as on screen.
});
it('relayout is null when the planets are not the ones on screen', () => { /* one more, one fewer, one renamed */ });
```

- [ ] **Step 2: Run** `npm test -w web -- layout` and see them fail.
- [ ] **Step 3: Implement** `SCENE`, `systemBox`, the core, `layoutPlanets`, `relayout`; update the header comment of `layoutPlanets` to describe the new rule.
- [ ] **Step 4: `model.ts`:** feed the layout, add `systemsOf`; in `model.test.ts` add: a planet's place from `buildSky` equals `layoutPlanets` given its moon count and belt; `systemsOf(buildSky(x))` reports them.
- [ ] **Step 5: The words.** `legend.test.ts`: `rowElevationsDeg` has length 4 and the text says "four loose rows". In the `planet-direction` entry add, after the sentence on rows, exactly: "They are spaced so that no planet's belt or moons reach into another's; when a planet gains or loses a moon, its neighbours in the row move a little to keep it so." In the `moons` entry, the sentence beginning "Where two planets’ systems overlap" now begins "While planets are moving to new places two systems can briefly overlap; then" and is otherwise unchanged. Pin both in `legend.test.ts`.
- [ ] **Step 6: Run** `npm run typecheck && npm test && npm run check:sensitive`. Fix any test elsewhere that pinned a place, three rows or -15 (search `web/test` for `-15`, `toHaveLength(3)`, `factoryElevationDeg`).
- [ ] **Step 7: Commit** `feat(web): four rows, each planet spaced by its system's reach (plan 10, task 2)`.

---

### Task 3: Room is made at once

**Files:**
- Modify: `web/src/scene/controller.ts` (`offerModel`, `update`, `apply`, the comment on `mayApply`)
- Test: `web/test/scene/controller.test.ts`

**Interfaces:**
- Consumes: `relayout(ps, onScreen)`, `systemsOf(m)` (Task 2); `seatModel(m, places)`, `samePlaces(places, m)`, `placesOf(m)` (existing).
- Produces: no new export. `offerModel` still returns `'applied' | 'held'`: `'held'` whenever the newest model's own layout is not the one on screen.

**The rule:**

- When a model is offered or the clock moves on, and a layout is on screen: `room = relayout(systemsOf(newest), layout)`. If `room` is not null and differs from `layout`, it is the **room layout**.
- A room layout goes on screen when `press === null && selection.planet === null`, whatever the beat: planets glide from where they are drawn now to `room` over `rerankGlideSec` (cut under reduced motion), `layout = room`, `model = seatModel(newest, room)`. `appliedMs` is **not** changed, so the beat for the order still counts from the last change of order.
- After that, `waiting` is true exactly when `!samePlaces(layout, newest)`; the newest model's own layout goes on screen under `mayApply` as now.
- While held (pointer down or a planet selected) nothing moves; the room layout is tried again on every `update` and `offerModel`.

- [ ] **Step 1: Write the failing tests** in `controller.test.ts`, building models with the file's existing fixtures

```ts
it('a system that grows makes room at once, with a glide, before the beat', () => {
  // offer A at t0; offer B (one planet +5 moons, same order and weights) at t0 + 1 s:
  // glide() is not null; after 3 s, shown() planets' places equal relayout(systemsOf(B), placesOf(A)).
});
it('a change of order still waits for the beat', () => {
  // offer A; offer C (ranks swapped) at +1 s: returns 'held', glide() null, places as A; at +300 s it is applied.
});
it('growth during a waiting change of order: room at once in the order on screen, the new order at the beat', () => {
  // offer A; offer D (ranks swapped and one planet +5 moons) at +1 s: every slot and radius as A, the grown planet's row moved;
  // returns 'held'; at +300 s shown() equals D.
});
it('nothing moves while a planet is selected or the pointer is down; room is made when the hold ends', () => {});
it('growth during a glide ends at the new places without a jump', () => {
  // mid-glide offer B: drawn() places at that instant equal those of the frame before; the glide ends at B's room.
});
it('a planet arriving with a growth uses the new-planet path', () => { /* applied at once as now */ });
it('reduced motion: room is made at once with no glide', () => {});
it('a moon’s size or a planet’s weight changing alone moves nothing before the beat', () => {});
```

- [ ] **Step 2: Run** `npm test -w web -- controller` and see them fail.
- [ ] **Step 3: Implement** the rule. Keep one code path for starting a glide (`apply` may take the layout and model to go to, and whether it counts as the beat).
- [ ] **Step 4: Run** `npm run typecheck && npm test && npm run check:sensitive`.
- [ ] **Step 5: Commit** `feat(web): neighbours make room at once when a system grows (plan 10, task 3)`.

---

### Task 4: Documents, release and tag

**Files:**
- Modify: `docs/visual-direction.md` (the launchpads table row: -29; the rows note and the "as built" layout paragraph: four rows at 2.5, 14, -9, -20.5, spaced by reach; the "still open" glide note: the cut covers a glide), `docs/demo-script.md` ("four loose rows"; the launchpads come in with a drag), `docs/superpowers/specs/2026-12-08-no-overlap-rows-design.md` (an "As built" section: values, how built, every ruling with its cost, what was checked, what is left for the owner's eye), `docs/superpowers/specs/2026-12-08-orbit-cut-and-cap-design.md` (one note: the 0.24 floor was removed by plan 10), `docs/superpowers/specs/2026-12-03-solarsystem-design.md` (a plan 10 entry with its pull requests), `docs/runbook.md`.

- [ ] **Step 1: Runbook.** Section 22 "Systems that never overlap, in four rows (release site-v10)", shaped as section 21: 22.1 what changes; 22.2 build and upload by reference to 17.2 and 17.3 with `site-v10` (state the asset count and the three `.js` names from the real build); 22.3 browser checks (four rows; no two systems touching once nothing is moving; a planet with more than six moons reaches no further than one with six; launchpads lower, found with a small drag upward; the small screen), "things that look wrong and are not" (an overlap during a glide or while a planet is selected; packed orbits on a many-moon planet), and "If not"; 22.4 going back to `site-v9`. Add the `site-v10` clause to the overview and a row to the 15.7 table. Correct section 15's and 21's lines that say three rows or where the launchpad is at landing.
- [ ] **Step 2: Run** `npm run check:sensitive`; scan changed files for raw control, bidi and zero-width characters.
- [ ] **Step 3: Commit** `docs: no-overlap rows as built; runbook section 22 (plan 10, task 4)`.

The controller (not an implementer) then does the looks (preview on 4173; the dev server only for `?moons=N`), the headless frame rates, the whole-plan review, the full gate on `main`, `npm run rehearse`, the tag `site-v10`, and rebuilds and sends `docs/runbook.pdf` without committing it.
