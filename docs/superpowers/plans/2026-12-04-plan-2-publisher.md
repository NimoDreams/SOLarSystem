# Plan 2: Publisher and the public address — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every minute, the recorded state is published as JSON files that anyone can fetch over HTTPS from a CloudFront address, and the owner is emailed if publishing or recording stops.

**Architecture:** A second long-running Node process, the publisher, opens the recorder's SQLite file read-only, builds the files of design section 8.2 and puts them in the bucket's `data/v1/` prefix. It never holds the CoinGecko key. CloudFront serves `data/` and a placeholder `site/` from the private bucket. The publisher reports two CloudWatch metrics, and two alarms notify an SNS topic.

**Tech Stack:** as plan 1, plus `@aws-sdk/client-s3`, `@aws-sdk/client-cloudwatch`, CloudFront, SNS, CloudWatch, Docker (rehearsal only).

**Spec:** `docs/superpowers/specs/2026-12-03-solarsystem-design.md` (sections 5, 6a, 8.2, 8.4, 9, 9.1, 10, 11 step 2). Plan 1's ledger notes for plan 2 are folded into the tasks below.

**This is plan 2 of 6.** Done when `meta.json` on the CloudFront address updates every minute. Release tag: `recorder-v4`.

## Decisions this plan makes (calls, not in the approved design)

1. **The publisher is its own process and systemd unit**, not a recorder job. Recorder jobs run one at a time and a sweep takes 5 to 8 minutes, so a job could not publish every minute. It also means the process that writes public files has no API key at all.
2. **Replay files (`replay/...`) move to plan 5.** They are derived from `events` and `observations`, which the recorder already stores, so nothing is lost by building them with the replay itself.
3. **Table chunks are published under a versioned path**, `tables/<version>/memecoins-<n>.json`, with `meta.json` naming the current version. A reader can never mix chunks from two runs. Old versions expire after 2 days.
4. **Planet history for heat lives in a small second database**, `publisher.db`, on the data volume: one sample per planet per hour. It is not backed up; losing it resets "usual activity" to the days since.
5. **Two alarms, not one.** The design's single alarm assumed the recorder wrote `meta.json`. Now that the publisher does, one alarm covers "nothing published for 10 minutes" and a second covers "the recorder made no API call for 15 minutes".
6. **No custom domain yet.** The owner has none; the stack outputs the `cloudfront.net` address.
7. **Logs to CloudWatch (Task 8) is separable.** Nothing else depends on it. If its rehearsal cannot be made to pass in two fix rounds, park it in the ledger and ship the rest.

## Global Constraints

- Node 24. Every shell: `source ~/.nvm/nvm.sh && nvm use` first. The default shell Node is 21 and breaks `better-sqlite3`.
- Never in any file, commit message, branch name, pull request or fixture: keys or tokens; the owner's real name, email or usernames; `/Users/...` paths; AWS account ids, instance ids, IP addresses, real bucket names or the real CloudFront address; anything copied from `../`. Run `npm run check:sensitive` before every commit. If something sensitive is pushed, stop all work and tell the owner.
- The repo is public. Branch `feat/p2-<task>`; one pull request per task; merge with `gh pr merge --squash` only when CI is green and an independent review has approved. Never push to `main`. Commit identity is the repo's no-reply address; check `git config user.email` and never change it.
- Agents never run `aws` or `cdk deploy` and hold no AWS credentials. `cdk synth` and CDK unit tests are allowed. The owner runs every deploy and every command on the server.
- The publisher must not import `recorder/src/cg.ts` or `recorder/src/env.ts`, must not read `COINGECKO_API_KEY`, and makes no request to CoinGecko.
- The publisher never writes to the recorder's database. It opens it read-only.
- **A running server exists.** First boot never runs again on it. Anything a server needs beyond what plan 1 installed must be installed, idempotently, by `solarsystem-update`. `infra/lib/user-data.sh` may gain the same step for future servers.
- **These CloudFormation logical ids must not change** (a change replaces the resource): `Bucket83908E77`, `DataVolume175940C2`, `InstanceC1063A87`, `DataVolumeAttachment`, `InstanceRole3CCE2F1D`, `Vpc8378EB38`, `InstanceSg4966687D`. The instance's image, type, subnet and block devices must not change either.
- Test sources and documents never contain raw control, bidi or zero-width characters: write them as `\u` escapes.
- Published text is untrusted: every name and symbol passes through `publishText` (Task 1). No published file contains HTML built from API text.
- All timestamps are integer Unix seconds, UTC. Money is USD as a JS number. Thresholds are never written as literals outside `shared/src/rules.ts`.
- Tests never call the network or AWS. S3 and CloudWatch are reached only through injected functions.
- Cache lifetimes (design 8.2), as `Cache-Control: public, max-age=<n>`: `meta.json` 15, `system.json` 30, `arrivals.json` 15, `planets/*` 30, `tables/<version>/*` 86400.

## Review Focus

1. The publisher starts before the recorder has ever run, or while the database is missing, empty or mid-write: it publishes nothing wrong, exits or waits cleanly, and never creates or alters the recorder's database. (Tasks 2, 5)
2. A memecoin is relinked between two cycles, so its events are re-parented and old event ids vanish: `arrivals.json` is rebuilt from scratch and shows each event once. (Task 3)
3. A token name holds bidi overrides, zero-width characters, a lone surrogate, control characters or is empty: the published value is inert text or `null`, and the JSON parses. (Tasks 1, 3)
4. An upload fails half-way through a cycle: `meta.json` is not written for that cycle, so it never names a version of a file that is not in the bucket; the next cycle retries the failed file. (Task 5)
5. The stack is deployed over the running one: no listed logical id changes, the bucket policy lets CloudFront read `site/*` and `data/*` only, and `backups/*` is unreachable by any path through the distribution. (Task 6)

---

### Task 1: The published data contract

**Files:**
- Create: `shared/src/published.ts`, `recorder/src/publish/text.ts`
- Modify: `shared/src/index.ts` (export `./published.js`)
- Test: `shared/test/published.test.ts`, `recorder/test/publish-text.test.ts`

**Interfaces:**
- Produces (all exported from `@solarsystem/shared`):

