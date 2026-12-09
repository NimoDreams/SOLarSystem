# Plan 12: The Close-up Round: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A selected planet's close-up view does what a viewer tries to do in it (turn, zoom, click a name, read a memecoin's card without scrolling), bodies cover one another in the right order, and a memecoin shows a market cap or, where CoinGecko has none, an FDV.

**Architecture:** Seven tasks. Task 1 is the server half: the recorder keeps two fields it already receives with each pool reading and the publisher writes them into every memecoin row. Task 2 shows them on the page. Tasks 3 to 6 are the sky: the controller and the click test (turn area, zoom), the overlay's moon drawing (planet on top, asteroids on top), the overlay's words (the hint, names as targets), and the side column with the camera's focus offset. Task 7 is the documents and the two tags.

**Tech Stack:** TypeScript, Node 24, React, Vite, three.js, 2D canvas overlay, SQLite (better-sqlite3), vitest.

**Spec:** `docs/superpowers/specs/2026-12-09-close-up-round-design.md` (approved 9 Dec 2026). Its part numbers (1 to 9) are used below as "design 1" to "design 9".

## Global Constraints

- The repository is public: no API keys, real names, emails, `/Users/` paths, AWS ids, IP addresses, bucket names or the site address in files, commit messages, branch names, pull requests or fixtures. Run `npm run check:sensitive` before every commit. Never change the repo's git identity.
- The build makes no CoinGecko API call and the recorder gains none. Do not read `../.env`. Nothing from `../` is copied in. Never run `aws` or `cdk`.
- Nothing in `infra/` changes. In `recorder/`, `shared/` and the published file shapes, only what Task 1 names: two nullable fields on `MemecoinRow`, two nullable columns on `pools` and on `memecoins`.
- A market cap or FDV never sets a size, tier, brightness, heat or order in the sky.
- No logo artwork is added or changed.
- Nothing is drawn or counted that is not in the data this minute. No market cap or FDV figure is made up for the sample data, a picture or a document. The dev-only `?moons=N` scene stays behind `import.meta.env.DEV` and says on the page that it is on.
- Published text is rendered as text only. The hint's words are a constant in the code.
- The built site passes the live Content-Security-Policy unchanged and keeps exactly three scripts.
- The page reads files from `recorder-v7` and from `recorder-v8`: a memecoin row without the new fields is a row with both null.
- Node 24: run `source ~/.nvm/nvm.sh && nvm use` at the start of every shell.
- No raw control, bidi or zero-width characters in files; use `\u` escapes.
- Never force-push; never rewrite pushed history. Implementers commit and never push.
- Every number that shapes the scene is in `SCENE` (`web/src/scene/legend.ts`), and "How it works" quotes it from there.
- 60 fps headless at 1600 x 900, 1280 x 720 and 375 x 812, at rest and dragging, with a planet selected and a moon over the belt. Nothing new allocates per frame.
- Tasks 3 to 6 are the wide sky (900 px and wider) only, except the constellation name as a target (Task 5), which is also on the strip. The strip and the tables page otherwise look and behave as in `site-v11`.
- A test of `site-v11` that a task's own change makes false may be changed by that task, and the report says which and why. Any other existing test failing is a stop: report it.
- Feature freeze is 13 Dec 2026: no task starts on or after that day.

## Exact values

