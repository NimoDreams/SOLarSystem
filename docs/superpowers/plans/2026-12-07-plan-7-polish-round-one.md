# Plan 7: Polish, Round One Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Clear six known visual faults of the live site (`site-v7`): moon orbits drawn across neighbouring planets, a selected planet's orbits cut, the phone strip not following a re-ranked planet, colliding constellation tickers, a selected planet's notes over its own text, and a second frame inside the phone strip.

**Architecture:** Everything is in the browser's 2D overlay (`web/src/scene/render/overlay.ts`), two new pure placement functions beside the existing label rule (`web/src/scene/sky/labels.ts`), and one effect in `SkyView.tsx`. No planet, star or orbit moves; only what is drawn over what, and where small texts sit, changes. Nothing in `recorder/`, `infra/`, `shared/` or the published files changes.

**Tech Stack:** TypeScript, Node 24, React, Vite, three.js, vitest with jsdom. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-07-polish-design.md` (approved by the owner on 7 Dec 2026). Its parent, `docs/superpowers/specs/2026-12-03-solarsystem-design.md`, and `docs/visual-direction.md` (5.3 moons, 5.7 constellations, 6.1 notes) still bind. Executors read all three.

## Calls made in writing this plan, and what each costs if wrong

1. **No tag in this plan.** The work is merged to `main` and stops there. One tag, `site-v8`, and the runbook's upload section are made after round two, so the owner uploads once. *Cost:* `main` is ahead of the live site until then.
2. **The clear margin round a globe is 3 reference px** (`SCENE.orbitClear`), outside the planet's rings. Today the overlay clears 2 px inside them. *Cost:* a one-number change after the owner's look.
3. **A moon is not drawn while its centre is behind another planet's cleared disc**, unless its own planet is selected. The orbit line passes behind, so the moon on it does too. Picking is unchanged. *Cost:* a moon can be out of sight for part of its orbit, and can still be hovered there.
4. **A constellation ticker tries four sides in order: right, left, above, below.** With no free side it is hidden; its star still draws and the panel still names it. The selected star's own ticker is not placed here (the star mark labels it). *Cost:* a shape can show fewer tickers than stars.
5. **A moon's name tries right of the moon, then left, each frame.** Notes, issuer notes and the planet's own label never move; a moon name that would overlap one of them, or a name already placed, is not drawn that frame. *Cost:* a name can flip sides or go out for a while as its moon passes a note.
6. **The selected planet's ticker and "N bodies" line are drawn with the paper halo**, so they read when a moon passes behind them. *Cost:* none seen.
7. **Not in this plan:** tighter orbits for planets with many moons (round two, if orbits still look crowded); planet sizes following the screen (the owner finds them right); the owner-kept list of established tokens that are not memecoins (needs a recorder release); the runbook (nothing the owner does changes until the tag).

## Global Constraints

- The repository is public. Nothing personal or secret in files, commit messages, branch names, pull requests or fixtures: no API keys, real names, emails, `/Users/` paths, AWS account ids, instance ids, IP addresses, bucket names or the real CloudFront address. Run `npm run check:sensitive` before every commit. The git identity is a GitHub no-reply address; check it, never change it.
- **This plan makes no CoinGecko API call.** The key in `../.env` is not read by anyone. Nothing from `../` is copied into the repo.
- Never run `aws` or `cdk deploy`. Nothing in `infra/`, `recorder/`, `shared/` or the published file shapes changes.
- No logo artwork enters the repository.
- No fabricated results: no star, ticker or line is drawn where no stock is; no moon is drawn that is not a moon this minute.
- Everything from the published files is untrusted text: every text the overlay draws still passes through `sceneLabel` or `coinName`; nothing here builds a link.
- The built site must pass the live Content-Security-Policy unchanged, and keeps exactly three script files in `web/dist/assets` (entry, `SkyView`, renderer).
- It must work on `recorder-v5`, `recorder-v6` and `recorder-v7`: no new field is read from any published file.
- Frame rate: the sky stays at 60 fps headless at 1600 × 900, 1280 × 720 and 375 × 812. Nothing new is allocated per frame per planet beyond small arrays for the selected planet and the selected constellation.
- `prefers-reduced-motion` behaviour is unchanged.
- Every number that shapes the scene is in `SCENE` (`web/src/scene/legend.ts`), not typed where it is used.
- Node 24: `source ~/.nvm/nvm.sh && nvm use` at the start of every shell.
- Never write raw control, bidi or zero-width characters into files; use `\u` escapes. Scan every new or changed file for U+0000 to U+001F (except tab and newline), U+007F, U+200B to U+200F, U+202A to U+202E, U+2060 to U+2069 and U+FEFF before committing.
- Never force-push; never rewrite pushed history. Implementers commit and never push; the controller pushes, opens the pull request and merges once CI passes and an independent review approves.
- Every task ends with `npm run build && npm run typecheck && npm test && npm run check:sensitive` clean. Every task gets a look in a real browser by the controller (`npm run preview -w web -- --port 4173 --strictPort` from a background shell, stopped before the next implementer is dispatched; frame rates only headless).
- Commit messages end with `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`.

## Review Focus

1. **Two planets whose orbits reach each other, neither selected, one selected, the other selected.** Expected: no line over either globe when neither is selected; the selected one's lines whole. Tests in Task 1.
2. **A planet mid-glide or behind the viewer.** Expected: a planet that is not seen clears nothing and hides no moon; a gliding planet clears at the size it has reached. Test in Task 1.
3. **A constellation with a vertex behind the viewer, or with no stars seated.** Expected: lines with a missing end block nothing, no ticker is placed for an empty vertex, nothing throws, the name still sits past the right-most ticker. Tests in Task 3.
4. **A selected planet with no belt, no named issuer or no moons.** Expected: the moon-name pass runs with whatever fixed boxes exist and draws nothing extra. Test in Task 4.
5. **The selected planet leaves the data, or is re-ranked during a replay, in the strip.** Expected: the strip levels when the selection is gone (as today) and follows it when it moved; the wide sky's behaviour is untouched. Tests in Task 2.

---

## File structure

```
web/src/scene/legend.ts                 SCENE.orbitClear (Task 1)
web/src/scene/sky/labels.ts             placeTickers (Task 3), placeMoonNames (Task 4): pure, no canvas
web/src/scene/render/overlay.ts         draw order (Task 1), strip frame (Task 2), tickers (Task 3), moon names (Task 4)
web/src/scene/SkyView.tsx               the strip follows a moved selection (Task 2)
web/test/scene/overlay.test.ts          recorder gains ops, text align and strokeRect; new cases per task
web/test/scene/labels.test.ts           placeTickers, placeMoonNames
web/test/scene/SkyView.test.tsx         strip follows a re-rank
docs/visual-direction.md, docs/superpowers/specs/*.md   as-built notes (Task 5)
```

---

### Task 1: Orbits pass behind every planet; a selected planet shows its orbits whole

**Files:**
- Modify: `web/src/scene/legend.ts` (add `orbitClear: 3` beside `moonOrbitStart`)
- Modify: `web/src/scene/render/overlay.ts` (`drawMoons`, lines 170 to 235, and the planet loop in `draw`, lines 541 to 564)
- Test: `web/test/scene/overlay.test.ts`

**Interfaces:**
- Produces: `SCENE.orbitClear: number` (reference px). Inside `createOverlay`: `drawOrbits(ctx, s, p, x, y, px, hair): void` (the lines and ticks only) and `drawMoonBodies(ctx, s, p, x, y, px, hair, hidden: (mx: number, my: number) => boolean): void` (the discs, rings and, for now, names, as `drawMoons` draws them today). Task 4 moves the names out of `drawMoonBodies`.

The new order inside `draw`, replacing the single loop:

1. Every seen planet that is not the selected one: `drawOrbits`, at the alpha it has today (veiled when another planet is selected).
2. Every seen planet: clear a disc of radius `(globeExtent(p) + SCENE.orbitClear) * px` with `destination-out` (today: `globeExtent(p) - 2`).
3. The selected planet, if seen: `drawOrbits` at full alpha, then clear its own disc again.
4. Every seen planet, smallest first as today: `drawMoonBodies`, then the piece rings and the hover ring exactly as today. `hidden(mx, my)` is true when the planet is not the selected one and the point lies inside the cleared disc of another seen planet.

- [ ] **Step 1: Extend the test recorder.** In `recorder()` add an `ops` array that records, in call order, `{ op: 'ellipse', x, y, a }`, `{ op: 'arc', x, y, r }`, `{ op: 'fill', composite, alpha }` and `{ op: 'stroke', alpha }` (the context's `globalCompositeOperation` and `globalAlpha` at the call). Existing assertions keep passing.

- [ ] **Step 2: Write the failing tests** in a new `describe('moon orbits pass behind every planet (polish design, goals 1 and 2)')`. Fixture: two planets from `sky-fixtures`, `big` (radius 30, three moons) at screen (800, 450) and `small` (radius 10, one moon) at (900, 400), both `seen`, `px` 1, `k` 1.

```ts
it('draws every orbit line before any globe is cleared when nothing is selected', () => {
  const lastEllipse = ops.findLastIndex((o) => o.op === 'ellipse');
  const firstClear = ops.findIndex((o) => o.op === 'fill' && o.composite === 'destination-out');
  expect(lastEllipse).toBeGreaterThanOrEqual(0);
  expect(lastEllipse).toBeLessThan(firstClear);
});
it('clears a disc of the globe extent plus SCENE.orbitClear for each seen planet', () => {
  // the arc before each destination-out fill
  expect(clearRadii).toEqual([globeExtent(small) + SCENE.orbitClear, globeExtent(big) + SCENE.orbitClear]);
});
it('draws the selected planet’s orbits after its neighbours are cleared, at full alpha', () => {
  // selection.planet = big: big's three ellipses come after small's clear; the stroke that follows them has alpha 1
});
it('draws a neighbour’s orbits veiled and before the clears when another planet is selected', () => {});
it('a planet that is not seen clears nothing', () => {
  // seen = [1, 0]: exactly one destination-out fill
});
it('does not draw a moon whose centre is inside another planet’s cleared disc, unless its planet is selected', () => {
  // small placed so that big's innermost moon at timeSec 0 falls inside small's disc: no arc at that point;
  // with selection.planet = big the arc is there
});
```

- [ ] **Step 3: Run them.** `npm test -w web -- overlay` Expected: the six new tests fail (one clear radius is `extent - 2`, ellipses and clears interleave).

- [ ] **Step 4: Implement** `SCENE.orbitClear`, `drawOrbits`, `drawMoonBodies` and the four-pass order above. Delete `drawMoons`.

- [ ] **Step 5: Run the gate.** `npm run build && npm run typecheck && npm test && npm run check:sensitive` Expected: all pass; `web/dist/assets` holds three `.js` files.

- [ ] **Step 6: Amend the documents this makes untrue.** `docs/visual-direction.md` 5.3 gains a dated note (7 Dec 2026, polish round one): orbit lines pass behind every planet's globe and rings with a 3 px margin; a selected planet's orbits are drawn whole; a moon behind a neighbour is not drawn. If a sentence of "How it works" in `legend.ts` says otherwise, correct it from `SCENE`.

- [ ] **Step 7: Commit.** `git commit -m "fix(web): moon orbits pass behind every planet; a selected planet's are whole (plan 7, task 1)"`

**Controller's look after this task:** landing and `?company=spacex` at 1600 × 900 and 1280 × 720, headless, with frame rates. The owner is sent the SPCX and AMD view before and after.

---

### Task 2: The phone strip follows a re-ranked selection, and has one frame

**Files:**
- Modify: `web/src/scene/SkyView.tsx` (the model effect, lines 384 to 417; `turnStrip`, lines 216 to 233)
- Modify: `web/src/scene/render/overlay.ts` (the frame, lines 577 to 584)
- Test: `web/test/scene/SkyView.test.tsx`, `web/test/scene/overlay.test.ts`

**Interfaces:**
- Consumes: `turnStrip()` and `controller.turnTo(az, tilt)` as they are.

- [ ] **Step 1: Write the failing tests.**

In `SkyView.test.tsx`, beside the existing strip tests and observing the turn the way they do:

```ts
it('compact: when new data moves the selected planet, the strip turns to its new place', () => {
  // mount compact with ?company=<id>; hand a second model in which that planet's heat rank, and so its azimuth,
  // differs; expect the controller's target azimuth and tilt to equal the planet's new direction
});
it('compact: new data that leaves the selected planet where it was does not turn the strip', () => {
  // the visitor drags sideways after selecting; a second model with the same place arrives; the target azimuth is the dragged one
});
it('wide: new data that moves the selected planet turns nothing through turnStrip', () => {});
```

In `overlay.test.ts` (the recorder also records `strokeRect` calls with the stroke colour):

```ts
it('wide draws the double frame: two strokeRect calls in ink-35', () => { expect(rects).toHaveLength(2); });
it('compact draws no frame of its own: the strip’s border is the frame', () => { expect(rects).toHaveLength(0); });
```

- [ ] **Step 2: Run them.** `npm test -w web -- SkyView overlay` Expected: the first and the last fail.

- [ ] **Step 3: Implement.** In the model effect, when `compact` and the selection is still there after the new model, compare the selected thing's direction before and after (planet, star or constellation centre, as `turnStrip` resolves it) and call `turnStrip()` only when it changed. In `draw`, skip the `FRAME` loop when the overlay is compact.

- [ ] **Step 4: Run the gate.** As Task 1, step 5.

- [ ] **Step 5: Commit.** `git commit -m "fix(web): the strip follows a re-ranked selection and has one frame (plan 7, task 2)"`

**Controller's look after this task:** 375 × 812 and 768 × 1024, landing and `?company=spacex`: one frame round the strip; wide sky unchanged with its double frame.

---

### Task 3: Constellation tickers do not collide

**Files:**
- Modify: `web/src/scene/sky/labels.ts` (add `placeTickers`)
- Modify: `web/src/scene/render/overlay.ts` (`drawConstellationNames`, lines 357 to 393)
- Test: `web/test/scene/labels.test.ts`, `web/test/scene/overlay.test.ts`

**Interfaces:**
- Produces, in `labels.ts`:

```ts
export interface TickerPlace { x: number; y: number; align: 'left' | 'right' | 'center'; box: LabelBox }
/**
 * Where each ticker sits beside its star: right, else left, else above, else below; null when no side is free.
 * `items[i]` is a star's screen point and its text width; `points` are every vertex of the constellation in view
 * (the items' own points included); `lines` its line segments in view. Items are placed in order.
 */
