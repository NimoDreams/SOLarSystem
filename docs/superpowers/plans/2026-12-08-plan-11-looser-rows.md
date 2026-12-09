# Plan 11: Looser Rows, Constellations Higher: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Planets still belong to four rows in which no two systems overlap, but the rows stop reading as lines: gaps along a row vary, each planet drifts up or down into sky its real neighbours leave empty, and the constellations sit 2 degrees higher.

**Architecture:** Everything is in the private placing core of `web/src/scene/sky/layout.ts`, which `layoutPlanets` and `relayout` share, plus numbers in `SCENE` and three centres in `web/src/content/constellations.json`. The core first places every planet along its row (as now, with the spare shared unevenly), then, in slot order, lets each drift from its row's height towards a wish fixed by its id, taking the first tenth-step that is clear of every other-row planet under a turn of up to 15 degrees. A small pure module gives the layout and the overlay the same label measurements. The controller, the model, the cut and the renderer's drawing do not change.

**Tech Stack:** TypeScript, Node 24, React, Vite, three.js, 2D canvas overlay, vitest.

**Spec:** `docs/superpowers/specs/2026-12-08-looser-rows-design.md` (approved 8 Dec 2026). It follows `docs/superpowers/specs/2026-12-08-no-overlap-rows-design.md` (plan 10, `site-v10`), whose "As built" section describes the code this plan changes.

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
- The hottest planet stays at azimuth 0 exactly. Slot k goes to row k mod 4. Planet sizes, moon sizes, belts, the reach cap, the heat order, `rowElevationsDeg`, `factoryElevationDeg`, `systemGap`, `rowAzJitter` and the rows' start shifts do not change.
- `layoutPlanets` and `relayout` keep their signatures and stay pure: the same data gives the same places whatever order it comes in.
- `controller.ts`, `model.ts`, `glide.ts`, `reach.ts` and what the overlay draws do not change. If a task seems to need one of them changed, the implementer stops and reports.
- The trial's patch (`.superpowers/plan-11-design/spike.patch`, git-ignored) may be read; it is never applied.
- Feature freeze is 13 Dec 2026: no task starts on or after that day.

## Exact values