```ts
export const PUBLISHED_VERSION = 1;
export const DATA_PREFIX = 'data/v1/';
export const TIER_CODES = { moon: 0, asteroid: 1, dust: 2, faded: 3 } as const;
export const TABLE_CHUNK_ROWS = 2000;
export const ARRIVALS_LIMIT = 200;
export const CACHE_SECONDS = { meta: 15, system: 30, arrivals: 15, planet: 30, table: 86400 } as const;
export const keys = {
  meta: 'meta.json', system: 'system.json', arrivals: 'arrivals.json',
  planet: (companyId: string) => string,            // `planets/${encodeURIComponent(companyId)}.json`
  table: (version: number, chunk: number) => string, // `tables/${version}/memecoins-${chunk}.json`
};

export interface MetaFile {
  version: 1; generatedAt: number;
  state: 'live' | 'paused' | 'ended';       // paused: access refused, still probing
  recordingStartedAt: number | null;        // MIN(pools.first_seen_at)
  recordingEndedAt: number | null;
  lastRecordedAt: number | null;            // latest job success
  counts: { pools: number; companies: number; planets: number; stars: number;
            memecoins: Record<Tier, number> };
  rules: Record<RuleId, number>;            // the values the recorder ran with
  files: { system: string; arrivals: string; planets: Record<string, string>;
           tables: { version: number; chunks: number } | null };   // strings are content hashes
}
export interface Issuer { id: string; name: string | null; mints: string[] }
/** [mint, tier code, first pool created at, liquidity USD, 24h volume USD]; USD rounded to whole dollars. */
export type Body = [string, 0 | 1 | 2, number | null, number, number];
export interface PlanetEntry {
  becamePlanetAt: number | null;
  liquidityUsd: number; volume24hUsd: number; launches24h: number;
  avgDailyVolume7dUsd: number; usualActivityUsd: number; daysRecorded: number;
  counts: Record<Tier, number>;
  bodies: Body[];                           // non-faded, by first pool created at, then mint
}
export interface CompanyEntry {
  id: string; symbol: string | null; name: string | null;
  kind: 'planet' | 'star'; unlisted: boolean; issuers: Issuer[];
  priceUsd: number | null; marketCapUsd: number | null; volumeUsd: number | null;
  marketsUpdatedAt: number | null; planet?: PlanetEntry;
}
export interface SystemFile { version: 1; companies: CompanyEntry[] }   // by id
export interface MemecoinRow {
  mint: string; name: string | null; symbol: string | null; originDex: string | null;
  tier: Tier; tierSince: number; firstPoolCreatedAt: number | null; lastActiveAt: number | null;
  liquidityUsd: number | null; volume24hUsd: number | null; priceUsd: number | null;
  lowSince: number | null;                  // a moon under the demotion bar: when it first dropped
  poolCount: number; topPool: string | null; // address of the deepest pool
}
export interface PlanetFile { version: 1; companyId: string; memecoins: MemecoinRow[] }
export interface TableRow extends MemecoinRow { companyId: string }
export interface TableChunk { version: 1; tableVersion: number; chunk: number; chunks: number; rows: TableRow[] }
export interface ArrivalEvent {
  at: number; kind: string; mint: string; companyId: string;
  symbol: string | null; name: string | null; originDex: string | null;
  ruleId: string | null; detail: Record<string, number>;
}
export interface ArrivalsFile { version: 1; events: ArrivalEvent[] }
```

- Produces (recorder): `publishText(s: unknown, max = 80): string | null` in `recorder/src/publish/text.ts`.

- [ ] **Step 1: Write the failing tests.**

```ts
// shared/test/published.test.ts
expect(keys.planet('nvidia')).toBe('planets/nvidia.json');
expect(keys.planet('a/b ?')).toBe('planets/a%2Fb%20%3F.json');
expect(keys.table(1764871200, 3)).toBe('tables/1764871200/memecoins-3.json');
expect(Object.keys(TIER_CODES)).toEqual(['moon', 'asteroid', 'dust', 'faded']);
expect(CACHE_SECONDS).toEqual({ meta: 15, system: 30, arrivals: 15, planet: 30, table: 86400 });

// recorder/test/publish-text.test.ts
expect(publishText('  Meme Coin ')).toBe('Meme Coin');
expect(publishText('')).toBeNull();
expect(publishText('   ')).toBeNull();
expect(publishText(null)).toBeNull();
expect(publishText(42)).toBeNull();
expect(publishText('a\u202Eb\u200Bc\u2066d\uFEFFe')).toBe('abcde');      // bidi and zero-width removed
expect(publishText('a\u0000b\u0007c\nd')).toBe('abc d');                 // controls removed, newline to space
expect(publishText('x\uD800y')).toBe('xy');                              // lone surrogate removed
expect(publishText('😀ok')).toBe('😀ok');                                // real pairs kept
expect(publishText('<b onload=x>')).toBe('<b onload=x>');                // text stays text; never interpreted
expect([...publishText('é'.repeat(200))!].length).toBe(80);              // capped by code point
expect(JSON.parse(JSON.stringify(publishText('\u2028"\\')))).toBe('"\\'); // line separators removed
```

- [ ] **Step 2:** Run both; expect failures for missing modules.
- [ ] **Step 3:** Implement. `publishText` removes: C0 and C1 controls (tab and newline become one space), U+200B to U+200F, U+202A to U+202E, U+2060 to U+2069, U+FEFF, U+2028, U+2029, lone surrogates; collapses runs of spaces; trims; caps by code point; returns `null` when nothing is left.
- [ ] **Step 4:** `npm run build && npm test`; all pass.
- [ ] **Step 5:** Commit, pull request, review, merge.

### Task 2: Read-only snapshot of the recorder database

**Files:**
- Create: `recorder/src/publish/snapshot.ts`
- Modify: `recorder/src/db.ts` (add `openDbReadOnly`), `recorder/src/scheduler.ts` (export the three meta key names it already uses)
- Test: `recorder/test/publish-snapshot.test.ts`

**Interfaces:**
- Consumes: `openDb`, `ingestPools`, `refreshCompanies` (tests build databases with them); `getMeta`.
- Produces:

```ts
// db.ts
/** Opens an existing database for reading only. Throws if the file is missing, or was written by a newer recorder. Never creates or alters anything. */
export function openDbReadOnly(path: string): Db;

// snapshot.ts
export interface Snapshot {
  takenAt: number;
  state: 'live' | 'paused' | 'ended';
  recordingStartedAt: number | null; recordingEndedAt: number | null; lastRecordedAt: number | null;
  poolCount: number;
  apiCallsTotal: number;                        // SUM(api_calls.calls), the recorder's sign of life
  companies: Array<{ id: string; symbol: string | null; name: string | null; unlisted: boolean; hasSolana: boolean;
                     priceUsd: number | null; marketCapUsd: number | null; volumeUsd: number | null; marketsUpdatedAt: number | null }>;
  tokens: Array<{ mint: string; companyId: string; issuerId: string | null; issuerName: string | null }>;
  memecoins: Array<{ mint: string; companyId: string; name: string | null; symbol: string | null; originDex: string | null;
                     tier: Tier; tierSince: number; firstPoolCreatedAt: number | null; lastActiveAt: number | null;
                     liquidityUsd: number | null; volume24hUsd: number | null; priceUsd: number | null;
                     lowLiquidityStreak: number; lowSince: number | null; poolCount: number; topPool: string | null }>;
  becamePlanetAt: Map<string, number>;          // company id -> its star_to_planet event time
  launches24h: Map<string, number>;             // company id -> launch events with at > takenAt - 86400
  latestEvents: Array<{ at: number; kind: string; mint: string; companyId: string; ruleId: string | null; detailJson: string | null }>;
}
/** Reads everything in one read transaction, so the snapshot is one consistent moment. */
export function takeSnapshot(db: Db, now: number): Snapshot;
```

- `state`: `ended` when `recording_ended_at` is set; else `paused` when `access_refused_since` is set; else `live`.
- `lastRecordedAt`: the largest `job:<name>:last` over the six jobs.
- `poolCount` and `topPool` per memecoin come from `pools` grouped by `(base_mint, quote_mint)` joined through `company_tokens`; a memecoin under an unlisted stand-in matches by the stand-in's quote mint the way `ingest.ts` does. Read `ingest.ts` for the exact join and reuse its rule; do not invent a second one.
- `latestEvents`: `ORDER BY at DESC, id DESC LIMIT 200` (`ARRIVALS_LIMIT`), read fresh each time.

- [ ] **Step 1: Write the failing tests.**

```ts
it('openDbReadOnly refuses a missing file and creates nothing', () => {
  expect(() => openDbReadOnly(join(dir, 'none.db'))).toThrow();
  expect(existsSync(join(dir, 'none.db'))).toBe(false);
});
it('openDbReadOnly cannot write', () => {
  openDb(file).close();
  const ro = openDbReadOnly(file);
  expect(() => ro.prepare("INSERT INTO meta (key, value) VALUES ('x','1')").run()).toThrow(/readonly/i);
});
it('openDbReadOnly refuses a database from a newer recorder', () => { /* set schema_version 99 with a raw connection; expect throw /newer/ */ });
it('reads while the recorder holds the database open and keeps writing', () => {
  const rw = openDb(file); ingestPools(rw, [pool()], { now: T, sweep: 'partial' });
  const ro = openDbReadOnly(file);
  expect(takeSnapshot(ro, T + 1).memecoins).toHaveLength(1);
  ingestPools(rw, [pool({ address: 'P2', baseMint: 'M2' })], { now: T + 2, sweep: 'partial' });
  expect(takeSnapshot(ro, T + 3).memecoins).toHaveLength(2);
});
it('an empty database gives an empty snapshot in state live', () => {
  expect(takeSnapshot(ro, T)).toMatchObject({ state: 'live', recordingStartedAt: null, poolCount: 0, companies: [], memecoins: [], latestEvents: [] });
});
it('reports paused and ended from the scheduler keys', () => { /* setMeta access_refused_since -> 'paused'; recording_ended_at -> 'ended' with recordingEndedAt */ });
it('gives each memecoin its pool count and deepest pool', () => {
  // two pools for M1 against Q1: P1 liquidity 3000, P2 liquidity 9000
  expect(snap.memecoins[0]).toMatchObject({ poolCount: 2, topPool: 'P2' });
});
it('lowSince is set only for a moon with a low streak', () => { /* moon read at 60000 then 24000: lowSince = time of the low reading; an asteroid: null */ });
it('counts launches in the last 24 hours per company and finds becamePlanetAt', () => { /* launches at T-90000 and T-100: launches24h.get(company) === 1 */ });
it('returns at most 200 events, newest first, ties by id descending', () => { /* 250 launches */ });
it('20,000 memecoins are read in under 2 seconds', () => { /* synthetic, as plan 1's performance test builds them */ });
```

- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Implement `openDbReadOnly` with `new Database(path, { readonly: true, fileMustExist: true })` and the same newer-version refusal as `openDb`. Implement `takeSnapshot` inside `db.transaction(...)`.
- [ ] **Step 4:** `npm test`; all pass, including every plan 1 test.
- [ ] **Step 5:** Commit, pull request, review, merge.

### Task 3: Build the files

**Files:**
- Create: `recorder/src/publish/build.ts`
- Test: `recorder/test/publish-build.test.ts`

**Interfaces:**
- Consumes: `Snapshot` (Task 2); the types, `keys`, `TIER_CODES`, `TABLE_CHUNK_ROWS` (Task 1); `publishText`; `RULES`.
- Produces (pure functions, no I/O, no clock):

```ts
export interface PlanetNorm { avgDailyVolume7dUsd: number; usualActivityUsd: number; daysRecorded: number }
export function buildSystem(s: Snapshot, norms: Map<string, PlanetNorm>): SystemFile;
export function buildPlanets(s: Snapshot): Map<string, PlanetFile>;       // company id -> file, planets only
export function buildArrivals(s: Snapshot): ArrivalsFile;
export function buildTables(s: Snapshot, tableVersion: number): TableChunk[];
export function buildMeta(s: Snapshot, files: MetaFile['files']): MetaFile;
/** Canonical bytes of a file: JSON with no whitespace. */
export function encode(file: unknown): Buffer;
/** First 16 hex characters of the SHA-256 of the bytes. */
export function contentHash(bytes: Buffer): string;
```

