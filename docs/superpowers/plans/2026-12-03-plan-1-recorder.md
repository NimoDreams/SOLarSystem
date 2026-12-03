# Plan 1: Recorder and its home — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A recorder that polls CoinGecko for every memecoin paired against a tokenized stock on Solana, stores the history in SQLite, and runs unattended on a locked-down EC2 instance.

**Architecture:** An npm-workspaces TypeScript repo. `shared/` holds the product rules as data plus pure functions. `recorder/` is one long-running Node process: CoinGecko client with a budget governor, megafilter and RWA ingestion into SQLite, and a scheduler. `infra/` is an AWS CDK stack (private bucket, one instance with no inbound access) that the owner deploys.

**Tech Stack:** Node 24, TypeScript, vitest, better-sqlite3, AWS CDK v2, gitleaks, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-03-solarsystem-design.md` (sections 3, 4, 5, 8.1, 8.4, 9, 9.1, 11 step 1). Visuals are not part of this plan.

**This is plan 1 of 6.** Later plans, each written when the one before it has landed: 2 publisher, CloudFront, logs and alarm; 3 web shell, tables, cards, "How it works"; 4 the sky scene; 5 replay; 6 constellations, search, small screens, README, polish. Deferred from spec 8.1 to plan 3: the "stock tokens on Solana" and "token details" jobs.

## Global Constraints

- Node 24, pinned in `.nvmrc`. Run `nvm use` before any command. Do not change the machine's default Node.
- The CoinGecko key is read from the environment variable `COINGECKO_API_KEY`, or from the file named by `SOLARSYSTEM_ENV_FILE`, or from `../.env`, where it may appear as `COINGECKO-API-KEY` (hyphenated; parse by hand). Never print it, log it, write it to any file, or send it anywhere but `https://pro-api.coingecko.com`.
- Never in any file, commit message, branch name, pull request or fixture: keys or tokens; the owner's real name, email or usernames; `/Users/...` paths; AWS account ids, instance ids, IP addresses or real bucket names; anything copied from the parent folder `../`. If something sensitive is pushed, stop all work and tell the owner.
- The repo is public. Work on a branch named `feat/p1-<task>`; one pull request per task; merge with `gh pr merge --squash` only when CI is green. Never push to `main` directly.
- Agents never run `aws` or `cdk deploy` and never hold AWS credentials. `cdk synth` and CDK unit tests are allowed.
- Read-only against CoinGecko. No transaction is ever built or sent.
- All timestamps are integer Unix seconds, UTC. All money is USD as a JS number.
- Thresholds are never written as literals outside `shared/src/rules.ts`.
- Daily call cap 22,000. Region `us-east-1`.
- Tests never call the network. Fixtures are captured public market data only.

## Review Focus

1. A megafilter page has null fields, a missing `included` entry, or a pool already seen on another page: the row is skipped or merged, the sweep continues, nothing is double-counted. (Task 5)
2. The process is killed mid-sweep and restarted: no duplicate events, no duplicate observations, demotion streaks survive. (Task 6)
3. A token's name is hostile: 10,000 characters, HTML, quotes, emoji, control characters. It is stored capped and inert, and no SQL breaks. (Task 6)
4. The machine sleeps for hours between ticks: each due job runs once, not once per missed interval, and one catch-up check counts as one demotion check. (Task 8)
5. The UTC day rolls over while the governor is at its cap: jobs resume at 00:00 UTC, and the count for the old day is kept. (Task 4)

---

### Task 0 (owner, before any commit): git identity

- [ ] **Step 1:** In this repo, set a no-reply author so no personal email is published:

```bash
git config user.email "$(gh api user -q '"\(.id)+\(.login)@users.noreply.github.com"')"
```

- [ ] **Step 2:** Decide what to do about the one commit already on GitHub (`first commit`), which carries a personal email. Agents do not rewrite history.
- [ ] **Step 3:** Switch on branch protection for `main`: require a pull request and the `ci` check.

### Task 1: Repository hygiene

**Files:**
- Create: `package.json`, `.nvmrc`, `tsconfig.base.json`, `.env.example`, `LICENSE` (MIT, holder "SOLarSystem contributors"), `README.md` (name, one paragraph, "Data by CoinGecko API", not-affiliated and not-advice lines), `.gitleaks.toml`, `.githooks/pre-commit`, `.github/workflows/ci.yml`, `scripts/check-sensitive.mjs`, `scripts/check-sensitive.allow.json`
- Modify: `.gitignore` (add `node_modules/`, `dist/`, `data/`, `*.db`, `*.db-*`, `cdk.out/`, `cdk.context.json`, `coverage/`)
- Test: `scripts/check-sensitive.test.mjs`

**Interfaces:**
- Produces: root scripts `npm test`, `npm run build`, `npm run typecheck`, `npm run check:sensitive`; workspaces `shared`, `recorder`, `infra`; CI job named `ci`.

