# Plan 8: Polish, Round Two Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make turning the sky comfortable, replace issuer colours in the sky with one ink ring, add link icons, make launchpads rocket pads that open a card and a highlight, and let a selected planet be held, turned and zoomed; then release `site-v8`.

**Architecture:** All in the browser. The projection changes in one pure file (`web/src/scene/sky/project.ts`) and its shader twin; everything else is new pure functions beside the existing ones in `web/src/scene/sky/`, drawing in the 2D overlay, small additions to the scene controller, and two card components. `shared/src` gains link patterns and a site list. Nothing in `recorder/`, `infra/` or the published file shapes changes.

**Tech Stack:** TypeScript, Node 24, React, Vite, three.js, vitest with jsdom. No new dependency.

**Status:** approved by the owner on 8 Dec 2026. The owner has said not to start building until they say so.

**Spec:** `docs/superpowers/specs/2026-12-08-polish-round-two-design.md` (approved by the owner on 8 Dec 2026). Its parents still bind: `docs/superpowers/specs/2026-12-03-solarsystem-design.md`, `docs/superpowers/specs/2026-12-07-polish-design.md`, `docs/visual-direction.md`. Executors read the round-two design first.

## Order and the freeze

Feature freeze is 13 Dec 2026. Tasks are in the owner's order; each one merged leaves a site that could ship. If the freeze arrives, stop after the last merged task, do Task 12 for what landed, and tag. Never start Task 10 or 11 on 13 Dec.

## Calls made in writing this plan, and what each costs if wrong

1. **A planet keeps its own orbit clock.** Each planet has a stance: `lag` (seconds its system is behind the scene clock) and `turn` (radians added to every moon and belt angle). Holding a planet grows its lag; dragging changes its turn; both stay after it is closed, so nothing jumps. *Cost:* a planet the reader has held stays out of step with the others for the visit, which nobody can see.
2. **Dragging right by the system's outer radius turns it one radian, the near half following the pointer.** *Cost:* one number.
3. **`SkyPlanet.rings` keeps its type and holds zero or one ring**, coloured ink, whose `issuer` text is the whole note ("Issued by xStocks and Ondo"; four or more issuers: the first three "and N more"). Everything that measures or clears rings keeps working. *Cost:* a field name that reads oddly.
4. **Wheel zoom rate** is `exp(-deltaY * 0.0015)` per event, keys step by 1.25, both clamped to 1 to `SCENE.selectZoomMax` (2) times the selection's zoom. *Cost:* one number each.
5. **The launchpad card counts coins that are not faded, on companies that are planets.** Moons are tier `moon`; "belt" is `asteroid` plus `dust`. *Cost:* a count that differs from a table filtered another way; the card says what it counts.
6. **Dim level for the highlight is 0.3** (`SCENE.highlightDim`), applied to brightness. *Cost:* one number after the owner's look.
7. **The issuer's site link is a small external link after the issuer's chip in the planet panel** (the chip has no popover of its own). *Cost:* a move.
8. **The glossary entry keeps its id `factory`** so existing "How it works" links keep working; only what a reader sees changes. *Cost:* none seen.
9. **The site list ships empty and is filled once the owner says yes** (Finish, step 2), so no task waits on the owner. *Cost:* if the owner is away, `site-v8` has no site links.
10. **Not in this plan:** the sky regrouping by launchpad, tilt, a pause button, the owner-kept token list, tighter orbits, reconstruction.

## Global Constraints

