# Plan 3: Tables, cards and the transparency page — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The public address shows a real product with no sky yet: anyone can find a memecoin or a tokenized stock, sort and filter four tables, open a card, and read why each token has its tier.

**Architecture:** Two halves. The server half adds two recorder jobs (stock tokens on Solana, token details), stores the 24h price change, and widens the published files; it ships as release `recorder-v5`. The web half is a new `web/` workspace (Vite + React, no router, no state library, no CSS framework) that reads only the published files, keeps its view in the query string, and prints every explanation from the rule data in `shared/`. It ships as `site-v1`, uploaded by the owner to the bucket's `site/` prefix. No `cdk deploy` is needed.

**Tech Stack:** as plans 1 and 2, plus Vite, React 19, `@vitejs/plugin-react`, Testing Library, jsdom, `fontkit` (test only), two `@fontsource` font packages.

**Spec:** `docs/superpowers/specs/2026-12-03-solarsystem-design.md` (sections 5, 6, 6a, 8.1, 8.2, 8.3, 9, 9.1, 10, 11 step 3) and `docs/visual-direction.md` (sections 3, 4, 7). Every "Plan 3" and "plans 3-5" note in the two build ledgers is folded into the tasks below; the table at the end says where each one went.

**This is plan 3 of 6.** Done when the public site lets someone find a memecoin or a stock, sort and filter, open a card, and understand why each token has its tier. Release tags: `recorder-v5` (after Task 7), `site-v1` (after Task 15).

## Measured on 4 Dec 2026 (9 API calls)

The design said the batched endpoints were unverified on this key. They are now:

| Endpoint | Result |
|---|---|
| `GET /onchain/networks/solana/tokens/multi/{mints}` | 30, 31 and 50 mints in one call all answer 200 with every mint. Gives `price_usd`, `total_reserve_in_usd`, `volume_usd.h24`. No price change of its own; with `include=top_pools` the top pool carries `price_change_percentage.h24`. |
| `GET /onchain/networks/solana/pools/multi/{addresses}` | 30 and 40 pools in one call answer 200. Each carries `locked_liquidity_percentage` (a string such as `"100.0"`, or null). |
| `GET /onchain/networks/solana/tokens/{mint}/info` | One token a call; no batched form. Gives `holders.count`, `holders.distribution_percentage.top_10`, `mint_authority` and `freeze_authority` as the strings `"yes"` or `"no"`. |
| megafilter | Each pool already carries `price_change_percentage.h24`; the recorder does not store it yet. |

Budget that follows (calls a day): stock tokens of planets about 290 (3 calls every 15 min), of stars about 110 (27 calls every 6 h), token details at most 1,008 (6 info calls and 1 pool call every 10 min). About 1,400 in all, against the design's 1,700. The recorder's own ceiling is about 20,600 at 20,000 pools, so the total reaches the 22,000 cap only at that ceiling.

## Decisions this plan makes (calls, not in the approved design)

Each line ends with what it costs if the call is wrong.

1. **The new jobs are the first to stop when the day's budget runs short.** Governor shares: stock tokens of stars 60%, token details 65%, stock tokens of planets 70% (the lowest existing share is 75%). Cost: late in a busy UTC day, cards show details up to about 10 hours old, with their age.
2. **Asteroid details refresh in turn, not every 24 hours.** The design caps details at 1,000 calls a day and there are about 1,850 asteroids. Moons refresh every 6 hours; asteroids never fetched go next, most traded first; then the oldest. Today an asteroid is refreshed about every two days. Cost: the "How it works" page says "in turn, about every N days" (computed, not typed) instead of "every 24 hours".
3. **A company's Solana figures:** price and 24h change come from its token with the most liquidity; liquidity and 24h volume are summed over its tokens. Cost: one function in `shared/` to change.
4. **A stock's 24h change is its top pool's change, and only when the stock token is that pool's base token.** Otherwise "not available". Cost: some stocks show no 24h change.
5. **A new published file, `moons.json`:** the full row of every moon, each minute. The Moons tab and the planet panel's moon list are then live and complete from a few kilobytes. Cost: about 1,400 more uploads a day (cents a month).
6. **The Asteroids tab is built from the 30-minute table chunks, overlaid each minute with the live tier, liquidity and volume from `system.json`.** A coin launched since the last chunk gets its name from `arrivals.json`. The tab says "full list as of <time>". Cost: a new coin's origin and "last active" are at most 30 minutes behind.
7. **`Issuer.mints` becomes `Issuer.tokens`** (mint, symbol and Solana figures per token), and a body's liquidity and volume may be `null`. The schema version stays 1: the only reader so far is the placeholder page, which reads `meta.json` alone. Cost: none known.
8. **`arrivals.json` holds launches, promotions, demotions and star-to-planet events only.** Faded and revived events are left out, or from about 22 Dec they would fill the 200 rows. Cost: a fade is visible on the token's badge and in the tables, not in the feed.
9. **No sky, so no Sky/Tables switch yet.** The tables fill the page; the panel and card sit on the right, the arrivals feed on the left on wide screens. The WebGL check and its notice are built and tested but stay switched off behind one constant until plan 4. Cost: plan 4 moves the tables into the drawer of visual direction 7.7.
10. **URLs are query strings on `/`** (`/?tab=asteroids&planet=nvidia&coin=<mint>`), not paths. CloudFront answers unknown paths with 404, and query strings need no stack change. Cost: plainer links.
11. **The "How it works" page covers what plan 3 shows.** Belts, factories, constellations, and what sizes, positions and colours mean are written in plan 4 with the scene; a page describing a sky that is not there would read as a placeholder. Cost: design 6a's list is complete only after plan 4.
12. **A text filter above each table stands in for search.** Global search, small-screen mode and "replay this coin's life" stay in plans 5 and 6. Cost: none for this plan's goal.
13. **Text face:** Libre Baskerville if its files have tabular lining figures; otherwise Source Serif 4. A test reads the font files and decides. Display face: Bodoni Moda. Latin subsets only; other scripts fall back to the system serif. Cost: the owner dislikes the fallback face; swapping it is one package and one CSS variable.
14. **No images.** A token logo's address is API text, and the rule is no link built from API text. Cost: none; the atlas look uses no logos.
15. **Link patterns are fixed and few:** Solscan for a mint, GeckoTerminal for a pool, and a DEX link only for a DEX whose pattern the implementer has loaded and seen work (Task 2). No CoinGecko coin-page link, because its id is API text. Cost: some cards have two links, not three.
16. **The sample snapshot for contributors comes from the pre-release run in Task 7,** stored gzipped in `web/sample/`. The owner does nothing; it costs no calls beyond the run plan 2 also made before its release (about 2,400). Cost: about 1.5 MB in the repository.
17. **`decideTier` is not changed.** The held-moon reason is fixed where it is shown, in the new `explainTier`. Cost: none; the recorder's behaviour is untouched.
18. **No schema-version bump.** The new tables and columns are additive, so `recorder-v4` stays a rollback target. Task 7 proves it by running `recorder-v4`'s publisher and status against a `recorder-v5` database. Cost if the proof fails: the task stops and the owner is asked.
19. **The site is built on the owner's Mac** from the `site-v1` tag and uploaded with two `aws s3 sync` commands. Cost: a one-minute build on the Mac per site release.
20. **The runbook gains section 15** rather than a new section 10, so no existing section number or cross-reference changes.

## Global Constraints

- Node 24. Every shell: `source ~/.nvm/nvm.sh && nvm use` first. The default shell Node is 21 and breaks `better-sqlite3`.
- Never in any file, commit message, branch name, pull request or fixture: keys or tokens; the owner's real name, email or usernames; `/Users/...` paths; AWS account ids, instance ids, IP addresses, real bucket names or the real CloudFront address; anything copied from `../`. Run `npm run check:sensitive` before every commit. If something sensitive is pushed, stop all work and tell the owner.
- The repo is public. Branch `feat/p3-<task>`; one pull request per task; merge with `gh pr merge --squash` only when CI is green and an independent review has approved. `gh pr checks --watch` returns at once when no check is listed yet: wait until one is. Never push to `main`. Commit identity is the repo's no-reply address; check `git config user.email` and never change it.
- Agents never run `aws` or `cdk deploy` and hold no AWS credentials. The owner runs every deploy and every command on the server.
- The CoinGecko key is in `../.env` as `COINGECKO-API-KEY`. Never print it, never commit it, send it only to CoinGecko. Only Tasks 4, 5 and 7 may call the API, with the call counts they state.
- **A server is live on `recorder-v4`.** No CloudFormation resource changes in this plan: `infra/lib/solarsystem-stack.ts` and `infra/lib/user-data.sh` are not edited. Anything the server needs comes with the release and `solarsystem-update`.
- The server build installs only the `shared` and `recorder` workspaces. Nothing in `recorder/` or `shared/` may import from `web/`, and `shared/` gains no dependency.
- The browser never calls CoinGecko. The web app requests only its own assets and files under `/data/v1/`. No analytics, no third-party host, no `localStorage` of anything but view preferences (none in this plan).
- Everything from the published files is untrusted text. Render it as React text children only: no `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write` or `eval` anywhere in `web/`. Never build a link from API text; links come only from `shared/src/links.ts`, which takes a base58-validated address and a fixed pattern. Outbound links carry `rel="noopener noreferrer"` and `target="_blank"`.
- The site must work under the live Content-Security-Policy, unchanged: `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: https://assets.coingecko.com https://coin-images.coingecko.com; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`. So: no inline script, no `<style>` element, no `style=` attribute in any HTML file. React's `style` prop is allowed only for computed geometry (it sets properties through the style object, which the policy permits).
- A value the data does not have is shown as "not available", never as zero, a dash that could be read as zero, or a guess. It sorts last in both directions.
- No threshold, interval or count is typed into interface text. Rule values come from `meta.json` through `buildRules`; intervals come from `SCHEDULE` in `shared/`.
- "Data by CoinGecko API" is visible on every view, including the 404 page.
- Look: palette, type sizes, panel style and table style come from `docs/visual-direction.md` sections 3, 4, 7.2, 7.3, 7.4 and 7.7. No sans-serif and no monospace anywhere. Gold is for events only.
- Test sources and documents never contain raw control, bidi or zero-width characters: write them as escapes, through a script when the editing tool would turn an escape into the character, and scan every new file.
- All timestamps are integer Unix seconds, UTC. Money is USD as a JS number. Dates shown to users are UTC and say so.
- Tests never call the network. The API client, `fetch` and the clock are injected.
- Dependencies stay few: the web workspace adds only the packages named in the Tech Stack line. A task that wants another must stop and ask.

## Review Focus