Rules the builders follow:
- A company is in `system.json` when it has at least one memecoin (`kind: 'planet'`, unlisted stand-ins included with `unlisted: true`) or when `hasSolana` and not unlisted (`kind: 'star'`). Others are left out.
- `issuers`: the company's tokens grouped by `issuerId` (a missing id groups under `"unknown"`), sorted by id, mints sorted.
- Planet sums (`liquidityUsd`, `volume24hUsd`) and `bodies` cover non-faded memecoins; `counts` covers all four tiers. A planet with no entry in `norms` gets `{ avgDailyVolume7dUsd: its current volume, usualActivityUsd: its current activity, daysRecorded: 0 }`, using `activity()` from `shared`.
- `system.json`, `planets/*` and `arrivals.json` carry no generated-at time, so identical data gives identical bytes. Only `meta.json` carries `generatedAt` (= `s.takenAt`).
- Every `name`, `symbol` and `originDex`, of companies, issuers and memecoins alike, goes through `publishText`. Non-finite numbers become `null` (or `0` inside `Body`).
- `detail` in an arrival: the parsed `detailJson`, keeping only finite numbers; invalid JSON gives `{}`.
- `buildTables`: every memecoin, faded included, ordered by `(companyId, mint)`, `TABLE_CHUNK_ROWS` per chunk; zero memecoins gives one empty chunk.
- `MetaFile.rules`: `id -> value` for every entry of `RULES`.

- [ ] **Step 1: Write the failing tests.** Build snapshots by hand (plain objects), not through a database.

```ts
it('classifies planets and stars and leaves out companies with no Solana token and no memecoin', ...);
it('an unlisted stand-in with a memecoin is a planet with unlisted true', ...);
it('groups issuers, sorted, and puts a missing issuer under "unknown"', ...);
it('bodies exclude faded, are ordered by creation time then mint, and round USD', () => {
  expect(planet.bodies).toEqual([['M1', 0, 100, 60001, 12], ['M2', 2, 200, 3000, 0]]);   // from 60000.6 and 12.4
  expect(planet.counts).toEqual({ moon: 1, asteroid: 0, dust: 1, faded: 1 });
});
it('uses the norm when given and the current values when not', ...);
it('identical snapshots give identical bytes for system, planets and arrivals, whatever takenAt is', () => {
  expect(encode(buildSystem(a, norms)).equals(encode(buildSystem({ ...a, takenAt: a.takenAt + 60 }, norms)))).toBe(true);
});
it('sanitises every text field', () => { /* a name with \u202E and a symbol '' -> cleaned and null, and a company name with the same; assert in system (company name and symbol, issuer name), planets, tables and arrivals */ });
it('arrivals keep the snapshot order, attach symbol, name and origin from the memecoin, and survive bad detail JSON', ...);
it('an arrival whose memecoin is gone still appears, with null name and symbol', ...);
it('tables include faded, chunk at 2,000 rows, and number chunks from 0', () => {
  const chunks = buildTables(snapshotWith(4500), 7);
  expect(chunks.map((c) => [c.chunk, c.chunks, c.rows.length, c.tableVersion])).toEqual([[0, 3, 2000, 7], [1, 3, 2000, 7], [2, 3, 500, 7]]);
});
it('meta carries counts, state, the rule values and the file hashes it was given', () => {
  expect(meta.rules.moonLiquidityUsd).toBe(RULES.moonLiquidityUsd.value);
});
it('no builder output contains NaN, Infinity or undefined', () => { /* JSON.parse(encode(x)) deep-equals x for each file built from a snapshot seeded with NaN and Infinity */ });
it('size: 20,000 bodies on 60 planets give a system.json under 2.5 MB and planets files under 1.5 MB each', ...);
it('contentHash is 16 lowercase hex characters and changes with the bytes', ...);
```

- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test`; all pass.
- [ ] **Step 5:** Commit, pull request, review, merge.

### Task 4: Planet history for "usual activity"

**Files:**
- Create: `recorder/src/publish/samples.ts`
- Test: `recorder/test/publish-samples.test.ts`

**Interfaces:**
- Consumes: `Snapshot`; `activity()` and `RULES.normDays` from `shared`; `PlanetNorm` (Task 3).
- Produces:

```ts
export interface SampleStore {
  /** Stores one sample per planet for the hour containing snapshot.takenAt, once per hour. Returns whether it wrote. */
  record(s: Snapshot): boolean;
  /** Per planet: mean 24h volume and mean activity over samples in the trailing RULES.normDays days, and the days covered (0 to normDays, one decimal). */
  norms(now: number): Map<string, PlanetNorm>;
  close(): void;
}
/** Opens or creates the publisher's own database (WAL). */
export function openSampleStore(path: string): SampleStore;
```

- One table: `planet_samples (company_id TEXT, hour INTEGER, volume_24h_usd REAL, launches_24h INTEGER, liquidity_usd REAL, PRIMARY KEY (company_id, hour))`, `hour = floor(takenAt / 3600) * 3600`. `record` deletes samples older than 30 days.
- `daysRecorded` = (newest sample hour − oldest sample hour within the window + 3600) / 86400, one decimal, capped at `normDays`.

- [ ] **Step 1: Write the failing tests.**

```ts
it('writes one sample per planet per hour and not again within the hour', () => {
  expect(store.record(snapAt(T))).toBe(true);
  expect(store.record(snapAt(T + 600))).toBe(false);
  expect(store.record(snapAt(T + 3600))).toBe(true);
});
it('norms average the trailing 7 days only', () => {
  // hourly samples: volume 1000 for hours 0..23 nine days ago, volume 5000 for the last 24 hours
  expect(norms.get('c')!.avgDailyVolume7dUsd).toBe(5000);
});
it('usual activity adds the launch value', () => { /* volume 1000, launches 3 -> 1000 + 3 * RULES.heatLaunchUsd.value */ });
it('daysRecorded grows from 0.0 to 7 and stops', ...);
it('a planet with no samples has no norm', ...);
it('survives reopening, and drops samples older than 30 days', ...);
it('a company id with quotes or SQL in it is stored and read back', ...);
```

- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Implement with `better-sqlite3` and prepared statements only.
- [ ] **Step 4:** `npm test`; all pass.
- [ ] **Step 5:** Commit, pull request, review, merge.

### Task 5: Sinks, the cycle and the publisher process

**Files:**
- Create: `recorder/src/publish/sink.ts`, `recorder/src/publish/heartbeat.ts`, `recorder/src/publish/cycle.ts`, `recorder/src/publish.ts` (the process)
- Modify: `.github/workflows/ci.yml` (audit step, see Step 5), `recorder/package.json` (dependencies `@aws-sdk/client-s3`, `@aws-sdk/client-cloudwatch`; script `publish`), root `package.json` (script `publisher`: `node recorder/dist/publish.js`), `.gitignore` (anchor `/data/` and add `/published/`), `README.md` (how to run the publisher locally)
- Test: `recorder/test/publish-sink.test.ts`, `recorder/test/publish-cycle.test.ts`, `recorder/test/publish-process.test.ts`

**Interfaces:**
- Consumes: Tasks 1 to 4.
- Produces:

```ts
// sink.ts
export interface Sink { put(key: string, body: Buffer, cacheSeconds: number): Promise<void> }
/** Writes <root>/<DATA_PREFIX><key> as plain JSON, through a temporary file and a rename. */
export function dirSink(root: string): Sink;
/** Puts <DATA_PREFIX><key> gzipped, with ContentType application/json, ContentEncoding gzip and CacheControl "public, max-age=<n>". */
export function s3Sink(o: { bucket: string; send: (input: { Bucket: string; Key: string; Body: Buffer; ContentType: string; ContentEncoding: string; CacheControl: string }) => Promise<unknown> }): Sink;