- [ ] **Step 1: Write the failing test** for `findSensitive(text: string, allow: string[]): {kind: string; match: string}[]` exported from `scripts/check-sensitive.mjs`:

```js
expect(findSensitive('mail someone@example.org', [])).toEqual([{kind:'email', match:'someone@example.org'}]);
expect(findSensitive('path /Users/alice/x', [])[0].kind).toBe('user-path');
expect(findSensitive('acct 123456789012 here', [])[0].kind).toBe('aws-account-id');
expect(findSensitive('host 203.0.113.9', [])[0].kind).toBe('ip-address');
expect(findSensitive('x-cg-pro-api-key: CG-abc123def456ghi789', [])[0].kind).toBe('api-key');
expect(findSensitive('noreply@anthropic.com', ['noreply@anthropic.com'])).toEqual([]);
expect(findSensitive('liquidity 250000000000 usd, v1.2.3.4-beta', [])).toEqual([]);
```

- [ ] **Step 2:** Run `node --test scripts/` (or vitest); expect failure: `findSensitive` not defined.
- [ ] **Step 3:** Implement `findSensitive` and a CLI in the same file that scans every git-tracked text file plus the staged diff and exits 1 listing `file:line kind` (never the full match for `api-key`). A 12-digit number counts as an account id only when not adjacent to other digits, `.` or `$`. An IP counts only as four dot-separated 0–255 groups not preceded by `v` or followed by `-`. A `/Users/` path counts only when followed by a real name character, so the literal `/Users/...` in the docs passes. The scanner skips its own test file and the allow-list file; every allow-list entry carries a one-line reason. The existing files under `docs/` must pass before this task is done.
- [ ] **Step 4:** Add the rest: workspaces root, `.nvmrc` containing `24`, strict `tsconfig.base.json`, vitest at the root, `.githooks/pre-commit` running `gitleaks protect --staged` (skip with a warning if gitleaks is not installed) and `npm run check:sensitive`, and CI running on pull requests and `main`: `npm ci`, typecheck, test, build, `check:sensitive`, and `gitleaks/gitleaks-action` over full history. CI uses no secrets.
- [ ] **Step 5:** Run `npm test && npm run check:sensitive`; expect pass and "0 findings". Run `git config core.hooksPath .githooks`.
- [ ] **Step 6:** Commit `chore: repo hygiene, secret and sensitive-data checks`, open the pull request, confirm the `ci` check is green, merge.

### Task 2: Rules as data, and tiers

**Files:**
- Create: `shared/package.json`, `shared/tsconfig.json`, `shared/src/rules.ts`, `shared/src/tiers.ts`, `shared/src/index.ts`
- Test: `shared/test/rules.test.ts`, `shared/test/tiers.test.ts`

**Interfaces:**
- Produces:

```ts
export interface Rule { id: string; value: number; unit: 'usd'|'days'|'checks'|'ratio'|'count'; statement: string; reason: string }
export const RULES: Record<RuleId, Rule>;
export type RuleId = 'moonLiquidityUsd'|'moonDemoteLiquidityUsd'|'moonDemoteChecks'|'activeVolumeUsd'|'fadeAfterDays'
  |'heatLaunchUsd'|'heatCushionUsd'|'heatRatioCap'|'surgeRatio'|'surgeActivityUsd'|'normDays';
export type Tier = 'moon'|'asteroid'|'dust'|'faded';
export interface TierInput { liquidityUsd: number; volume24hUsd: number; lastActiveAt: number; now: number;
  previousTier: Tier|null; lowLiquidityStreak: number; countsAsCheck: boolean }
export interface TierResult { tier: Tier; lowLiquidityStreak: number; pendingDemotion: boolean;
  reason: { ruleId: RuleId; values: Record<string, number> } }
export function decideTier(i: TierInput): TierResult;
```

Values: 25000, 20000, 2, 1, 30, 1000, 10000, 20, 3, 25000, 7. Statements and reasons are plain sentences taken from spec sections 5 and 6a.

- [ ] **Step 1: Write the failing tests.**