export function placeTickers(
  items: ReadonlyArray<{ x: number; y: number; w: number }>,
  points: ReadonlyArray<{ x: number; y: number }>,
  lines: ReadonlyArray<readonly [{ x: number; y: number }, { x: number; y: number }]>,
  o: { gap: number; h: number },
): Array<TickerPlace | null>;
```

The box of each side, for a star at (x, y) with text width w: right `{ x: x + gap, y: y - h / 2, w, h }`, text at `(x + gap, y)` align left; left `{ x: x - gap - w, y: y - h / 2, w, h }`, text at `(x - gap, y)` align right; above `{ x: x - w / 2, y: y - gap - h, w, h }`, text at `(x, y - gap - h / 2)` align center; below `{ x: x - w / 2, y: y + gap, w, h }`, text at `(x, y + gap + h / 2)` align center. A side is free when its box overlaps no box already placed, contains no point of `points` other than the star's own, and no segment of `lines` crosses or lies inside it.

- [ ] **Step 1: Write the failing tests** in `labels.test.ts`, with `o = { gap: 15, h: 12 }`:

```ts
it('puts a lone ticker to the right of its star', () => {
  expect(placeTickers([{ x: 100, y: 100, w: 28 }], [{ x: 100, y: 100 }], [], o)[0]).toMatchObject({ x: 115, y: 100, align: 'left' });
});
it('moves it left when a line runs right from the star', () => {
  const lines = [[{ x: 100, y: 100 }, { x: 200, y: 100 }]] as const;
  expect(placeTickers([{ x: 100, y: 100, w: 28 }], [{ x: 100, y: 100 }, { x: 200, y: 100 }], lines, o)[0]).toMatchObject({ x: 85, y: 100, align: 'right' });
});
it('moves it above when lines run both ways, and below when one also runs up', () => {
  // right and left blocked -> { x: 100, y: 79, align: 'center' }; with a line up as well -> { x: 100, y: 121, align: 'center' }
});
it('hides it when no side is free', () => { /* lines right, left, up and down -> null */ });
it('keeps two tickers apart: a neighbour 20 px to the right sends the first ticker left', () => {
  const pts = [{ x: 100, y: 100 }, { x: 120, y: 100 }];
  const out = placeTickers([{ ...pts[0]!, w: 28 }, { ...pts[1]!, w: 28 }], pts, [], o);
  expect(out[0]).toMatchObject({ align: 'right' });
  expect(out[1]).toMatchObject({ align: 'left' });
});
it('never returns two boxes that overlap, for 24 points on a 6 by 4 grid 30 px apart with every neighbour joined', () => {});
it('places nothing and throws nothing for no items', () => { expect(placeTickers([], [], [], o)).toEqual([]); });
```

In `overlay.test.ts` (the recorder's `texts` also carry `align`):

```ts
it('a selected constellation’s ticker moves off a line that runs right from its star', () => {
  // a two-vertex shape whose line runs right from vertex 0: the ticker of vertex 0 is drawn with align 'right' at x < the vertex's x
});
it('a ticker with no free side is not drawn, and the name still sits past the right-most ticker drawn', () => {});
it('a vertex behind the viewer blocks nothing and places nothing', () => {});
```

- [ ] **Step 2: Run them.** `npm test -w web -- labels overlay` Expected: fail, `placeTickers` is not exported.

- [ ] **Step 3: Implement `placeTickers`**, then use it in `drawConstellationNames`: items are the seated, in-view vertices whose star is not the selected star; `gap` is today's `tickerGap`; `h` is the ticker font's px size times 1.2; `right` (where the name starts) is the largest of every vertex x and every placed box's right edge. The existing test "puts the name past the end of every vertex ticker when selected" must still pass unchanged.

- [ ] **Step 4: Run the gate.** As Task 1, step 5.

- [ ] **Step 5: Amend** `docs/visual-direction.md` 5.7 with a dated note: a ticker sits right of its star, else left, above or below, and is hidden when no side is free.

- [ ] **Step 6: Commit.** `git commit -m "fix(web): constellation tickers keep clear of each other and of the lines (plan 7, task 3)"`

**Controller's look after this task:** `?constellation=solana`, `coingecko` and `superteam` at 1600 × 900 and 1280 × 720. The controller counts hidden tickers per shape and tells the owner, with the three screenshots.

---

### Task 4: A selected planet's notes do not cover its text

**Files:**
- Modify: `web/src/scene/sky/labels.ts` (add `placeMoonNames`)
- Modify: `web/src/scene/render/overlay.ts` (`drawMoonBodies` loses the names; `note` and `drawNotes` return their text boxes; a new `drawMoonNames`; `drawLabels` for the selected planet)
- Test: `web/test/scene/labels.test.ts`, `web/test/scene/overlay.test.ts`

**Interfaces:**
- Consumes: `drawMoonBodies` from Task 1; `LabelBox` and `overlaps` in `labels.ts` (export `overlaps`).
- Produces, in `labels.ts`:

```ts
/**
 * Which side each moon's name sits on this frame: right of the moon, else left; null when it would overlap a
 * fixed box or a name already placed. `x`, `y`, `r` are the moon's disc on screen and `w` its name's width.
 */