// heartbeat.ts
export interface Heartbeat { report(m: { publishedOk: 0 | 1; recorderIdleSec: number }): Promise<void> }
export const noHeartbeat: Heartbeat;
/** Namespace "SOLarSystem", metrics "PublishedOk" (Count) and "RecorderIdleSec" (Seconds), no dimensions. */
export function cloudWatchHeartbeat(send: (input: { Namespace: string; MetricData: Array<{ MetricName: string; Value: number; Unit: string; Timestamp: Date }> }) => Promise<unknown>): Heartbeat;

// cycle.ts
export interface Publisher { cycle(now: number): Promise<{ written: string[]; skipped: number }> }
export function createPublisher(o: {
  db: Db; samples: SampleStore; sink: Sink; heartbeat: Heartbeat; log: (line: string) => void;
  tablesEverySec?: number;   // default 1800
}): Publisher;
```

How a cycle behaves:
- Take a snapshot; `samples.record`; build `system`, `arrivals`, every planet file; hash each. Put only files whose hash differs from the last hash this process put successfully for that key. Every 1,800 s (and on the first cycle) build tables with `tableVersion = now` and put every chunk. Put `meta.json` last, always.
- If any put before `meta.json` fails, the cycle throws: `meta.json` is not written, the failed key's remembered hash is unchanged, and `heartbeat.report({ publishedOk: 0, ... })` is sent. The next cycle retries.
- `files.tables` in `meta.json` is the last table version whose chunks were all put, or `null`.
- `recorderIdleSec`: seconds since `snapshot.apiCallsTotal` or `snapshot.lastRecordedAt` last differed from the previous cycle's (0 on the first cycle).
- A failing `heartbeat.report` is logged and never fails the cycle.
- One log line per cycle: `published <n> files, <m> unchanged, <ms> ms`. No file contents, no bucket name.

The process (`publish.ts`):
- `publisher [--once]`. Environment: `SOLARSYSTEM_DB` (default as the recorder's `resolveDbPath`), exactly one of `SOLARSYSTEM_PUBLISH_DIR` or `SOLARSYSTEM_PUBLISH_BUCKET` (neither or both: usage error, exit 2), `SOLARSYSTEM_PUBLISHER_DB` (default: `publisher.db` beside the recorder database).
- If the recorder database does not exist yet, log once and retry every 30 s (with `--once`: exit 1).
- Runs a cycle every 60 s, measured start to start; a cycle that throws is logged with its message and the loop continues. SIGTERM and SIGINT finish the current put and exit 0.
- With a bucket, the S3 and CloudWatch clients use the default credential chain and `AWS_DEFAULT_REGION`. With a directory, `noHeartbeat`.

- [ ] **Step 1: Write the failing tests.**

```ts
// publish-sink.test.ts
it('dirSink writes plain JSON under data/v1/ and leaves no temporary file', ...);
it('dirSink refuses a key that escapes the root', () => expect(sink.put('../x.json', b, 1)).rejects.toThrow());
it('s3Sink gzips and sets the three headers', async () => {
  await s3Sink({ bucket: 'b', send }).put('meta.json', Buffer.from('{"a":1}'), 15);
  expect(sent).toMatchObject({ Bucket: 'b', Key: 'data/v1/meta.json', ContentType: 'application/json', ContentEncoding: 'gzip', CacheControl: 'public, max-age=15' });
  expect(gunzipSync(sent.Body).toString()).toBe('{"a":1}');
});

// publish-cycle.test.ts (memory sink recording puts; real in-memory database filled through ingestPools)
it('the first cycle writes system, arrivals, every planet, the table chunks and meta last', ...);
it('a second cycle with no change writes meta.json only', ...);
it('a change to one memecoin rewrites its planet file, system.json and meta.json, and nothing else', ...);
it('meta.files hashes equal the hashes of the bytes that were put', ...);
it('tables are rebuilt after 1,800 s under a new version, and meta names the new version only once all chunks are in', ...);
it('a failed put of system.json: meta.json is not written, publishedOk 0 is reported, and the next cycle puts system.json again', ...);
it('a failed table chunk leaves meta naming the previous table version', ...);
it('a relink between cycles: arrivals show each event once (Review Focus 2)', ...);
it('recorderIdleSec is 0 while api calls grow and counts up when they stop', ...);
it('a throwing heartbeat does not fail the cycle', ...);
it('no put body, key or log line contains a planted key value or the header name', async () => {
  process.env.COINGECKO_API_KEY = 'CG-planted-key-0123456789';
  /* run two cycles */ for (const x of everythingWrittenAndLogged) { expect(x).not.toContain('CG-planted-key-0123456789'); expect(x.toLowerCase()).not.toContain('x-cg-pro-api-key'); }
});
it('the publisher sources never import the client or the key loader', () => {
  /* read recorder/src/publish.ts and recorder/src/publish/*.ts; no import of './cg', '../cg', './env', '../env'; no 'COINGECKO' */
});

