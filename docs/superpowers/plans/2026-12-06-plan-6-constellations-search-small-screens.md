# Plan 6: Constellations, Search, Small Screens and Polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Finish what the design's last step names: the tribute constellations, search, source and age on every table and list, keyboard reach of the sky, the sky as a strip on small screens, and the documents the submission needs.

**Architecture:** Everything here is in the browser: one site release, `site-v5`, and no recorder, publisher or infrastructure change. Constellations are a hand-made data file read by a pure module and handed to the existing sky model, so the renderer gains lines and labels in its 2D overlay only. Search is a pure index over the companies already loaded and the table chunks (fetched when the visitor first reaches for the search box), with a combobox in the entry script so the tables-only page has it too. The small-screen strip is the existing sky component mounted in a short box above the tables page.

**Tech Stack:** TypeScript, Node 24, React 19.3.1, Vite 8.4.0, three.js 0.187.0, vitest with jsdom. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-03-solarsystem-design.md` (section 6 "Search", "Links", "Small screens", "Where the visual direction is silent"; 6a; 11 step 6; 12) and `docs/visual-direction.md` (5.6, 5.7, 6, 7.1, 7.2, 7.5, 10; it wins on look, layout and motion). Executors read both.

## What the live data says today (the sample of 6 Dec 2026)

- 1,117 companies: 107 planets and 1,010 stars, of which 675 have market data ("lit"). About 10,300 memecoins are in the table chunks (about 1.2 MB gzipped), 1,667 of them faded.
- The planet rows sit at elevations 3°, 13° and −7°, each planet up to 3.3° off its row. At 1600 × 900 the top of the landing view is at about +25°.
- The eighteen largest lit stars by all-chains market cap, in order (ties by id): `ishares-core-s-p-500-etf`, `ishares-0-3-month-treasury-bond-etf`, `securitize`, `ishares-20-year-treasury-bond-etf`, `direxion-daily-msci-south-korea-bull-3x-etf`, `bitmine-immersion-technologies`, `ishares-core-msci-eafe-etf`, `ishares-core-us-aggregate-bond-etf`, `pdd-holdings`, `ishares-us-equity-factor-rotation-active-etf`, `ishares-core-s-p-total-us-stock-market-etf`, `currenc-group-inc`, `ishares-international-country-rotation-active-etf`, `ishares-msci-eafe-etf`, `ishares-tips-bond-etf`, `ishares-msci-south-korea-etf`, `sofi-technologies`, `ishares-core-msci-emerging-markets-etf`.
- Each company and memecoin already has its own URL (`company`, `coin`), so the design's "Links" needs only the constellation's.

## Calls made in writing this plan, and what each costs if wrong

1. **One release, `site-v5`, site only.** Nothing here needs new published data. It works on `recorder-v5`, `recorder-v6` and `recorder-v7` exactly as `site-v4` does. *Cost:* none.
2. **Constellations sit centred at elevation +23°, not the visual direction's +20°.** The three planet rows reach about +16° before belts and moons. The Solana shape then spans 17.7° to 26.6°; its top bar is just above the landing view at 1600 × 900 and comes in with a small tilt. The owner looks at the placement after Task 2 and may give another number (one field per constellation). *Cost:* the top of a constellation is cut at landing.
3. **Which stock sits at which vertex means nothing, and a rule picks them:** the largest lit stars by all-chains market cap on 6 Dec 2026, in the order above. Solana takes the first twelve, the next six are its reserves. "How it works" says the choice is arbitrary. The owner may swap any id (a data edit). *Cost:* the vertex tickers are mostly ETFs.
4. **A vertex star is drawn at its vertex, not at its own place in the field.** If a vertex's stock becomes a planet or leaves the data, the next unused reserve takes that vertex; with no reserve left the vertex has no star and the lines still meet there. No decorative star is ever drawn. *Cost:* a constellation can lose a point of light.
5. **Solana ships as approved. CoinGecko and Superteam ship only if the owner approves a shape for each** (Task 3: three candidates each, shown as images). The file marks each shape `approved`; an unapproved one is never drawn, listed or linked. The plan does not wait for the approval. *Cost:* the release may carry one constellation.
6. **A selected constellation is in the URL as `constellation=<id>`.** It stays while no company is selected or the selected company is one of its stars; any other selection clears it. Esc steps back coin, then company, then constellation. *Cost:* one more URL field.
7. **Search covers companies at once and memecoins once the tables are in.** The tables are fetched when the search box is first focused, as the scrubber does. At most 8 results. The query is not in the URL. The text filter above each table stays. *Cost:* the first memecoin search waits for about 1.2 MB.
8. **In the tables, source and age are stated per column, not per cell:** one line above each table names each figure's source and the time of the file, and every numeric cell carries the same sentence as its hover title. Every cell of a column has the same source and the same file time, so nothing is lost. The panel's moon list and the feed each get one such line. *Cost:* no popover on a table cell.
9. **The sky is reached by keyboard planet by planet, not object by object:** Page Down and Page Up select the next and previous planet, hottest first; constellations are buttons on the compass strip; moons are buttons in the planet's panel; stars and every memecoin are reached through search and the tables. The sky's role becomes `application`. *Cost:* a star cannot be stepped to from the sky itself.
10. **Under 900 px the page is the tables with the sky as a strip above (Task 7), if the browser has WebGL.** The strip is turned by dragging sideways; a tap selects a planet or star and opens its panel. It has no feed over it, no compass, no scrubber and no tilt; a vertical swipe scrolls the page. Phones then download three.js (about 160 kB gzipped). **This task may be cut: the controller asks the owner before starting it.** *Cost if built:* a heavier page on phones. *Cost if cut:* phones stay on the tables only, as today.
11. **Over the sky the arrivals feed can be folded away**, and starts folded when the window is under 800 px tall. That answers "the feed covers the leftmost planets at 1280 × 720". *Cost:* at that size the feed is one click away at landing.
12. **Not in this plan:** the reconstruction job (the owner's 9 Dec decision, a plan 5b); dust fading and a smaller per-minute file (both need a recorder release); planet sizes following the screen beyond the strip's own zoom; the re-rank glide; a star becoming a planet as an animation; the replay time in the URL; the `pump.fun` label hidden above the compass box and the tight line under the ruler at 1280 × 720 (left for the owner's word).

## Global Constraints

- The repository is public. Nothing personal or secret in files, commit messages, branch names, pull requests or fixtures: no API keys, real names, emails, `/Users/` paths, AWS account ids, instance ids, IP addresses, bucket names or the real CloudFront address. Run `npm run check:sensitive` before every commit. The git identity is a GitHub no-reply address; check it, never change it.
- **This plan makes no CoinGecko API call.** The key in `../.env` is not read by anyone. Nothing from `../` is copied into the repo.
- Never run `aws` or `cdk deploy`. Nothing in `infra/`, `recorder/` or the published file shapes in `shared/src/published.ts` changes. The owner runs the upload.
- No logo artwork enters the repository: no image, path data or traced outline of the CoinGecko, Superteam or Solana marks. A constellation is a handful of points and straight lines authored as numbers.
- An unapproved constellation is not shown anywhere on the built site.
- No fabricated results: every star at a vertex is a real tokenized stock from the published files; nothing is drawn where no stock is.
- Everything from the published files is untrusted: validated on read, drawn as text only, length-capped, never used to build a link. A mint must be base58; a company id is used only as a map key and through `keys.planet`. A search query is text: never a regular expression, never HTML.
- The browser never calls CoinGecko: it reads only the published files and the site's own assets.
- The built site must pass the live Content-Security-Policy unchanged (`web/vite.config.ts`, `CSP`): no inline script, no `<style>` element, no `style` attribute in markup, no `eval`, no worker.
- The build keeps exactly three scripts (entry, `SkyView`, renderer). Search, the constellation data and the constellation panel are in the entry. A page without WebGL fetches no scene code.
- Node 24: `source ~/.nvm/nvm.sh && nvm use` at the start of every shell.
- Never write raw control, bidi or zero-width characters into files; use `\u` escapes. Scan every new or changed file for U+0000 to U+001F (except tab and newline), U+007F, U+200B to U+200F, U+202A to U+202E, U+2060 to U+2069 and U+FEFF before committing.
- Never force-push; never rewrite pushed history.
- Colours come from `docs/visual-direction.md` section 3. Gold is for events, "LIVE" and constellations only. No number that explains the scene is typed into interface text: it comes from `SCENE`, `SEARCH`, `SCHEDULE` or `RULES`.
- All dates on screen are UTC and say so.
- "Data by CoinGecko API" stays visible on every view, the strip page included.
- `prefers-reduced-motion`: constellation lines do not breathe and hover does not ease; the camera cuts.
- Every task ends with `npm run build && npm run typecheck && npm test && npm run check:sensitive` clean. Every web change gets a look in a real browser by the controller (`npm run preview -w web -- --port 4173 --strictPort` from a background shell; frame rates only headless).

## Review Focus

1. **A constellation's stock changes under it:** a vertex stock becomes a planet, leaves the data, or every reserve is used; the file names an id twice or an unknown id. Expected: the next reserve fills the vertex, an empty vertex draws no star, a star is never at two vertices, nothing throws. Tests in Task 1.
2. **A hostile or odd search:** 500 characters, `.*+?(`, a bidi or zero-width character, only spaces, a mint that sits under two companies, a query matching thousands, the tables failing to load. Expected: the query is cleaned and capped at 64, both rows of a two-company mint are offered, at most 8 results, companies stay searchable and the box says memecoins could not be loaded. Tests in Task 4.
3. **A URL that disagrees with itself:** `constellation=` with an unknown or unapproved id, with a company that is not one of its stars, with a coin; a link from before this plan. Expected: an unknown id is dropped on read, a non-member company wins and the constellation is cleared, old links open as before. Tests in Task 2.
4. **Picking where things overlap:** a constellation line crossing a planet or a field star; a line partly behind the viewer. Expected: moon, then planet, then star, then constellation; a segment with an end behind the viewer is neither drawn nor picked. Tests in Task 2.
5. **Search used while something else is open:** `/` typed in a filter input, with "How it works" open, during a replay, with the drawer open. Expected: `/` does nothing in a field or behind "How it works"; choosing a result closes the drawer, selects in the sky, and leaves a running replay running. Tests in Task 4.
6. **The window crosses 900 px, or the strip's WebGL fails** (a phone turned on its side; a lost context). Expected: the page changes between strip and full sky without a reload and without two renderers; after a failure the tables page stays, with the notice. Tests in Task 7.
7. **`site-v5` on an older server** (`recorder-v5` or `recorder-v6` `meta.json`). Expected: constellations, search, sources and the strip all work; replay behaves as `site-v4` did. Test in Task 8 (the store's old-meta fixtures with the new components mounted).

---

## File structure

```
web/src/content/constellations.json       the shapes: centre, vertex offsets, lines, stocks, reserves, approved
web/src/constellations/defs.ts            reads that file (entry script): ConstellationDef, CONSTELLATIONS, isConstellationId
web/src/scene/sky/constellations.ts       seats stocks at vertices for one snapshot of the data (pure)
web/src/scene/types.ts                    (modify) SkyConstellation, SkyModel.constellations, SkyStar.vertex, Hit, Selection
web/src/scene/sky/model.ts                (modify) buildSky seats constellations and moves vertex stars
web/src/scene/pick.ts                     (modify) constellation lines, last in priority
web/src/scene/controller.ts               (modify) selecting a constellation; landingZoom (Task 7)
web/src/scene/render/overlay.ts           (modify) lines, names, vertex tickers
web/src/scene/legend.ts                   (modify) SCENE constellation and strip numbers; LEGEND entry
web/src/scene/SkyView.tsx                 (modify) constellation selection, Page keys, live region, compact
web/src/shell/Compass.tsx                 (modify) a gold mark per constellation, as a button
web/src/cards/ConstellationPanel.tsx      the panel: name, tribute line, member stars
web/src/cards/SidePanel.tsx               (modify) shows it
web/src/state/url.ts, useView.ts          (modify) View.constellation
web/src/state/scene.ts                    (modify) FEATURES.constellations true; pageMode 'strip'
web/src/search/search.ts                  SEARCH, buildIndex, search (pure)
web/src/search/SearchBox.tsx, search.css  the combobox
web/src/table/columns.tsx, DataTable.tsx  (modify) Column.source; cell titles
web/src/table/TableSource.tsx             the line above each table
web/src/cards/PlanetPanel.tsx, ArrivalsFeed.tsx  (modify) source lines, how-links, fold
web/src/App.tsx                           (modify) search in both pages; StripPage
docs/                                     design "Changes since approval (plan 6)", visual direction, runbook section 19, demo script, README
```

---

### Task 1: Constellation data and seating (pure)

**Files:**
- Create: `web/src/content/constellations.json`, `web/src/constellations/defs.ts`, `web/src/scene/sky/constellations.ts`
- Modify: `web/src/scene/types.ts`, `web/src/scene/sky/model.ts`, `web/src/scene/legend.ts`
- Test: `web/src/constellations/defs.test.ts`, `web/src/scene/sky/constellations.test.ts`, `web/src/scene/sky/model.test.ts`

**Interfaces:**
- Consumes: `Dir`, `SkyStar`, `SkyModel` (`web/src/scene/types.ts`); `buildSky` (`web/src/scene/sky/model.ts`); `wrapAz` (`web/src/scene/sky/project.ts`); `cleanText` (`@solarsystem/shared`).
- Produces:

```ts
// web/src/constellations/defs.ts  (no import from web/src/scene except types)
export interface ConstellationDef {
  id: string;                      // /^[a-z]{1,20}$/
  name: string;                    // cleaned, at most 40 characters
  tribute: string;                 // "a tribute to <tribute>", cleaned, at most 40
  approved: boolean;
  centre: { az: number; el: number };
  vertices: Array<{ az: number; el: number }>;   // offsets from the centre in degrees, 2 to 24 of them
  lines: Array<[number, number]>;                // vertex indexes, a !== b, at most 48
  stars: string[];                 // one company id per vertex
  reserves: string[];              // at most 12
}
export function readConstellations(json: unknown): ConstellationDef[];   // never throws; a bad entry is dropped
export const CONSTELLATIONS: readonly ConstellationDef[];                // the file's approved entries only
export function isConstellationId(id: string | null): id is string;      // an approved id

// web/src/scene/types.ts
export interface SkyConstellation {
  id: string; name: string; tribute: string; centre: Dir;
  vertices: Array<{ dir: Dir; star: string | null; ticker: string | null }>;
  lines: Array<[number, number]>;
}
// SkyStar gains:        vertex: boolean
// SkyModel gains:       constellations: SkyConstellation[]
// Hit gains:            | { kind: 'constellation'; id: string }
// Selection gains:      constellation: string | null

// web/src/scene/sky/constellations.ts
export function seatConstellations(
  defs: ReadonlyArray<ConstellationDef>,
  stars: ReadonlyArray<{ id: string; symbol: string | null }>,   // the companies that are stars now
): SkyConstellation[];
export function memberIds(c: SkyConstellation): string[];         // the seated stars, vertex order, no nulls

// web/src/scene/sky/model.ts
export function buildSky(i: { companies; moons; nowSec; constellations?: ReadonlyArray<ConstellationDef> }): SkyModel;
```

- `SCENE` gains: `constellationZoom: 1.7`, `vertexCore: 1.2`, `vertexGlow: 6`, `lineRestMin: 0.16`, `lineRestMax: 0.25`, `lineHover: 0.75`, `lineBreatheSec: 6`, `lineEaseSec: 0.3`, `nameRest: 0.45`, `pickLinePx: 6`.

- [ ] **Step 1: Write `constellations.json`** with one entry: `id` `solana`, `name` `Solana`, `tribute` `Solana`, `approved` `true`, `centre` `{ "az": 10, "el": 23 }`, the twelve vertex offsets and twelve lines of visual direction 5.7 in its order, `stars` the first twelve ids of "What the live data says today" in order, `reserves` the next six.

- [ ] **Step 2: Write the failing tests for `readConstellations`**

```ts
it('reads the shipped file: Solana, approved, 12 vertices, 12 lines, 12 stocks, 6 reserves', () => {
  const [s] = CONSTELLATIONS;
  expect(CONSTELLATIONS).toHaveLength(1);
  expect([s.id, s.vertices.length, s.lines.length, s.stars.length, s.reserves.length]).toEqual(['solana', 12, 12, 12, 6]);
  expect(s.vertices[0]).toEqual({ az: -4.6, el: 3.6 });
  expect(s.centre).toEqual({ az: 10, el: 23 });
});
it('keeps unapproved entries out of CONSTELLATIONS and isConstellationId', () => {
  const defs = readConstellations({ constellations: [{ ...raw('coingecko'), approved: false }] });
  expect(defs[0].approved).toBe(false);
  expect(isConstellationId('coingecko')).toBe(false);
  expect(isConstellationId('solana')).toBe(true);
  expect(isConstellationId(null)).toBe(false);
});
it.each([
  ['not an object', 7],
  ['an id with a capital', { ...raw('x'), id: 'Sol' }],
  ['a line to a vertex that is not there', { ...raw('x'), lines: [[0, 99]] }],
  ['a line from a vertex to itself', { ...raw('x'), lines: [[1, 1]] }],
  ['fewer stocks than vertices', { ...raw('x'), stars: ['a'] }],
  ['an offset that is not finite', { ...raw('x'), vertices: [{ az: NaN, el: 0 }, { az: 1, el: 1 }] }],
  ['a centre above 60 degrees', { ...raw('x'), centre: { az: 0, el: 61 } }],
  ['25 vertices', { ...raw('x'), vertices: many(25), stars: ids(25) }],
])('drops an entry with %s and keeps its neighbour', (_n, bad) => {
  expect(readConstellations({ constellations: [bad, raw('ok')] }).map((d) => d.id)).toEqual(['ok']);
});
it('drops the second entry of a repeated id and never throws on junk', () => {
  expect(readConstellations({ constellations: [raw('a'), raw('a')] })).toHaveLength(1);
  for (const junk of [null, undefined, 'x', [], { constellations: 'x' }]) expect(readConstellations(junk)).toEqual([]);
});
```

`raw(id)` is a valid two-vertex, one-line entry helper in the test file.

- [ ] **Step 3: Run them.** `npx vitest run web/src/constellations/defs.test.ts`. Expected: FAIL, module not found.

- [ ] **Step 4: Implement `defs.ts`.** A repeated stock id inside one entry's `stars` and `reserves` keeps its first place only. `CONSTELLATIONS` is `readConstellations(file).filter((d) => d.approved)`.

- [ ] **Step 5: Write the failing tests for `seatConstellations` and `buildSky`**

```ts
const def = { ...twoVertexDef('t'), stars: ['a', 'b'], reserves: ['r1', 'r2'] };
it('seats each stock at its vertex, at the centre plus the offset', () => {
  const [c] = seatConstellations([def], stars('a', 'b', 'r1'));
  expect(c.vertices.map((v) => v.star)).toEqual(['a', 'b']);
  expect(c.vertices[0].dir).toEqual({ az: def.centre.az + def.vertices[0].az, el: def.centre.el + def.vertices[0].el });
});
it('gives a vertex whose stock is not a star the next unused reserve, and keeps the others', () => {
  expect(seatConstellations([def], stars('b', 'r1', 'r2'))[0].vertices.map((v) => v.star)).toEqual(['r1', 'b']);
});
it('leaves a vertex empty when no reserve is left', () => {
  expect(seatConstellations([def], stars('b'))[0].vertices.map((v) => v.star)).toEqual([null, 'b']);
});
it('never seats one star twice, across constellations either', () => {
  const two = seatConstellations([def, { ...def, id: 'u' }], stars('a', 'b', 'r1', 'r2'));
  const seated = two.flatMap(memberIds);
  expect(new Set(seated).size).toBe(seated.length);
});
it('wraps an azimuth past 180', () => {
  const [c] = seatConstellations([{ ...def, centre: { az: 178, el: 20 }, vertices: [{ az: 5, el: 0 }, { az: 0, el: 0 }] }], stars('a', 'b'));
  expect(c.vertices[0].dir.az).toBeCloseTo(-177);
});
// model.test.ts
it('draws a vertex star at its vertex, emphasised, and nowhere else', () => {
  const m = buildSky({ companies: withStars('a', 'b', 'z'), moons: [], nowSec: 0, constellations: [def] });
  const a = m.stars.find((s) => s.id === 'a')!;
  expect(a.vertex).toBe(true);
  expect(a.dir).toEqual(m.constellations[0].vertices[0].dir);
  expect([a.core, a.glow, a.colour]).toEqual([SCENE.vertexCore, SCENE.vertexGlow, PALETTE['--gold']]);
  expect(m.stars.filter((s) => s.id === 'a')).toHaveLength(1);
  expect(m.stars.find((s) => s.id === 'z')!.vertex).toBe(false);
});
it('has no constellations when none are given, and every star keeps its own place', () => {
  const m = buildSky({ companies: withStars('a'), moons: [], nowSec: 0 });
  expect(m.constellations).toEqual([]);
  expect(m.stars[0].dir).toEqual(starDir('a'));
});
it('every stock named in the shipped file is a star in the sample', () => { /* load web/sample system.json.gz as the sample tests do */ });
```

- [ ] **Step 6: Run them; expect FAIL. Implement `seatConstellations`, `memberIds` and the `buildSky` change.** A vertex star keeps `lit` as the data has it; an unlit star at a vertex is still drawn with the vertex core and gold glow. Every other place that builds a `SkyModel` or a `Selection` (`seatModel`, the controller's `NOTHING`, test helpers, `scene/replay.ts`, `stress.ts`) carries the new fields through.

- [ ] **Step 7: Run the whole gate, scan for forbidden characters, commit.**

```bash
npm run build && npm run typecheck && npm test && npm run check:sensitive
git commit -m "feat(web): constellation data and seating (plan 6, task 1)"
```

---

### Task 2: Constellations in the sky: drawn, hovered, selected, linked

**Files:**
- Modify: `web/src/state/scene.ts` (`constellations: true`), `web/src/state/url.ts`, `web/src/state/useView.ts`, `web/src/scene/pick.ts`, `web/src/scene/controller.ts`, `web/src/scene/render/overlay.ts`, `web/src/scene/render/renderer.ts`, `web/src/scene/SkyView.tsx`, `web/src/shell/Compass.tsx`, `web/src/cards/SidePanel.tsx`, `web/src/cards/cards.css`, `web/src/scene/legend.ts`, `web/src/how/HowItWorks.tsx`
- Create: `web/src/cards/ConstellationPanel.tsx`
- Test: the `.test.ts(x)` beside each

**Interfaces:**
- Consumes: Task 1's `CONSTELLATIONS`, `isConstellationId`, `SkyConstellation`, `memberIds`, `SCENE.*`.
- Produces:

```ts
// url.ts: View gains `constellation: string | null` (default null), written after `coin` and before `how`.
// useView.ts: 'constellation' joins PUSHING.
// controller.ts
select(what: { company: string | null; coin: string | null; constellation?: string | null }, so: { turn: boolean }): void;
// cards/ConstellationPanel.tsx
export function ConstellationPanel(p: { id: string }): JSX.Element | null;   // null for an id that is not approved
// Compass.tsx props gain
constellations: Array<{ id: string; name: string; az: number }>; selectConstellation: (id: string) => void;
```

- [ ] **Step 1: URL tests, then the code.**

```ts
it('reads and writes a constellation', () => {
  expect(parseView('?constellation=solana').constellation).toBe('solana');
  expect(toSearch({ ...DEFAULT_VIEW, constellation: 'solana' })).toBe('?constellation=solana');
  expect(toSearch({ ...DEFAULT_VIEW, company: 'securitize', constellation: 'solana', how: '' })).toBe('?company=securitize&constellation=solana&how=');
});
it.each(['?constellation=nope', '?constellation=Solana', '?constellation=', '?constellation=solana%00'])('drops %s', (s) => {
  expect(parseView(s).constellation).toBeNull();
});
it('opens a link from before constellations unchanged', () => {
  expect(toSearch(parseView('?view=tables&tab=moons&company=nvidia'))).toBe('?view=tables&tab=moons&company=nvidia');
});
```

`parseView` keeps the value only when `isConstellationId` says yes. Membership is not checked here: it needs the data.

- [ ] **Step 2: Picking tests, then the code.**

```ts
it('picks a constellation within pickLinePx of one of its lines, and not beyond', () => { /* a point 4 ref px off the middle of a line hits; 9 ref px off misses */ });
it('prefers a planet, then a star, over a line through the same point', () => { /* same x,y: planet hit; with the planet removed: star hit; with both removed: constellation hit */ });
it('does not pick a line with an end behind the viewer', () => { /* camera turned 180 degrees from the centre */ });
```

Distance is from the point to the segment between the two projected ends, compared with `SCENE.pickLinePx * vp.scale`. The name label is not a pick target.

- [ ] **Step 3: Controller tests, then the code.**

```ts
it('turns to a selected constellation and zooms to constellationZoom', () => {
  c.offerModel(modelWith(solana), 0); c.select({ company: null, coin: null, constellation: 'solana' }, { turn: true });
  expect(c.state().target).toMatchObject({ az: solana.centre.az, zoom: SCENE.constellationZoom });
  expect(c.state().selection.constellation).toBe('solana');
});
it('keeps the constellation lit and the camera still when one of its stars is selected', () => {
  c.select({ company: 'a', coin: null, constellation: 'solana' }, { turn: true });
  expect(c.state().selection).toMatchObject({ star: 'a', constellation: 'solana' });
  expect(c.state().target.zoom).toBe(SCENE.constellationZoom);
});
it('clears it when a planet is selected', () => { /* selection.constellation null */ });
```

The target tilt is the centre's elevation, clamped to `SCENE.tiltLimitDeg`, so the shape is centred vertically.

- [ ] **Step 4: Overlay drawing.** In `overlay.ts`, before planet labels: for each constellation, each line whose two ends project is stroked in gold (`PALETTE['--gold']`), 1 px times the viewport scale. Alpha at rest moves between `lineRestMin` and `lineRestMax` on a sine of period `lineBreatheSec` from `timeSec` (fixed at `lineRestMax` under reduced motion); hovered or selected it is `lineHover`, reached over `lineEaseSec`, with a gold `shadowBlur` of 6 px. The name is drawn in the italic display face to the right of the shape, level with the centre, gold at `nameRest` at rest and at full when hovered or selected. When selected, each seated vertex is labelled with its ticker in upper case (italic text face, as a selected star's label). Test with the overlay's existing fake-context pattern: one `stroke` per visible line, none for a line with an end behind the viewer, `fillText` of the name once, and of each ticker only when selected.

- [ ] **Step 5: `SkyView`.** `buildSky` is given `FEATURES.constellations ? CONSTELLATIONS : []`. A click that hits a constellation writes `{ company: null, coin: null, constellation: id }`. A click on a star that is a member of the selected constellation writes `{ company: star, coin: null }` and keeps `constellation`; any other selection writes `constellation: null`. A `company` in the URL that is not a member, with a `constellation`, clears the constellation with a replaced entry. Esc: coin, then company, then constellation. The hover tip for a constellation reads its name and `Constellation`. Tests in `SkyView.test.tsx` with the fake renderer:

```ts
it('selects a constellation from a click on its line and writes it to the URL', ...);
it('keeps the constellation when a member star is clicked, and clears it for a planet', ...);
it('clears a constellation that came in a link with a company that is not one of its stars', ...);
it('steps back with Esc: star card, then constellation, then nothing', ...);
```

- [ ] **Step 6: `ConstellationPanel` and `SidePanel`.** With `view.constellation` set and `view.company` null, the side panel shows the constellation panel: the name as its heading, the line `Constellation · a tribute to <tribute>`, a sentence `Its stars are real tokenized stocks; which one sits where means nothing.`, and a table of member stars (ticker, first issuer, Solana price through `Figure`'s formatting or "not available"), each ticker a button that sets `{ company: id }`. A close button clears `constellation`. Members come from `seatConstellations(CONSTELLATIONS, starsOf(companies))`. Tests: lists exactly the seated stars in vertex order; a row click writes `company` and keeps `constellation`; renders nothing for an id that is not approved; every text is a text node (a company name of `<img src=x>` shows as those characters).

- [ ] **Step 7: Compass.** One gold eight-point mark per constellation, above the dots at its centre's azimuth (visual direction 7.5), as a `<button>` with `aria-label="Constellation <name>"` and `aria-pressed`; pressing it calls `selectConstellation`. Positioned as the dots are (SVG attributes or CSSOM, no style attribute). Test: one button per constellation; a press calls the handler with the id.

- [ ] **Step 8: Legend and glossary.** `LEGEND` gains `constellations` (title "Constellations"): what they are, that each point is a real tokenized stock moved from its place in the field, that which stock sits where means nothing, that they are hand-made tributes and not data, and that selecting one zooms `SCENE.constellationZoom` times. "How it works" passes `'constellations'` as shown when `FEATURES.constellations` is on, so the glossary's `constellation` body and the known limit already written for it appear. Test: the entry's text contains `String(SCENE.constellationZoom)`; with the feature off neither entry is printed.

- [ ] **Step 9: Gate, character scan, commit** (`feat(web): constellations in the sky (plan 6, task 2)`).

- [ ] **Step 10 (controller): look in a real browser** at 1600 × 900 and 1280 × 720: Solana at rest, hovered, selected; a member star's card with the shape still lit; the compass mark; the link reloaded; reduced motion. Send the owner two screenshots (landing, selected) and ask: is the placement right, and are the vertex stocks acceptable? Apply what they say as a data edit, reviewed like any change.

---

### Task 3: Candidate shapes for CoinGecko and Superteam (the owner approves each)

**Files:**
- Create (git-ignored, in the plan's workspace under `.superpowers/sdd/`): `candidates.json`, `candidates.svg`
- Create: `web/scripts/constellation-sheet.mjs`, `web/scripts/constellation-sheet.test.mjs`
- Modify (only after an approval): `web/src/content/constellations.json`

**Interfaces:**
- Consumes: `readConstellations` (Task 1).
- Produces: `node web/scripts/constellation-sheet.mjs <candidates.json> <out.svg>`: one labelled panel per candidate, points and lines on the paper colour, the 12° × 9° box drawn faintly, built with string concatenation of numbers only (ids and names pass through an XML-escape function).

- [ ] **Step 1 (controller, before dispatching):** look at each organisation's public mark in the browser and write a two-sentence description of it in words into the brief. No image is saved.
- [ ] **Step 2: Write the sheet script and its test** (a two-candidate input gives an SVG with two `<g` panels, the right number of `<circle` and `<line`, and an id of `a<b` appears as `a&lt;b`).
- [ ] **Step 3: Author three candidates for each organisation** in `candidates.json`, in the `ConstellationDef` shape with `approved: false`: each fits 12° × 9°, has 7 to 14 vertices and straight lines only, evokes the mark without tracing it, and no two vertices are closer than 0.8°. Centres: CoinGecko at azimuth −72°, Superteam at +104°, elevation +23° (or the elevation the owner gave in Task 2). `readConstellations` must accept all six.
- [ ] **Step 4 (controller):** render the sheet, send it to the owner, and ask for a yes or no per organisation and which candidate. Later tasks do not wait for the answer.
- [ ] **Step 5: For each approval,** add the entry to `constellations.json` with `approved: true`; its `stars` are the next unused ids of the market-cap order (after Solana's eighteen), with six reserves. Extend Task 1's shipped-file test to the new count. Gate, commit (`feat(web): the <name> constellation, approved by the owner (plan 6, task 3)`), controller's look, one screenshot to the owner. A rejected or unanswered shape is left out and recorded in the ledger.

---

### Task 4: Search

**Files:**
- Create: `web/src/search/search.ts`, `web/src/search/SearchBox.tsx`, `web/src/search/search.css`
- Modify: `web/src/App.tsx`, `web/src/shell/shell.css`, `web/src/how/HowItWorks.tsx` (one sentence under "Known limits": memecoins are searchable once their list has loaded)
- Test: `web/src/search/search.test.ts`, `web/src/search/SearchBox.test.tsx`, `web/src/App.test.tsx`

**Interfaces:**
- Consumes: `CompanyView`, `CoinView` (`web/src/data/merge.ts`); `useData`, `useStore().needTables` (`web/src/data/store.ts`); `useView`; `cleanText`, `isSolanaAddress` (`@solarsystem/shared`); `coinLabel` (`web/src/format.ts`); `companyLabel`, `planetLabel` (`web/src/table/columns.tsx`).
- Produces:

```ts
export const SEARCH = { maxResults: 8, maxQuery: 64, minChars: 2 } as const;
export type SearchKind = 'planet' | 'star' | 'moon' | 'asteroid' | 'dust' | 'faded';
export interface SearchEntry { kind: SearchKind; companyId: string; mint: string | null; title: string; sub: string }
export interface SearchIndex { readonly size: number }      // opaque; holds lower-cased keys
export function buildIndex(companies: ReadonlyArray<CompanyView>, coins: ReadonlyArray<CoinView>): SearchIndex;
export function search(index: SearchIndex, query: string, limit?: number): SearchEntry[];
export function SearchBox(): JSX.Element;
```

Ranking, best first: (0) the query is a whole mint; (1) the symbol equals the query; (2) the symbol starts with it; (3) the name starts with it; (4) a word of the name starts with it; (5) the name contains it; (6) the mint starts with it (query of at least 4 characters, compared with case). Ties: kind in the order of `SearchKind`, then larger liquidity (coins) or weight (planets), then title, then id. The query is `cleanText(query, SEARCH.maxQuery)`, trimmed, lower-cased for names and symbols. Under `minChars` only rule 1 applies. A company's `title` is `companyLabel`, its `sub` its ticker and `Planet` or `Star`; a coin's `title` is `coinLabel`, its `sub` its tier and `on <planetLabel>`.

- [ ] **Step 1: Write the failing tests for `search`**

```ts
const idx = buildIndex(
  [planet('nvidia', 'NVDA', 'Nvidia'), star('nvent', 'NVT', 'nVent Electric'), star('ford', 'F', 'Ford')],
  [coin('MintA', 'nvidia', 'moon', 'Nvidia Dog', 'NDOG', 9e4), coin('MintB', 'nvidia', 'dust', 'dog of nv', 'DNV', 10), coin('MintC', 'nvidia', 'faded', 'Nvidia Cat', 'NCAT', 0), coin('MintD', 'ford', 'asteroid', 'x', 'NV', 5), coin('MintA', 'ford', 'asteroid', 'Nvidia Dog', 'NDOG', 1)],
);
it('ranks an exact symbol first, then symbol starts, then name starts, word starts, contains', () => {
  expect(search(idx, 'nv').map((r) => r.title)).toEqual(['x', 'Nvidia', 'nVent Electric', 'Nvidia Dog', 'Nvidia Dog', 'Nvidia Cat', 'dog of nv']);
});
it('finds a coin by its whole mint, once per company it sits under', () => {
  expect(search(idx, 'MintA').map((r) => r.companyId)).toEqual(['nvidia', 'ford']);
});
it('treats the query as text', () => { for (const q of ['.*', '(', '[a-', '\\']) expect(search(idx, q)).toEqual([]); });
it('needs two characters, except for an exact ticker', () => {
  expect(search(idx, 'f').map((r) => r.companyId)).toEqual(['ford']);
  expect(search(idx, 'n')).toEqual([]);
});
it('cleans and caps the query', () => {
  expect(search(idx, '  NVIDIA​  ')[0].companyId).toBe('nvidia');
  expect(search(idx, 'n'.repeat(500))).toEqual([]);
  expect(search(idx, '   ')).toEqual([]);
});
it('returns at most maxResults, and a planet before a star before coins on a tie', () => {
  const many = buildIndex([], Array.from({ length: 3000 }, (_, i) => coin(`M${i}`, 'nvidia', 'dust', `dog ${i}`, 'DOG', i)));
  expect(search(many, 'dog')).toHaveLength(SEARCH.maxResults);
  expect(search(many, 'dog')[0].title).toBe('dog 2999');
});
it('says a faded coin is faded', () => { expect(search(idx, 'ncat')[0].sub).toMatch(/^faded/); });
```

(The helper mints above stand for valid base58 addresses of full length in the test file.)

- [ ] **Step 2: Run; expect FAIL. Implement `search.ts`.** One pass over the entries keeping the best `limit` by rank; no regular expression is built from the query. Step 3: run; expect PASS.

- [ ] **Step 4: Write the failing tests for `SearchBox`**

```ts
it('is a combobox: typing lists results, the arrows move, Enter chooses', ...);          // role=combobox, aria-expanded, aria-controls, aria-activedescendant; options role=option
it('asks for the tables on its first focus only', ...);                                 // store.needTables called once
it('says "Memecoins are loading." until the tables are in, and still lists companies', ...);
it('says "Memecoins could not be loaded; showing companies only." when the tables are unavailable', ...);
it('says "Nothing matches." for a query with no result', ...);
it('choosing a company writes company, clears coin and constellation, shows the sky, and empties the box', ...);
it('choosing a coin writes its company and its mint', ...);
it('Esc empties and closes the box and does not reach the sky', ...);                   // stopPropagation: the selection stays
it('"/" focuses it, but not from a text field, and not while How it works is open', ...);
it('shows names as text', ...);                                                         // a coin named <b>x</b> shows those characters
it('choosing during a replay leaves the replay running', ...);                          // useReplaying() still true
```

- [ ] **Step 5: Implement `SearchBox` and mount it.** An `<input type="search">` with the visible label "Search" (visually hidden), placeholder `company, ticker, memecoin or address`, `maxLength` `SEARCH.maxQuery`, `autoComplete="off"`, `spellCheck={false}`; the list under it in the shared panel style, each row the title and its `sub` in italic. The index is built with `useMemo` from `useData()`. A status line (`role="status"`) carries the three sentences above. On the sky page it sits top right, above the side panel (design, "Where the visual direction is silent"), and the side panel starts below it; on the tables page it sits at the right of the masthead, and under 900 px it takes the full width under the wordmark. Choosing a result on the sky page with the drawer open closes the drawer (`mode: 'sky'`). `App.test.tsx`: both pages render exactly one search box.

- [ ] **Step 6: Gate, character scan, commit** (`feat(web): search (plan 6, task 4)`).

- [ ] **Step 7 (controller): look in a real browser:** a ticker, a company name, a memecoin name, a pasted mint, a faded coin; the keyboard alone; the box beside an open panel at 1280 × 720; the tables page at 800 px; the three-script count in `dist`.

---

### Task 5: Source and age everywhere, and "How this works" on every reason

**Files:**
- Create: `web/src/table/TableSource.tsx`
- Modify: `web/src/table/columns.tsx`, `web/src/table/DataTable.tsx`, the four files in `web/src/table/tabs/`, `web/src/cards/PlanetPanel.tsx`, `web/src/cards/ArrivalsFeed.tsx`, `web/src/table/table.css`, `web/src/cards/cards.css`
- Test: beside each

**Interfaces:**
- Consumes: `SOURCE`, `sourceLine` (`web/src/cards/Figure.tsx`); `Data.publishedAt`, `Data.tablesAsOf`; `HowLink` (`web/src/how/HowLink.tsx`); `useNow`.
- Produces:

```ts
// columns.tsx: Column<T> gains
source?: keyof typeof SOURCE;
// TableSource.tsx
export function tableSourceText(columns: ReadonlyArray<{ heading: string; source?: keyof typeof SOURCE }>, at: number | null, now: number): string;
export function TableSource(p: { columns: ReadonlyArray<Column<never>>; at: number | null }): JSX.Element;
```

Sources by column: Solana price, liquidity, 24h volume, 24h change, age and origin are `pools`; market cap is `markets`; heat rank, tier, moon since, last active, paired memecoins, moons and launches in 24h are `recorded`. Name, ticker, type, issuers and planet carry none.

- [ ] **Step 1: Failing tests.**

```ts
it('groups headings by source and ends with the file time and its age', () => {
  expect(tableSourceText([{ heading: 'Name' }, { heading: 'Liquidity', source: 'pools' }, { heading: '24h volume', source: 'pools' }, { heading: 'Moon since', source: 'recorded' }], 1796529600, 1796530320))
    .toBe(`Liquidity and 24h volume: ${SOURCE.pools}. Moon since: ${SOURCE.recorded}. As of ${when(1796529600)}, ${age(1796529600, 1796530320)} ago.`);
});
it('says the time is not recorded when there is none', () => { expect(tableSourceText([{ heading: 'Liquidity', source: 'pools' }], null, 0)).toMatch(/Time not recorded\.$/); });
it('every numeric column of the four tables names a source', () => {
  for (const c of [...PLANET_COLUMNS, ...STAR_COLUMNS, ...MOON_COLUMNS, ...ASTEROID_COLUMNS]) if (c.numeric) expect(c.source, c.id).toBeDefined();
});
it('a numeric cell carries its source and age as its title', ...);            // DataTable: td title equals sourceLine(SOURCE[col.source], at, now)
it('the planet panel says where its moon list comes from and when', ...);    // sourceLine(SOURCE.pools, publishedAt.moons, now)
it('the feed says where it comes from and when', ...);                       // sourceLine(SOURCE.recorded, publishedAt.arrivals, now)
it('a launch reason links to How it works at sky-factories, a new planet at body-planet', ...);
```

- [ ] **Step 2: Implement.** `DataTable` gains an `at: number | null` prop and sets a cell's `title` to the column's own `title(row)` when it has one, else to the source sentence. Each tab renders `<TableSource>` between its filters and its table: Planets and Stars with `publishedAt.system`, Moons with `publishedAt.moons ?? tablesAsOf`, Asteroids with `tablesAsOf`. The moon list and the feed end with one `panel-note` line. In the feed, each row's time gains a `title` with the full UTC time (`when`). The feed's reason popover gains a `HowLink` reading "How this works" for a launch (`to="sky-factories"`) and for a star that became a planet (`to="body-planet"`); reasons that already link keep their link.

- [ ] **Step 3: Gate, character scan, commit** (`feat(web): source and age on tables, lists and the feed (plan 6, task 5)`). **Step 4 (controller):** look at each tab, a planet panel and the feed, at 1600 × 900 and at 800 px.

---

### Task 6: The sky by keyboard, and a feed that folds

**Files:**
- Modify: `web/src/scene/SkyView.tsx`, `web/src/scene/scene.css`, `web/src/cards/ArrivalsFeed.tsx`, `web/src/cards/cards.css`, `web/src/App.tsx`, `web/src/scene/legend.ts` (`SCENE.feedFoldBelowPx: 800`), `web/src/how/HowItWorks.tsx`
- Test: `web/src/scene/SkyView.test.tsx`, `web/src/cards/ArrivalsFeed.test.tsx`

**Interfaces:**
- Produces: `ArrivalsFeed` prop `fold` becomes `fold?: 'tables' | 'sky'` (default `'tables'`, today's behaviour; `'sky'` is the box over the sky with a fold button).

- [ ] **Step 1: Failing tests.**

```ts
it('Page Down selects the hottest planet from nothing, then the next by heat rank; Page Up goes back; both wrap', ...);
it('a Page key writes the planet to the URL and turns the sky to it', ...);
it('announces the planet: "<name>, heat rank 2 of 107"', ...);                    // a polite live region, visually hidden
it('has the application role and a label that names the keys', ...);              // role=application, aria-roledescription="sky map"
it('ignores Page keys with Alt, Ctrl or Meta held', ...);
// ArrivalsFeed
it('over the sky it has a button that folds it and opens it again', ...);         // aria-expanded; the list leaves the tree when folded
it('starts folded when the window is under feedFoldBelowPx tall, open otherwise', ...);
it('on the tables page it behaves as before', ...);
```

Planet order: heat rank ascending, unranked planets after them by id. The label reads: `The sky: N planets, M stars. The arrow keys turn it. Page Down and Page Up step through the planets, hottest first. Search and the tables reach everything else.` (with the replay sentence where it is today).

- [ ] **Step 2: Implement.** The fold state is React state in the feed (not stored); the title row carries a text button "Hide" or "Show". "How it works" gains one entry under "Reading the sky" naming the keys (arrows, Page keys, Esc, `/`). Step 3: gate, scan, commit (`feat(web): planets by keyboard; the feed folds (plan 6, task 6)`). **Step 4 (controller):** keyboard only, from page load to an open moon card and back; the feed at 1280 × 720 and 1600 × 900.

---

### Task 7: The sky as a strip on small screens (may be cut; the controller asks the owner first)

**Files:**
- Modify: `web/src/state/scene.ts`, `web/src/App.tsx`, `web/src/scene/SkyView.tsx`, `web/src/scene/controller.ts`, `web/src/scene/legend.ts`, `web/src/scene/scene.css`, `web/src/shell/shell.css`, `web/test/dist.test.ts` (only if its narrow-page expectation is stated there)
- Test: `web/src/state/scene.test.ts`, `web/src/App.test.tsx`, `web/src/scene/SkyView.test.tsx`, `web/src/scene/controller.test.ts`

**Interfaces:**
- Produces:

```ts
// state/scene.ts
export function pageMode(features, webgl, narrow, contextLost): { mode: 'tables-only' | 'sky' | 'strip'; notice: string | null };
// SkyViewProps gains
compact?: boolean;
// createController options gain
landingZoom?: number;        // default 1; the zoom of the landing view and of every step back
```

`SCENE` gains `stripZoom: 2.6`. `NO_WEBGL_NOTICE` and `SKY_FAILED_NOTICE` become exports of `state/scene.ts`. A narrow page without WebGL now says why it has no sky (today it says nothing, because it never asked).

- [ ] **Step 1: Failing tests.**

```ts
it.each([
  [true, true, false, 'strip', null],
  [false, true, false, 'tables-only', NO_WEBGL_NOTICE],
  [true, true, true, 'tables-only', SKY_FAILED_NOTICE],
  [true, false, false, 'sky', null],
])('webgl %s, narrow %s, lost %s gives %s', (webgl, narrow, lost, mode, notice) => {
  expect(pageMode({ sky: true, constellations: true, replay: true }, webgl, narrow, lost)).toEqual({ mode, notice });
});
// App
it('under 900 px with WebGL it shows the tables page with the sky strip above, and no compass, scrubber or feed over the sky', ...);
it('without WebGL under 900 px it asks for no sky script and says why', ...);     // loadSky not called
it('crossing 900 px swaps strip and sky with one sky mounted at a time', ...);    // the fake renderer: every created one but the last is disposed
it('a lost context in the strip leaves the tables page with the notice', ...);
it('the strip never offers a coin’s life replay', ...);                         // SidePanel lifeReplay false
// SkyView compact
it('compact: a sideways drag turns the sky and a vertical one does not tilt it', ...);
it('compact: a tap on a planet selects it without zooming; belt pieces and moons are not picked', ...);
it('compact: renders no compass and no scrubber, and the clock stays live', ...);
// controller
it('lands and steps back at landingZoom', ...);
```

- [ ] **Step 2: Implement.** `App` asks about WebGL when narrow too. `StripPage` is today's `TablesOnly` with a `.sky-strip` box between the masthead and the workspace holding `<Sky compact onContextLost={onLost} />`; the box is `clamp(200px, 38vh, 340px)` tall with the atlas double rule, and the sky host inside it has `touch-action: pan-y`. In compact mode `SkyView` renders no `Compass` (so no `Scrubber`: the replay clock is never started), no hover tip, creates its controller with `landingZoom: SCENE.stripZoom`, ignores vertical drag and the Up and Down keys, and a selection turns the camera without the focus zoom or offset. Constellations are drawn and can be tapped. An open panel covers the page, as it does today under 900 px.

- [ ] **Step 3: Gate, scan, commit** (`feat(web): the sky as a strip under 900 px (plan 6, task 7)`).

- [ ] **Step 4 (controller): look** with the browser's mobile preset (375 × 812) and at 768 × 1024: the strip, a sideways drag, a vertical page scroll that starts on the strip, a tap on a planet, the panel, back; widen past 900 px and narrow again. Measure the frame rate headless at 375 × 812. Send the owner two screenshots.

---

### Task 8: Documents, the load time, whole-plan review, release `site-v5`

**Files:**
- Modify: `docs/superpowers/specs/2026-12-03-solarsystem-design.md` (a "Changes since approval (plan 6)" section in the form of plan 5's; "As built (plan 6)" lines under Search, Small screens, Transparency and the constellation call; section 14's open items), `docs/visual-direction.md` (5.7 and section 10: what is settled, the elevation, the approved shapes' coordinates), `docs/runbook.md` (section 19), `README.md`
- Create: `docs/demo-script.md`
- Test: `web/src/App.test.tsx` (Review Focus 7)

- [ ] **Step 1: The old-server test.** Mount `App` on the store's `recorder-v5` and `recorder-v6` meta fixtures: the search box, the Solana constellation, the table source lines and (if Task 7 was built) the strip render, nothing throws, and the scrubber says launches only.
- [ ] **Step 2: Runbook section 19**, in the form of section 18: 19.1 what changes (site only; no server step); 19.2 build and upload `site-v5` as in 17.2 and 17.3, ending with 17.3's check that the page is the new one; 19.3 the browser checks, each with what to expect (a constellation at rest, hovered, selected and from its link; search by ticker, name and pasted address; a table's source line and a cell's title; the Page keys; the feed's fold; on a phone, the strip or the tables); 19.4 going back (upload `site-v4`; any server release serves both). The compatibility table gains the `site-v5` row.
- [ ] **Step 3: README**, to the design's section 12: setup, architecture in one diagram of text, every CoinGecko endpoint and its use (already there: check it against `SCHEDULE`), how the project differs from the Builder Kit `trading-screener` and `rwa-analytics` recipes (the controller reads both recipes' public pages first and puts a two-line summary of each in the brief), and a pointer to the runbook.
- [ ] **Step 4: `docs/demo-script.md`:** the storyboard of design section 12 as steps to perform, each with the exact control and the real data it uses: the Berkshire burst (slow speed from 1 Dec 2026, 23:00 UTC), the recorded promotion (the Nvidia coin `Poop`, 5 Dec 2026, 16:00 UTC step), a constellation to trace, a table sort and filter that lands back in the sky, and the search. It states which storyboard step has no recorded data yet (launch to moon in one life) and that the 9 Dec decision settles it.
- [ ] **Step 5 (controller): the load time.** Ask the owner for the site address in chat; never write it anywhere. Measure, headless at 1600 × 900, the time from navigation to the first sky frame, three runs, cold cache. Record the numbers in the design document without the address. Over 3 seconds is reported to the owner with what dominates it; it does not block the release.
- [ ] **Step 6:** rebuild `docs/runbook.pdf` and send it. Gate on `main`. Whole-plan review on the most capable model, one fix wave, one scoped re-review.
- [ ] **Step 7:** tag `site-v5` (annotated) on `main`, push the tag, and report to the owner: runbook section 19, what was checked, every ruling, anything merged without an independent review, API calls spent (expected: none), what was left out and why, and which constellations shipped.