1. The site is newer than the server, or the owner rolled the server back to `recorder-v4`: `meta.json` has no `moons` hash, issuers carry `mints` and no `tokens`, rows have no `details`. The page must still load, show what it has, and say "not available" for the rest. (Tasks 9, 11, 12)
2. `meta.json` names a new hash but the edge still serves the old file, or a table chunk has expired (the publisher stopped more than 2 days ago), or a fetch fails: the page keeps its last good data, says the data is delayed, and never shows a half-updated mix. (Task 9)
3. A token name is hostile or empty: bidi overrides, zero-width characters, tag characters, 80 emoji, markup, or `null`. It renders as inert text or as the shortened mint, never breaks a row's layout, and never becomes a link or an attribute. (Tasks 2, 9, 11)
4. The publisher starts before the new recorder has created the new tables, or runs against a `recorder-v4` database: it publishes without the new fields and does not crash-loop. (Task 6)
5. A shared link has a mangled query string: an unknown tab, a `coin` that is not base58, a `company` that no longer exists, a 5,000-character `q`. The page opens on defaults, says what was not found, and does not throw. (Task 10)

## File structure

```
shared/src/
  rules.ts        modified: buildRules(values); wording
  schedule.ts     new: every polling interval, as data
  sources.ts      new: each endpoint, what it supplies, which interval
  glossary.ts     new: what each body is, with its rule ids
  text.ts         new: cleanText (moved from the publisher, widened)
  links.ts        new: address check and the fixed link patterns
  explain.ts      new: explainTier, explainEvent, explainHeat
  solana.ts       new: a company's Solana figures from its tokens
  published.ts    modified: the contract additions
recorder/src/
  megafilter.ts, ingest.ts, db.ts, rwa.ts   modified: 24h change, new tables, guards
  onchain.ts      new: parsers and fetchers for the three on-chain endpoints
  stock-tokens.ts new: the two stock-token jobs
  token-details.ts new: the details job
  jobs.ts, governor.ts, meta.ts, status.ts  modified: three new jobs
  publish/snapshot.ts, build.ts, cycle.ts, text.ts, publish.ts  modified
web/
  index.html, public/404.html, vite.config.ts, package.json, tsconfig.json
  sample/data/v1/...            a real, dated snapshot, gzipped
  src/main.tsx, App.tsx
  src/theme/tokens.css, base.css, fonts.css
  src/data/validate.ts, fetch.ts, merge.ts, store.ts, freshness.ts
  src/state/url.ts, scene.ts
  src/format.ts
  src/table/DataTable.tsx, columns.ts, Filters.tsx, tabs/*.tsx
  src/cards/Figure.tsx, TierBadge.tsx, IssuerChip.tsx, PlanetPanel.tsx,
            StarCard.tsx, TokenCard.tsx, ArrivalsFeed.tsx, Links.tsx
  src/how/HowItWorks.tsx
  test/*.test.ts(x)
```

---

## Part A: the server half (release `recorder-v5`)

### Task 1: Rules that print the values the recorder ran with

**Files:**
- Modify: `shared/src/rules.ts`, `shared/src/planet.ts`, `shared/src/index.ts`
- Create: `shared/src/schedule.ts`, `shared/src/sources.ts`, `shared/src/glossary.ts`
- Test: `shared/test/rules.test.ts`, `shared/test/planet.test.ts`, `shared/test/sources.test.ts`

**Interfaces:**
- Produces:

```ts
// rules.ts
export const RULE_VALUES: Readonly<Record<RuleId, number>>;            // the defaults, today's V
export function buildRules(values?: Partial<Record<RuleId, number>>): Record<RuleId, Rule>;
export const RULES: Record<RuleId, Rule>;                              // = buildRules(), unchanged for the recorder
// schedule.ts: seconds unless the name says otherwise
export const SCHEDULE = {
  newLaunchesSec: 60, mostActiveSec: 60, activeSweepMinSec: 1800, fullSweepMinSec: 43200,
  stockMarketsSec: 900, companyListSec: 86400, companyFullRefreshSec: 604800,
  stockTokensPlanetsSec: 900, stockTokensStarsSec: 21600,
  tokenDetailsRunSec: 600, tokenDetailsPerRun: 6, moonDetailsSec: 21600, asteroidDetailsSec: 86400,
  publishSec: 60, tablesSec: 1800,
} as const;
// sources.ts
export interface Source { id: string; endpoint: string; supplies: string; every: Array<keyof typeof SCHEDULE>; job: string }
export const SOURCES: readonly Source[];
// glossary.ts
export interface GlossaryEntry { id: 'planet'|'star'|'moon'|'asteroid'|'dust'|'faded'|'belt'|'factory'|'constellation';
  title: string; text: (rules: Record<RuleId, Rule>) => string; ruleIds: RuleId[]; shownIn: 'tables' | 'sky' }
export const GLOSSARY: readonly GlossaryEntry[];
export const LIMITS: ReadonlyArray<{ id: string; text: (rules: Record<RuleId, Rule>) => string; shownIn: 'tables' | 'sky' }>;
```

Decisions:
- `buildRules(values)` uses a given value only when it is a finite number; any other key falls back to `RULE_VALUES`. Statements and reasons are built from the resulting values, so the page prints what `meta.json` says the recorder ran with.
- Wording fixes (ledger): `surgeRatio` states the cushioned comparison ("when its activity plus $10,000 is at least 3 times its usual activity plus $10,000", both numbers from values); `fadeAfterDays` applies to any memecoin that is not a moon and has under the active bar of volume, not to "dust" only; the three demotion rules say the low readings are sweep readings ("seen by a full or active sweep").
- `rankByHeat`: with duplicate ids the entry with the highest heat is kept and ranks have no gaps.
- `SOURCES` has one entry per recorder job, including the three this plan adds (`stockTokensPlanets`, `stockTokensStars`, `tokenDetails`), with the endpoint paths from "Measured" above and design 8.1.
- `GLOSSARY` text for planet, star, moon, asteroid, dust and faded comes from design section 5, each `shownIn: 'tables'`; belt, factory and constellation are `shownIn: 'sky'` with their design-5 text. `LIMITS` holds design 6a's "known limits" list; "replay before the recorder's start date" and "constellations are hand-made" are `shownIn: 'sky'`.

- [ ] **Step 1: Write the failing tests.**

```ts
// rules.test.ts (added)
it('buildRules prints the values it is given', () => {
  const r = buildRules({ moonLiquidityUsd: 75000 });
  expect(r.moonLiquidityUsd.value).toBe(75000);
  expect(r.moonLiquidityUsd.statement).toContain('$75,000');
  expect(r.moonDemoteLiquidityUsd.statement).toContain('$25,000');     // untouched keys keep defaults
});
it('buildRules ignores values that are not finite numbers', () => {
  expect(buildRules({ fadeAfterDays: NaN }).fadeAfterDays.value).toBe(30);
  expect(buildRules({ fadeAfterDays: 'x' as unknown as number }).fadeAfterDays.value).toBe(30);
});
it('RULES equals buildRules()', () => { expect(RULES).toEqual(buildRules()); });
it('the surge rule states the cushioned comparison', () => {
  expect(RULES.surgeRatio.statement).toContain('$10,000');
});
it('the fade rule is not limited to dust', () => {
  expect(RULES.fadeAfterDays.statement).toMatch(/not a moon/);
});
it('the demotion rules say the readings come from sweeps', () => {
  for (const id of ['moonDemoteLiquidityUsd', 'moonDemoteChecks', 'moonDemoteMinGapSec'] as const)
    expect(RULES[id].statement).toMatch(/sweep/);
});
// planet.test.ts (added)
it('surging holds exactly at the boundary', () => {
  expect(heat(50000, 10000)).toMatchObject({ ratio: 3, surging: true });
  expect(heat(49999, 10000).surging).toBe(false);
  expect(heat(25000, 0).surging).toBe(true);     // ratio 3.5, activity exactly at the bar
  expect(heat(24999, 0).surging).toBe(false);
});
it('rankByHeat keeps the hottest of duplicate ids and leaves no gap', () => {
  expect([...rankByHeat([{ id: 'a', heat: 1 }, { id: 'b', heat: 2 }, { id: 'a', heat: 3 }])]).toEqual([['a', 1], ['b', 2]]);
});
// sources.test.ts
it('every job has a source and every source names real intervals', () => {
  const jobs = ['newLaunches','mostActive','activeSweep','fullSweep','stockMarkets','companyList','stockTokensPlanets','stockTokensStars','tokenDetails'];
  expect(SOURCES.map((s) => s.job).sort()).toEqual([...jobs].sort());
  for (const s of SOURCES) { expect(s.every.length).toBeGreaterThan(0); for (const k of s.every) expect(SCHEDULE[k]).toBeGreaterThan(0); expect(s.endpoint.startsWith('/')).toBe(true); }
});
it('glossary and limits text holds no typed threshold', () => {
  const a = buildRules(), b = buildRules({ moonLiquidityUsd: 77777, moonDemoteLiquidityUsd: 33333, fadeAfterDays: 41, activeVolumeUsd: 7 });
  const moon = GLOSSARY.find((g) => g.id === 'moon')!;
  expect(moon.text(b)).toContain('$77,777'); expect(moon.text(b)).not.toContain('$50,000');
  expect(GLOSSARY.find((g) => g.id === 'faded')!.text(b)).toContain('41');
  for (const g of GLOSSARY) for (const id of g.ruleIds) expect(a[id]).toBeDefined();
});
```

- [ ] **Step 2:** `npx vitest run shared/`; expect the new tests to fail.
- [ ] **Step 3:** Implement. Keep every existing rules test passing; where an old test pins wording this task changes, update that assertion and say so in the report.
- [ ] **Step 4:** `npm run build && npm run typecheck && npm test`; all pass.
- [ ] **Step 5:** Commit, pull request, review, merge.

### Task 2: Explanations, links and text cleaning, as pure functions

**Files:**
- Create: `shared/src/text.ts`, `shared/src/links.ts`, `shared/src/explain.ts`, `shared/src/solana.ts`
- Modify: `shared/src/index.ts`, `recorder/src/publish/text.ts` (becomes `export { cleanText as publishText } from '@solarsystem/shared'`)
- Test: `shared/test/text.test.ts`, `shared/test/links.test.ts`, `shared/test/explain.test.ts`, `shared/test/solana.test.ts`; `recorder/test/publish-text.test.ts` keeps passing unchanged

**Interfaces:**
- Produces:

```ts
// text.ts
export function cleanText(s: unknown, max?: number): string | null;   // default max 80
// links.ts
export function isSolanaAddress(s: unknown): s is string;             // base58 alphabet, 32 to 44 characters
export const links: {
  explorerToken(mint: string): string | null;       // https://solscan.io/token/<mint>
  geckoTerminalPool(pool: string): string | null;   // https://www.geckoterminal.com/solana/pools/<pool>
  dex(dexId: string | null, mint: string, pool: string | null): { label: string; url: string } | null;
};
// explain.ts
export interface TierFacts { tier: Tier; tierSince: number; liquidityUsd: number | null; volume24hUsd: number | null;
  lastActiveAt: number | null; lowSince: number | null }
export interface Explanation { text: string; pending: string | null; ruleIds: RuleId[] }
export function explainTier(f: TierFacts, rules: Record<RuleId, Rule>, now: number): Explanation;
export function explainEvent(e: { kind: string; ruleId: string | null; detail: Record<string, number> }, rules: Record<RuleId, Rule>): Explanation;
export function explainHeat(p: { volume24hUsd: number; launches24h: number; usualActivityUsd: number; daysRecorded: number }, rules: Record<RuleId, Rule>):
  Explanation & { activityUsd: number; ratio: number; surging: boolean; newPlanet: boolean };
export function usd(n: number): string;                // "$61,200", whole dollars
export function utc(t: number): string;                // "2 Dec 14:00 UTC"
// solana.ts
export interface TokenFigures { mint: string; priceUsd: number | null; liquidityUsd: number | null; volume24hUsd: number | null; change24hPct: number | null; fetchedAt: number | null }
export function solanaFigures(tokens: TokenFigures[]): { priceUsd: number | null; change24hPct: number | null; liquidityUsd: number | null; volume24hUsd: number | null; fetchedAt: number | null; fromMint: string | null };
```

Decisions:
- `cleanText` is today's `publishText` with the ledger's three fixes: lone surrogates are removed **before** invisible characters (so a split pair cannot fuse); the invisible set also covers U+00AD, U+061C, U+180E, U+FFF9 to U+FFFB and the tag characters U+E0000 to U+E007F; input longer than 4 times `max` code units is cut before any further work.
- `links.*` return `null` unless every address passes `isSolanaAddress`. `links.dex` knows only DEX ids whose pattern the implementer has opened once and seen load the right token (use the web-fetch agent; record each check in the report). Candidates to verify: `pump-fun` and `pumpswap` as `https://pump.fun/coin/<mint>`; `raydium`, `raydium-clmm` and `raydium-launchlab` as `https://raydium.io/swap/?outputMint=<mint>`; `letsbonk-fun` as `https://letsbonk.fun/token/<mint>`. A pattern that cannot be confirmed is left out; an unknown id returns `null`.
- `explainTier` text, built only from the facts and rule values (`B` = moon bar, `D` = demote bar, `G` = `span(moonDemoteMinGapSec)`, `A` = active bar, `F` = fade days):
  - moon, liquidity at or above B: `Moon: liquidity $61,200, at or above the $50,000 bar since 2 Dec 14:00 UTC.`
  - moon, D to B (held): `Moon: liquidity $31,000 is under the $50,000 entry bar but not under $25,000, so it keeps the title. A moon since 2 Dec 14:00 UTC.`
  - moon under D with `lowSince`: text as held, and `pending`: `Liquidity has been under $25,000 since 3 Dec 09:00 UTC; it will be demoted if a fresh sweep reading at least 24 hours after that is still under.`
  - asteroid: `Asteroid: not a moon, and 24 hour volume $420 is at least $1.`
  - dust: `Dust: not a moon, and 24 hour volume is under $1. Last active 3 Dec 09:00 UTC; it fades 30 days after that.`
  - faded: `Faded: no trading since 1 Nov 09:00 UTC, more than 30 days ago. It returns if it trades again.`
  - a null fact prints "not available" in its place and never a number.
- `explainEvent`: `launch` gives `Launched with $4,100 of liquidity.`, or `Launched; liquidity not available.` when the value is missing (the origin is text, not a number in `detail`, so the feed adds it from the event row); `promoted` gives `Became a moon: liquidity $61,200, at or above the $50,000 bar.`; `demoted` gives `Demoted: liquidity $21,900, still under $25,000 on 2 sweep readings at least 24 hours apart.`; `star_to_planet` gives `Its first memecoin was recorded, so this stock became a planet.`; an unknown kind gives the kind as text and no rule ids. Values come from `detail` (`liquidityUsd`, `threshold`, `checks`), falling back to the rule values when a key is absent.
- `explainHeat`: `newPlanet` is true when `daysRecorded` is 0; then the text says its usual level is not known yet, so it is compared with itself (ratio 1).
- `solanaFigures`: price, change, `fetchedAt` and `fromMint` from the token with the highest non-null liquidity (ties: lower mint); liquidity and volume are sums of the non-null values, `null` when every value is null.

- [ ] **Step 1: Write the failing tests.** Besides one test per sentence above with the exact strings shown:

```ts
// text.test.ts: every assertion of recorder/test/publish-text.test.ts, against cleanText, plus
// (build the inputs with String.fromCodePoint so the file holds no raw invisible character)
const cp = String.fromCodePoint;
expect(cleanText('a' + cp(0xD83D) + cp(0x200B) + cp(0xDE00) + 'b')).toBe('ab');     // a split pair does not fuse
expect(cleanText('a' + cp(0xAD) + cp(0x61C) + cp(0x180E) + cp(0xFFF9) + 'b')).toBe('ab');
expect(cleanText('a' + cp(0xE0041) + cp(0xE007F) + 'b')).toBe('ab');                // tag characters
expect(cleanText('x'.repeat(100000))!.length).toBe(80);
// links.test.ts
expect(isSolanaAddress('Xs3oZwbHvqis4NYcf4YKWmEia2eC84wSiVrcYcTqpH8')).toBe(true);
for (const bad of ['', 'abc', 'O0Il'.repeat(10), 'a'.repeat(45), 'ab/../cd'.padEnd(40, 'a'), 'javascript:alert(1)', null, 42])
  expect(isSolanaAddress(bad)).toBe(false);
expect(links.explorerToken('Xs3oZwbHvqis4NYcf4YKWmEia2eC84wSiVrcYcTqpH8')).toBe('https://solscan.io/token/Xs3oZwbHvqis4NYcf4YKWmEia2eC84wSiVrcYcTqpH8');
expect(links.explorerToken('"><script>')).toBeNull();
expect(links.dex('some-new-dex', 'Xs3oZwbHvqis4NYcf4YKWmEia2eC84wSiVrcYcTqpH8', null)).toBeNull();
// explain.test.ts: threshold changes follow the rules
expect(explainTier({ tier: 'moon', tierSince: 0, liquidityUsd: 80000, volume24hUsd: 0, lastActiveAt: 0, lowSince: null }, buildRules({ moonLiquidityUsd: 75000 }), 0).text).toContain('$75,000');
expect(explainTier({ tier: 'asteroid', tierSince: 0, liquidityUsd: null, volume24hUsd: null, lastActiveAt: null, lowSince: null }, RULES, 0).text).toContain('not available');
expect(explainEvent({ kind: 'weird<kind>', ruleId: null, detail: {} }, RULES)).toEqual({ text: 'weird<kind>', pending: null, ruleIds: [] });
// solana.test.ts
expect(solanaFigures([])).toEqual({ priceUsd: null, change24hPct: null, liquidityUsd: null, volume24hUsd: null, fetchedAt: null, fromMint: null });
```

- [ ] **Step 2:** Run; expect failures for missing modules.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm run build && npm run typecheck && npm test`; all pass, including the untouched `publish-text.test.ts`.
- [ ] **Step 5:** Commit, pull request, review, merge.

### Task 3: Store the 24h price change; refuse impossible market values

**Files:**
- Modify: `recorder/src/megafilter.ts`, `recorder/src/ingest.ts`, `recorder/src/db.ts`, `recorder/src/rwa.ts`
- Test: `recorder/test/megafilter.test.ts`, `recorder/test/ingest.test.ts`, `recorder/test/db.test.ts`, `recorder/test/rwa.test.ts`

**Interfaces:**
- Produces: `PoolRow.change24hPct: number | null`; columns `pools.price_change_24h_pct REAL` and `memecoins.price_change_24h_pct REAL`.

Decisions:
- `change24hPct` is `price_change_percentage.h24` parsed as today's `num()` does; anything else is `null`.
- A memecoin's change is its deepest pool's, written wherever its liquidity and price are written. A change alone never writes an observation.
- Both columns are added the way `liquidity_read_at` was: in `CREATE TABLE` for a new database and by `ALTER TABLE ... ADD COLUMN` when missing. `SCHEMA_VERSION` stays 2.
- `refreshMarkets`: a price or market cap that is zero or negative is stored as `NULL`; a negative volume is stored as `NULL`; a volume of 0 is kept.

- [ ] **Step 1: Write the failing tests.**

```ts
// megafilter.test.ts
expect(parseMegafilterPage(fixture)[0].change24hPct).toBe(1.63);          // megafilter-volume.json, first row
expect(parse(withAttr({ price_change_percentage: { h24: 'abc' } }))[0].change24hPct).toBeNull();
expect(parse(withAttr({ price_change_percentage: null }))[0].change24hPct).toBeNull();
// db.test.ts
it('adds the change columns to a database made before them, keeping its rows', () => { /* create pools and memecoins with the recorder-v4 DDL, insert a row each, openDb, expect both columns and both rows */ });
it('leaves schema_version at 2', ...);
// ingest.test.ts
it("a memecoin carries its deepest pool's 24h change", ...);
it('a change in the 24h change alone writes no observation', ...);
// rwa.test.ts
it('stores a zero or negative price or market cap as missing, and keeps a zero volume', ...);
```

- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm run build && npm run typecheck && npm test`.
- [ ] **Step 5:** Commit, pull request, review, merge.

### Task 4: The "stock tokens on Solana" jobs

**Files:**
- Create: `recorder/src/onchain.ts`, `recorder/src/stock-tokens.ts`, `recorder/test/fixtures/tokens-multi.json`
- Modify: `recorder/src/db.ts`, `recorder/src/jobs.ts`, `recorder/src/governor.ts`, `recorder/src/meta.ts`, `recorder/src/status.ts`, `recorder/scripts/capture-fixtures.ts`
- Test: `recorder/test/onchain.test.ts`, `recorder/test/stock-tokens.test.ts`, `recorder/test/governor.test.ts`, `recorder/test/jobs.test.ts`, `recorder/test/status.test.ts`

**Interfaces:**
- Consumes: `SCHEDULE` (Task 1); `CgClient.get`.
- Produces:

```ts
// governor.ts
export type JobName = /* the six */ | 'stockTokensPlanets' | 'stockTokensStars' | 'tokenDetails';
// onchain.ts
export const TOKENS_PER_CALL = 50;
export interface StockTokenReading { mint: string; priceUsd: number | null; liquidityUsd: number | null; volume24hUsd: number | null; change24hPct: number | null }
export function parseTokensMulti(json: unknown): StockTokenReading[];
export async function fetchTokensMulti(cg: CgClient, mints: string[]): Promise<StockTokenReading[]>;   // one call, at most TOKENS_PER_CALL mints
// stock-tokens.ts
export function planetMints(db: Db): string[];     // sorted
export function starMints(db: Db): string[];       // sorted
export async function refreshStockTokens(cg: CgClient, db: Db, o: { now: number; mints: string[]; sleep: (ms: number) => Promise<void>; signal?: AbortSignal }): Promise<number>;
```