| Name in `SCENE` | Value | Meaning |
|---|---|---|
| `rowShareMin` | 0.2 | least multiple of a planet's usual share of its row's spare |
| `rowShareRange` | 1.6 | the multiple is `rowShareMin + rowShareRange * hash01(id, 'row-share')` |
| `rowDriftDeg` | 5.5 | the furthest a planet's wish is from its row's height |
| `rowDriftTurnDeg` | 15 | a drift is tested with the offset turned by -15, -7.5, 0, 7.5 and 15 degrees |
| `rowDriftTopDeg` | 21.7 | no box above this (the constellations' lowest point) |
| `rowElJitterDeg` | removed | |

Bottom bound: `factoryElevationDeg + 2`. Drift steps: the wish times 1, 0.9, ... 0.1, then home. Constellation centres (elevation): Solana 27, CoinGecko 31, Superteam 30.

## Review Focus

1. A planet whose wish is blocked at every step: it sits exactly at its row's height, and nothing is NaN. (Task 2)
2. A row whose claims exceed 360 degrees: still scaled, nothing thrown, and the drift of the other rows still clear of one another. (Task 2)
3. None, one, two and three planets: empty rows divide nothing by zero, the hottest at azimuth 0. (Task 2)
4. A neighbour changes (a system gains six moons): no planet crosses to the other side of its row line, and none moves further than `rowDriftDeg` from it. (Task 2)
5. Two planets on opposite sides of the circle (azimuths near 180 and -180): their sideways offset is taken the short way round. (Task 2)
6. A planet with an empty ticker or a 24-character one: the layout's label drop does not depend on the text, so places do not change with names. (Task 3)
7. The same ids in a different input order, and `relayout` on the places `layoutPlanets` gave: identical places to the last bit. (Tasks 1 to 3)

---

## File Structure

- `web/src/scene/legend.ts`: the `SCENE` values above, the comment over the rows' numbers, the `planet-direction` text.
- `web/src/content/constellations.json`: three centres.
- `web/src/scene/sky/layout.ts`: uneven shares (Task 1), the drift (Task 2), the label's drop in the drift test (Task 3).
- `web/src/scene/sky/labelMetrics.ts` (new, Task 3): the label gap, line height and type sizes the overlay and the layout share, and `labelDrop`.
- `web/src/scene/render/overlay.ts` (Task 3): takes those numbers from `labelMetrics.ts`; draws exactly as before.
- `web/test/scene/layout.test.ts`, `web/test/scene/legend.test.ts`, a constellations test, `web/test/scene/labelMetrics.test.ts` (new).
- `docs/visual-direction.md`, `docs/demo-script.md`, both design documents, `docs/runbook.md`: Task 4.

---

### Task 1: Uneven gaps, constellations up

**Files:**
- Modify: `web/src/scene/legend.ts` (add `rowShareMin`, `rowShareRange`, `rowDriftTopDeg`; the comment over the rows' numbers)
- Modify: `web/src/scene/sky/layout.ts` (the `weights` line in `place`; `layoutPlanets`' comment)
- Modify: `web/src/content/constellations.json` (three `centre.el` values)
- Modify: `docs/visual-direction.md` (the constellations' heights in the table of 2.3 and in 5.7, with a dated note; do not rewrite history there)
- Test: `web/test/scene/layout.test.ts`, the test file that reads `constellations.json` (find it with `grep -rl constellations.json web/test`)

**Interfaces:**
- Produces: `SCENE.rowShareMin`, `SCENE.rowShareRange`, `SCENE.rowDriftTopDeg`. Task 2 uses `rowDriftTopDeg`.

- [ ] **Step 1: Write the failing tests** in `layout.test.ts`:
  - Rewrite `'gives each planet its claim and a share of the spare, ...'` so the expected share of planet p is the row's spare times `w(p) / sum of w`, with `w = (radius * arcPerRadius + arcBase) * (SCENE.rowShareMin + SCENE.rowShareRange * hash01(id, 'row-share'))`.
  - New `'shares a row's spare unevenly, by id'`: for `equal(40)` (equal radii, no moons), within the middle row the largest share is more than 3 times the smallest, the shares still add up to the spare (`toBeCloseTo(..., 9)`), and `SCENE.rowShareMin` is 0.2 and `SCENE.rowShareRange` 1.6.
  - In `'keeps the band between the launchpads and the constellations'`, replace the literal 19.7 by `SCENE.rowDriftTopDeg` and add `expect(SCENE.rowDriftTopDeg).toBe(21.7)`.
  - In the constellations test: each centre's elevation is 27 (solana), 31 (coingecko), 30 (superteam); and the lowest vertex of all three (centre elevation plus offset) is `toBeCloseTo(SCENE.rowDriftTopDeg, 9)` and not below it.
- [ ] **Step 2: Run** `npm test -w web -- layout constellations` and see these fail for the reasons expected.
- [ ] **Step 3: Implement.** In `place`, multiply each weight by `SCENE.rowShareMin + SCENE.rowShareRange * hash01(s.id, 'row-share')`. Claims, the scaled branch (shares all 0), the walk right-then-left and the sideways nudge are untouched. Change the three centres.
- [ ] **Step 4: Run** `npm run typecheck && npm test -w web`. All pass; in particular `'no two boxes are closer than the gap, for generated skies'`, `'is clear on screen wherever the camera looks at the landing zoom'` and the all-largest test pass unchanged. If one of those three fails, stop and report: do not edit it.
- [ ] **Step 5: Commit** (`npm run check:sensitive` first): `feat(web): uneven gaps along a row; constellations 2 degrees higher (plan 11, task 1)`.

Controller's look (headless, recorded sample): landing at 1600 x 900 and 375 x 812; gaps along the rows vary; Solana's lower bar is in view at the top at landing; a selected constellation still turns and zooms to itself with its tickers clear.

---

### Task 2: Drift into empty sky

**Files:**
- Modify: `web/src/scene/legend.ts` (add `rowDriftDeg`, `rowDriftTurnDeg`; remove `rowElJitterDeg`; the comment; the `planet-direction` text)
- Modify: `web/src/scene/sky/layout.ts` (`place`; the comments of `place` and `layoutPlanets`)
- Test: `web/test/scene/layout.test.ts`, `web/test/scene/legend.test.ts`

**Interfaces:**
- Consumes: `SCENE.rowDriftTopDeg` (Task 1).
- Produces: inside `layout.ts`, a private `clearOf(a: Placed, b: Placed): boolean` over `interface Placed { az: number; el: number; hw: number; hh: number; drop: number }` (angles in degrees; `drop` is how far the planet reaches below its centre, equal to `hh` in this task). Task 3 changes only how `drop` is filled in and used.

The rule, exactly (spec, "Up and down: drift into empty sky"):

1. Place every planet along its row as now, at its row's height: its **home**. A claim's cosine is taken at `|row height| + SCENE.rowDriftDeg`.
2. Work out each planet's box once: `systemBox(id, radius, moons, belt)`, as angles (`angle(halfWidth)`, `angle(halfHeight)`).
3. In slot order, for each planet: `wish = (2 * hash01(id, 'row-el') - 1) * SCENE.rowDriftDeg`. For t = 1, 0.9, ... 0.1 (ten values; compute as `k / 10` for k = 10 down to 1, not by repeated subtraction): try elevation `home + wish * t`; take the first that is clear. If none is, take home (untested).
4. A tried place is clear when its box's top is at most `SCENE.rowDriftTopDeg`, its bottom at least `SCENE.factoryElevationDeg + 2`, and for every planet of every other row it is `clearOf` that planet at its home and, when that planet is already placed, at its placed elevation.
5. `clearOf`: `dx = wrapAz(a.az - b.az) * cos(max(|a.el|, |b.el|))`, `dy = a.el - b.el`; for each turn of -1, -0.5, 0, 0.5 and 1 times `SCENE.rowDriftTurnDeg`, turn `(dx, dy)` by it; if for any turn both `|x| < a.hw + b.hw + gap` and `|y| < a.hh + b.hh + gap` (gap = `angle(SCENE.systemGap)`), not clear.

The hottest planet drifts like any other; only its azimuth is pinned.

- [ ] **Step 1: Write the failing tests** in `layout.test.ts`:
  - Replace `'nudges up and down by fixed amounts ...'` with `'each planet sits on its wish's side of its row, no further than its wish, inside the bounds'`: for the same 400 planets, `off = el - row height` and `wish` as above; `off * wish >= 0`; `|off| <= |wish| + 1e-9`; `off / wish` is one of 0, 0.1, ... 1 (`toBeCloseTo` to 9 places) when `wish` is not 0; box top `<= SCENE.rowDriftTopDeg`, box bottom `>= SCENE.factoryElevationDeg + 2` whenever `off` is not 0; more than 300 distinct offsets; and `SCENE.rowDriftDeg` is 5.5, `SCENE.rowDriftTurnDeg` 15.
  - New `'the planets in front are off their row lines'`: for `sky(seed, 107, 6)` with seeds 11, 22, 33, 44, 55 and 66, the mean `|off|` over the 16 lowest slots of all six skies is more than 2 degrees, and over all planets more than 2.
  - Replace `'a system growing moves only its own row, sideways'` with `'a system growing keeps slots, sizes and sides, and nothing overlaps'`: same loop; for every planet, slot and radius unchanged, `off` before and after never of opposite signs, `|off| <= SCENE.rowDriftDeg`; `tooClose(grown, after)` is empty when every row's claims fit; in at least one seed some planet of the grown one's row changes azimuth.
  - New `'clear on screen at tilts up to 20 degrees for six skies of 107, and no worse than measured at 30'`: the six skies above, 1600 x 900, azimuth every 15 degrees, counting pairs with `|dx| < hw + hw` and `|dy| < hh + hh` on screen as the present on-screen test does: none at tilts -20, -10, 0, 10, 20; at most 11 at tilt 30 and at most 10 at tilt -30 (the trial's numbers; a smaller count passes).
  - New `'a planet with nowhere to go stays at its row's height'`: the fullest all-largest sky of the present all-largest test: every planet's `|off|` is under 0.2 degrees and finite.
  - New `'offsets the short way round'`: two planets hand-seated through `relayout` so that one row's planet is at azimuth near 179 and another row's near -179 with boxes that would touch: the lower-slot one's wish towards the other is cut short (its `|off| < |wish|`).
  - `claimsByRow` and `tooClose` helpers: `rowElJitterDeg` becomes `rowDriftDeg`.
  - Keep, unchanged and passing: `'no two boxes are closer than the gap, for generated skies'` (if fewer than 150 skies now fit, lower that one number to what is measured and say the count in the report), `'is clear on screen wherever the camera looks at the landing zoom'`, the all-largest test, `'scales a row that cannot fit and throws nothing'`, `'survives none, 1, 2 and 3 planets'`, `'is the same picture for the same data, whatever the order it comes in'`, both `relayout` tests. If `'is clear on screen ...'` or the all-largest test fails with the rule built as written, stop and report with the failing pairs: do not loosen it.
  - In `legend.test.ts`: the `planet-direction` text contains the sentence "A planet sits a little above or below its row, as far as the planets around it leave room." and no longer quotes `rowElJitterDeg`.
- [ ] **Step 2: Run** `npm test -w web -- layout legend`; the new and rewritten tests fail.
- [ ] **Step 3: Implement** the rule in `place`. Boxes are computed once per call. Remove `halfToNearestRow` if nothing uses it. Add the sentence to `planet-direction`; bring the `SCENE` comment and the two doc comments up to date.
- [ ] **Step 4: Run** `npm run typecheck && npm test -w web && npm run build -w web`. All pass. Add to the report the time `layoutPlanets` takes for `sky(11, 107, 6)` and for 400 planets (a `performance.now()` pair in a scratch test, not committed): each must be under 4 ms.
- [ ] **Step 5: Commit**: `feat(web): planets drift off their rows into empty sky (plan 11, task 2)`.

Controller's look (headless, recorded sample, normal size and enlarged): landing at 1600 x 900, 1280 x 720 and 375 x 812; a turn to each side; tilted up and down to the limit at four azimuths; a selected planet; replay playing (places held); the `?moons=9` development scene on the development server. No two systems touch with the view level. Frame rates at the three sizes, at rest and while dragging.

---

### Task 3: A drifting planet's label

**Files:**
- Create: `web/src/scene/sky/labelMetrics.ts`
- Modify: `web/src/scene/render/overlay.ts` (`LABEL_GAP`, the two `* 1.3` line heights and the choice of type size in `layoutLabels` come from `labelMetrics.ts`; nothing it draws changes)
- Modify: `web/src/scene/sky/layout.ts` (`drop` in the drift test)
- Test: `web/test/scene/labelMetrics.test.ts` (new), `web/test/scene/layout.test.ts`

**Interfaces:**
- Consumes: `Placed` and `clearOf` from Task 2.
- Produces, from `labelMetrics.ts` (pure, no canvas, no renderer import):
  - `export const LABEL_GAP = 7;` and `export const LABEL_LINE = 1.3;`
  - `export function labelTypePx(radius: number): { ticker: number; sub: number }` : the overlay's present choice (`--size-planet-label` above `SCENE.bigPlanetRadius`, else `--size-planet-label-small`; `--size-sub-label`), from `TYPE` in `web/src/scene/palette.ts`.
  - `export function labelDrop(id: string, radius: number): number` : reference px at scale 1 from the planet's centre to the bottom of the tallest label the wide sky gives it: `max(beltShape(id, radius).outer * k * radius, ring) + LABEL_GAP + LABEL_LINE * (ticker + sub)`, with `k` and `ring` exactly as `systemBox` has them (the tilted, squashed ellipse's height; the widest issuer ring's outer edge). It depends on nothing but id and radius.

In the drift test, the upper planet of a pair (the one with the larger elevation) uses `max(hh, angle(labelDrop(id, radius)))` as its downward reach whenever either of the two places is not a home; its upward reach and its width stay. Two homes are never tested. In `clearOf` that means the up-and-down comparison uses the upper planet's `drop` and the lower planet's `hh`.

- [ ] **Step 1: Write the failing tests.**
  - `labelMetrics.test.ts`: `labelDrop` is finite and positive for radii 6, 13, 22, 23 and 30; grows by exactly `LABEL_LINE *` the difference of the two ticker sizes across `SCENE.bigPlanetRadius` for the same belt drop (use two ids and radii where the ring term rules, or compare the parts); is the same for the same id and radius; `LABEL_GAP` is 7 and `LABEL_LINE` 1.3.
  - `layout.test.ts`, new `'a drifted planet's label stays out of the system below, and nothing drifts up into a label'`: for the six skies of 107: for every pair in different rows whose boxes overlap sideways (`|dx| < hw + hw + gap`, level) and where at least one is off its row line, `upper.el - lower.el >= angle(labelDrop(upper)) + lower.hh + gap - 1e-9` or the boxes' own up-and-down clearance is the larger and holds.
  - New `'places do not depend on names'`: `PlanetIn` has no text, so assert by type that `labelDrop` takes only id and radius (a call with two arguments compiles; the test documents it).
  - Lower, only if needed and to the measured number, the two means of `'the planets in front are off their row lines'` (not below 1.8), and say so in the report.
  - Every Task 2 test still passes; the tilt counts may only stay or fall.
- [ ] **Step 2: Run** `npm test -w web -- labelMetrics layout`; the new tests fail.
- [ ] **Step 3: Implement** `labelMetrics.ts`; switch the overlay to it (its `LABEL_GAP` constant and inline 1.3s go); fill `drop` in `layout.ts`.
- [ ] **Step 4: Run** `npm run typecheck && npm test -w web && npm run build -w web`. The overlay's existing tests pass unchanged: that is the proof its drawing did not move. The built site still has exactly three scripts (the present check in the test suite or `ls web/dist/assets/*.js | wc -l`).
- [ ] **Step 5: Commit**: `feat(web): a drifting planet keeps its label out of the system below (plan 11, task 3)`.

Controller's look: as Task 2's, comparing landing with Task 2's pictures enlarged; no label of a drifted planet lies on a neighbour's orbits or belt at landing or after a turn to each side.

---

### Task 4: Documents, release and tag

**Files:**
- Modify: `docs/superpowers/specs/2026-12-08-looser-rows-design.md` (an "As built" section: values, how built, every ruling with its cost, what was checked, what is left for the owner's eye)
- Modify: `docs/superpowers/specs/2026-12-08-no-overlap-rows-design.md` (one dated note under "As built": the up-and-down nudge and "only sideways" were replaced by plan 11)
- Modify: `docs/visual-direction.md` (the rows' note in 2.3 and wherever the nudge is described), `docs/demo-script.md` (only where it describes the rows or the constellations' place)
- Modify: `docs/runbook.md`: a new section 23, "Looser rows, constellations higher (release site-v11)", in the shape of section 22: 23.1 what changes and what does not; 23.2 build and upload the site (the same steps as 22.2 with the new asset names, taken from a fresh `npm run build`; never the site address); 23.3 checks in the browser (landing: planets off their row lines and uneven gaps; Solana's lower bar at the top; no two systems touching with the view level; a turn each way; "How it works" has the new sentence); 23.4 going back (re-upload `site-v10`). Add `site-v11` to the overview and to the table of 15.7.

- [ ] **Step 1:** Write the documents from the ledger and the code as built, not from this plan.
- [ ] **Step 2:** Scan changed files for raw control, bidi and zero-width characters; `npm run check:sensitive`.
- [ ] **Step 3: Commit**: `docs: looser rows as built; runbook section 23 (plan 11, task 4)`.

Controller, after the whole-plan review and its fixes are merged: rebuild `docs/runbook.pdf` and send it to the owner (not committed); on `main`: `npm ci`, build, typecheck, tests, `npm run check:sensitive`, `npm run rehearse`; tag `site-v11` (annotated) and push the tag. The upload is the owner's.