export function placeMoonNames(
  moons: ReadonlyArray<{ x: number; y: number; r: number; w: number }>,
  fixed: ReadonlyArray<LabelBox>,
  o: { gap: number; h: number },
): Array<{ x: number; align: 'left' | 'right'; box: LabelBox } | null>;
```

Right: text at `x + r + gap` align left, box `{ x: x + r + gap, y: y - h / 2, w, h }`. Left: text at `x - r - gap` align right, box `{ x: x - r - gap - w, y: y - h / 2, w, h }`.

- In `overlay.ts`: `drawNotes(...)` returns `LabelBox[]`, the boxes of "new arrivals", "oldest" and every issuer note it wrote. `drawMoonNames(ctx, s, p, x, y, px, hair, fixed: LabelBox[]): void` runs after `drawNotes` in the wide sky only (never compact), with `fixed` = the notes' boxes plus the selected planet's label box from `layoutLabels`.

- [ ] **Step 1: Write the failing tests.** In `labels.test.ts`, with `o = { gap: 5, h: 12 }`:

```ts
it('names a moon to its right when nothing is there', () => {
  expect(placeMoonNames([{ x: 200, y: 100, r: 6, w: 70 }], [], o)[0]).toMatchObject({ x: 211, align: 'left' });
});
it('names it to its left when a fixed box is on its right', () => {
  expect(placeMoonNames([{ x: 200, y: 100, r: 6, w: 70 }], [{ x: 215, y: 95, w: 60, h: 12 }], o)[0]).toMatchObject({ x: 189, align: 'right' });
});
it('leaves it unnamed when both sides are taken', () => { /* fixed boxes right and left -> null */ });
it('keeps two moon names off each other', () => { /* two moons 20 px apart on one line: the boxes returned do not overlap */ });
```

In `overlay.test.ts`, with a selected planet that has a belt, two named issuers and three named moons, wide, fonts on, measuring a text's box from the recorder (`7 * text.length` wide, the font's px size high, placed by its `align`):

```ts
it('no moon name overlaps "new arrivals", "oldest", an issuer note or the planet’s label, at every timeSec from 0 to 600 in steps of 10', () => {});
it('every moon is named at some moment in that span', () => {});
it('the selected planet’s ticker and "N bodies" line are drawn with the paper halo', () => {
  // a strokeText in the paper colour precedes each of the two fillText calls
});
it('a selected planet with no belt, no named issuer and no moons draws its label and nothing else', () => {});
it('compact still draws no moon names and no notes', () => {});
```

- [ ] **Step 2: Run them.** `npm test -w web -- labels overlay` Expected: fail, `placeMoonNames` is not exported.

- [ ] **Step 3: Implement.** Move the name drawing out of `drawMoonBodies` into `drawMoonNames`, which measures each name, calls `placeMoonNames` and draws the placed ones with `haloText` and the returned `align`. Draw the selected planet's label through `haloText`.

- [ ] **Step 4: Run the gate.** As Task 1, step 5.

- [ ] **Step 5: Amend** `docs/visual-direction.md` 6.1 with a dated note: a moon's name sits right of its moon, else left, and is not drawn while it would cover a note or the planet's label.

- [ ] **Step 6: Commit.** `git commit -m "fix(web): a selected planet's moon names keep off its notes and label (plan 7, task 4)"`

**Controller's look after this task:** `?company=spacex` at 1600 × 900 and 1280 × 720, three screenshots some seconds apart, with frame rates. The owner is sent one.

---

### Task 5: Documents as built

**Files:**
- Modify: `docs/superpowers/specs/2026-12-03-solarsystem-design.md` (the "Changes since approval" list and the as-built notes beside orbits, constellations, notes and small screens)
- Modify: `docs/superpowers/specs/2026-12-07-polish-design.md` (status line; an "As built" section)
- Modify: `README.md` and `docs/demo-script.md` only where a sentence is now untrue

- [ ] **Step 1: Write the as-built record.** In the parent design: one dated entry, "Polish round one (plan 7), 7 Dec 2026", listing the six goals as built, each ruling made during the build with its cost, and the follow-ups (tighter orbits; the owner-kept token list and why it needs a recorder release). It says the work is on `main`, untagged, and that `site-v8` follows round two. In the polish design: status "built", and what differs from the text above it, if anything.

- [ ] **Step 2: Check every figure quoted** against `SCENE` and the code (the 3 px margin, the side order), and that no sentence still says an orbit crosses a neighbour or that the strip has a double frame.

- [ ] **Step 3: Run the gate and the character scan.** As Task 1, step 5.

- [ ] **Step 4: Commit.** `git commit -m "docs: polish round one as built (plan 7, task 5)"`

---

## Finish (the controller)

1. One whole-plan review on the most capable model over the plan's range, and one fix wave if it asks for one.
2. The full gate on `main`: `npm ci && npm run build && npm run typecheck && npm test && npm run check:sensitive`; three script files; no `style` attribute in `web/dist/index.html`.
3. Frame rates, headless: landing, `?company=spacex` and `?constellation=superteam` at 1600 × 900 and 1280 × 720; landing and `?company=spacex` at 375 × 812.
4. **No tag, no runbook change, no upload.** Report to the owner: what was checked, every ruling, anything merged without an independent review, API calls spent (expected: none), what was left out, and screenshots of goals 1, 2, 4 and 5.