- Table: `stock_tokens (mint TEXT PRIMARY KEY, price_usd REAL, liquidity_usd REAL, volume_24h_usd REAL, price_change_24h_pct REAL, fetched_at INTEGER NOT NULL)`.

Decisions:
- Endpoint: `/onchain/networks/solana/tokens/multi/<mints joined by commas>` with `include=top_pools`. Every mint is checked against the recorder's existing `SOLANA_MINT` pattern before it enters a path; one that fails is skipped and logged once.
- `liquidityUsd` is `total_reserve_in_usd`. `change24hPct` is the first top pool's `price_change_percentage.h24`, and only when that pool's base token id is `solana_<mint>`; otherwise `null`.
- `planetMints`: every `company_tokens` mint of a company that has a memecoin, plus every `pools.quote_mint` that has no `company_tokens` row (the unlisted stand-ins). `starMints`: every other `company_tokens` mint.
- A mint missing from a response keeps its stored row. A mint present is upserted with `fetched_at = now`, even when all its values are null.
- Jobs, appended to the list in this order: `stockTokensPlanets` every `SCHEDULE.stockTokensPlanetsSec`, `stockTokensStars` every `SCHEDULE.stockTokensStarsSec`. Each checks the abort signal between calls and pauses 150 ms between them, as the sweeps do. `jobs.ts` takes its other intervals from `SCHEDULE` too, with no change in value.
- Governor shares: `stockTokensStars: 0.6`, `tokenDetails: 0.65`, `stockTokensPlanets: 0.7`.
- `JOB_NAMES` in `meta.ts` gains the three names at the end; `status.ts` imports `JOB_NAMES` instead of keeping its own list.
- The fixture is captured with **one** real call (the first 30 planet mints of a local database, or the five mints printed under "Measured" if none exists), by extending `capture-fixtures.ts`; check it for anything sensitive before commit.

- [ ] **Step 1: Write the failing tests.**

```ts
// onchain.test.ts
it('reads price, liquidity and volume from the fixture', () => { const r = parseTokensMulti(fixture); expect(r.length).toBeGreaterThan(0); for (const t of r) expect(isMint(t.mint)).toBe(true); });
it("takes the 24h change only from a top pool whose base token is the mint", ...);
it('returns [] for a body with no data array, and skips items it cannot read', ...);
it('refuses more than TOKENS_PER_CALL mints and any mint that is not base58', async () => { await expect(fetchTokensMulti(cg, Array(51).fill(MINT))).rejects.toThrow(); });
// stock-tokens.test.ts
it('planet mints are the tokens of companies with a memecoin plus unmapped quote mints; star mints are the rest', ...);
it('1,432 mints cost 29 calls', ...);                      // ceil(1432 / 50)
it('a mint missing from the response keeps its stored row', ...);
it('stops between calls when aborted', ...);
// governor.test.ts
it('the new jobs stop first', () => { /* at 60% of the cap stars stop; at 65% details; at 70% planets; companyList still allowed below 75% */ });
// jobs.test.ts / status.test.ts
it('buildJobs returns nine jobs with intervals from SCHEDULE', ...);
it('status lists every name in JOB_NAMES', ...);
```

- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Implement; capture the fixture (1 API call).
- [ ] **Step 4:** `npm run build && npm run typecheck && npm test && npm run check:sensitive`.
- [ ] **Step 5:** Commit, pull request, review, merge.

### Task 5: The "token details" job

**Files:**
- Create: `recorder/src/token-details.ts`, `recorder/test/fixtures/token-info.json`, `recorder/test/fixtures/pools-multi.json`
- Modify: `recorder/src/onchain.ts`, `recorder/src/db.ts`, `recorder/src/jobs.ts`, `recorder/scripts/capture-fixtures.ts`
- Test: `recorder/test/onchain.test.ts`, `recorder/test/token-details.test.ts`, `recorder/test/jobs.test.ts`

**Interfaces:**
- Produces:

```ts
// onchain.ts
export const POOLS_PER_CALL = 40;
export interface TokenInfo { holders: number | null; top10Pct: number | null; mintAuthority: boolean | null; freezeAuthority: boolean | null }
export function parseTokenInfo(json: unknown): TokenInfo | null;
export async function fetchTokenInfo(cg: CgClient, mint: string): Promise<TokenInfo | null>;
export function parsePoolsMulti(json: unknown): Array<{ address: string; lockedLiquidityPct: number | null }>;
export async function fetchPoolsMulti(cg: CgClient, addresses: string[]): Promise<Array<{ address: string; lockedLiquidityPct: number | null }>>;
// token-details.ts
export function dueForDetails(db: Db, now: number, limit: number): string[];          // mints, in refresh order
export function duePools(db: Db, now: number, limit: number): string[];               // pool addresses
export async function refreshTokenDetails(cg: CgClient, db: Db, o: { now: number; sleep: (ms: number) => Promise<void>; signal?: AbortSignal }): Promise<{ tokens: number; pools: number }>;
```

- Tables: `token_details (mint TEXT PRIMARY KEY, holders INTEGER, top10_pct REAL, mint_authority INTEGER, freeze_authority INTEGER, fetched_at INTEGER NOT NULL)` and `pool_details (address TEXT PRIMARY KEY, locked_liquidity_pct REAL, fetched_at INTEGER NOT NULL)`.