| Name | Value | Where |
|---|---|---|
| `HINT_TEXT` | `'Drag to rotate'` | exported from `web/src/scene/legend.ts` |
| `SCENE.sideWidth` | 300 | the planet card's width, css px (as `shell.css` has it) |
| `SCENE.coinCardWidth` | 244 | the memecoin card's width beside it |
| `SCENE.sideGap` | 14 | between the two cards |
| `SCENE.sideEdge` | 36 | the side column's distance from the window's right edge (`--edge`) |
| `SCENE.sideBySideMinWidth` | 1100 | window width from which the two cards stand side by side |
| `SCENE.focusClearPx` | 16 | clear space kept between the system and the card, and the window's left edge |
| `SCENE.focusOffsetX` | 0.13 | unchanged: the least offset |
| Memecoin card | padding 13 px 15 px; border 1 px `--ink-35`; no inset rule; title 19 px; figure values 15.5 px; a 1 px `--ink-35` hairline across the gap at the title's height | `cards.css` |
| Market cap note | `CoinGecko's market cap for this token, as of its deepest pool's last reading.` | |
| FDV note | `Fully diluted value: the price in its deepest pool times its total supply. A thin pool can make this large.` | |
| Labels | `Market cap`, `FDV`; the table column is headed `Market cap` | |

## Review Focus

1. A published row from `recorder-v7` (no `marketCapUsd`, no `fdvUsd`), and a row where either is a string, zero, negative, `NaN` or absent on its own: the page shows the missing mark and throws nothing; a row with both shows "Market cap". (Tasks 1 and 2)
2. A selected planet with nothing to turn (no moons, no belt pieces): no hint words, no turn area, a press anywhere turns the sky, and a zoom still works. (Tasks 3 and 5)
3. A moon whose centre is exactly on the globe's edge, and a moon passing from the far half to the near half while the system is turned: the overlay and `pick` use the same rule, so what is drawn is what is picked, with no frame where a moon is drawn but dead or hidden but live. (Task 4)
4. The window resized across 1100 px, and across 900 px, with a memecoin card open: the cards re-stack and the focus offset follows, with no card left covering the system and no stale offset. (Task 6)
5. A name's box lying over a star, a planet or a launchpad: the body wins. A name not drawn this frame (fonts not loaded, behind the viewer, a ticker left out for want of room) is not a target. (Task 5)
6. Reduced motion: the hint is steady, the camera's shift when a card opens is at once, a turn and a zoom apply at once. (Tasks 5 and 6)
7. A wheel event with no planet selected is left to the page, as now; a zoom at either end of the range, on or off the focus, changes nothing and is not `NaN`. (Task 3)

---

## File Structure

- `shared/src/published.ts`: `MemecoinRow` gains `marketCapUsd` and `fdvUsd`.
- `recorder/src/megafilter.ts`, `recorder/src/wide.ts`: the two fields parsed with each pool reading.
- `recorder/src/db.ts`, `recorder/src/ingest.ts`: the columns, and the road from pool to memecoin.
- `recorder/src/publish/snapshot.ts`, `recorder/src/publish/build.ts`: the fields into every memecoin row.
- `web/src/data/validate-rows.ts`, `web/src/data/merge.ts`: read the two fields, absent as null (Task 1, so every task leaves the whole repository compiling).
- `web/src/cards/cap.ts` (new): which figure a memecoin shows, with its label and note.
- `web/src/cards/TokenCard.tsx`, `web/src/table/columns.tsx`: the figure and the column.
- `web/src/scene/pick.ts`: the grown turn area; a hidden moon is not picked; names as targets.
- `web/src/scene/controller.ts`: zoom off the focus; the focus offset for a card.
- `web/src/scene/sky/camera.ts`: `focusOffsetPx`, and `focusTarget` taking an offset.
- `web/src/scene/render/overlay.ts`: far-half moons behind the globe, openings over asteroids, the hint's words, the name boxes it hands to `pick`.
- `web/src/scene/render/renderer.ts`, `web/src/scene/SkyView.tsx`: pass the name boxes to `pick` and the card's place to the controller.
- `web/src/cards/SidePanel.tsx`, `web/src/cards/cards.css`, `web/src/shell/shell.css`: the two columns.
- `web/src/scene/legend.ts`: the values above and the "How it works" text.
- Documents: the design's "As built", the parent design, `docs/visual-direction.md`, `docs/demo-script.md`, `docs/runbook.md`.

---