```ts
// rules.test.ts
for (const r of Object.values(RULES)) { expect(r.statement.length).toBeGreaterThan(20); expect(r.reason.length).toBeGreaterThan(20); }
expect(RULES.moonLiquidityUsd.value).toBe(25000);
// tiers.test.ts  (base = {volume24hUsd:0, lastActiveAt:now, now, previousTier:null, lowLiquidityStreak:0, countsAsCheck:true})
expect(decideTier({...base, liquidityUsd:25000}).tier).toBe('moon');
expect(decideTier({...base, liquidityUsd:24999, volume24hUsd:1}).tier).toBe('asteroid');
expect(decideTier({...base, liquidityUsd:3000, volume24hUsd:0.99}).tier).toBe('dust');
expect(decideTier({...base, liquidityUsd:3000, lastActiveAt: now - 30*86400 - 1}).tier).toBe('faded');
expect(decideTier({...base, liquidityUsd:3000, lastActiveAt: now - 30*86400}).tier).toBe('dust');
// hysteresis
expect(decideTier({...base, previousTier:'moon', liquidityUsd:21000})).toMatchObject({tier:'moon', lowLiquidityStreak:0, pendingDemotion:false});
expect(decideTier({...base, previousTier:'moon', liquidityUsd:19000})).toMatchObject({tier:'moon', lowLiquidityStreak:1, pendingDemotion:true});
expect(decideTier({...base, previousTier:'moon', liquidityUsd:19000, lowLiquidityStreak:1, volume24hUsd:5})).toMatchObject({tier:'asteroid', lowLiquidityStreak:0});
expect(decideTier({...base, previousTier:'moon', liquidityUsd:19000, lowLiquidityStreak:1, countsAsCheck:false})).toMatchObject({tier:'moon', lowLiquidityStreak:1});
expect(decideTier({...base, previousTier:'moon', liquidityUsd:19000, lowLiquidityStreak:1}).reason)
  .toEqual({ruleId:'moonDemoteLiquidityUsd', values:{liquidityUsd:19000, threshold:20000, checks:2}});
// bad input
expect(decideTier({...base, liquidityUsd:NaN}).tier).toBe('dust');
```

- [ ] **Step 2:** Run `npm test -w shared`; expect failure.
- [ ] **Step 3:** Implement. NaN or negative numbers are treated as 0. Every result carries the rule that decided it and the values used.
- [ ] **Step 4:** Run `npm test -w shared`; expect pass.
- [ ] **Step 5:** Commit `feat(shared): rules as data and tier decisions`; pull request; merge when green.

### Task 3: Planet weight and heat

**Files:**
- Create: `shared/src/planet.ts`; modify `shared/src/index.ts`
- Test: `shared/test/planet.test.ts`

**Interfaces:**
- Produces:

```ts
export function weight(p: { liquidityUsd: number; avgDailyVolume7dUsd: number; count: number }): number;
export function activity(volume24hUsd: number, launches24h: number): number;
export function heat(activityNow: number, norm: number): { heat: number; ratio: number; surging: boolean };
export function rankByHeat(xs: { id: string; heat: number }[]): Map<string, number>; // 1 = hottest; ties by id ascending
```

- [ ] **Step 1: Write the failing test.**

```ts
expect(weight({liquidityUsd:999, avgDailyVolume7dUsd:99, count:9})).toBeCloseTo(2.2, 6);
expect(weight({liquidityUsd:0, avgDailyVolume7dUsd:0, count:0})).toBe(0);
expect(activity(5000, 3)).toBe(8000);
expect(heat(90000, 0)).toMatchObject({ratio:10, surging:true}); expect(heat(90000,0).heat).toBeCloseTo(49.54, 1);
expect(heat(500, 0).surging).toBe(false);            // ratio 1.05
expect(heat(1_000_000, 0).ratio).toBe(20);            // capped
expect(heat(20000, 0).surging).toBe(false);           // ratio 3 but activity under 25,000
expect([...rankByHeat([{id:'b',heat:1},{id:'a',heat:1},{id:'c',heat:9}])]).toEqual([['c',1],['a',2],['b',3]]);
```

- [ ] **Step 2:** Run; expect failure.
- [ ] **Step 3:** Implement from spec section 5: `W = 0.4·log10(1+L) + 0.4·log10(1+V7) + 0.2·log10(1+N)`; `ratio = min(cap, (A + cushion)/(M + cushion))`; `heat = log10(1+A)·ratio`; surging when `ratio ≥ surgeRatio` and `A ≥ surgeActivityUsd`. Constants come from `RULES`.
- [ ] **Step 4:** Run; expect pass.
- [ ] **Step 5:** Commit `feat(shared): planet weight, heat and ranking`; pull request; merge when green.

### Task 4: Database, governor and CoinGecko client

**Files:**
- Create: `recorder/package.json`, `recorder/tsconfig.json`, `recorder/src/db.ts`, `recorder/src/env.ts`, `recorder/src/governor.ts`, `recorder/src/cg.ts`
- Test: `recorder/test/env.test.ts`, `recorder/test/governor.test.ts`, `recorder/test/cg.test.ts`

**Interfaces:**
- Produces:

```ts
export type Db = import('better-sqlite3').Database;
export function openDb(path: string): Db;               // ':memory:' in tests; WAL; creates schema v1 (Task 6 lists tables)
export function loadApiKey(o?: { env?: Record<string,string|undefined>; envFile?: string }): string; // throws Error('CoinGecko key not found') 
export type JobName = 'newLaunches'|'mostActive'|'activeSweep'|'fullSweep'|'stockMarkets'|'companyList';
export interface Governor { record(n?: number): void; usedToday(): number; allows(job: JobName): boolean }
export function createGovernor(o: { db: Db; dailyCap: number; now: () => number }): Governor;
export class AccessEndedError extends Error {}
export interface CgClient { get(path: string, params?: Record<string, string|number>): Promise<unknown> }
export function createCgClient(o: { apiKey: string; governor: Governor; fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>; log?: (line: string) => void }): CgClient;
```