Decisions:
- `mintAuthority` and `freezeAuthority`: the API's `"yes"` is `true`, `"no"` is `false`, anything else `null`; stored as 1, 0, NULL. `holders` is `holders.count` when a non-negative integer; `top10Pct` is `holders.distribution_percentage.top_10` within 0 to 100.
- Job `tokenDetails` runs every `SCHEDULE.tokenDetailsRunSec` and makes at most `SCHEDULE.tokenDetailsPerRun` info calls plus one pools call. That is the daily cap: 144 runs x 7 calls = 1,008.
- `dueForDetails` order: (1) moons with no row or a row older than `SCHEDULE.moonDetailsSec`, oldest first; (2) asteroids with no row, highest 24h volume first; (3) asteroids with a row older than `SCHEDULE.asteroidDetailsSec`, oldest first. Dust and faded tokens are never fetched. A mint that is a memecoin of two companies is one entry.
- `duePools`: the deepest pool of each moon and asteroid, by the same order, with no row or a row older than `SCHEDULE.asteroidDetailsSec` (moons: `moonDetailsSec`); at most `POOLS_PER_CALL`.
- A token whose info call returns no usable body (or 404) still gets a row with nulls and `fetched_at = now`, so it waits its turn instead of being retried every run. An access refusal, a timeout or a 5xx propagates as today.
- A pool missing from the pools response gets a row with `locked_liquidity_pct` NULL and `fetched_at = now`.
- Fixtures: 2 real calls (one memecoin's info, one `pools/multi` of 5 pools). Remove `description`, `websites`, social handles and image addresses from the info fixture before commit; they are not read.

- [ ] **Step 1: Write the failing tests.**

```ts
it('reads holders, top-10 share and the two authorities from the fixture', ...);
it('"yes" and "no" become true and false; anything else is unknown', ...);
it('rejects holder counts that are negative or not integers, and shares outside 0 to 100', ...);
it('reads locked liquidity from the pools fixture, null when absent', ...);
it('refuses more than POOLS_PER_CALL addresses', ...);
it('orders: stale moons, then never-fetched asteroids by volume, then the oldest asteroids', ...);
it('never selects dust or faded tokens, and lists a two-company mint once', ...);
it('one run makes at most 6 info calls and 1 pools call', ...);
it('a token with no usable info is stamped and not selected again within a day', ...);
it('an access refusal propagates and stamps nothing', ...);
it('round-robin: with 2,000 asteroids and nothing else due, 334 runs touch every one once', ...);
```

- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Implement; capture the two fixtures (2 API calls).
- [ ] **Step 4:** `npm run build && npm run typecheck && npm test && npm run check:sensitive`.
- [ ] **Step 5:** Commit, pull request, review, merge.

### Task 6: Publish what the cards and tables need

**Files:**
- Modify: `shared/src/published.ts`, `recorder/src/publish/snapshot.ts`, `recorder/src/publish/build.ts`, `recorder/src/publish/cycle.ts`, `recorder/src/publish/errors.ts`, `recorder/src/publish.ts`
- Test: `shared/test/published.test.ts`, `recorder/test/publish-snapshot.test.ts`, `recorder/test/publish-build.test.ts`, `recorder/test/publish-cycle.test.ts`, `recorder/test/publish-errors.test.ts`, `recorder/test/publish-process.test.ts`

**Interfaces:**
- Consumes: the tables of Tasks 3, 4, 5; `TokenFigures` (Task 2).
- Produces (changes to `shared/src/published.ts`; everything not listed is unchanged):

```ts
export const ARRIVAL_KINDS = ['launch', 'star_to_planet', 'promoted', 'demoted'] as const;
export const CACHE_SECONDS = { meta: 15, system: 30, arrivals: 15, planet: 30, moons: 30, table: 86400 } as const;
export const keys = { /* as before */ moons: 'moons.json' };
export interface IssuerToken extends TokenFigures { symbol: string | null }
export interface Issuer { id: string; name: string | null; tokens: IssuerToken[] }       // replaces mints
export type Body = [string, 0 | 1 | 2, number | null, number | null, number | null];     // liquidity and volume may be null
export interface CompanyEntry { /* as before */ assetType: string | null }
export interface TokenDetails { holders: number | null; top10Pct: number | null; mintAuthority: boolean | null; freezeAuthority: boolean | null;
  detailsFetchedAt: number | null; lockedLiquidityPct: number | null; lockedFetchedAt: number | null }
export interface MemecoinRow { /* as before */ change24hPct: number | null; quoteMint: string | null; dexes: string[]; details: TokenDetails | null }
export interface MoonsFile { version: 1; moons: TableRow[] }                              // by companyId, then mint
export interface MetaFile { /* as before */ files: { /* as before */ moons: string } }
```

Decisions:
- `assetType` and each token's `symbol` pass through `cleanText`. Issuer tokens are ordered by mint; a token with no `stock_tokens` row has null figures.
- `MemecoinRow.quoteMint` is the quote mint of its deepest pool; `dexes` is the distinct DEX ids of its pools against that company, each through `cleanText`, sorted, at most 8.
- `details` is `null` when the mint has neither a `token_details` row nor a `pool_details` row for its deepest pool; otherwise each half is filled from its own row.
- Bodies carry `null`, not 0, for a missing liquidity or volume. Planet sums still treat missing as 0.
- `moons.json`: every memecoin whose tier is `moon`, as `TableRow`s; uploaded each cycle when changed, before `meta.json`.
- The arrivals query filters `kind IN (ARRIVAL_KINDS)` in SQL, and `buildArrivals` also slices to `ARRIVALS_LIMIT`.
- **Missing tables and columns.** The snapshot looks up which of `stock_tokens`, `token_details`, `pool_details` and the two change columns exist (`sqlite_master`, `pragma_table_info`) and treats a missing one as empty. It never creates them.
- Parked fixes from plan 2: the "exit after 10 failed cycles" path does nothing when a stop was requested (`!signal.aborted`); `describeError` keeps the message of a `SqliteError` (name, code and message), while AWS errors stay name and status only.

- [ ] **Step 1: Write the failing tests.**

```ts
it('keys.moons and its cache time', () => { expect(keys.moons).toBe('moons.json'); expect(CACHE_SECONDS.moons).toBe(30); });
it('a snapshot of a recorder-v4 database (no new tables, no change columns) works and has no details', () => { /* build the database from the recorder-v4 DDL kept in the test */ });
it('system.json carries assetType and, per issuer, each token with its symbol and Solana figures', ...);
it('a token with no stock_tokens row has null figures, not zeros', ...);
it('a body with unknown liquidity carries null', ...);
it('rows carry the 24h change, the quote mint, the sorted DEX list and details', ...);
it('details is null for a token never fetched, and half-filled when only one half exists', ...);
it('moons.json holds exactly the moons, and its hash is in meta', ...);
it('arrivals leave out faded and revived events and never exceed 200', ...);
it('hostile text in an asset type, a token symbol or a DEX id is cleaned or dropped', ...);
it('the cycle uploads moons.json before meta.json and skips it when unchanged', ...);
it('a stop arriving on the 10th failed cycle exits 0', ...);
it('a SqliteError keeps its message; an AWS error does not', ...);
it('no published file contains the key header name or a key-shaped value', ...);     // extend the existing check to moons.json
```

- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm run build && npm run typecheck && npm test`.
- [ ] **Step 5:** Commit, pull request, review, merge.

### Task 7: Release `recorder-v5` and capture the sample

No new code except the capture script and the sample.

**Files:**
- Create: `scripts/capture-sample.mjs`, `web/sample/data/v1/**` (gzipped files), `web/sample/README.md`
- Modify: `scripts/rehearse-in-container.sh`, `docs/runbook.md` (new section 15, first half), `.gitignore` if needed

- [ ] **Step 1:** Scoped review of Tasks 1 to 6 together on the most capable model (the server half is what the owner installs); one fix wave if needed.
- [ ] **Step 2:** On `main`: `npm ci && npm run build && npm run typecheck && npm test && npm run check:sensitive && npm audit --audit-level=high`, all clean.
- [ ] **Step 3:** Extend the rehearsal: after the release build, assert that `node_modules/react` and `node_modules/vite` do **not** exist in the release (the server installs only `shared` and `recorder`). It passes trivially today and guards Task 8. Then `npm run rehearse` must end with `REHEARSAL OK`. If Docker is not running, ask the owner to start Docker Desktop; do not skip.
- [ ] **Step 4:** Run the recorder for 20 minutes on the Mac with the publisher beside it writing to `./published` (about 2,400 API calls). Check and record in the ledger: the three new jobs ran with no failure; calls made by each in the 20 minutes; `system.json` issuers carry tokens with figures; `moons.json` exists and matches `meta.counts.memecoins.moon`; at least one row has `details`; `npm run recorder:status` lists nine jobs; no published file contains the key.
- [ ] **Step 5: Rollback proof.** In the scratchpad (never inside the repo), `git worktree add <scratch>/v4 recorder-v4`, build it, and run its `recorder/dist/status.js` and `recorder/dist/publish.js --once` (with `SOLARSYSTEM_PUBLISH_DIR` in the scratchpad) against a **copy** of the database from Step 4. Both must exit 0. Remove the worktree. If either fails, stop and tell the owner: `recorder-v4` would not be a safe rollback target.
- [ ] **Step 6: Capture the sample.** `node scripts/capture-sample.mjs ./published web/sample` copies `meta.json`, `system.json`, `arrivals.json`, `moons.json`, every planet file and every current table chunk, gzips each (`.json.gz`), writes `web/sample/README.md` with the capture date and "real data, not live", and fails if any decompressed file trips `findSensitive` on any rule other than the 12-digit-number rule (market figures can be 12 digits long). Then delete `./data` and `./published`.
- [ ] **Step 7:** Write runbook section 15.1 to 15.3 (below), commit with the sample, pull request, review, merge.
- [ ] **Step 8:** Tag `recorder-v5` on `main`, push the tag, and hand the owner section 15.1 to 15.3. The web half does not wait for the owner.

**Runbook section 15, "Token details, stock tokens and the web app (releases recorder-v5 and site-v1)"**, in the existing style (exact command, what to expect, what to do if not):
- 15.1 What changes and what does not: no `cdk deploy`; one update run on the server; recording pauses for up to 5 minutes.
- 15.2 On the server: `sudo solarsystem-update recorder-v5`, once. Expected output as section 8. Copy the `roll back with` line. Then `sudo solarsystem-status`: `Publisher: active`, and nine jobs listed, the three new ones with a last-run time within 15 minutes.
- 15.3 From the Mac, after five minutes: `curl -s --compressed "$SITE/data/v1/meta.json" | grep -o '"moons":"[0-9a-f]*"'` prints one line; `curl -sI "$SITE/data/v1/moons.json" | head -n 1` prints `HTTP/2 200`. Rolling back: the section 8 command; the public files then lose the new fields and the site (once uploaded) shows "not available" in their place.

---

## Part B: the web half (release `site-v1`)

### Task 8: The web workspace, theme, fonts and a build that passes the policy

**Files:**
- Create: `web/package.json`, `web/tsconfig.json`, `web/vite.config.ts`, `web/index.html`, `web/public/404.html`, `web/src/main.tsx`, `web/src/App.tsx`, `web/src/theme/tokens.css`, `web/src/theme/base.css`, `web/src/theme/fonts.css`, `web/src/state/scene.ts`, `web/scripts/sample-data-plugin.ts`
- Modify: root `package.json` (workspace `web`, script `dev:web`), `scripts/run-workspaces.mjs` (add `web`), `vitest.config.ts` (include `web/**/*.test.{ts,tsx}`, jsdom for them), `.github/workflows/ci.yml` only if the build order needs it
- Test: `web/test/fonts.test.ts`, `web/test/policy.test.ts`, `web/test/dist.test.ts`, `web/test/shell.test.tsx`, `web/test/scene.test.ts`

**Interfaces:**
- Produces:

```ts
// state/scene.ts
export const SCENE_BUILT = false;                                  // plan 4 sets this to true
export function hasWebGL(doc?: Document): boolean;
export function viewMode(sceneBuilt: boolean, webgl: boolean): { mode: 'tables-only' | 'sky'; notice: string | null };
// vite.config.ts
export const CSP: string;                                          // the exact policy, sent by `vite preview`
// environment
// import.meta.env.VITE_DATA_BASE   default '/data/v1/'
// import.meta.env.VITE_SAMPLE      '1' in dev and preview, unset in a production build
```

Decisions:
- `viewMode(false, any)` is `{ mode: 'tables-only', notice: null }`. `viewMode(true, false)` is tables-only with the notice `Your browser cannot show the sky (WebGL is unavailable). The tables hold the same data.` `viewMode(true, true)` is `sky`.
- The shell (visual direction 7.1, without the sky): wordmark top left with "SOL" in gold; the freshness label (Task 9 fills it); the double ruled frame; "How it works" link and `Data by CoinGecko API` bottom right, italic 12 px, ink at 60%; the paper colour with a CSS vignette. A `<noscript>` line says the page needs JavaScript and carries the attribution.
- `tokens.css` holds every value of visual direction 3.1 and 3.2 as custom properties, and the type scale of section 4. Components use the properties, never a literal colour.
- Fonts come from npm packages (pinned by the lockfile, self-hosted by the build): `@fontsource/bodoni-moda` and the text face chosen by `fonts.test.ts`. Latin and latin-ext subsets, weights 400 and 700, roman and italic for the text face. Numbers use `font-variant-numeric: tabular-nums lining-nums`.
- `sample-data-plugin.ts` serves `web/sample/data/v1/*.json.gz` at `/data/v1/*.json` with `Content-Encoding: gzip`, in `vite dev` and `vite preview` only. It is never part of a production bundle. `vite preview` also sends `CSP` and the other four security headers.
- `public/404.html` is static: the name, "This page does not exist", a link to `/`, the attribution; styled by a stylesheet file, no script.
- `npm run build -w web` writes `web/dist/` with `index.html`, `404.html` and hashed files under `assets/`.

- [ ] **Step 1: Write the failing tests.**

```ts
// fonts.test.ts (fontkit reads the files the build will ship)
it('the text face has tabular and lining figures in every shipped file', () => { /* each woff2 imported by fonts.css for the text face: availableFeatures contains 'tnum' and 'lnum' */ });
it('no font is loaded from another host', () => { /* fonts.css and tokens.css contain no http(s) URL */ });
// policy.test.ts
it('the preview policy is the one the stack sends', () => { /* CSP equals the string in infra/lib/solarsystem-stack.ts, read from that file */ });
it('no source file uses an HTML sink', () => { /* no dangerouslySetInnerHTML, innerHTML, outerHTML, insertAdjacentHTML, document.write, eval(, new Function in web/src */ });
it('index.html and 404.html have no inline script, no style element, no style attribute and no URL with a host', ...);
// dist.test.ts (CI builds before it tests; fail with "run npm run build" if web/dist is missing)
it('the built index.html references only its own files', ...);
it('no built file contains the CoinGecko API host, the key header name, or sample data', () => { /* 'pro-api.coingecko.com', 'x-cg-pro-api-key', and a mint taken from web/sample */ });
it('404.html is in dist and carries the attribution', ...);
it('every file in web/dist passes findSensitive', ...);
// scene.test.ts: the three viewMode cases above, and hasWebGL false when getContext returns null or throws
// shell.test.tsx
it('shows the wordmark, the attribution and the How it works link', ...);
```

- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Implement. Run `fonts.test.ts` against Libre Baskerville first; if it fails, switch to `@fontsource-variable/source-serif-4` (or its static package) and record the result. Check the installed vitest version's documented way to run some files in jsdom rather than writing it from memory.
- [ ] **Step 4:** `npm ci && npm run build && npm run typecheck && npm test && npm run check:sensitive && npm audit --audit-level=high`; then `npm run rehearse` (the release must still hold no `react` or `vite`).
- [ ] **Step 5:** Commit, pull request, review, merge.

### Task 9: The data layer

**Files:**
- Create: `web/src/data/validate.ts`, `web/src/data/fetch.ts`, `web/src/data/merge.ts`, `web/src/data/freshness.ts`, `web/src/data/store.ts`
- Test: `web/test/validate.test.ts`, `web/test/fetch.test.ts`, `web/test/merge.test.ts`, `web/test/freshness.test.ts`, `web/test/store.test.ts`, `web/test/sample.test.ts`

**Interfaces:**
- Consumes: the published types; `cleanText`, `isSolanaAddress`, `buildRules`, `heat`, `activity`, `weight`, `rankByHeat`, `solanaFigures`, `keys`.
- Produces:

```ts
// validate.ts: each returns a fully typed value or null; malformed entries inside are dropped, never thrown on
export function readMeta(json: unknown): MetaFile | null;
export function readSystem(json: unknown): SystemFile | null;
export function readArrivals(json: unknown): ArrivalsFile | null;
export function readPlanet(json: unknown): PlanetFile | null;
export function readMoons(json: unknown): MoonsFile | null;
export function readChunk(json: unknown): TableChunk | null;
// fetch.ts
export type Fetcher = (url: string) => Promise<{ ok: boolean; status: number; bytes: Uint8Array }>;
export async function loadJson(fetcher: Fetcher, base: string, key: string, expectedHash?: string): Promise<{ json: unknown } | { error: 'http' | 'network' | 'stale' | 'parse'; status?: number }>;
export async function hashOf(bytes: Uint8Array): Promise<string>;                 // first 16 hex characters of SHA-256
// merge.ts
export interface CompanyView extends CompanyEntry { solana: ReturnType<typeof solanaFigures>; heatRank: number | null; ratio: number | null; surging: boolean; newPlanet: boolean; weight: number | null }
export interface CoinView extends TableRow { live: boolean; nameFrom: 'tables' | 'arrivals' | 'moons' | 'planet' | null }
export function companyViews(system: SystemFile, rules: Record<RuleId, Rule>): CompanyView[];
export function coinViews(i: { system: SystemFile; chunks: TableChunk[]; moons: MoonsFile | null; arrivals: ArrivalsFile | null }): CoinView[];
// freshness.ts
export function freshness(meta: MetaFile | null, now: number, o: { sample: boolean; fetchFailing: boolean }):
  { label: string; tone: 'live' | 'plain'; detail: string };