### Task 1: The recorder keeps and publishes market cap and FDV

**Files:**
- Modify: `shared/src/published.ts`, `recorder/src/megafilter.ts`, `recorder/src/wide.ts`, `recorder/src/db.ts`, `recorder/src/ingest.ts`, `recorder/src/publish/snapshot.ts`, `recorder/src/publish/build.ts`, `web/src/data/validate-rows.ts`, `web/src/data/merge.ts`
- Test: `recorder/test/megafilter.test.ts`, `wide.test.ts`, `db.test.ts`, `ingest.test.ts`, `publish-snapshot.test.ts`, `publish-build.test.ts`, `web/test/validate.test.ts`, `web/test/merge.test.ts`, and any fixture or sample test that pins the row's shape

**Interfaces:**
- Produces: `PoolRow.marketCapUsd: number | null` and `PoolRow.fdvUsd: number | null` (`megafilter.ts`); columns `market_cap_usd REAL` and `fdv_usd REAL` on `pools` and on `memecoins`; `MemecoinRow.marketCapUsd: number | null` and `MemecoinRow.fdvUsd: number | null`, placed after `change24hPct`.

The model for every step is the 24 hour change (`change24hPct`, `price_change_24h_pct`): follow it file by file.

- [ ] **Step 1: Failing parser tests.** In `megafilter.test.ts`: a pool with `market_cap_usd: "1234.5"` and `fdv_usd: "99999"` parses to `marketCapUsd: 1234.5, fdvUsd: 99999`; each of `null`, absent, `"0"`, `"-5"`, `"abc"`, `Infinity` parses to `null`. In `wide.test.ts`: the same when the memecoin is the pool's base token, and both `null` when it is the quote token (the fields describe the base token).
- [ ] **Step 2: Run them; they fail.** `npx vitest run recorder/test/megafilter.test.ts recorder/test/wide.test.ts`
- [ ] **Step 3: Parse.** A finite number above zero, else `null`, read from the pool's `attributes.market_cap_usd` and `attributes.fdv_usd` beside `price_change_percentage`.
- [ ] **Step 4: Failing storage tests.** `db.test.ts`: a database made by the previous schema (without the columns) gains all four on open, and opening twice is harmless. `ingest.test.ts`: a reading stores both on the pool; a later reading without them stores null (written as read, null included, exactly as the 24 hour change is: neither has an age of its own); a memecoin with two pools takes both values from its deepest pool, the one its 24 hour change comes from.
- [ ] **Step 5: Store.** `ALTER TABLE ... ADD COLUMN` when missing, after the existing ones, so `recorder-v7` still opens the file. `SCHEMA_VERSION` stays 2 (a newer stored version makes an older recorder refuse the database), and `db.test.ts` asserts it. `insertPool`, `updatePool`, `poolsOfMemecoin`, `insertMemecoin`, `updateMemecoin` carry the two columns.
- [ ] **Step 6: Failing publish tests.** `publish-snapshot.test.ts` and `publish-build.test.ts`: a memecoin with stored values has them in its planet file row, its moons file row and its table row; one without has `null` for both; a non-finite stored value publishes as `null`.
- [ ] **Step 7: Publish.** The snapshot reads the columns (optional in its row type, as `price_change_24h_pct` is); `build.ts` writes `finite(...)` of each.
- [ ] **Step 8: The page still reads every file.** The new fields are required on `MemecoinRow`, so the two places in `web/src` that build a row by hand must set them, or `npm run typecheck` fails. Failing tests first, in `web/test/validate.test.ts`: a row without the two fields validates with both `null` (a `recorder-v7` file); a string, zero, a negative or `NaN` in either validates as `null` and the row is kept; a positive number is kept. In `web/test/merge.test.ts`: a row known only from a `system.json` body has both `null`. Then `validate-rows.ts` reads each as a positive finite number or `null`, and `merge.ts` sets both to `null` where it builds a `CoinView` from a body.
- [ ] **Step 9: Whole gate.** `npm run build && npm run typecheck && npm test && npm run check:sensitive`. Expected: all pass. Nothing on the page shows the fields yet: that is Task 2.
- [ ] **Step 10: Commit.** `feat(recorder): keep and publish a memecoin's market cap and FDV (plan 12, task 1)`