// publish-process.test.ts (spawns node on the built dist, as plan 1's process test does)
it('--once with a directory writes the files and exits 0', ...);
it('--once with no database exits 1 and creates nothing', ...);
it('both or neither destination is a usage error, exit 2', ...);
it('does not create or change the recorder database file (same size and mtime, no new tables)', ...);
```

- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Implement. `publish.ts` is the only file that imports the AWS SDK; it adapts `client.send(new PutObjectCommand(input))` and `PutMetricDataCommand` to the injected `send` functions.
- [ ] **Step 4:** `npm run build && npm test`; all pass. Then run it for real against a copy of nothing: `SOLARSYSTEM_PUBLISH_DIR=./published npm run publisher -- --once` with no database must exit 1 cleanly.
- [ ] **Step 5:** Run `npm audit`; it must report 0. Add `- run: npm audit --audit-level=high` to `.github/workflows/ci.yml` after `npm ci` (design section 9 asks for it and plan 1 left it out). Commit, pull request, review, merge.

### Task 6: CloudFront, permissions and alarms

**Files:**
- Modify: `infra/lib/solarsystem-stack.ts`, `infra/README.md`
- Test: `infra/test/stack.test.ts`

**Interfaces:**
- Produces: stack outputs `SiteUrl` (the `https://...cloudfront.net` address), `DistributionId`, `AlarmTopicArn`; metric names as Task 5's heartbeat.

What the stack gains:
- **Distribution.** Price class 100, HTTP/2 and HTTP/3, IPv6, HTTPS only (redirect), minimum TLS 1.2 (2021 policy), default root object `index.html`, no logging. Origin: the existing bucket through origin access control. Default behaviour: origin path `/site`, GET and HEAD only, compression on. Behaviour `/data/*`: no origin path, GET and HEAD only, a cache policy with minimum TTL 0, default 30 s, maximum 86,400 s, no cookies, headers or query strings in the key. Error responses: 403 and 404 both answer 404 with a 10 s error TTL.
- **Response headers** on both behaviours: `Strict-Transport-Security: max-age=31536000`; `X-Content-Type-Options: nosniff`; `X-Frame-Options: DENY`; `Referrer-Policy: strict-origin-when-cross-origin`; `Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: https://assets.coingecko.com https://coin-images.coingecko.com; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`.
- **Bucket policy.** CloudFront may `s3:GetObject` on `site/*` and `data/*` only, conditioned on this distribution's ARN. If the CDK helper grants the whole bucket, build the origin access control and the statement by hand.
- **Lifecycle.** Add: earlier versions under `data/` expire after 1 day; current objects under `data/v1/tables/` expire after 2 days. Existing rules stay.
- **Instance role.** Add `cloudwatch:PutMetricData` on `*` with condition `cloudwatch:namespace = SOLarSystem`. Nothing else.
- **Alarms and topic.** One SNS topic, no subscription (the owner subscribes by hand; no email address enters the template). `PublishedOk`: Sum over 300 s, alarm when < 1 for 2 periods, missing data breaching. `RecorderIdleSec`: Maximum over 300 s, alarm when ≥ 900 for 2 periods, missing data breaching. Both notify the topic on alarm and on recovery.

- [ ] **Step 1: Write the failing tests** (CDK assertions on the synthesized template):

```ts
it('keeps the logical ids of everything that must not be replaced', () => {
  for (const id of ['Bucket83908E77', 'DataVolume175940C2', 'InstanceC1063A87', 'DataVolumeAttachment', 'InstanceRole3CCE2F1D', 'Vpc8378EB38', 'InstanceSg4966687D'])
    expect(Object.keys(json.Resources)).toContain(id);
});
it('does not change the instance properties that force replacement', () => { /* ImageId, InstanceType, SubnetId, BlockDeviceMappings, AvailabilityZone equal the values asserted in plan 1's tests */ });
it('has one distribution: HTTPS only, TLS 1.2, default root index.html, price class 100, no logging', ...);
it('default behaviour reads /site and /data/* reads the bucket root, both GET and HEAD only', ...);
it('the data cache policy has TTLs 0 / 30 / 86400 and an empty cache key', ...);
it('sends the five security headers with the exact CSP', ...);
it('lets CloudFront read site/* and data/* only, tied to this distribution', () => {
  /* every statement with principal cloudfront.amazonaws.com: Action s3:GetObject; Resources exactly [bucket/site/*, bucket/data/*]; Condition AWS:SourceArn refers to the distribution */
  /* no statement in the bucket policy names backups/ and none grants s3:GetObject on bucket/* */
});
it('the bucket is still private: public access fully blocked, TLS-only statement still present', ...);
it('adds the two lifecycle rules and keeps the four from plan 1', ...);
it('the role gains only PutMetricData limited to the SOLarSystem namespace', () => { /* the full action list equals plan 1's list plus cloudwatch:PutMetricData; still no s3:Get*, s3:List*, s3:Delete* */ });
it('has two alarms that treat missing data as breaching and notify one topic with no subscription', ...);
it('outputs SiteUrl, DistributionId and AlarmTopicArn, and no output or parameter holds an email address', ...);
```

- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Implement. Check the installed CDK version's types in `node_modules/aws-cdk-lib/aws-cloudfront*` for the origin access control API rather than writing it from memory.
- [ ] **Step 4:** `npm test`, then from `infra/`: `npx cdk synth -c recorderRef=main -c amiId=ami-0123456789abcdef0 --quiet` must succeed.
- [ ] **Step 5:** Commit, pull request, review, merge.

### Task 7: The publisher on the server, and a rehearsal