Governor thresholds, as a share of the cap at which a job stops being allowed: `companyList` 0.75, `fullSweep` 0.85, `stockMarkets` 0.90, `activeSweep` 0.95, `mostActive` 1.00, `newLaunches` never. Counts are stored per UTC day in table `api_calls(day TEXT PRIMARY KEY, calls INTEGER)`.

- [ ] **Step 1: Write the failing tests.**

```ts
// env
expect(loadApiKey({env:{COINGECKO_API_KEY:'k1'}})).toBe('k1');
expect(loadApiKey({env:{}, envFile: tmp('COINGECKO-API-KEY="k2"\n# c\n')})).toBe('k2');
expect(() => loadApiKey({env:{}, envFile:'/nonexistent'})).toThrow('CoinGecko key not found');
// governor (cap 100, fake clock)
g.record(75); expect(g.allows('companyList')).toBe(false); expect(g.allows('fullSweep')).toBe(true);
g.record(25); expect(g.allows('mostActive')).toBe(false); expect(g.allows('newLaunches')).toBe(true);
clock.set('2026-12-05T00:00:00Z'); expect(g.usedToday()).toBe(0); expect(g.allows('companyList')).toBe(true);
expect(db.prepare('select calls from api_calls where day=?').get('2026-12-04')).toEqual({calls:100});
// client (fake fetch)
await cg.get('/onchain/pools/megafilter', {page:2});      // URL is base + path + ?page=2, header x-cg-pro-api-key set, governor +1
// 429, 429, 200 -> resolves, slept 2000 then 4000, governor +3
// 500 x5 -> rejects with Error whose message contains the path and 'HTTP 500', after 4 retries
// 401 -> rejects AccessEndedError, no retry;  403 -> same
// network throw x2 then 200 -> resolves
// SECRET-KEY-VALUE never appears in any logged line or thrown error message, including when fetch throws an error that embeds the request
```

- [ ] **Step 2:** Run `npm test -w recorder`; expect failure.
- [ ] **Step 3:** Implement. Base URL `https://pro-api.coingecko.com/api/v3`. Retry on 429, 5xx and network errors with waits of 2, 4, 8, 16 seconds. Every attempt calls `governor.record()`. Errors and logs are built from method, path and status only; a caught error's own message is passed through a function that replaces the key value with `[redacted]`.
- [ ] **Step 4:** Run; expect pass.
- [ ] **Step 5:** Commit `feat(recorder): database, budget governor, CoinGecko client`; pull request; merge when green.

### Task 5: Fixtures and the megafilter parser

**Files:**
- Create: `recorder/scripts/capture-fixtures.ts`, `recorder/src/megafilter.ts`, `recorder/test/fixtures/megafilter-newest.json`, `megafilter-volume.json`, `rwas-list.json`, `rwas-markets.json`, `rwa-nvidia.json`
- Test: `recorder/test/megafilter.test.ts`

**Interfaces:**
- Consumes: `CgClient`, `loadApiKey`.
- Produces:

```ts
export type Sort = 'pool_created_at_desc' | 'h24_volume_usd_desc';
export interface PoolRow { address: string; createdAt: number; dex: string;
  baseMint: string; baseSymbol: string; baseName: string; quoteMint: string; quoteSymbol: string;
  liquidityUsd: number|null; volume24hUsd: number|null; priceUsd: number|null }
export function parseMegafilterPage(json: unknown): PoolRow[];   // never throws
export function fetchPage(cg: CgClient, sort: Sort, page: number): Promise<PoolRow[]>;
```

Request parameters, exactly: `networks=solana`, `quote_token_preset=rwa_stock`, `include=quote_token,dex,base_token`, `sort`, `page`. Response shape: `data[].attributes.{address,pool_created_at,reserve_in_usd,volume_usd.h24,base_token_price_usd}`, `data[].relationships.{base_token,quote_token,dex}.data.{id,type}`, and `included[]` entries matched on `(type,id)` with `attributes.{address,symbol,name}`.

- [ ] **Step 1:** Write `capture-fixtures.ts`: one megafilter page for each sort, `/rwas/list` (keep the first 5 entries plus `nvidia`), `/rwas/markets?per_page=5`, `/rwas/nvidia?tokens=true`. It writes the five files and prints only file names and sizes. Run it once (about 5 calls), then run `npm run check:sensitive` on the result.
- [ ] **Step 2: Write the failing test.**