### Task 2: The page shows market cap or FDV

**Files:**
- Create: `web/src/cards/cap.ts`, `web/test/cap.test.ts`
- Modify: `web/src/cards/TokenCard.tsx`, `web/src/table/columns.tsx`, `web/src/table/table.css` (the FDV mark), `web/src/scene/legend.ts` or wherever "How it works" keeps its data entries, `shared/src/glossary.ts` if a term belongs there
- Test: `web/test/TokenCard.test.tsx`, `columns.test.ts`, `HowItWorks.test.tsx`

**Interfaces:**
- Consumes: `MemecoinRow.marketCapUsd`, `MemecoinRow.fdvUsd`, already validated as a positive number or `null` (Task 1).
- Produces: `capFigure(row: { marketCapUsd: number | null; fdvUsd: number | null }): { label: 'Market cap' | 'FDV'; value: number | null; note: string | null }` in `web/src/cards/cap.ts`.

- [ ] **Step 1: Failing tests for `capFigure`.** Market cap present (whatever the FDV): `{ label: 'Market cap', value: it, note: the market cap note }`. Only FDV: `{ label: 'FDV', value: it, note: the FDV note }`. Neither: `{ label: 'Market cap', value: null, note: null }`. Notes exactly as in "Exact values".
- [ ] **Step 2: Implement; tests pass.**
- [ ] **Step 3: Failing card tests.** The card shows one figure straight after "24h volume" for each of the three cases, with source "pools" and `at={null}`, exactly as "24h change" has: the figure has no age of its own and its note says whose reading it is. While `useReplaying()` is true (the scrubber or a coin's life replay; `web/src/replay/store.ts`) the figure is labelled `Market cap`, shows the missing mark and has no note, whatever the row holds: the history has no market cap, and today's is not shown as a past moment's. The card's other figures are unchanged. Test both kinds of replay.
- [ ] **Step 4: Failing column tests.** The moons and asteroids tables each have a sortable numeric column headed `Market cap` after `24h volume`, sorting by the value shown, missing values last in both directions as the other numeric columns do; a cell holding an FDV carries the text `FDV` in the small-caps label style beside the value.
- [ ] **Step 5: Implement; tests pass.**
- [ ] **Step 6: "How it works".** One short entry: what the two figures are, that they come from the token's deepest pool as CoinGecko reports it, why most memecoins show FDV (CoinGecko gives a market cap only where it has a verified circulating supply), that a thin pool can make an FDV large, and that neither shapes the sky. Its test asserts the entry is there and names both labels.
- [ ] **Step 7: Whole gate, then commit.** `feat(web): a memecoin's market cap or FDV on its card and in the tables (plan 12, task 2)`

The sample data has no market cap or FDV and none is added: in a preview the figure shows the missing mark. The three cases are seen in component tests; the live look is the owner's after the server update.

### Task 3: The turn area and zoom wherever the view is

**Files:**
- Modify: `web/src/scene/pick.ts`, `web/src/scene/controller.ts`, `web/src/scene/SkyView.tsx`, `web/src/scene/legend.ts` (text)
- Test: `web/test/scene/pick.test.ts`, `controller.test.ts`, `SkyView.test.tsx`, `legend.test.ts`

**Interfaces:**
- Produces: `insideSystem(p, cam, vp, x, y)` keeps its signature and return (`{ r }`, the outermost orbit's own long radius) and now tests the grown ellipse. `ControllerState.zoom` is `{ extra, max }` whenever a planet is selected and the focus is not the strip's, on the focus or off it.

- [ ] **Step 1: Failing tests, turn area (design 2).** For a planet with moons: a point just outside the outermost orbit's ellipse, within the largest outermost-orbit moon's radius plus `pickMoonPx` of it, is inside; the same on the short axis; a point further out than that is not. For a planet with pieces and no moons: within `pickPiecePx` of the belt's outer edge is inside. For a planet with neither: null. `r` is unchanged by the margin. In `SkyView.test.tsx`: a press where `pick` gives a moon or piece of the selected planet starts a turn even when outside the grown ellipse (a moon mid-orbit on the outermost line, turned); a press and release there without moving `clickPx` selects the body.
- [ ] **Step 2: Implement.** Grow both half-axes by the margin before the ellipse test, in the units `pick` already uses for its reaches: `(m.radius + SCENE.pickMoonPx) * at.px` for the largest moon `m` on the outermost orbit, `SCENE.pickPiecePx * vp.scale` for a belt edge. `turnRadiusAt` in `SkyView.tsx` also returns the outermost orbit's long radius when the hit at the point is a moon or body of the selected planet.
- [ ] **Step 3: Failing tests, zoom (design 3).** With a planet selected and focused, zoomed to 1.5: after a sky drag the camera's zoom is unchanged, `state().zoom` is still `{ extra: 1.5, max }`, and `zoomBy(1.2)` changes the target's zoom to the selection view's zoom times 1.8 and leaves its azimuth and tilt where the drag put them. The same after an arrow key. `zoomBy` at `extra` 1 with a factor under 1, and at `selectZoomMax` with a factor over 1, changes nothing. With no planet selected, and on the strip's focus, `zoomBy` does nothing and `zoom` is null. Selecting another planet, Esc and Close reset to the usual view as now.
- [ ] **Step 4: Implement.** `extra` is reset only when the held planet changes (`settle`) or the selection ends, no longer by a drag or `aim`. Off the focus, `zoomBy` sets the target's zoom to the planet's selection-view zoom (`focusTarget(...)` with `extra` 1) times `extra`, keeping the target's direction. The edge veil for such a zoom: rule and record (the design leaves it to the builder).
- [ ] **Step 5: Text.** The "How it works" sentences on turning and zooming say what is now true, quoting `SCENE`.
- [ ] **Step 6: Whole gate, then commit.** `feat(web): a press on any body turns the system; zoom works wherever the view is (plan 12, task 3)`

### Task 4: The planet on top, asteroids on top of a moon

**Files:**
- Modify: `web/src/scene/render/overlay.ts`, `web/src/scene/pick.ts`, `web/src/scene/legend.ts` (a `SCENE` value for the opening's size, and text)
- Test: `web/test/scene/overlay.test.ts`, `moons.test.ts`, `pick.test.ts`, `legend.test.ts` (all under `web/test/scene/`)

**Interfaces:**
- Produces: `moonBehindGlobe(p: SkyPlanet, at: { x: number; y: number; near: boolean }): boolean` exported from `web/src/scene/sky/moons.ts`: true when the moon is on the far half and its centre, in planet radii from the planet's centre, is inside the globe (distance under 1). The overlay and `pick` both call it.

- [ ] **Step 1: Failing tests, planet on top (design 5).** `moonBehindGlobe`: far and at distance 0.5, true; far and at 1.2, false; near and at 0.5, false; exactly 1, false. Overlay, selected planet: its far-half moons are drawn first, then a second `clearDisc` of radius `place.radius * px` at the planet's centre (so the globe covers the overlap), then its near-half moons; the existing wider clearing of globe and rings stays where it is in the frame; a moon for which `moonBehindGlobe` is true gets no name, no hover ring and no selection ring. `pick`: such a moon is not hit; a far-half moon partly over the globe is hit only at points outside the globe's disc; the same moon turned to the near half is hit as now. Controller or panel test: the open memecoin card and its marked row survive its moon going behind.
- [ ] **Step 2: Implement.** For the selected planet only. The globe's disc for this purpose is the planet's own radius (what hides a far belt piece in `pick` today), not the wider clearing that includes its rings. An unselected planet's moons are drawn and hidden exactly as before.
- [ ] **Step 3: Failing tests, asteroids on top (design 4).** Overlay, selected planet, with a moon placed over known pieces: one opening is cleared at each asteroid (kind 1 or 2) whose centre is inside the moon's disc, at `piecePosition`'s place for the planet's own time and turn; none for dust (kind 0); none for a far-half piece the globe covers; none for any unselected planet; each clearing sets its own opaque fill; the moon's rings and name are drawn after the openings.
- [ ] **Step 4: Implement.** Work each asteroid's place out once per frame for the selected planet (kinds 1 and 2 only) and test it against that planet's moons. `piecePosition` returns a new object each call: add a variant in `web/src/scene/sky/belt.ts` that writes into a scratch object the caller passes, tested to give the same numbers, and use it here so a frame makes no arrays, closures or objects. The opening's radius is a `SCENE` value in css px, scaled as pieces are.
- [ ] **Step 5: Text.** "How it works": a selected planet's moons pass behind it and a turn brings them out (replacing "selecting a planet shows all its moons"); asteroids show on top of a moon.
- [ ] **Step 6: Whole gate, then commit.** `feat(web): a selected planet covers the moons behind it; asteroids show on top of a moon (plan 12, task 4)`

If openings cannot be made to look right in the controller's browser look, the design's fallback is drawing the piece again on the overlay: the controller rules, records it, and sends the task back with that instruction.

### Task 5: The hint's words, names as targets

**Files:**
- Modify: `web/src/scene/render/overlay.ts`, `web/src/scene/render/renderer.ts`, `web/src/scene/pick.ts`, `web/src/scene/types.ts`, `web/src/scene/SkyView.tsx`, `web/src/scene/legend.ts`
- Test: `web/test/scene/overlay.test.ts`, `web/test/scene/pick.test.ts`, `SkyView.test.tsx`, `legend.test.ts`, `web/test/injection.test.ts` if it lists drawn texts

**Interfaces:**
- Produces: `export const HINT_TEXT = 'Drag to rotate'` (`legend.ts`). `export interface NameTarget { kind: 'constellation' | 'star'; id: string; x: number; y: number; w: number; h: number }` (`types.ts`; a box in css px, top left and size). `Overlay.names(): ReadonlyArray<NameTarget>`: the names drawn in the last frame. `Renderer` passes it on under the same name. `pick(m, cam, vp, x, y, selectedPlanet, timeSec, stance?, names?: ReadonlyArray<NameTarget>)`.

- [ ] **Step 1: Failing tests, the hint (design 1).** While `turnHint` is on, on the wide sky, for a planet with something to turn: `HINT_TEXT` is drawn once, in gold, italic, at the sub-label size, below the right-hand arrowhead, at the arrowheads' alpha (steady under reduced motion). It is placed after the planet's label, the moon names and the two notes with their leader lines, and overlaps none of them: with the right-hand place blocked it is drawn below the left-hand arrowhead; with both blocked it is not drawn and the arrowheads are. Off when `turnHint` is off, on the strip, before the fonts have loaded, and for a planet with nothing to turn.
- [ ] **Step 2: Implement.** The words are drawn in the text part of the frame, after `drawMoonNames`, against the boxes already placed there plus the leader lines' boxes. Nothing drawn today moves.
- [ ] **Step 3: Failing tests, names (design 6).** `Overlay.names()` after a frame: one `constellation` box per constellation name drawn; with a constellation selected on the wide sky, one `star` box per ticker drawn; nothing for a name not drawn. `pick` with `names`: a point in a constellation's name box gives `{ kind: 'constellation', id }`; in a ticker's box, `{ kind: 'star', id }`; a planet, launchpad or star at the same point wins; a name box wins over a line; with `names` absent, as before. `SkyView.test.tsx`: a click on a name selects the constellation; on a ticker, the star with its constellation kept; hovering a name lights the constellation; on the strip the constellation name is a target.
- [ ] **Step 4: Implement.** The overlay keeps the boxes in a reused array (nothing allocated per frame once warm). `hitAt` in `SkyView.tsx` passes `renderer.names()`. The comment in `pick.ts` that the name is not a target goes.
- [ ] **Step 5: Text.** "How it works": the hint's words, quoted from `HINT_TEXT`; a constellation's name and a star's ticker can be clicked.
- [ ] **Step 6: Whole gate, then commit.** `feat(web): "Drag to rotate" beside the turn hint; constellation names and star tickers can be clicked (plan 12, task 5)`

### Task 6: The memecoin card beside the planet card; the view makes room

**Files:**
- Modify: `web/src/cards/SidePanel.tsx`, `web/src/cards/cards.css`, `web/src/shell/shell.css`, `web/src/scene/sky/camera.ts`, `web/src/scene/controller.ts`, `web/src/scene/SkyView.tsx`, `web/src/scene/render/overlay.ts`, `web/src/scene/render/renderer.ts`, `web/src/scene/types.ts`, `web/src/scene/legend.ts`
- Test: `web/test/scene/overlay.test.ts`, `web/test/css.test.ts`, `shell.test.tsx` or `web/test/shell/`, `TokenCard.test.tsx`, `web/test/scene/camera.test.ts`, `controller.test.ts`, `SkyView.test.tsx`, `legend.test.ts`

**Interfaces:**
- Produces, in `camera.ts`:
  - `focusOffsetPx(o: { w: number; right: number; left: number; cardLeft: number | null }): number`: how far left of the window's centre the planet sits, css px. `right` and `left` are how far the outermost orbit reaches to each side of the planet's centre on screen at the zoom in force; `cardLeft` is the memecoin card's left edge, or null with none beside the planet card.
  - `focusTarget(planet, radius, vp, extra = 1, offsetPx = SCENE.focusOffsetX * vp.w)`.
- Produces, in the controller: `setSideCard(leftPx: number | null): void`; a focus the viewer has not moved away from is re-aimed. `ControllerState.sideCard: number | null` reports it, and `OverlayScene.cardLeft?: number | null` carries it to the overlay, set through `Renderer.setCardLeft(px: number | null)` as `setTurnHint` sets the hint.
- Consumes: the `SCENE` values in "Exact values".

- [ ] **Step 1: Failing tests, `focusOffsetPx` (design 8).** With `cardLeft` null: `0.13 * w`. With a card and a narrow system: still `0.13 * w`. With a system whose right end would pass `cardLeft - 16`: exactly what puts it at `cardLeft - 16`. Bounded so the left end is no less than 16 from the window's left edge. When both cannot hold: the system centred between 16 and `cardLeft - 16`. Never `NaN` for a zero reach.
- [ ] **Step 2: Implement `focusOffsetPx` and the `offsetPx` parameter.** A tilted ellipse of half-axes `a` and `b` at tilt `t` reaches `Math.hypot(a * Math.cos(t), b * Math.sin(t))` to each side.
- [ ] **Step 3: Failing controller tests.** With a planet focused: `setSideCard(506)` re-aims the target by the new offset and `setSideCard(null)` returns it; the same follows a zoom (the reach grows with `extra`); after a sky drag `setSideCard` moves nothing; under reduced motion the camera is there at the next tick; a non-finite argument is treated as null.
- [ ] **Step 4: Implement; `SkyView` reports the card.** `leftPx` is `vp.w - sideEdge - sideWidth - sideGap - coinCardWidth` when a planet and a coin are both in the view, the sky is the wide one and `vp.w >= sideBySideMinWidth`; else null. It is reported again when the size changes.
- [ ] **Step 5: The hint keeps out from under the card.** The overlay canvas lies under the cards, and the view now stops the system 16 px short of the memecoin card. Failing overlay test: with `cardLeft` set, a right-hand place for `HINT_TEXT` whose box would pass `cardLeft` counts as blocked, so the words go to the left-hand place, or are left out when that is blocked too; with `cardLeft` null or absent, as Task 5 left it. Then implement.
- [ ] **Step 6: Failing layout tests (design 7).** `css.test.ts`: the widths, gap, edge and the 1100 px breakpoint in the CSS equal the `SCENE` values. The memecoin card on the wide sky at 1100 px and over is a second column left of the planet card, top-aligned, with the look in "Exact values" and its own scroll; in the page it still follows the planet card (reading and tab order unchanged) and the focus still moves to its title on opening. Under 1100 px, on the strip and on the tables page it is under the planet card, styled as in `site-v11`.
- [ ] **Step 7: Implement the layout.** Only the cards take the pointer: the sky between and below them still does. Heed the comments in `cards.css` on why a card slides by margin and not by transform, and why the panel never scrolls sideways.
- [ ] **Step 8: Text.** "How it works": a memecoin's card opens beside the planet's card on a wide window, and the view moves to keep the system clear of it.
- [ ] **Step 9: Whole gate, then commit.** `feat(web): a memecoin's card stands beside the planet card and the view makes room (plan 12, task 6)`

### Task 7: Documents, release and tags

**Files:**
- Modify: `docs/superpowers/specs/2026-12-09-close-up-round-design.md` ("As built"), `docs/superpowers/specs/2026-12-03-solarsystem-design.md` ("Changes since approval", and the line that market cap and FDV may not drive a tier or size stays), `docs/visual-direction.md` (6.1 and wherever the selected view, the hint, the cards and the tables are described), `docs/demo-script.md`, `docs/runbook.md`

- [ ] **Step 1: Documents as built.** Every ruling that changed what the design says goes into "As built" with its date.
- [ ] **Step 2: Runbook section 24, "The close-up round (releases recorder-v8 and site-v12)".** Modelled on section 18 (`recorder-v7` and `site-v4`): what changes and what does not; update the server (one `solarsystem-update recorder-v8`, the rollback line it prints, what to expect); build and upload the site (as section 23.2 with `site-v12`, the three script names of the real build); checks, including that a moon's card shows "Market cap", "FDV" or the missing mark and that values fill in as sweeps come round; going back (`site-v11`, and `recorder-v7`, which runs against the database with the new columns). Either order of the two installs is safe; say so. The overview list and the table of releases gain their rows. Never write the site address.
- [ ] **Step 3: Rebuild `docs/runbook.pdf`** (locally excluded; not committed) for the controller to send.
- [ ] **Step 4: Commit.** `docs: the close-up round as built; runbook section 24 (plan 12, task 7)`

The controller, on main after the last merge: `npm ci`, `npm run build`, `npm run typecheck`, `npm test`, `npm run check:sensitive`, `npm run rehearse` (which builds as the server does, under `env -i`); the built site has exactly three scripts and no "Test scene"; then annotated tags `recorder-v8` and `site-v12` on the same commit, pushed.

## What the controller looks at in a browser

After each of Tasks 3 to 6, headless pictures at 1600 x 900 and 1280 x 720, at normal size and enlarged: the changed behaviour of that task, and that the strip at 375 x 812 is unchanged. For Task 4, the opening over a moon enlarged and brightened, and a turn bringing a hidden moon out. For Task 6, a tall memecoin card, and the view before and after the card opens. Frame rates headless at the three sizes after Tasks 4 and 6. The crowded-moons scene (`?moons=N`, dev server only) is the way to put a moon over the belt and behind the globe when the sample has none placed so.