**Files:**
- Create: `infra/lib/publisher-start.sh`, `infra/lib/systemd/solarsystem-publisher.service`, `scripts/rehearse-server.sh`, `scripts/rehearse-in-container.sh`
- Modify: `infra/lib/update-recorder.sh`, `infra/lib/solarsystem-status.sh`, `infra/test/stack.test.ts`

**Interfaces:**
- Consumes: `recorder/dist/publish.js` (Task 5); `/etc/solarsystem/recorder.env`, which already holds `BACKUP_BUCKET`, `AWS_DEFAULT_REGION` and `SOLARSYSTEM_DB`.
- Produces: unit `solarsystem-publisher.service`; `npm run rehearse` (root script running `scripts/rehearse-server.sh`).

What changes:
- **`publisher-start.sh`**: `set -euo pipefail`; requires `BACKUP_BUCKET` and `SOLARSYSTEM_DB`; exports `SOLARSYSTEM_PUBLISH_BUCKET="$BACKUP_BUCKET"`; `exec node recorder/dist/publish.js`. It never calls `aws ssm` and never mentions the key.
- **The unit**: as `solarsystem-recorder.service` (same user, sandbox, `EnvironmentFile`, `ReadWritePaths=/var/lib/solarsystem`, `Restart=always`, `RestartSec=30`), `TimeoutStopSec=30`, `After=` and `Wants=network-online.target`. It does not depend on the recorder unit.
- **`update-recorder.sh`**:
  1. `SCRIPTS` gains the two new files; `install_units` installs the new unit.
  2. `switch_to` stops the publisher before the switch. After it: if the target has `recorder/dist/publish.js`, enable and start the publisher; otherwise stop and disable it. So a rollback to a release without a publisher leaves no crash-looping unit.
  3. **Self-update.** After the clone passes `check_files`, if the clone's `infra/lib/update-recorder.sh` differs from the running script, install the clone's copy to `/usr/local/sbin/solarsystem-update` and `exec` it with the same arguments, with `SOLARSYSTEM_UPDATE_REEXEC=1` set so it happens at most once. Reason: the script on the server today does not know the publisher unit, and without this the owner would have to run the update twice. The server's current script predates this, so for `recorder-v4` only, the runbook tells the owner to run the update twice.
- **`solarsystem-status.sh`**: also prints `Publisher:` with `systemctl is-active solarsystem-publisher`.
- **Rehearsal** (`npm run rehearse`), the lesson of 4 Dec: run the server's real commands before a release is tagged.
  - `rehearse-server.sh` (on the Mac): `shellcheck` every `infra/lib/*.sh` and both rehearsal scripts; `bash -n` each; then `docker run --rm --platform linux/arm64 -v "$PWD":/src:ro amazonlinux:2023 bash /src/scripts/rehearse-in-container.sh`. If `docker info` fails it prints "start Docker Desktop and run again" and exits 1.
  - `rehearse-in-container.sh`: installs the packages and the pinned Node exactly as `user-data.sh` does (it reads the package list and `NODE_VERSION` from that file, not a copy); creates the `solarsystem` user with uid 2400; copies `/src` to a build directory owned by that user; then runs the build with the environment and command taken from `update-recorder.sh` itself (parse its `-E NAME=value` flags and its `bash -c '...'` command; fail if either cannot be found), under `env -i`, as that user. Then, still as that user: `node recorder/dist/main.js --help` exits 0; `SOLARSYSTEM_PUBLISH_DIR=/tmp/out node recorder/dist/publish.js --once` against a database made by `node -e` with `openDb` exits 0 and writes `data/v1/meta.json`. Then `dnf install -y systemd` and `systemd-analyze verify` on each unit file (missing executables are reported as warnings there; only syntax errors fail). Ends with `REHEARSAL OK`.