```ts
const rows = parseMegafilterPage(fixture('megafilter-newest'));
expect(rows).toHaveLength(20);
for (const r of rows) { expect(r.address).toMatch(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/); expect(r.quoteMint).toBeTruthy(); expect(r.baseMint).toBeTruthy(); expect(r.dex).toBeTruthy(); expect(Number.isInteger(r.createdAt)).toBe(true); }
expect(parseMegafilterPage(null)).toEqual([]);
expect(parseMegafilterPage({data:'x'})).toEqual([]);
expect(parseMegafilterPage(withIncludedRemoved(fixture))).toEqual([]);          // no quote token -> row skipped
expect(parseMegafilterPage(withNulls(fixture,['reserve_in_usd','volume_usd']))[0]).toMatchObject({liquidityUsd:null, volume24hUsd:null});
expect(parseMegafilterPage(withFirstPoolDuplicated(fixture))).toHaveLength(20); // same address twice -> one row
expect(parseMegafilterPage(withName(fixture,'<b>'+'x'.repeat(10000)))[0].baseName.length).toBe(64);
```

- [ ] **Step 3:** Run; expect failure.
- [ ] **Step 4:** Implement. A row needs an address, a creation time, a base mint and a quote mint, or it is skipped. Names and symbols are trimmed, stripped of control characters and cut to 64 and 24 characters. Numbers parse from strings; anything non-finite becomes null.
- [ ] **Step 5:** Run; expect pass.
- [ ] **Step 6:** Commit `feat(recorder): megafilter parser and captured fixtures`; pull request; merge when green.

### Task 6: Ingestion

**Files:**
- Modify: `recorder/src/db.ts` (schema)
- Create: `recorder/src/ingest.ts`
- Test: `recorder/test/ingest.test.ts`

**Interfaces:**
- Consumes: `PoolRow`, `decideTier`, `Db`.
- Produces:

```ts
export type SweepKind = 'partial' | 'active' | 'full';
export interface IngestResult { newPools: number; newMemecoins: number; events: number }
export function ingestPools(db: Db, rows: PoolRow[], o: { now: number; sweep: SweepKind }): IngestResult;
export function finishSweep(db: Db, o: { now: number; sweep: 'active'|'full'; seen: Set<string> }): IngestResult;
export function relinkUnlisted(db: Db): number;   // moves memecoins from 'unlisted:<mint>' to a real company once its token is known
```

Schema v1 (all `INTEGER` times, `REAL` money):
- `pools(address PK, base_mint, quote_mint, dex, created_at, first_seen_at, liquidity_usd, volume_24h_usd, price_usd, updated_at)`
- `memecoins(mint, company_id, name, symbol, origin_dex, first_pool_created_at, last_active_at, liquidity_usd, volume_24h_usd, price_usd, tier, tier_since, low_liquidity_streak, PRIMARY KEY(mint, company_id))`
- `observations(mint, company_id, observed_at, liquidity_usd, volume_24h_usd, price_usd, tier, reconstructed INTEGER DEFAULT 0)`, index on `(company_id, mint, observed_at)`
- `events(id INTEGER PK, at, kind, mint, company_id, rule_id, detail_json)`; kinds `launch`, `star_to_planet`, `promoted`, `demoted`, `faded`, `revived`
- `companies(id PK, symbol, name, asset_type, unlisted INTEGER, has_solana INTEGER, price_usd, market_cap_usd, volume_usd, markets_updated_at, tokens_fetched_at)`
- `company_tokens(mint PK, company_id, token_id, symbol, issuer_id, issuer_name)`
- `api_calls` (Task 4), `meta(key PK, value)`

Rules for `ingestPools`, in one transaction:
1. Upsert each pool. Find its company through `company_tokens.mint = quoteMint`; if none, create company `unlisted:<quoteMint>` with `unlisted = 1` and the quote symbol.
2. For each memecoin touched, recompute from its pools against that company: liquidity = the largest pool liquidity, volume = the sum of pool volumes, price = that of the deepest pool, origin = dex of the earliest pool.
3. A memecoin seen for the first time gets a `launch` event at its earliest pool's creation time, its tier from `decideTier` with `previousTier: null`, and no `promoted` event. If it is the company's first memecoin, also write `star_to_planet` at the same time.
4. `last_active_at` becomes `now` when volume ≥ `RULES.activeVolumeUsd`.
5. Run `decideTier` with `countsAsCheck = (sweep !== 'partial')`. On a tier change write an event with the rule id and values in `detail_json`: to moon `promoted`; moon to anything `demoted`; to faded `faded`; faded to anything `revived`. Changes between asteroid and dust write no event.
6. Write an `observations` row only if the tier changed, or liquidity or volume moved more than 1% from the last row, or there is no row yet.

`finishSweep`: for `active`, every pool not in `seen` whose stored volume is ≥ 1 has its volume set to 0 (it has fallen off the volume-sorted list), then its memecoin is recomputed as above with `countsAsCheck: true`. For both kinds, any dust whose `last_active_at` is older than 30 days becomes faded.

- [ ] **Step 1: Write the failing tests** (in-memory database, hand-built `PoolRow`s):