- The repository is public. Nothing personal or secret in files, commit messages, branch names, pull requests or fixtures: no API keys, real names, emails, `/Users/` paths, AWS account ids, instance ids, IP addresses, bucket names or the real CloudFront address. Run `npm run check:sensitive` before every commit. The git identity is a GitHub no-reply address; check it, never change it.
- **This plan makes no CoinGecko API call.** The key in `../.env` is not read by anyone. Nothing from `../` is copied into the repo.
- Never run `aws` or `cdk deploy`. Nothing in `infra/`, `recorder/` or the published file shapes changes. No new field is read from any published file; it must work on `recorder-v5`, `recorder-v6` and `recorder-v7`.
- **Logo artwork:** no image, path data or traced outline of the CoinGecko, Superteam or Solana marks. Exactly three marks are allowed, as unaltered files used only as link icons: Solscan's, GeckoTerminal's, DEX Screener's (Task 5). An implementer never fetches artwork.
- No fabricated results: nothing is drawn or counted that is not in the data this minute; no total that reads as lifetime.
- Everything from the published files is untrusted text, rendered as text only. A link is built only in `shared/src/links.ts` from an address that passes `isSolanaAddress`, in a fixed pattern, or read from the hand-kept list in `shared/src/sites.ts`. A search query is text, never a regular expression.
- The browser reads only the published files. The built site passes the live Content-Security-Policy unchanged (images only from the site itself, `data:` and CoinGecko's two image hosts) and keeps exactly three script files in `web/dist/assets`.
- No meaning by hue alone in anything this plan adds.
- Frame rate: 60 fps headless at 1600 × 900, 1280 × 720 and 375 × 812, including during a drag. Nothing new is allocated per frame per planet.
- Every number that shapes the scene is in `SCENE` (`web/src/scene/legend.ts`), and "How it works" reads it from there.
- Node 24: `source ~/.nvm/nvm.sh && nvm use` at the start of every shell.
- Never write raw control, bidi or zero-width characters into files; use `\u` escapes. Scan every new or changed file for U+0000 to U+001F (except tab and newline), U+007F, U+200B to U+200F, U+202A to U+202E, U+2060 to U+2069 and U+FEFF before committing.
- Never force-push; never rewrite pushed history. Implementers commit and never push; the controller pushes, opens the pull request and merges once CI passes and an independent review approves.
- Every task ends with `npm run build && npm run typecheck && npm test && npm run check:sensitive` clean. Every task gets a look in a real browser by the controller (`npm run preview -w web -- --port 4173 --strictPort` from a background shell, stopped before the next implementer is dispatched; frame rates only headless).
- Commit messages end with `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`.

## Review Focus

1. **A direction at the edge of the view or behind the viewer under the new projection.** Expected: `project` still gives null at depth 0.05 or less; `unproject(project(d))` returns `d` at the four corners of a 1600 × 900 view; a click at a corner picks what is drawn there. Tests in Task 1.
2. **A planet with no issuer, an issuer with an empty name, six issuers.** Expected: no ring and no note; a ring but no note; a ring no wider than four issuers' and a note that ends "and 3 more". Tests in Task 3.
3. **A coin with no pool, a mint that is not an address, `?launchpad=` with anything but one of the five.** Expected: the pool patterns fall back to the mint; no icon at all for a bad mint; the parameter is dropped. Tests in Tasks 5 and 8.
4. **A launchpad with no coins, or opened while the tables are loading or cannot be had.** Expected: the card says none, or loading, or that the figures could not be loaded; the sky is not dimmed until figures exist. Tests in Tasks 8 and 9.
5. **A selected planet with no moons and no belt; the selection changing while a turn is in hand; a moon arriving while held.** Expected: no turn, no hint, no grab hand; the turn ends with nothing carried on; the new moon is drawn on the held clock. Tests in Task 10.

---

## File structure

```
web/src/scene/sky/project.ts        stereographic maths, halfViewDeg (Task 1)
web/src/scene/sky/calm.ts           calmStep: how dim the edges are (Task 2)
web/src/scene/sky/rings.ts          issuerRing, issuerNote (Task 3)
web/src/scene/sky/stance.ts         a planet's own orbit clock (Task 10)
web/src/scene/sky/launchpadIcon.ts  the rocket pad as strokes (Task 7)
web/src/scene/sky/camera.ts         focusTarget (Tasks 1, 11)
web/src/scene/controller.ts         launchpad selection (8), turn (10), zoom (11)
web/src/scene/pick.ts               launchpads (8), insideSystem (10)
web/src/scene/render/*.ts           drawing for each task
web/src/cards/Links.tsx, icons/     link icons (Task 5)
web/src/cards/launchpad.ts, LaunchpadPanel.tsx   the card (Task 8)
web/src/scene/ZoomRule.tsx          the zoom indicator (Task 11)
shared/src/links.ts, sites.ts       patterns (5), site list (6)
shared/src/glossary.ts, web/src/scene/legend.ts  words and numbers, per task
```

---

### Task 1: The stereographic projection

**Files:**
- Modify: `web/src/scene/sky/project.ts`, `web/src/scene/render/stars.ts` (vertex shader), `web/src/scene/sky/camera.ts` (`focusTarget`), `web/src/shell/Compass.tsx` (`halfViewDeg`), `web/src/scene/render/paper.ts` (the tick reach near line 158), `web/src/scene/legend.ts` (the projection's sentence in "How it works"), `docs/visual-direction.md` (section 2's projection line)
- Test: `web/test/scene/project.test.ts`, `web/test/scene/camera.test.ts`, `web/test/shell/Compass.test.tsx`

**Interfaces:**
- Produces: `project`, `projectTo`, `unproject`, `planetScale`, `planetOnScreen` with unchanged signatures and stereographic results; `export function halfViewDeg(cam: Camera, vp: Viewport): number` in `project.ts` (`2 * atan(vp.w / (4 * focal))` in degrees, 180 when the focal length is not positive). `Compass.tsx` re-exports it; `paper.ts` uses it.

The reference is the local branch `trial/calm-edges` (`git show trial/calm-edges:web/src/scene/sky/project.ts`), which has the maths behind a `STEREO` switch. Ship no switch and no `STEREO` export.

- [ ] **Step 1: Write the failing tests** in `project.test.ts` (camera `{ az: 0, tilt: 0, zoom: 1 }`, viewport 1600 × 900 scale 1):

```ts
it('places a point 40 degrees off centre stereographically', () => {
  expect(project({ az: 40, el: 0 }, cam, vp)!.x).toBeCloseTo(800 + 953 * 2 * Math.tan((20 * Math.PI) / 180), 6); // 1493.73
});
it('keeps the centre where it was', () => {
  const p = project({ az: 0, el: 0 }, cam, vp)!;
  expect([p.x, p.y, p.z]).toEqual([800, 450, 1]);
});
it('is about 91 degrees wide', () => expect(2 * halfViewDeg(cam, vp)).toBeCloseTo(91.08, 1));
it('unproject undoes project at the corners', () => {
  for (const [x, y] of [[0, 0], [1600, 0], [0, 900], [1600, 900]] as const) {
    for (const c of [cam, { az: 123, tilt: 20, zoom: 1.7 }]) {
      const p = project(unproject(x, y, c, vp), c, vp)!;
      expect(p.x).toBeCloseTo(x, 6);
      expect(p.y).toBeCloseTo(y, 6);
    }
  }
});
it('still gives nothing at depth 0.05 or behind', () => expect(project({ az: 180, el: 0 }, cam, vp)).toBeNull());
it('scales a planet by the same factor', () => expect(planetScale(2, 0.5)).toBeCloseTo(2 * (0.55 + (0.45 * 2) / 1.5), 12));
```

In `camera.test.ts`: for planets at `{ az: 50, el: 13 }`, `{ az: -120, el: -7 }` and `{ az: 0, el: 3 }` with radius 20, `project(planet, focusTarget(planet, 20, vp), vp)!.x` is `vp.w / 2 - SCENE.focusOffsetX * vp.w` to 6 places (the planet sits where it did beside the panel).

- [ ] **Step 2: Run them.** `npm test -w web -- project camera Compass`. Expected: the new cases fail, old gnomonic expectations still pass.
- [ ] **Step 3: Implement.** Scale factor `2 / (1 + zc)` in `projectTo`, its inverse in `unproject`, `planetScale(zoom, z) = zoom * (0.55 + 0.45 * 2 / (1 + z))`, the shader's `kp = 2.0 / (1.0 + zc)`. In `focusTarget` the condition becomes `2 cos(el) sin(da) = u (1 + cos(el) cos(da) cos(t) + sin(el) sin(t))`, solved in the same `A sin(da) - B cos(da) = C` form with `A = 2 cos(el)`, `B = u cos(el) cos(t)`, `C = u (1 + sin(el) sin(t))`. Update every old expectation in the three test files that encoded the gnomonic numbers; change no test's meaning.
- [ ] **Step 4: Run the gate.** Expected: all green.
- [ ] **Step 5: Commit** `feat(web): a stereographic sky, so the edges stop racing (plan 8, task 1)`.

Controller's look: landing, a drag across the band, a selected planet beside its panel, a constellation, the phone strip with its bracket matching the view; click a star in a corner. Headless fps at the three sizes and during a drag.

---

### Task 2: The edges dim while the sky turns

**Files:**
- Create: `web/src/scene/sky/calm.ts`
- Modify: `web/src/scene/legend.ts` (`SCENE.calm`, a sentence in "How it works"), `web/src/scene/render/renderer.ts` (`frame`)
- Test: `web/test/scene/calm.test.ts`, `web/test/scene/legend.test.ts`

**Interfaces:**
- Produces: `SCENE.calm = { inner: 0.55, outer: 1.05, alpha: 0.75, fromDegPerSec: 2, riseRate: 14, fallRate: 3 }`; `export function calmStep(calm: number, turnedDeg: number, dtSec: number): number` (0..1; toward 1 at `riseRate` when `turnedDeg / dtSec > fromDegPerSec`, else toward 0 at `fallRate`; `dtSec` clamped to 0.001..0.1; a non-finite input returns `calm` unchanged).

- [ ] **Step 1: Failing tests.** `calmStep(0, 1, 1 / 60)` is `1 - exp(-14 / 60)`; `calmStep(1, 0, 1 / 60)` is `exp(-3 / 60)`; `calmStep(0, 0.01, 1 / 60)` is 0 (0.6 degrees a second is under the bar); twenty turning steps exceed 0.99; `calmStep(0.4, NaN, 1 / 60)` is 0.4.
- [ ] **Step 2: Run, expect fail.**
- [ ] **Step 3: Implement** `calmStep`, and in `frame`, after `effects.draw`, when the renderer is neither `compact` nor `reducedMotion`: measure the camera's turn since the last drawn frame (`hypot` of the wrapped azimuth difference and the tilt difference), step, and when the result is above 0.004 fill an elliptical radial gradient in the paper colour over the overlay canvas from `inner` (clear) to `outer` (`alpha * calm`), in units of the half-width and half-height. Time comes from `clockSec`, not `performance.now`. The trial's version is `git show trial/calm-edges:web/src/scene/render/renderer.ts`.
- [ ] **Step 4: Gate. Step 5: Commit** `feat(web): the edges dim softly while the sky turns (plan 8, task 2)`.

Controller's look: drag, arrow keys, a selection's turn; no dimming on the strip or with reduced motion; headless fps during a drag.

---

### Task 3: One ink ring for issuers; strip dots in ink

**Files:**
- Modify: `web/src/scene/sky/rings.ts`, `web/src/scene/sky/model.ts` (where `rings` is built), `web/src/scene/render/overlay.ts` (`drawNotes`, the issuer part), `web/src/scene/SkyView.tsx` and `web/src/shell/Compass.tsx` with `web/src/shell/shell.css` (the dots' colour), `web/src/scene/legend.ts`, `shared/src/glossary.ts`, `docs/visual-direction.md` (5.2, 6.1, 7.5)
- Test: `web/test/scene/rings.test.ts`, `model.test.ts`, `overlay.test.ts`, `web/test/shell/Compass.test.tsx`

**Interfaces:**
- Produces: `export function issuerRing(radius: number, n: number): { radius: number; width: number } | null` (null when `n < 1`; inner edge `radius + 5`; width `max(1.6, radius * 0.045) * (1 + 0.6 * (min(n, 4) - 1))`); `export function issuerNote(names: ReadonlyArray<string>): string` (names already cleaned, empties dropped; `''` for none, `Issued by A`, `Issued by A and B`, `Issued by A, B and C`, four or more `Issued by A, B, C and N more`). `issuerRings` is removed. `SkyPlanet.rings` has at most one entry: `colour` the ink, `issuer` the note text.

- [ ] **Step 1: Failing tests.** `issuerRing(20, 0)` null; `issuerRing(20, 1)` `{ radius: 25, width: 1.6 }`; `issuerRing(20, 3).width` 3.52; `issuerRing(20, 6).width` equals `issuerRing(20, 4).width` (4.48); `issuerRing(40, 1).width` 1.8. `issuerNote([])` `''`; one, two, three names as above; six names ends `and 3 more`. Model: a planet with three issuers has `rings.length === 1` and `rings[0].colour` equal to the ink; with none, `rings` is empty. Overlay: a selected planet with two issuers draws one note whose text is `Issued by ... and ...` in ink, and no stroke or text in any `--issuer-` colour. Compass: every dot has the ink fill class and none has a `compass-issuer-` class.
- [ ] **Step 2: Run, expect fail. Step 3: Implement.** The note goes through `sceneLabel` per name before `issuerNote`. Delete the `.compass-issuer-*` rules; keep the chips' colours on cards untouched. Rewrite the sentences in the legend, glossary and visual direction that describe a ring per issuer.
- [ ] **Step 4: Gate. Step 5: Commit** `feat(web): one ink ring says how many issuers; no issuer colour in the sky (plan 8, task 3)`.

---

### Task 4: Colour never alone: change marks, the gold check, a contrast test

**Files:**
- Modify: `web/src/format.ts`, `web/src/table/columns.tsx` (`signed`), the cards that show a 24h change, `web/src/table/table.css` and `web/src/cards/cards.css` as needed
- Create: `web/test/contrast.test.ts`
- Test: `web/test/format.test.ts`, `columns.test.ts`, `TokenCard.test.tsx`

**Interfaces:**
- Produces: `export function changeMark(n: number | null): '' | '▲' | '▼'` in `format.ts` ('' for null, 0 and non-finite). Wherever a change is shown, the mark comes before the figure inside the same `up` or `down` span, in an `aria-hidden` element (the sign already reads aloud).

- [ ] **Step 1: Failing tests.** `changeMark(1.2)`, `changeMark(-0.4)`, `changeMark(0)`, `changeMark(null)`; a table cell for +1.63 contains `▲` then `+1.63%`; a token card for a falling coin contains `▼`. `contrast.test.ts`: read `web/src/theme/tokens.css`, take `--paper` and each of `--ink`, `--gold`, `--up`, `--down`, `--fresh-arrival`, `--asteroid` and every `--issuer-*`, and expect the WCAG contrast ratio against paper to be at least 4.5.
- [ ] **Step 2: Run, expect fail** (marks). If a colour fails contrast, do not change it: report it in the task report for the owner.
- [ ] **Step 3: Implement the marks.** Then the gold check: list every use of `--gold`, `--gold-glow` and `--fresh-arrival` in `web/src`, and for each write in the report what besides gold says the same thing (a shape, a place, a word). Where nothing does, add a word or a shape and a test for it.
- [ ] **Step 4: Gate. Step 5: Commit** `feat(web): a rise or fall is marked, not only coloured; gold never stands alone (plan 8, task 4)`.

---

### Task 5: Link icons for Solscan, DEX Screener and GeckoTerminal

**Before dispatch (controller):** fetch Solscan's logo file from its branding page and the GeckoTerminal mark from CoinGecko's brand kit (only that one file leaves the archive), look at both, and put them with `.superpowers/round-two/dexscreener-from-owner.png` into the task's workspace. Open in a browser, for a mint and pool from the sample data, `https://dexscreener.com/solana/<pool>`, `https://dexscreener.com/solana/<mint>` and `https://www.geckoterminal.com/solana/tokens/<mint>`, and see each load that token. Tell the implementer which patterns loaded; one that did not is left out of the brief and the owner is told.

**Files:**
- Create: `web/src/cards/icons/solscan.*`, `geckoterminal.*`, `dexscreener.png` (the files handed over, byte for byte)
- Modify: `shared/src/links.ts`, `web/src/cards/Links.tsx`, `web/src/cards/cards.css`, `web/src/cards/TokenCard.tsx`, `web/src/cards/StarCard.tsx` and wherever `AddressLine` is used
- Test: `shared/test/links.test.ts`, `web/test/TokenCard.test.tsx`, `web/test/StarCard.test.tsx`, `web/test/policy.test.ts`, `web/test/dist.test.ts`

**Interfaces:**
- Produces in `links`: `geckoTerminal(topPool: string | null, mint: string): string | null` (the pool page when `topPool` is an address, else `https://www.geckoterminal.com/solana/tokens/<mint>`, null for a bad mint); `dexScreener(topPool: string | null, mint: string): string | null` (`https://dexscreener.com/solana/<topPool or mint>`, same rule). `geckoTerminalPool` stays. In `Links.tsx`: `export function LinkIcons(p: { mint: string; topPool: string | null; small?: boolean })` (three `<a target="_blank" rel="noopener noreferrer">`, each with `aria-label` and `title` of the site's name, holding an `<img alt="">` on a shared rounded tile; an icon whose link is null is not rendered) and `export function ExplorerIcon(p: { address: string })` (Solscan alone). `CoinLinks` renders `LinkIcons` then the DEX text links; `AddressLine` renders `ExplorerIcon` in place of the "Solscan" text. Task 8 uses `LinkIcons` with `small`.

- [ ] **Step 1: Failing tests.** `links.dexScreener(POOL, MINT)` and `(null, MINT)` and `('not an address', MINT)` (falls back to the mint) and `(POOL, '<script>')` (null); the same four for `geckoTerminal`. A token card has three links named Solscan, DEX Screener and GeckoTerminal with the exact hrefs, each `rel="noopener noreferrer"`, and no link text "GeckoTerminal"; a card whose mint is not an address has none. `dist.test.ts`: still exactly three scripts, and every `<img>` source in the built CSS and JS is same-origin or `data:`.
- [ ] **Step 2: Run, expect fail. Step 3: Implement.** Import the files through the bundler. The tile is one CSS class; do not edit, recolour or crop a file.
- [ ] **Step 4: Gate. Step 5: Commit** `feat: link icons to Solscan, DEX Screener and GeckoTerminal on coins (plan 8, task 5)`.

Controller's look: click each icon on a moon's card and a stock token; the icons at both sizes on the night-blue card.

---

### Task 6: Sites for issuers and launchpads (the mechanism, empty)

**Files:**
- Create: `shared/src/sites.ts`; modify `shared/src/index.ts`, `web/src/cards/PlanetPanel.tsx` or `CompanyParts.tsx` (the issuer list)
- Test: `shared/test/sites.test.ts`, `web/test/PlanetPanel.test.tsx`

**Interfaces:**
- Produces: `export const ISSUER_SITES: Readonly<Record<string, string>> = {}` and `export const LAUNCHPAD_SITES: Readonly<Record<string, string>> = {}`; `export function siteOf(kind: 'issuer' | 'launchpad', id: string): string | null` (own-property lookup only; null unless the value parses as a URL with protocol `https:` and no username, password or port). In the panel, an issuer with a site shows an `ExternalLink` "Site" after its chip. Task 8 uses `siteOf('launchpad', dex)`.

- [ ] **Step 1: Failing tests.** `siteOf('issuer', 'constructor')`, `'__proto__'` and an unknown id are null; with a list injected for the test (export a pure `lookup(list, id)` that `siteOf` wraps): `https://example.org/` passes, `http://example.org/`, `javascript:alert(1)` and an `https` address with a user name before its host are null; a test that every key of `LAUNCHPAD_SITES` is a `dex` in `FACTORIES` and every value passes `lookup`. Panel: no "Site" link when the list is empty; one with the exact href when the test supplies a list.
- [ ] **Step 2: Run, expect fail. Step 3: Implement. Step 4: Gate. Step 5: Commit** `feat: a hand-kept list of issuer and launchpad sites, empty until approved (plan 8, task 6)`.

---

### Task 7: Launchpads by name, drawn as rocket pads

**Files:**
- Create: `web/src/scene/sky/launchpadIcon.ts`
- Modify: `web/src/scene/render/overlay.ts` (`drawFactories` and its constants), `shared/src/glossary.ts` (the `factory` entry: title `Rocket launchpad`), `web/src/scene/legend.ts` (the `factories` section: title `Launchpads and launches`), `web/src/cards/ArrivalsFeed.tsx`, `web/src/how/*`, `docs/visual-direction.md` (5.8), any other reader-facing "factory"
- Test: `web/test/scene/launchpadIcon.test.ts`, `overlay.test.ts`, `HowItWorks.test.tsx`, `shared/test/` glossary test if one exists, `web/test/injection.test.ts` untouched and green

**Interfaces:**
- Produces: `export const LAUNCHPAD_ICON: ReadonlyArray<{ thin: boolean; path: ReadonlyArray<readonly ['M' | 'L' | 'C' | 'Z', ...number[]]> }>` and `export const LAUNCHPAD_WINDOW = { x: 42, y: 48, r: 2.6 }`, in a 100 × 100 box, exactly the design's appendix (rocket left with its nose at (42, 12), tower uprights at x = 64 and 76, platform (14, 84) to (86, 90), ground (6, 94) to (94, 94)); `export function strokeLaunchpad(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, colour: string, line: number): void` (centred on `x`, standing on `y`; thin strokes at two thirds of `line`; round caps and joins). Tasks 8 and 9 draw it in other colours and alphas.

- [ ] **Step 1: Failing tests.** Every coordinate in `LAUNCHPAD_ICON` is within 0..100; the leftmost and rightmost drawn x are 6 and 94; the rocket's nose point (42, 12) and the tower's top (64, 20) to (76, 20) are present; the mean x of the rocket's body is less than the tower's (rocket on the left). Overlay: with the recording context, each of the five launchpads is stroked through `strokeLaunchpad` at the old width (34 reference px) with its name below, and the old saw-tooth roof's path is gone. A test over `GLOSSARY`, `LEGEND` and the rendered "How it works" page: the word "factory" (any case) appears nowhere a reader sees.
- [ ] **Step 2: Run, expect fail. Step 3: Implement.** Internal names (`factories`, `factoryDirs`, the event's `factory` field, the glossary id) stay. **Step 4: Gate. Step 5: Commit** `feat(web): launchpads are rocket pads, and are called launchpads (plan 8, task 7)`.

Controller's look: the five pads at 1600 and 1280 wide and zoomed in; a launch flying from one (the dev replay switch shows one).

---

### Task 8: Open a launchpad: selection, address and card

**Files:**
- Create: `web/src/cards/launchpad.ts`, `web/src/cards/LaunchpadPanel.tsx`
- Modify: `web/src/state/url.ts` (`View.launchpad`), `web/src/state/useView.ts`, `web/src/scene/types.ts` (`Hit`, `Selection`), `web/src/scene/pick.ts`, `web/src/scene/controller.ts` (`select`, Escape), `web/src/scene/SkyView.tsx` (click, hover tip, the Page Down and Page Up cycle, the screen-reader description), `web/src/App.tsx` or `SidePanel.tsx` (which panel shows), `web/src/cards/TokenCard.tsx`, `ArrivalsFeed.tsx`, `web/src/table/columns.tsx` (the launchpad's name as a link), `web/src/cards/cards.css`
- Test: `web/test/url.test.ts`, `web/test/scene/pick.test.ts`, `controller.test.ts`, new `web/test/launchpad.test.ts` and `LaunchpadPanel.test.tsx`, `TokenCard.test.tsx`, `App.test.tsx`

**Interfaces:**
- Consumes: `FACTORIES`, `siteOf`, `LinkIcons`, `useData()` (`coins`, `companies`, `tablesState`, `tablesAsOf`), `useStore().needTables()`.
- Produces: `View.launchpad: string | null` (parsed from `launchpad=`, kept only when it equals a `dex` in `FACTORIES`; written by `toSearch`; setting it clears `company`, `coin` and `constellation`, and setting any of those clears it). `Hit` gains `{ kind: 'launchpad'; dex: string }`; `Selection.launchpad: string | null`. `pick` returns a launchpad when the point is inside its drawn box (34 reference px wide and as tall, plus `SCENE.pickStarPx`), after planets and before stars. `controller.select` takes `launchpad?: string | null`; Escape closes it like a constellation with nothing in it.

```ts
export interface LaunchpadSummary {
  dex: string;
  name: string;
  moons: number;
  belt: number;
  volume24hUsd: number;
  liquidityUsd: number;
  /** Up to five, most coins first, then company id. */
  planets: Array<{ companyId: string; symbol: string | null; name: string | null; count: number }>;
  /** Up to five, by 24h volume, then mint. */
  coins: CoinView[];
  /** Every counted coin's mint, and how many each planet has: Task 9's highlight. */
  mints: ReadonlySet<string>;
  counts: ReadonlyMap<string, number>;
}
export function launchpadSummary(dex: string, coins: ReadonlyArray<CoinView>, companies: ReadonlyArray<CompanyView>): LaunchpadSummary | null; // null when dex is not one of the five
```

A coin counts when its `originDex === dex`, its tier is not `faded`, and its company is a planet in `companies`. Null volumes and liquidities count as 0.

- [ ] **Step 1: Failing tests.** `parseView('?launchpad=pump-fun').launchpad` is `'pump-fun'`; `?launchpad=evil`, `?launchpad=__proto__` give null; `?launchpad=pump-fun&company=x` keeps the company and drops the launchpad (a company in the address wins); `toSearch` round-trips. `launchpadSummary`: a fixture of eight coins over three planets and a star, two launchpads, one faded coin, one null volume: exact `moons`, `belt`, sums, the planets' order with a tie broken by id, at most five coins by volume, the faded and the star's coins absent from `mints`; an unknown dex is null; no coins gives zeros and empty lists. Pick: a point on a launchpad's centre gives `{ kind: 'launchpad', dex }`, a planet drawn over it wins. Panel: shows "in the sky now" wording, the five parts, each coin row with `LinkIcons small`, each planet a control that sets `company`; `tablesState` `loading` shows a loading line and no figures; `unavailable` says the figures could not be loaded; the site link only when `siteOf` has one; the same source and age line as other cards. Token card: `launched on pump-fun` is a control that sets `launchpad`; an origin not among the five is plain text. Keyboard: Page Down past the last planet (today it steps through the planets, hottest first) reaches the five launchpads in order and Enter opens the one in focus, and the sky's screen-reader description names them. During a replay (the flag `SkyView` and the arrivals feed already read) a launchpad hit does nothing, the names are plain text, and a `launchpad` in the view is cleared.
- [ ] **Step 2: Run, expect fail. Step 3: Implement.** Opening a launchpad calls `needTables()`. The card's text is React text only. **Step 4: Gate. Step 5: Commit** `feat(web): a launchpad opens a card of what it has in the sky now (plan 8, task 8)`.

Controller's look: click each pad; open from a token card on the phone width; the shared address reloads to the same card; Esc; replay.

---

### Task 9: The launchpad highlight

**Files:**
- Modify: `web/src/scene/legend.ts` (`SCENE.highlightDim: 0.3`), `web/src/scene/types.ts`, `web/src/scene/SkyView.tsx`, `web/src/scene/render/renderer.ts`, `overlay.ts`, `belts.ts`, `globe.ts` as needed, `web/src/shell/Compass.tsx`
- Test: `web/test/scene/overlay.test.ts`, `SkyView.test.tsx`, `web/test/shell/Compass.test.tsx`, `web/test/scene/legend.test.ts`

**Interfaces:**
- Consumes: `LaunchpadSummary.mints` and `.counts`.
- Produces: `SkyRenderer.setHighlight(h: { dex: string; counts: ReadonlyMap<string, number>; mints: ReadonlySet<string> } | null): void`. `SkyView` calls it with the summary when `view.launchpad` is set, the tables are `ready`, and no replay is on; otherwise with null. Compass takes `dimmed?: ReadonlySet<string>` (company ids).

While a highlight is set: a planet not in `counts` is drawn at `highlightDim` of its brightness (globe, ring, label, moons, belt); a planet in `counts` is drawn as usual with its count as an ink figure placed by the label rules; in its belt and among its moons, bodies not in `mints` are at `highlightDim`; the open launchpad's icon is gold and the other four are as usual; stars and constellations are untouched. Brightness only: no colour changes hue. No per-frame allocation; belt dimming is prepared when the highlight or the model changes.

- [ ] **Step 1: Failing tests.** Overlay with a highlight naming one of two planets: the named planet's label is drawn at full ink with its count text, the other's at `highlightDim`; the open launchpad's icon is stroked in gold; with `null` nothing differs from today's recording. `SkyView`: `setHighlight` is called with null while `tablesState` is `loading` and with the summary once `ready`; null again when the launchpad closes or a replay starts. Compass: dots of ids in `dimmed` carry the dim class.
- [ ] **Step 2: Run, expect fail. Step 3: Implement. Step 4: Gate. Step 5: Commit** `feat(web): an open launchpad highlights its planets and coins; nothing moves (plan 8, task 9)`.

Controller's look: each launchpad on the wide sky and the strip; a selected planet's belt after opening it from the card (highlight ends); headless fps with a highlight on.

---

### Task 10: A selected planet holds still and turns in the hand

**Files:**
- Create: `web/src/scene/sky/stance.ts`
- Modify: `web/src/scene/sky/moons.ts` (`moonPosition`), `web/src/scene/sky/belt.ts` (`piecePosition`), `web/src/scene/render/belts.ts` (a per-planet `uStance` uniform: angle `aPhase + speed * (uTime - lag) + turn`), `renderer.ts`, `overlay.ts`, `effects.ts`, `web/src/scene/pick.ts`, `web/src/scene/controller.ts`, `web/src/scene/SkyView.tsx`, `web/src/scene/scene.css` (cursors), `web/src/scene/legend.ts`, `web/src/scene/types.ts`
- Test: new `web/test/scene/stance.test.ts`; `moons.test.ts`, `belt.test.ts`, `pick.test.ts`, `controller.test.ts`, `overlay.test.ts`, `SkyView.test.tsx`

**Interfaces:**
- Produces:

```ts
// stance.ts
export interface Stance { lag: number; turn: number }
export const AT_REST: Readonly<Stance>;                       // { lag: 0, turn: 0 }
export function createStances(): {
  /** Holds `id` from scene time `timeSec` (null: nothing held). The planet held before keeps its stance. */
  hold(id: string | null, timeSec: number): void;
  /** Call every frame: the held planet's lag grows so its own time stands still. */
  tick(timeSec: number): void;
  /** Adds to the held planet's turn; nothing when none is held. */
  turnBy(rad: number): void;
  of(id: string): Readonly<Stance>;                           // AT_REST for a planet never held
  held(): string | null;
};
```

`moonPosition(belt, m, timeSec, turn = 0)` and `piecePosition(shape, pieces, i, timeSec, turn = 0)` add `turn` to the angle; every caller for a planet passes `timeSec - stance.lag` and `stance.turn` (overlay, effects, pick, the belt shader). `pick` gains a last parameter `stance: Readonly<Stance> = AT_REST` for the selected planet. `export function insideSystem(p: SkyPlanet, cam: Camera, vp: Viewport, x: number, y: number): { r: number } | null` in `pick.ts`: null when the planet has no pieces and no moons, or the point is outside the tilted ellipse of its outermost orbit (the belt's outer edge when it has pieces, else its outermost moon orbit); else that orbit's long radius in css px. Controller: `tick(dtSec, sceneSec)`; `dragStart(x, y, o?: { turnR: number })` (with `turnR`, moves turn the held planet by `-(dx) / turnR` radians and leave the camera alone; the first move past `SCENE.clickPx` sets `state().turned`, and `dragEnd` carries nothing on); `key` accepts `'['` and `']'` (`turnBy` of plus and minus `SCENE.turnKeyDeg` 15 degrees, and sets `turned`); `stance(id)`; `state().turned: boolean`, false again whenever `selection.planet` changes. `SkyRenderer.setStances(of: (planetId: string) => Readonly<Stance>): void`, given once. `OverlayScene.turnHint: boolean`. New in `SCENE`: `turnKeyDeg: 15`, `hintPulseSec: 2`, `hintAlphaMin: 0.35`.

Holding applies on the wide sky and the strip; turning, the hint and the cursors only when not `compact`.

- [ ] **Step 1: Failing tests.**
  - Stance: after `hold('a', 10)` and `tick(13)`, `13 - of('a').lag` is 10; after `hold(null, 20)` and `tick(25)`, `25 - of('a').lag` is 15 (it ran on five seconds from where it stood); `turnBy(0.5)` while held adds to `of('a').turn` and does nothing after release; `of('never')` is `AT_REST`.
  - Positions: `moonPosition(belt, m, t, 0.3)` equals `moonPosition` of a moon whose phase is 0.3 greater; the same for `piecePosition`; with the default they equal today's.
  - `insideSystem`: null for a planet with no moons and no pieces; a point at the planet's centre gives the outer radius; a point just outside the ellipse along its short axis is null although it is within the long radius.
  - Controller: select a planet at scene time 5, tick to 9: `9 - stance(id).lag` is 5. `dragStart(x, y, { turnR: 100 })`, move 50 px right: the camera is unchanged, `stance(id).turn` fell by 0.5, `turned` is true; `dragEnd` leaves the target equal to the camera. A move of 3 px turns nothing and a release then is still a click. Selecting another planet mid-drag: later moves turn nothing and `turned` is false. `']'` adds 15 degrees. Without `turnR` a drag turns the sky exactly as before.
  - A moon on the near half of its orbit moves right on screen when the pointer drags right.
  - Pick with a stance hits a moon where the overlay draws it with the same stance.
  - Overlay: with `turnHint` true and a selected planet with a belt, two gold arrowheads are stroked at the left and right ends of the outermost orbit with alpha between `hintAlphaMin` and 1 following `timeSec`; steady at 1 under reduced motion; none when `turnHint` is false, when no planet is selected, when compact, or when the planet has neither moons nor pieces.
  - `SkyView`: a model update that adds a moon to the held planet draws it at the held time; the host has the grab cursor class while the pointer is inside the system and the grabbing class while turning; a press on a moon that does not move still selects the moon.
- [ ] **Step 2: Run, expect fail. Step 3: Implement.** The hint's alpha uses the scene clock that keeps running for the rest of the sky, not the held one. Under reduced motion a turn applies at once. Add the "How it works" sentences (still when selected, drag to turn, `[` and `]`) and the screen-reader description of the keys.
- [ ] **Step 4: Gate. Step 5: Commit** `feat(web): a selected planet holds still and turns in the hand (plan 8, task 10)`.

Controller's look: select, wait, close: no jump either way; drag inside and outside the orbits; a promotion animation on a held planet; reduced motion; replay; touch emulation at tablet width; headless fps while turning.

---

### Task 11: Zoom on a selected planet, with its indicator

**Files:**
- Create: `web/src/scene/ZoomRule.tsx`
- Modify: `web/src/scene/sky/camera.ts` (`focusTarget`), `web/src/scene/controller.ts`, `web/src/scene/SkyView.tsx` (a non-passive `wheel` listener, keys), `web/src/scene/scene.css`, `web/src/scene/legend.ts`
- Test: `web/test/scene/camera.test.ts`, `controller.test.ts`, `SkyView.test.tsx`, new `web/test/scene/ZoomRule.test.tsx`

**Interfaces:**
- Produces: `focusTarget(planet, radius, vp, extra = 1)` (zoom is today's value times `extra`; the planet stays at the same place beside the panel at any `extra`); `SCENE.selectZoomMax: 2`, `SCENE.wheelZoomRate: 0.0015`, `SCENE.keyZoomStep: 1.25`; controller `zoomBy(factor: number): void` (only while a planet is selected and the camera is on its focus: `extra` becomes `clamp(extra * factor, 1, selectZoomMax)` and the focus is re-aimed; a non-finite or non-positive factor does nothing) and `state().zoom: { extra: number; max: number } | null` (null with no planet selected or on the strip; `extra` returns to 1 whenever the planet selection changes or ends). `export function ZoomRule(p: { extra: number; max: number })`: a ruled line at the bottom left with a tick at each end and a marker between, `role="img"`, `aria-label` like `Zoom 1.4 times; from 1 to 2`.

- [ ] **Step 1: Failing tests.** `project(planet, focusTarget(planet, 20, vp, 2), vp)!.x` is the same as with `extra` 1 and its zoom is double. Controller: `zoomBy(1.5)` with nothing selected changes nothing; selected: 1.5, then `zoomBy(4)` gives 2, `zoomBy(0.01)` gives 1 (never below the selection's view), `zoomBy(NaN)` nothing; selecting another planet or Escape gives `extra` 1 or `zoom` null. `SkyView`: a wheel event with `deltaY: -100` over a selected planet calls for `exp(0.15)` and is default-prevented; with nothing selected it is not prevented and nothing zooms; `+` and `-` step by 1.25; the rule is shown only while a planet is selected on the wide sky and its marker moves with `extra`. `ZoomRule`: label text at 1, 1.4 and 2; the marker's position is linear between the ends.
- [ ] **Step 2: Run, expect fail. Step 3: Implement.** A trackpad pinch arrives as a `wheel` event with `ctrlKey`; treat it the same. Under reduced motion the zoom steps at once. A manual drag of the sky while zoomed releases the focus as today and hides the rule until the planet is selected again.
- [ ] **Step 4: Gate. Step 5: Commit** `feat(web): zoom in on a selected planet, with a small ruled indicator (plan 8, task 11)`.

Controller's look: wheel, pinch and keys on a big and a small planet; the planet stays beside the panel; moon names and notes at full zoom; turning while zoomed; headless fps at full zoom.

---

### Task 12: Documents as built, and the runbook

**Files:**
- Modify: `docs/superpowers/specs/2026-12-08-polish-round-two-design.md` (status line; an "As built" section for whatever differs or was dropped at the freeze), `docs/visual-direction.md`, `docs/superpowers/specs/2026-12-03-solarsystem-design.md` ("Changes since approval": the projection, the ink ring, the three allowed marks), `docs/runbook.md` (a new section 20, "Polish round two (release site-v8)", in the shape of section 19: what changes and what does not, build and upload, checks in the browser, going back; it covers rounds one and two, since round one was never tagged), `docs/demo-script.md` where it names factories or issuer rings
- Rebuild: `docs/runbook.pdf`

- [ ] **Step 1:** Write the changes. The checks in 20.3 are things the owner can see: the sky turns without the edges racing; a planet has one cream ring; the three icons on a coin's card open the right pages; a rocket pad opens its card and dims the other planets; a selected planet stands still, turns when dragged and zooms with the wheel. Include the stored-copy check and cure from 17.3. Never write the site's address.
- [ ] **Step 2:** `npm run build && npm run typecheck && npm test && npm run check:sensitive`; scan the changed files for hidden characters.
- [ ] **Step 3: Commit** `docs: polish round two as built; runbook section 20 (plan 8, task 12)`.
- [ ] **Step 4 (controller):** rebuild `docs/runbook.pdf` with a simple print stylesheet through headless Brave's `Page.printToPDF`, commit it, and send it to the owner.

---

## Finish (the controller)

1. One whole-plan review by a fresh reviewer on the most capable model, then one fix wave.
2. The site list: draft an address for each issuer and each of the five launchpads, open every one and see that it is the real site, and ask the owner for a yes on the list. On a yes, add the approved entries to `shared/src/sites.ts` in one small reviewed change. With no answer, ship with the list empty and say so.
3. Delete the local branch `trial/calm-edges` (it was never pushed) once Tasks 1 and 2 are on `main`.
4. Before tagging: the full gate on `main` (`npm ci`, build, typecheck, tests, `check:sensitive`) and `npm run rehearse`.
5. Tag `site-v8` on `main` and push the tag. Tell the owner exactly what to do (runbook section 20) and what to expect. The upload is the owner's.
6. Tell the owner plainly of anything merged without an independent review, any contrast failure from Task 4, any link pattern left out in Task 5, and anything dropped at the freeze.