- [ ] **Step 1: Write the failing tests** in `infra/test/stack.test.ts` (text assertions on the scripts, as plan 1's R40 tests do):

```ts
it('SCRIPTS lists the publisher start script and unit, and install_units installs the unit', ...);
it('switch_to stops the publisher before switching and starts it only when the target has publish.js', ...);
it('the self-update runs once: guarded by SOLARSYSTEM_UPDATE_REEXEC, after check_files, before the build', ...);
it('publisher-start.sh never fetches or names the key', () => { expect(src).not.toMatch(/ssm|COINGECKO|KEY_PARAM/); });
it('the publisher unit runs as solarsystem with the same sandbox lines as the recorder unit', ...);
it('the build still gives npm different user and global config files', ...);   // keep plan 1's assertion
it('the rehearsal reads the build environment from update-recorder.sh and the packages from user-data.sh', () => { /* no npm_config_ literal and no package name list in the rehearsal scripts */ });
```

- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Implement the scripts and unit.
- [ ] **Step 4:** `npm test`; then `npm run rehearse` must end with `REHEARSAL OK`. Paste its last 20 lines into the task report. If Docker is not running, stop and ask the owner to start it; do not skip the rehearsal.
- [ ] **Step 5:** Commit, pull request, review, merge.

### Task 8 (separable): Logs to CloudWatch

**Files:**
- Create: `infra/lib/systemd/solarsystem-logship.service`, `infra/lib/logrotate-solarsystem.conf`, `infra/lib/cloudwatch-agent.json`
- Modify: `infra/lib/solarsystem-stack.ts`, `infra/lib/update-recorder.sh`, `infra/lib/user-data.sh`, `scripts/rehearse-in-container.sh`, `infra/test/stack.test.ts`

What it adds:
- **Stack:** a log group named `/solarsystem/recorder`, retention one month. Role gains `logs:CreateLogStream`, `logs:PutLogEvents` and `logs:DescribeLogStreams` on that group only.
- **Server** (installed by `install_units`, so the existing server gets it from the update):
  - `dnf install -y amazon-cloudwatch-agent` when the package is missing (also added to `user-data.sh`'s package step).
  - `solarsystem-logship.service`: runs as root, `journalctl --follow --cursor-file=/var/log/solarsystem/cursor --output=short-iso --unit=solarsystem-recorder --unit=solarsystem-publisher --unit=solarsystem-backup`, with `StandardOutput=append:/var/log/solarsystem/services.log`, `Restart=always`. The journal stays as it is; every runbook command that reads it keeps working.
  - logrotate: `services.log`, `size 20M`, `rotate 3`, `copytruncate`, `missingok`.
  - Agent config: tail `services.log` into `/solarsystem/recorder`, stream `{instance_id}`; no metrics section. Loaded with `amazon-cloudwatch-agent-ctl -a fetch-config -m ec2 -c file:<path> -s`.
- The recorder and publisher already never log the key; this task adds no new log content.

- [ ] **Step 1: Write the failing tests:** the log group and its retention; the role's three new actions scoped to the group's ARN and nothing wider; `install_units` installs the three files and loads the agent config; the agent config names only `services.log` and has no `metrics` key.
- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Implement. Extend `rehearse-in-container.sh`: install the agent package; validate the JSON; `systemd-analyze verify` the new unit; run the agent's config translator on the file if the package provides one and fail on a rejected config.
- [ ] **Step 4:** `npm test` and `npm run rehearse`.
- [ ] **Step 5:** Commit, pull request, review, merge. If the rehearsal cannot pass in two fix rounds, revert this task's branch, record it in the ledger as parked, and continue with Task 9.

### Task 9: Placeholder page, runbook, design as built

**Files:**
- Create: `infra/site/index.html`, `infra/site/site.css`, `infra/site/status.js`
- Modify: `docs/runbook.md`, `docs/superpowers/specs/2026-12-03-solarsystem-design.md`, `README.md`, `infra/README.md`
- Test: `infra/test/site.test.ts`

**The placeholder page.** Static, no build step, no external request. Shows the name, "Data by CoinGecko API", the not-affiliated and not-advice lines from the README, and a status line filled by `status.js` from `/data/v1/meta.json`: "LIVE, updated <n> seconds ago", "Paused" or "Recording ended on <date>", with the counts. It refreshes every 30 s. It must work under Task 6's Content-Security-Policy: no inline script or style, `textContent` only.

**The runbook** gains a section "Publisher and public address (release recorder-v4)", in the existing style (exact command, what to expect, what to do if not), covering in order:
1. Preview and deploy with `-c recorderRef=recorder-v4` and the same `amiId`. The diff must add the distribution, policies, topic and alarms; modify the bucket (lifecycle), the bucket policy, the role policy and the instance (user data only: a stop and start, not a replacement); and replace or remove nothing in the logical-id list above. If it shows a replacement, stop and ask.
2. On the server: `sudo /usr/local/sbin/solarsystem-update recorder-v4`, **twice** this once, and why. Expect `active release: ...recorder-v4-...` and `Publisher: active` from `solarsystem-status`.
3. From the Mac: upload the placeholder with `aws s3 sync infra/site "s3://<bucket-name>/site/" --delete --cache-control "max-age=60"`.
4. Subscribe to the alarm topic with `aws sns subscribe --protocol email --topic-arn <AlarmTopicArn> --notification-endpoint <your email>` and confirm the email. Run it in the terminal only; never paste the address or the ARN anywhere public.
5. Checks: `curl -sI <SiteUrl>/data/v1/meta.json` shows `200`, `content-encoding: gzip`, `cache-control: public, max-age=15` and the five security headers; `curl -s --compressed <SiteUrl>/data/v1/meta.json` shows `generatedAt` moving forward when run twice two minutes apart; `curl -sI <SiteUrl>/backups/` and `<SiteUrl>/../backups/x` answer 404; the page loads in a browser and says LIVE; both alarms read `OK` in the console within 15 minutes (they start in alarm until the first metrics arrive: expect one alarm email and one recovery email).
6. Day to day: what each alarm email means and what to do; where the publisher's log is (`journalctl -u solarsystem-publisher`); that `publisher.db` is not backed up and why that is acceptable.
7. Rollback: `solarsystem-update --rollback <previous>` stops and disables the publisher; the public files stay as last written and the "nothing published" alarm fires, as intended.
8. Cost: update the monthly estimate with CloudFront (free tier at this traffic), S3 requests (about 20,000 puts a day), two metrics, two alarms, and log storage if Task 8 shipped.
9. Tear down: the distribution, topic, alarms and log group go with the stack; the bucket and volume stay as before.

Also fix in passing: section 11's "re-run `part-001`" advice now warns that it reinstalls the deploy-time update script.

**The design doc** gains "Changes since approval (plan 2)" listing the seven decisions at the top of this plan, and sections 8.2 and 8.4 are updated to as built.

- [ ] **Step 1: Write the failing tests** (`infra/test/site.test.ts`): `index.html` has no inline `<script>` body, no `style=` attribute, no `<style>`, and no URL with a host; `status.js` contains no `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write` or `eval`, and fetches only `/data/v1/meta.json`; every file in `infra/site/` passes `findSensitive`.
- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Write the page, the runbook section and the design changes.
- [ ] **Step 4:** `npm test`; `npm run check:sensitive`; serve `infra/site/` beside a `published/` folder locally and load the page once to see the status line fill in.
- [ ] **Step 5:** Commit, pull request, review, merge.

### Task 10: Final review and release

- [ ] **Step 1:** Whole-branch review of plan 2 on the most capable model, with one fix wave.
- [ ] **Step 2:** On `main`: `npm ci && npm run build && npm run typecheck && npm test && npm run check:sensitive && npm audit` all clean.
- [ ] **Step 3:** `npm run rehearse` ends with `REHEARSAL OK` on the commit to be tagged.
- [ ] **Step 4:** Run the recorder for 15 minutes on the Mac with the publisher beside it writing to `./published` (`SOLARSYSTEM_PUBLISH_DIR`). Check: `meta.json` `generatedAt` advances each minute; `system.json` planet and star counts match `npm run recorder:status`; the sizes of `system.json` and the largest planet file are recorded in the ledger; no file contains the key. Delete `./data` and `./published` afterwards.
- [ ] **Step 5:** Tag `recorder-v4` on `main`, push the tag, and hand the owner the runbook section.

### Owner steps (after Task 10)

- Start Docker Desktop when Task 7 asks, for the rehearsal.
- Follow the new runbook section: deploy, update the server twice, upload the placeholder, subscribe to the alarms, run the checks.
- Send back the `curl -sI` output for `meta.json` with the address removed, and the `solarsystem-status` output.