// store.ts
export interface Data { meta: MetaFile | null; rules: Record<RuleId, Rule>; companies: CompanyView[]; coins: CoinView[]; moons: CoinView[];
  arrivals: ArrivalEvent[]; tablesAsOf: number | null; tablesState: 'idle' | 'loading' | 'ready' | 'unavailable'; freshness: ReturnType<typeof freshness> }
export function createStore(o: { fetcher: Fetcher; base: string; now: () => number; sample: boolean; setTimer: typeof setTimeout; isHidden: () => boolean }): {
  subscribe(fn: () => void): () => void; get(): Data; start(): void; stop(): void;
  needTables(): void;                                        // called when a memecoin tab opens
  loadPlanet(companyId: string): Promise<PlanetFile | null>; // only ids listed in meta.files.planets
};
export function useData(): Data;                             // React hook over the store (useSyncExternalStore)
```

Decisions:
- Validation: every string from a file goes through `cleanText` again; every mint and pool address must pass `isSolanaAddress` or its entry is dropped; numbers must be finite or become `null`; a tier outside the four drops the row. An issuer in the old shape (`mints`, no `tokens`) becomes tokens with null figures and null symbols. A missing `details`, `dexes`, `change24hPct`, `quoteMint` or `assetType` becomes `null` (or `[]`).
- `loadJson` verifies `expectedHash` against the bytes it received; a mismatch is `'stale'` and the caller keeps what it has.
- Polling: `meta.json` every 30 s. A file is fetched only when its hash in `meta` differs from the one held. `system`, `arrivals` and `moons` are applied together, only when all three that changed have arrived and verified; otherwise none is applied this round. Polling pauses while `isHidden()` and resumes with an immediate fetch.
- Tables: on `needTables()`, fetch every chunk of `meta.files.tables`; apply only when all arrived; fetch again when the version changes. Any chunk failing leaves the last good set, or `tablesState: 'unavailable'` when there is none.
- `coinViews`: start from the chunk rows. For each body in `system.json`: if the coin is in the rows, overlay tier and non-null liquidity and volume and mark `live: true`; if not (launched since the chunk), add a row from the body with its name and origin from the newest `launch` event for that mint in arrivals, else `null`. Moons come from `moons.json` when present and replace the chunk row. A row in the chunks but in no body is faded or gone: it keeps its chunk values.
- `companyViews`: heat rank over planets that are not stand-ins, with `activity`, `heat` and `rankByHeat`; `usualActivityUsd` and `daysRecorded` from the planet entry. Stars and stand-ins have `heatRank: null`.
- `freshness` labels (design 6 and 8.1): `LIVE` (tone `live`) when `state` is `live` and `now - generatedAt <= 300`; `Delayed: data is N minutes old` when older or when fetches are failing; `Paused` when `paused`; `Recording ended on <date>` when `ended`; `Sample data from <date>` when `sample`; `Loading` before the first meta. `detail` is the exact UTC time of the data, for the hover.

- [ ] **Step 1: Write the failing tests.** The named cases, each with its assertion:

```ts
// validate.test.ts
it('accepts every file of the sample', ...);                                  // web/sample, gunzipped
it('drops a row whose mint is not base58 and keeps its neighbours', ...);
it('cleans hostile names and symbols again', ...);
it('reads the recorder-v4 shapes: issuers with mints, rows without details, meta without a moons hash', ...);
it('returns null for a string, an array, null, or an object with the wrong version', ...);
it('a non-finite or string number becomes null, never 0', ...);
// fetch.test.ts
it('a file whose bytes do not match the expected hash is stale', ...);
it('a 404 is http with its status; a rejected fetch is network; bad JSON is parse', ...);
// merge.test.ts
it('overlays the live tier, liquidity and volume on a chunk row', ...);
it('a null in a body does not overwrite a known value', ...);
it('a coin launched since the chunk appears with its name from arrivals', ...);
it('a coin launched since the chunk and not in arrivals appears with a null name', ...);
it('moons.json replaces the chunk row of a moon', ...);
it('heat ranks leave out stand-ins and stars and match rankByHeat', ...);
it('a planet with no days recorded is marked new', ...);
// freshness.test.ts: one test per label above, plus 300 s is LIVE and 301 s is delayed
// store.test.ts (fake fetcher, fake timers)
it('applies system, arrivals and moons together or not at all', ...);
it('keeps the last good data and reports delay when meta cannot be fetched', ...);
it('does not fetch a file whose hash did not change', ...);
it('retries a stale file on the next poll and then applies it', ...);
it('marks tables unavailable when a chunk is missing and there is no earlier set', ...);
it('refuses to load a planet that meta does not list', ...);
it('stops polling while hidden and fetches at once when shown', ...);
```

- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm run build && npm run typecheck && npm test`.
- [ ] **Step 5:** Commit, pull request, review, merge.

### Task 10: The view in the URL

**Files:**
- Create: `web/src/state/url.ts`, `web/src/state/useView.ts`
- Test: `web/test/url.test.ts`, `web/test/useView.test.tsx`

**Interfaces:**
- Produces:

```ts
export type Tab = 'planets' | 'moons' | 'asteroids' | 'stars';
export interface View {
  tab: Tab; sort: { col: string; desc: boolean } | null; q: string;
  planet: string | null; tiers: Tier[] | null; origin: string | null;
  ageMinDays: number | null; ageMaxDays: number | null; minLiquidityUsd: number | null;
  company: string | null; coin: string | null; how: string | null;        // how: '' = the page, 'rule-fadeAfterDays' = a section
}
export const DEFAULT_VIEW: View;                                          // tab 'planets', everything else null or ''
export function parseView(search: string): View;
export function toSearch(v: View): string;                                // '' for DEFAULT_VIEW; fixed parameter order
export function useView(): { view: View; set(patch: Partial<View>, o?: { push?: boolean }): void };
```

Decisions:
- Parameters: `tab`, `sort` (`liquidity` ascending, `-liquidity` descending), `q`, `planet`, `tier` (comma list), `origin`, `age` (`min-max` in days, either side optional), `liq`, `company`, `coin`, `how`.
- `parseView` never throws. An unknown tab, tier or malformed number is dropped; `q` is cleaned with `cleanText` and capped at 64; `coin` must pass `isSolanaAddress`; `company`, `planet` and `origin` are capped at 120 characters and cleaned; `how` must match `[a-zA-Z0-9-]{0,40}`; a `coin` without a `company` is dropped.
- `toSearch(parseView(s))` is stable: parsing its output gives the same view.
- Opening or closing a card, the panel, a tab or the How it works page pushes a history entry; sort, filter and text changes replace it. Back and forward restore the view.
- Whether a `company` or `coin` exists is checked where the data is known (Task 12), which shows `Not found: <cleaned id>` in the panel.

- [ ] **Step 1: Write the failing tests.**

```ts
expect(parseView('')).toEqual(DEFAULT_VIEW);
expect(toSearch(DEFAULT_VIEW)).toBe('');
expect(parseView('?tab=asteroids&sort=-liquidity&tier=dust,asteroid&planet=nvidia&age=0-7&liq=1000'))
  .toMatchObject({ tab: 'asteroids', sort: { col: 'liquidity', desc: true }, tiers: ['dust', 'asteroid'], planet: 'nvidia', ageMinDays: 0, ageMaxDays: 7, minLiquidityUsd: 1000 });
expect(parseView('?tab=nope&tier=x,moon&liq=abc&age=z')).toMatchObject({ tab: 'planets', tiers: ['moon'], minLiquidityUsd: null, ageMinDays: null });
expect(parseView('?company=nvidia&coin=not-base58').coin).toBeNull();
expect(parseView('?coin=Xs3oZwbHvqis4NYcf4YKWmEia2eC84wSiVrcYcTqpH8').coin).toBeNull();   // no company
expect(parseView('?q=' + 'a'.repeat(5000)).q.length).toBe(64);
expect(parseView('?how=%3Cscript%3E').how).toBeNull();
expect(() => parseView('?%E0%A4%A&=&&tab')).not.toThrow();
for (const s of ['?tab=moons&sort=-volume', '?company=nvidia&coin=Xs3oZwbHvqis4NYcf4YKWmEia2eC84wSiVrcYcTqpH8', '?how=rule-fadeAfterDays'])
  expect(toSearch(parseView(toSearch(parseView(s))))).toBe(toSearch(parseView(s)));
// useView.test.tsx
it('opening a card pushes history and Back closes it', ...);
it('typing in the filter replaces the entry instead of pushing', ...);
```

- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Implement with `URLSearchParams` and the History API; no router package.
- [ ] **Step 4:** `npm run build && npm run typecheck && npm test`.
- [ ] **Step 5:** Commit, pull request, review, merge.

### Task 11: The four tables