```ts
// first sight
r = ingestPools(db, [pool({address:'P1', baseMint:'M1', quoteMint:'Q1', liquidityUsd:3000, volume24hUsd:50, createdAt:T-600})], {now:T, sweep:'partial'});
expect(r).toEqual({newPools:1, newMemecoins:1, events:2});                       // launch + star_to_planet
expect(events(db).map(e=>[e.kind,e.at])).toEqual([['launch',T-600],['star_to_planet',T-600]]);
expect(memecoin(db,'M1')).toMatchObject({tier:'asteroid', company_id:'unlisted:Q1', origin_dex:'pump-fun'});
// idempotent (Review Focus 2)
ingestPools(db, samePools, {now:T, sweep:'partial'}); expect(count(db,'events')).toBe(2); expect(count(db,'observations')).toBe(1);
// two pools, one memecoin: deepest liquidity, summed volume, earliest origin
// promotion: liquidity 3000 -> 26000 writes 'promoted' with detail {liquidityUsd:26000, threshold:25000}
// demotion needs two counted checks: 19000 on 'partial' -> still moon, streak 0; 19000 'active' -> moon, streak 1; 19000 'active' -> asteroid + 'demoted'
//   with detail {liquidityUsd:19000, threshold:20000, checks:2}; streak survives closing and reopening the database file
// finishSweep('active') zeroes the volume of an unseen pool that had volume 40 -> memecoin becomes dust, no event
// finishSweep at now = last_active_at + 30 days + 1 s -> 'faded' event; a later volume of 5 -> 'revived'
// 1% rule: liquidity 3000 -> 3020 writes no observation; 3000 -> 3040 writes one
// hostile name (Review Focus 3): baseName "x'); DROP TABLE pools;--<script>" is stored verbatim and count(pools) is unchanged
// relinkUnlisted: after inserting company_tokens(Q1 -> 'tesla'), memecoin M1 moves to company 'tesla' and 'unlisted:Q1' is deleted; returns 1
```

- [ ] **Step 2:** Run; expect failure.
- [ ] **Step 3:** Implement with prepared statements only.
- [ ] **Step 4:** Run; expect pass.
- [ ] **Step 5:** Commit `feat(recorder): pool ingestion, tiers, events with reasons`; pull request; merge when green.

### Task 7: Companies and stock markets

**Files:**
- Create: `recorder/src/rwa.ts`
- Test: `recorder/test/rwa.test.ts`

**Interfaces:**
- Consumes: `CgClient`, `Db`, `relinkUnlisted`.
- Produces:

```ts
export function refreshCompanies(cg: CgClient, db: Db, o: { now: number; full: boolean; delayMs?: number }): Promise<{ companies: number; solanaTokens: number }>;
export function refreshMarkets(cg: CgClient, db: Db, now: number): Promise<number>;   // rows updated
```

`refreshCompanies`: `GET /rwas/list`; upsert every entry; then `GET /rwas/{id}?tokens=true` for each id whose `tokens_fetched_at` is null, or for all when `full`; store each token that has `platforms.solana` in `company_tokens` with its `issuer_details`; set `has_solana`; pause `delayMs` (default 130) between calls; a failed id is skipped and retried next run; finish with `relinkUnlisted`. `refreshMarkets`: `GET /rwas/markets?per_page=250&page=N` until an empty page; update price, market cap and volume from `tokenized_market_data`.

- [ ] **Step 1: Write the failing test** with a fake client serving the fixtures:

```ts
expect(await refreshCompanies(cg, db, {now:T, full:false, delayMs:0})).toEqual({companies:6, solanaTokens:2}); // nvidia: xStocks + Ondo
expect(tokens(db,'nvidia').map(t=>t.issuer_name).sort()).toEqual(['Ondo Finance','xStocks']);
expect(calls.filter(p=>p.startsWith('/rwas/')).length).toBe(1 + 6);
await refreshCompanies(cg, db, {now:T+1, full:false, delayMs:0}); expect(newDetailCalls).toBe(0);   // nothing new
// an id whose detail call rejects is left with tokens_fetched_at null and does not stop the others
expect(await refreshMarkets(cg, db, T)).toBe(5); expect(company(db,'nvidia').price_usd).toBeGreaterThan(0);
// a markets row with tokenized_market_data null leaves the company's fields null, not 0
```

- [ ] **Step 2:** Run; expect failure. **Step 3:** Implement. **Step 4:** Run; expect pass.
- [ ] **Step 5:** Commit `feat(recorder): company list, Solana tokens, stock markets`; pull request; merge when green.

### Task 8: Jobs, scheduler and the process

**Files:**
- Create: `recorder/src/jobs.ts`, `recorder/src/scheduler.ts`, `recorder/src/main.ts`, `recorder/src/status.ts`
- Modify: `recorder/package.json` (scripts `start`, `status`), root `package.json` (`recorder`, `recorder:status`)
- Test: `recorder/test/jobs.test.ts`, `recorder/test/scheduler.test.ts`

**Interfaces:**
- Consumes: everything above.
- Produces:

```ts
export interface Job { name: JobName; everySec: number; run(now: number): Promise<void> }
export function buildJobs(cg: CgClient, db: Db): Job[];
export function createScheduler(o: { jobs: Job[]; governor: Governor; db: Db; now: () => number; log: (l: string) => void }):
  { tick(): Promise<'ok'|'ended'> };
```

Jobs and intervals: `newLaunches` 60 s (newest-first page 1; page 2 only if every row on page 1 was new; sweep `partial`); `mostActive` 60 s (volume-sorted pages 1–3; `partial`); `activeSweep` 1,800 s (volume-sorted pages until a page's last row has volume under 1, at most 400 pages; then `finishSweep('active')`); `fullSweep` 43,200 s (newest-first until an empty page, at most 2,000 pages; then `finishSweep('full')`); `stockMarkets` 900 s; `companyList` 86,400 s (`full` when the last full refresh in `meta` is over 7 days old). Sleep 150 ms between pages of a sweep.

Scheduler: last-run times live in `meta` (`job:<name>:last`). `tick` runs each job that is due and allowed, in the order `companyList` (only when it has never run), `newLaunches`, `mostActive`, `stockMarkets`, `activeSweep`, `fullSweep`, `companyList`. A job that is overdue by many intervals runs once. A job that throws is logged with its name and the error message and does not stop the others; its last-run time is still advanced. `AccessEndedError` writes `meta.recording_ended_at`, logs once, and `tick` returns `'ended'` from then on without calling the API.

`main.ts`: reads `SOLARSYSTEM_DB` (default `./data/solarsystem.db`), `SOLARSYSTEM_DAILY_CAP` (default 22000) and optional `--minutes N`; loads the key; loops `tick` every 5 seconds; exits cleanly on SIGTERM/SIGINT after the current job. `status.ts` prints: counts of pools, memecoins by tier, companies with a Solana token, planets, events by kind, calls today against the cap, each job's last run, the database file size, and `recording_ended_at` if set. Neither prints the key.

- [ ] **Step 1: Write the failing tests** (fake client, fake clock):

```ts
// jobs
// newLaunches fetches page 2 only when all 20 rows on page 1 were unknown pools
// activeSweep stops after the first page whose last row has volume24hUsd < 1, then zeroes unseen active pools
// fullSweep stops at the first empty page
// scheduler
await s.tick(); expect(ran).toEqual(['companyList','newLaunches','mostActive','stockMarkets','activeSweep','fullSweep']); // first ever tick
clock.advance(59); await s.tick(); expect(ran).toEqual([]);
clock.advance(1);  await s.tick(); expect(ran).toEqual(['newLaunches','mostActive']);
clock.advance(6*3600); await s.tick(); expect(count(ran,'newLaunches')).toBe(1); expect(count(ran,'activeSweep')).toBe(1); // sleep gap (Review Focus 4)
// after that gap a moon at 19,000 has streak 1, not more
// governor at 96% of cap: activeSweep and fullSweep are skipped, newLaunches and mostActive run
// a job that throws Error('boom') is logged as 'job mostActive failed: boom' and the next job still runs
// AccessEndedError: meta.recording_ended_at is set, tick returns 'ended', a later tick makes zero client calls
// restart: a new scheduler on the same database does not rerun jobs that are not yet due
```

- [ ] **Step 2:** Run; expect failure. **Step 3:** Implement. **Step 4:** Run `npm test`; expect all workspaces pass.
- [ ] **Step 5: Live check, 20 minutes.** Run `npm run recorder -- --minutes 20`, then `npm run recorder:status`. Expected: memecoins over 6,000; companies with a Solana token about 1,117; planets about 44; calls today between 2,300 and 3,200; no key in the output. Delete `./data/` afterwards.
- [ ] **Step 6:** Commit `feat(recorder): jobs, scheduler, process and status`; pull request; merge when green.

### Task 9: Infrastructure

**Files:**
- Create: `infra/package.json`, `infra/tsconfig.json`, `infra/cdk.json`, `infra/bin/app.ts`, `infra/lib/solarsystem-stack.ts`, `infra/lib/user-data.sh`, `infra/lib/recorder-start.sh`, `infra/lib/backup.sh`
- Test: `infra/test/stack.test.ts`

**Interfaces:**
- Produces: stack `SolarSystemStack`, environment-agnostic (no account id, no lookups). Context values: `recorderRef` (git ref to run, required), `repoUrl` (default the public HTTPS clone URL), `keyParamName` (default `/solarsystem/coingecko-api-key`). Outputs: `BucketName`, `InstanceId`.

Resources:
- S3 bucket: private, all public access blocked, encrypted, TLS enforced, retained on stack deletion; objects under `backups/` expire after 14 days.
- A VPC with one public subnet and no NAT gateway.
- Security group with **no ingress rules**; egress TCP 443 only.
- Instance: `t4g.small`, Amazon Linux 2023 ARM, IMDSv2 required, 8 GB root, plus a 10 GB gp3 data volume at `/var/lib/solarsystem`, encrypted, retained on deletion. No key pair.
- Role: `AmazonSSMManagedInstanceCore`; `ssm:GetParameter` on exactly that parameter's ARN; `kms:Decrypt` limited by `kms:ViaService` to SSM; `s3:PutObject` on `backups/*` and `data/*` of that bucket only.
- `user-data.sh`: creates user `solarsystem`; installs git, sqlite and Node 24 from the official nodejs.org arm64 tarball after verifying its SHA-256; clones `repoUrl` at `recorderRef` into `/opt/solarsystem`; `npm ci && npm run build`; installs `solarsystem-recorder.service` (runs as `solarsystem`, `Restart=always`, `ExecStart=recorder-start.sh`) and `solarsystem-backup.timer` (daily 03:00 UTC).
- `recorder-start.sh`: reads the key with `aws ssm get-parameter --with-decryption --query Parameter.Value --output text` into `COINGECKO_API_KEY` for the child process only (never to disk, never echoed, `set +x`), sets `SOLARSYSTEM_DB=/var/lib/solarsystem/solarsystem.db`, then `exec node`.
- `backup.sh`: `sqlite3 "$DB" ".backup /tmp/s.db"`, gzip, `aws s3 cp` to `backups/<UTC date>.db.gz`, remove the temp file.

- [ ] **Step 1: Write the failing test** with `aws-cdk-lib/assertions`:

```ts
t.resourceCountIs('AWS::EC2::Instance', 1);
t.hasResourceProperties('AWS::EC2::SecurityGroup', { SecurityGroupIngress: Match.absent() });
t.resourceCountIs('AWS::EC2::SecurityGroupIngress', 0);
t.hasResourceProperties('AWS::S3::Bucket', { PublicAccessBlockConfiguration: { BlockPublicAcls:true, BlockPublicPolicy:true, IgnorePublicAcls:true, RestrictPublicBuckets:true } });
t.hasResourceProperties('AWS::EC2::LaunchTemplate', Match.objectLike({ LaunchTemplateData: { MetadataOptions: { HttpTokens: 'required' } } })); // or the Instance equivalent
expect(instance.Properties.KeyName).toBeUndefined();
// no IAM statement combines Action 's3:*' or 'ssm:*' or '*' with Resource '*'
// every s3 statement's resources end with '/backups/*' or '/data/*'
const text = JSON.stringify(t.toJSON());
expect(text).not.toMatch(/CG-[A-Za-z0-9]{10,}/); expect(text).not.toMatch(/\b\d{12}\b/);
// user data contains 'sha256sum' and does not contain 'set -x' or 'echo $COINGECKO'
```

- [ ] **Step 2:** Run `npm test -w infra`; expect failure. **Step 3:** Implement. **Step 4:** Run tests and `npx cdk synth -c recorderRef=main > /dev/null`; expect pass and a clean synth. Run `shellcheck infra/lib/*.sh` if available.
- [ ] **Step 5:** Commit `feat(infra): private bucket and locked-down recorder instance`; pull request; merge when green.

### Task 10: Runbook and hand-over

**Files:**
- Create: `docs/runbook.md`
- Modify: `README.md` (how to run the recorder locally; link to the runbook)

- [ ] **Step 1:** Write the runbook. Each step gives the exact command and what the owner should see. Use placeholders such as `<bucket-name>`; no real identifiers. Sections:
  1. **Proving run on the Mac (about an hour).** `nvm use`, `npm ci`, `npm run build`, `npm run recorder -- --minutes 60`, `npm run recorder:status`, expected figures from Task 8 step 5, then delete `./data/`. Nothing is kept on the Mac.
  2. **Store the key.** `read -s CG && aws ssm put-parameter --region us-east-1 --name /solarsystem/coingecko-api-key --type SecureString --value "$CG" && unset CG`, so the key never enters shell history.
  3. **First deploy.** `npx cdk bootstrap`, `npx cdk diff -c recorderRef=<tag>` (read what will be created), `npx cdk deploy -c recorderRef=<tag>`. Expected cost about $15 a month.
  4. **Check it.** `aws ssm start-session --target <instance-id>`, `systemctl status solarsystem-recorder`, `sudo -u solarsystem npm run recorder:status`, `journalctl -u solarsystem-recorder -n 50`.
  5. **Update the recorder** to a new tag; **roll back** to the previous tag.
  6. **Fetch a backup**; **restore** one.
  7. **Tear down**, and what is deliberately left behind (bucket, data volume).
  8. **If a secret or personal detail is ever pushed:** rotate the key first, then tell the agents to stop.
- [ ] **Step 2:** Run `npm run check:sensitive`; expect 0 findings.
- [ ] **Step 3:** Commit `docs: recorder runbook`; pull request; merge when green. Tag the merge commit `recorder-v1`.
- [ ] **Step 4:** Stop and tell the owner: plan 1 is ready for the proving run and first deploy with `recorderRef=recorder-v1`. Report the test count, the 20-minute live-check figures, and anything that differed from the spec.