**Files:**
- Create: `web/src/format.ts`, `web/src/table/DataTable.tsx`, `web/src/table/columns.ts`, `web/src/table/Filters.tsx`, `web/src/table/Tabs.tsx`, `web/src/table/tabs/PlanetsTab.tsx`, `MoonsTab.tsx`, `AsteroidsTab.tsx`, `StarsTab.tsx`, `web/src/table/table.css`
- Modify: `web/src/App.tsx`
- Test: `web/test/format.test.ts`, `web/test/columns.test.ts`, `web/test/DataTable.test.tsx`, `web/test/tabs.test.tsx`

**Interfaces:**
- Consumes: `useData`, `useView`, `CompanyView`, `CoinView`.
- Produces:

```ts
// format.ts: each returns 'not available' for null
export const NA = 'not available';
export function money(n: number | null): string;        // $0.0421, $61,200, $1.2M, $5.37B
export function percent(n: number | null): string;      // +1.63%, -0.66%
export function age(from: number | null, now: number): string;   // 4 min, 3 h, 12 d
export function when(t: number | null): string;         // 2 Dec 14:00 UTC
export function count(n: number | null): string;
export function shortAddress(a: string): string;        // first 4, an ellipsis, last 4
export function coinLabel(row: { name: string | null; symbol: string | null; mint: string }): string;   // name, else symbol, else the short mint
// columns.ts
export interface Column<T> { id: string; heading: string; numeric: boolean; value: (row: T, now: number) => string | number | null; cell?: (row: T, now: number) => ReactNode; defaultDesc?: boolean }
export function sortRows<T>(rows: T[], col: Column<T>, desc: boolean, now: number): T[];
export const PLANET_COLUMNS: Column<CompanyView>[]; export const STAR_COLUMNS: Column<CompanyView>[];
export const MOON_COLUMNS: Column<CoinView>[];      export const ASTEROID_COLUMNS: Column<CoinView>[];
export function filterCoins(rows: CoinView[], v: View, now: number): CoinView[];
export function filterCompanies(rows: CompanyView[], v: View): CompanyView[];
// DataTable.tsx
export function DataTable<T>(p: { columns: Column<T>[]; rows: T[]; rowKey: (r: T) => string; sort: View['sort']; onSort: (s: NonNullable<View['sort']>) => void;
  onOpen: (r: T) => void; now: number; empty: string }): JSX.Element;
```

Decisions:
- Columns, in order, exactly design section 6:
  - Planets: name, ticker, type, issuers (chips), heat rank, Solana price, Solana 24h volume, market cap (all chains), paired memecoins, moons, launches in 24h. Default sort: heat rank ascending. Stand-ins are listed with the label `unlisted` and no heat rank.
  - Moons: name, planet, liquidity, 24h volume, 24h change, age, origin, moon since. Default: liquidity descending.
  - Asteroids: name, planet, tier (badge), liquidity, 24h volume, age, origin, last active. Default: 24h volume descending. Filters: planet, tier (default: asteroid and dust; faded hidden), origin, age range, minimum liquidity.
  - Stars: name, ticker, type, issuers, Solana price, market cap (all chains). Default: market cap descending.
- `sortRows`: nulls last in both directions; numbers numerically; text by code unit after lower-casing; ties by row key, so the order is stable.
- The text filter matches name, symbol, ticker, company name and mint (exact prefix for a mint), case-insensitively, on every tab.
- Rows are windowed: only the rows in view plus 20 above and below are in the document, with a fixed row height, so 20,000 rows scroll smoothly. No table or virtual-list package.
- Look (visual direction 7.7): tabs in the display face, the active one underlined in gold; small-caps sticky headings; a sorted heading shows an up or down triangle and sets `aria-sort`; numbers right-aligned in tabular figures; gains and losses in the up and down colours; row hover an ink wash at 7%.
- Accessibility: headings are buttons; a row opens with click, Enter or Space; the table has a caption naming the tab and the row count ("Asteroids: 1,912 of 7,104").
- The Asteroids and Moons tabs call `needTables()` (Moons shows `moons.json` at once and does not wait). Above the Asteroids table: `Full list as of <time>; live figures each minute.` When `tablesState` is `unavailable`: `The full list could not be loaded. Moons and planets are still current.`
- Clicking a row sets `company` (and `coin` for a memecoin) in the view; Task 12 shows the panel or card.

- [ ] **Step 1: Write the failing tests.**

```ts
// format.test.ts
expect(money(null)).toBe(NA); expect(money(0)).toBe('$0'); expect(money(61200)).toBe('$61,200');
expect(money(1234567)).toBe('$1.23M'); expect(money(5374648968)).toBe('$5.37B'); expect(money(0.0421)).toBe('$0.0421');
expect(percent(1.63)).toBe('+1.63%'); expect(percent(-0.66)).toBe('-0.66%'); expect(percent(null)).toBe(NA);
expect(age(1000, 1000 + 240)).toBe('4 min'); expect(age(0, 3 * 3600)).toBe('3 h'); expect(age(0, 12 * 86400)).toBe('12 d'); expect(age(null, 5)).toBe(NA);
expect(coinLabel({ name: null, symbol: null, mint: 'Xs3oZwbHvqis4NYcf4YKWmEia2eC84wSiVrcYcTqpH8' })).toBe(shortAddress('Xs3oZwbHvqis4NYcf4YKWmEia2eC84wSiVrcYcTqpH8'));
// columns.test.ts
it('the four column sets are exactly the design lists, in order', ...);        // ids compared with literal arrays
it('nulls sort last ascending and descending', ...);
it('sorting is stable across equal values', ...);
it('the default asteroid filter hides faded and shows it when asked', ...);
it('filters by planet, origin, age range and minimum liquidity; a null liquidity fails a minimum', ...);
it('the text filter finds by name, symbol, ticker and mint prefix', ...);
// DataTable.test.tsx
it('renders at most a window of rows out of 20,000', ...);
it('clicking a heading sorts, clicking again reverses, and aria-sort follows', ...);
it('a row opens with Enter', ...);
it('a hostile name renders as text: no element is created from it', () => { /* name '<img src=x onerror=1>' : container.querySelector('img') is null and the text is present */ });
// tabs.test.tsx (the sample as data)
it('each tab renders the sample without an error and shows a row count', ...);
it('a missing value reads "not available" and never 0', ...);
it('the Asteroids tab says when the full list is from', ...);
```

- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm run build && npm run typecheck && npm test`.
- [ ] **Step 5:** Commit, pull request, review, merge.

### Task 12: Panels, cards, badges and the arrivals feed

**Files:**
- Create: `web/src/cards/Figure.tsx`, `TierBadge.tsx`, `IssuerChip.tsx`, `Links.tsx`, `PlanetPanel.tsx`, `StarCard.tsx`, `TokenCard.tsx`, `ArrivalsFeed.tsx`, `SidePanel.tsx`, `web/src/cards/cards.css`
- Modify: `web/src/App.tsx`, `web/src/table/columns.ts` (the tier cell uses `TierBadge`)
- Test: `web/test/Figure.test.tsx`, `web/test/TierBadge.test.tsx`, `web/test/PlanetPanel.test.tsx`, `web/test/StarCard.test.tsx`, `web/test/TokenCard.test.tsx`, `web/test/ArrivalsFeed.test.tsx`

**Interfaces:**
- Consumes: `explainTier`, `explainEvent`, `explainHeat`, `links`, `useData`, `useView`, `loadPlanet`.
- Produces:

```ts
export function Figure(p: { label: string; value: string; source: string; at: number | null; note?: string }): JSX.Element;
export function TierBadge(p: { facts: TierFacts; rules: Record<RuleId, Rule>; now: number }): JSX.Element;
export function ExternalLink(p: { href: string | null; children: ReactNode }): JSX.Element | null;    // renders nothing for null
```

Decisions:
- `Figure` shows a small-caps label and the value; on hover, focus or tap it shows `Source: <source>. As of <time>, <age> ago.` (or `Time not recorded.`). Sources are fixed strings: `CoinGecko on-chain pools`, `CoinGecko on-chain token data`, `CoinGecko token info`, `CoinGecko RWA markets (all chains)`, `Recorded by SOLarSystem`.
- `TierBadge` is a button showing the tier; opening it shows the explanation's text, its `pending` line when present, and a link `How this works` to `?how=rule-<first rule id>`. One badge open at a time; Esc closes it.
- **Planet panel** (design 6, visual direction 7.2): ticker title and name; `Heat rank N of M` with a gold `surging` when it is, and the `explainHeat` text on opening; asset type; issuer chips (hollow circle with the issuer colour of visual direction 3.2 in the fixed order, then the italic name); for each issuer its Solana tokens with symbol, shortened mint, copy button and Solscan link; Solana price, 24h change, liquidity and 24h volume as Figures; `Market cap (all chains)` labelled so; paired memecoins by tier; combined 24h volume; launches in the last 24 hours; a table of its moons (name, liquidity, 24h) from `moons.json`, each opening its card; and `See all in table`, which sets `tab=asteroids&planet=<id>`. A stand-in says `Unlisted: this quote token is not in CoinGecko's tokenized-asset list, so only on-chain figures exist.`
- **Star card** (7.2): ticker, name, `Tokenized stock, a star` (or ETF or commodity from the asset type), issuer chips and tokens as above, Solana price, market cap (all chains), `Paired memecoins: 0`, and `It becomes a planet when its first memecoin is recorded.` A star with no market data says `CoinGecko has no market data for this stock yet.`
- **Token card** (design 6, 7.3): name, symbol, `Moon of <ticker>` (or asteroid, dust, faded) with the `TierBadge`, `launched on <origin>`; price, liquidity, 24h volume, 24h change, age as Figures; current DEXes; the stock token it is quoted in (symbol when known, shortened mint, Solscan link); for moons and asteroids: holders, top-10 holders' share, mint authority (`can still mint` / `cannot mint`), freeze authority (`can freeze` / `cannot freeze`), locked liquidity, each with its own time; for dust and faded: `Details are not collected for dust or faded tokens.`; when `details` is null on a moon or asteroid: `Details not collected yet.`; the shortened mint with `Copy address`; links from `links.*`. No trade button, no price chart.
- The card takes its row from `moons.json` or the merged table rows at once, then from `loadPlanet(company)` when that arrives (fresher). A `coin` not found in any of them shows `Not found: <short address>`.
- **Arrivals feed** (7.4): header `New arrivals` with the gold dot; rows newest first: coin label, a gold arrow, the planet ticker; an italic line with origin and age; opening a row shows `explainEvent` (for a launch, with `on <origin>` appended) and a link to the rule; clicking the name opens the token card. All 200 events scroll inside the panel; a row new since the last poll flashes gold for about 2 seconds unless `prefers-reduced-motion`.
- Layout: the panel and card sit on the right (300 px, the double-rule panel style, sliding 16 px over 0.45 s; a cut under `prefers-reduced-motion`); the feed is a 232 px column on the left at 1,200 px and wider, and a collapsed section above the tables below that. Below 900 px the panel covers the tables with a Close button. Esc closes the card, then the panel.
- `Copy address` uses `navigator.clipboard.writeText` and says `Copied` or `Copy failed`.

- [ ] **Step 1: Write the failing tests.**

```ts
it('a Figure names its source and age, and says so when the time is unknown', ...);
it('a badge opens its reason with the token's own numbers and links to its rule', ...);
it('a moon under the demotion bar shows the pending line', ...);
it('a different bar in meta.rules changes the badge text', ...);
it('the planet panel labels market cap as all chains and Solana figures as Solana', ...);
it('a planet with four issuers shows four chips in the fixed issuer order', ...);
it('a stand-in planet says it is unlisted and shows no heat rank', ...);
it('a star with no market data says so and shows no zero', ...);
it('a dust token card shows no details and says why', ...);
it('a moon with details shows holders, both authorities and locked liquidity with their times', ...);
it('a moon whose details are null says they are not collected yet', ...);
it('every outbound link has rel noopener noreferrer and a fixed https origin from links.ts', ...);
it('a row with an invalid top pool renders no GeckoTerminal link', ...);
it('there is no element whose text is Buy, Sell, Swap or Trade', ...);
it('the feed explains a promotion with the values stored with the event', ...);
it('an unknown company or coin in the URL shows Not found and no card', ...);
it('Esc closes the card first, then the panel', ...);
```

- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm run build && npm run typecheck && npm test`.
- [ ] **Step 5:** Commit, pull request, review, merge.

### Task 13: The "How it works" page

**Files:**
- Create: `web/src/how/HowItWorks.tsx`, `web/src/how/how.css`
- Modify: `web/src/App.tsx`
- Test: `web/test/HowItWorks.test.tsx`

**Interfaces:**
- Consumes: `buildRules(meta.rules)` via `useData().rules`, `GLOSSARY`, `LIMITS`, `SOURCES`, `SCHEDULE`, `span`, `SCENE_BUILT`.

Decisions:
- A full-screen panel in the atlas style, opened by `?how=` and closed with Esc or Close. Sections, each with an id for linking: `bodies` (the glossary entries with `shownIn: 'tables'`, plus the `sky` ones only when `SCENE_BUILT`), `rule-<id>` for every rule (statement, then `Why:` and the reason), `heat` (how rank and surging are worked out, from the heat rules), `sources` (a table of `SOURCES`: endpoint, what it supplies, how often, with intervals printed by `span`), `limits` (`LIMITS`, filtered the same way), `not` (no trading, no wallet, no advice, no affiliation), `live` (recording start, last update, counts by tier, from `meta`).
- Token details cadence is computed: moons every `span(moonDetailsSec)`; asteroids `in turn, at most N a day` where N is `86400 / tokenDetailsRunSec * tokenDetailsPerRun` less the moons' share, and `about every D days at today's count` from `meta.counts`.
- No operating metric appears (no call counts, quota or cap), per design 6a.
- A link to `?how=<section>` scrolls to that section and moves focus to its heading.

- [ ] **Step 1: Write the failing tests.**

```ts
it('has a section for every rule id, with its statement and reason', ...);
it('prints the values from meta.rules, not the bundled defaults', () => { /* render with rules built from { moonLiquidityUsd: 75000 }: '$75,000' present, '$50,000' absent */ });
it('the source file types no threshold or interval', () => { /* HowItWorks.tsx contains no '$' followed by a digit and none of '50,000', '25,000', '30 days', '24 hours', '15 minutes' */ });
it('lists every source with its endpoint and interval', ...);
it('shows only tables-era entries while the scene is not built', ...);       // no 'belt', 'factory', 'constellation' headings
it('shows the recording start, the last update and the counts by tier from meta', ...);
it('says what the app does not do: trading, wallet, advice, affiliation', ...);
it('mentions no quota, call count or budget', ...);
it('?how=rule-fadeAfterDays focuses that section', ...);
```

- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm run build && npm run typecheck && npm test`.
- [ ] **Step 5:** Commit, pull request, review, merge.

### Task 14: Replace the placeholder; runbook, README and design as built

**Files:**
- Delete: `infra/site/` (four files), `infra/test/site.test.ts`
- Modify: `docs/runbook.md` (section 15.4 onward; section 9.4 gains one line pointing to 15.4), `docs/superpowers/specs/2026-12-03-solarsystem-design.md`, `README.md`, `infra/README.md`, `web/sample/README.md`
- Test: `web/test/dist.test.ts` (already covers what `site.test.ts` checked; confirm before deleting)

**Runbook section 15, continued:**
- 15.4 Build the site on the Mac: `git fetch --tags`, `git checkout site-v1`, `source ~/.nvm/nvm.sh && nvm use`, `npm ci`, `npm run build`. Expect `web/dist/index.html`, `web/dist/404.html` and `web/dist/assets/`.
- 15.5 Upload, with the `BUCKET` variable set as in 9.4. Dry run first for each. First the hashed files, which never change once named: `aws s3 sync web/dist/assets "s3://$BUCKET/site/assets/" --cache-control "public, max-age=31536000, immutable" --region us-east-1`. Then the pages: `aws s3 sync web/dist "s3://$BUCKET/site/" --exclude "assets/*" --delete --cache-control "max-age=60" --region us-east-1`. Expect the second dry run to list uploads of `index.html` and `404.html` and deletes of `site.css` and `status.js` only, all under `/site/`. State the same warning as 9.4 about `--delete` and the path. Old files under `assets/` stay; they are harmless and small.
- 15.6 Checks from the Mac: `curl -sI "$SITE/" | head -n 1` is `HTTP/2 200`; a file under `/assets/` shows `cache-control: public, max-age=31536000, immutable`; `curl -sI "$SITE/no-such-page"` is `HTTP/2 404` with `content-type: text/html`; `open "$SITE"` shows the wordmark, `LIVE`, the four tabs with rows, and "Data by CoinGecko API"; open a moon and read its badge; open "How it works".
- 15.7 Going back: check out the previous site tag (or `recorder-v4` for the placeholder, uploading `infra/site` as in 9.4) and upload again. The site and the server are released separately; a site-only change needs no server update.

**The design doc** gains "Changes since approval (plan 3)" listing the twenty decisions above and the measured endpoints; sections 6a, 8.1, 8.2 and 8.3 are updated to as built. **The README** gains: running the web app against the sample (`npm run dev:web`), what the sample is, and that the sky is not built yet (correcting the claim noted in plan 1's ledger).

- [ ] **Step 1:** Confirm `dist.test.ts` covers each assertion of `site.test.ts`; add any that is missing.
- [ ] **Step 2:** Delete the placeholder and its test; write the documents.
- [ ] **Step 3:** `npm run build && npm run typecheck && npm test && npm run check:sensitive`; scan the changed documents for hidden characters.
- [ ] **Step 4:** Commit, pull request, review, merge.

### Task 15: Final review, a look in the browser, and release `site-v1`

- [ ] **Step 1:** Whole-plan review on the most capable model against this plan, the design and the visual direction, with one fix wave. It gives every deferred minor a disposition.
- [ ] **Step 2:** On `main`: `npm ci && npm run build && npm run typecheck && npm test && npm run check:sensitive && npm audit --audit-level=high`, all clean; `npm run rehearse` ends with `REHEARSAL OK`.
- [ ] **Step 3: In the browser, under the real policy.** `npm run build -w web`, then `vite preview` (which sends the exact Content-Security-Policy and serves the sample). The controller loads it in the built-in browser and checks: no console error and no policy violation; each tab sorts and filters; the URL follows and a reload restores the view; a moon's card, badge and links; a star card; the planet panel with four issuers; "How it works"; a narrow window (800 px); `prefers-reduced-motion`. Screenshots of the Planets tab, an open token card with its badge, and "How it works" go to the owner.
- [ ] **Step 4:** If the owner has updated the server (section 15.2), the controller asks the owner to run the 15.3 checks first; the site works either way (Review Focus 1).
- [ ] **Step 5:** Tag `site-v1` on `main`, push the tag, and hand the owner runbook 15.4 to 15.6.

### Owner steps

- Start Docker Desktop when Task 7 and Task 15 ask, for the rehearsal.
- After Task 7: runbook 15.2 and 15.3 (one update run on the server, two checks). About 15 minutes.
- After Task 15: look at the three screenshots; then runbook 15.4 to 15.6 (build, upload, checks). About 15 minutes.
- No `cdk deploy` in this plan.

## Where each ledger note went

| Note | Where |
|---|---|
| Fix rule wording (surge ratio, fade applies to any idle non-moon, "seen under" means sweep readings) | Task 1 |
| Held-moon reason | Task 2 (`explainTier`), decision 17 |
| Surge boundary test; `rankByHeat` duplicate ids | Task 1 |
| Markets 0 and negatives | Task 3 |
| Anchor `/data/` in `.gitignore` | Already done (`/data/` and `/published/` are anchored); nothing to do |
| The two deferred jobs; budget has no slack | Tasks 4 and 5, decisions 1 and 2 |
| Names can hold bidi and zero-width characters; widen the invisible set before any name is rendered; lone surrogates first; cap input length | Task 2 (`cleanText`), Task 9 (applied again in the browser) |
| Add asset type and each token's symbol to `system.json` | Task 6 |
| A new hash in meta does not mean the edge serves the new file | Task 9 (hash check, retry) |
| A brand-new planet has ratio 1 until samples exist | Task 2 (`explainHeat`), Task 9 (`newPlanet`) |
| Faded events will crowd the 200-event window | Task 6, decision 8 |
| Bodies turn missing liquidity and volume into 0 | Task 6 (bodies carry null) |
| `system.json` is about 0.5 MB per viewer per minute | Task 9 (fetch only on a changed hash; pause while hidden). Not reduced further in this plan |
| Old planet files of relinked stand-ins stay served | Task 9 (`loadPlanet` only for ids in meta) |
| Table chunks expire 2 days after the publisher stops | Task 9 (`tablesState: 'unavailable'`), Task 11 (the message) |
| The web must validate base58 before building explorer links | Task 2 (`links`), Task 12 |
| New jobs must be added to `JOB_NAMES` | Task 4 |
| No CORS on data; local dev uses a folder | Task 8 (sample plugin) |
| Web must build planet file names with `keys.planet` | Task 9 |
| A stop on the 10th failed cycle exits 1; SQLite errors log only name and code | Task 6 |
| SIGTERM during an AWS stall can outlast the stop timeout | Left: harmless (read-only on the recorder's database), unchanged since plan 2 |
| Status and governor keep their own job lists | Task 4 (status imports `JOB_NAMES`) |
| README claims a visual solar system that does not exist yet | Task 14 |
| Interleave new launches between sweep pages | Left for plan 4, where launches animate and the minute matters on screen |
