# Plan 3b: Moons that are memecoins, and collection beyond one issuer — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A moon is a memecoin that is deep and alive, whichever issuer's stock token it is paired with, and the reason behind a badge can be read without scrolling sideways.

**Architecture:** Three changes to the recorder (a moon rule that needs volume as well as liquidity, a definition of what cannot be a memecoin, and a second listing that reads the traded pools of every stock token the main listing misses), released as `recorder-v6`. The web app follows the rule data, gains two rule entries and one source, and renders popovers in a top-level layer; released as `site-v2`. The published file shapes do not change.

**Tech Stack:** as plan 3. No new package.

**Spec:** `docs/superpowers/specs/2026-12-03-solarsystem-design.md` (sections 5, 6a, 8.1) and `docs/visual-direction.md`. This plan changes owner-approved rules in section 5; the owner approved the changes on 5 Dec 2026 (listed below). Plan 3 (`docs/superpowers/plans/2026-12-04-plan-3-tables-and-cards.md`) is the model for format; its Global Constraints apply here unchanged and are not repeated in full.

**This is an insert between plans 3 and 4.** Done when the four tokens the owner named (Super Inu, ALLINU, GTA VI, Sand Kitten) are moons on the live site, no "fee vault setup" token is, and a badge's reason opens in view. Release tags: `recorder-v6`, `site-v2`.

## Measured on 5 Dec 2026 (820 API calls)

| Finding | Evidence |
|---|---|
| The main listing (megafilter, `quote_token_preset=rwa_stock`) returns almost only xStocks-quoted pools | 6,885 of 6,896 sample rows; 42 distinct quote mints |
| It never returns a pool whose stock token is the first (base) token | TTWO / GTA6 and SNDK / SNDK absent; `base_token_preset` is ignored by the API |
| `GET /onchain/networks/solana/tokens/{mint}/pools` lists a token's pools either way round, 20 a page | sorts allowed: `h24_volume_usd_desc`, `h24_tx_count_desc`; no newest-first; no page limit seen (page 25 answers) |
| 106 stock tokens outside xStocks have on-chain figures; their pool universe is far larger than ours | SpaceX (Backpack) over 12,800 pools, Anthropic (PreStocks) about 8,640; full collection is impossible inside the budget |
| Traded pools sit at the top | per token, the last pool with any 24h volume is at position 11 (median), 54 (90th percentile) |
| One pass that reads each token until volume runs out | about 153 calls (94 tokens need one page) |
| Stock tokens are also pooled against currencies | USDC with 88 companies, wrapped SOL 79, USDT 11 |
| Of 27 moons in the sample, 7 trade and are not stock tokens | 13 are setup or test tokens with $0 volume; 7 are themselves listed stock or commodity tokens |
| `liquidity >= $25,000 and 24h volume >= $5,000` on the combined set | 26 moons (12 known, 14 new), all four named tokens, no setup token |

## Decisions (approved by the owner on 5 Dec 2026)

1. **A memecoin becomes a moon when the liquidity of its deepest pool is at least $25,000 and its 24h volume is at least $5,000.** (Was: liquidity of at least $50,000.)
2. **A moon loses the title in two ways only:** its liquidity stays under $15,000 for 24 hours (the existing "low since" mechanism, with the bar lowered from $25,000), or it has not traded for 7 days. A quiet day costs nothing.
3. **A token that is itself a listed tokenized asset is not a memecoin.** It leaves the memecoin tables and counts.
4. **The wider collection runs every 2 hours and reads only pools that trade.** It is paid for by reading 2 pages of "most active" each minute where the recorder reads 3.
5. **An owner-kept list of established tokens that are not memecoins (HYPE and the like) is not built now.** It is an optional improvement after the planned work.

## Decisions this plan makes (calls, not yet seen by the owner)

Each line ends with what it costs if wrong.

1. **Currencies are not memecoins either.** A fixed list by mint address (below) of the tokens stocks are quoted in. Without it the wider collection would crown USDC a moon of 88 planets. This is not the deferred "established tokens" list: it holds currencies only. Cost: a currency missing from the list shows as a memecoin until it is added.
2. **When the new rule first runs, every existing moon is judged again as if it were new.** A moon that does not meet the entry rule at that moment is demoted with a recorded reason. Otherwise the setup tokens would keep the title for up to 7 days. Cost: a real moon caught on a quiet hour is demoted and returns the next time it trades $5,000 in a day.
3. **Existing rows for tokens that cannot be memecoins stay in the database and are left out of every published file.** History is never deleted. A stock whose only "memecoins" were such tokens becomes a star again. Cost: none known.
4. **Pools found by the wider collection are marked, and each listing zeroes only its own.** Without the mark the main sweep would zero them, because it never sees them. Cost: one more column.
5. **Which stock tokens the wider collection reads:** every listed stock token with on-chain liquidity that the main listing has never returned as a quote token. This follows the data, not an issuer name. Cost: a token the main listing covers only partly is not read by the wider one.
6. **For those stocks, only traded memecoins are collected.** Their dust counts are incomplete, a new one appears only once it trades and up to 2 hours late, and "How it works" says so. Cost: accepted by the owner in decision 4.
7. **The wider job's budget share is 80%,** above the company list (75%) and below the full sweep (85%). Cost: on a day that runs short it stops before the sweeps do.
8. **The sample snapshot is not recaptured.** It stays a dated snapshot under the old rules; the page prints the rule values from the data it loads. Cost: local development shows the old moon set.
9. **Rolling back to `recorder-v5` is safe but lossy:** it runs the old rule values and its main sweep zeroes the wider pools' volume. Going forward again restores them within a pass. Task 6 proves the rollback runs.

## Global Constraints

Plan 3's Global Constraints bind every task. The ones most at stake here, plus what is new:

- Node 24: `source ~/.nvm/nvm.sh && nvm use` first in every shell.
- The repo is public: no key, real name, email, `/Users/` path, account id, instance id, IP address, bucket name or CloudFront address in any file, commit message, branch name, pull request or fixture. `npm run check:sensitive` before every commit. Branch `feat/p3b-<task>`; one pull request per task; merge only when CI is green and an independent review has approved.
- Agents never run `aws` or `cdk deploy`. No CloudFormation resource changes: `infra/lib/solarsystem-stack.ts` and `infra/lib/user-data.sh` are not edited.
- The CoinGecko key is in `../.env`; never printed, never committed. Only Tasks 3 and 6 may call the API, with the counts they state.
- **Budget.** The daily cap stays 22,000. At the designed ceiling the total must stay under it: new launches 1,500; most active 2,880; the two sweeps 12,540 (45% and 12% of the cap); stock markets 800; company list 300; stock tokens 400; token details 1,008; wider collection 1,836. That is 21,264.
- **A server is live on `recorder-v5`.** Schema changes are additive; `SCHEMA_VERSION` stays 2. Nothing may delete history.
- Thresholds and intervals are written as literals only in `shared/src/rules.ts` and `shared/src/schedule.ts`. No number is typed into interface text.
- The published file shapes in `shared/src/published.ts` do not change. `meta.rules` gains two keys because `RuleId` does.
- Everything from the API is untrusted text; mints and pool addresses are base58-checked before they enter a request path or a row.
- Every web change gets a look in a real browser by the controller before merge (jsdom sees neither layout nor containing blocks).

## Review Focus

1. A pool found by the wider collection is never zeroed by the main sweep, and a pool from the main listing is never zeroed by the wider pass; an incomplete pass zeroes nothing. (Task 3)
2. A pair listed with the stock first is stored with the memecoin as the memecoin: its name, price and 24h change belong to the memecoin, never to the stock. (Task 3)
3. USDC, SOL, USDT and listed stock tokens never appear as memecoins in any published file, whichever listing found the pool, including rows stored before this release. (Tasks 2, 3)
4. The first start on the live database: setup tokens lose the title at once with a recorded reason, tokens that meet the new rule keep or gain it, and the pass runs exactly once across restarts, a rollback and a roll forward. (Task 2)
5. A moon on a quiet day keeps the title; after 7 days without trading it loses it; a `recorder-v5` site reading `recorder-v6` data, and the reverse, still explains itself truthfully. (Tasks 1, 4)

---

### Task 1: The moon rule, as data and as logic

**Files:**
- Modify: `shared/src/rules.ts`, `shared/src/tiers.ts`, `shared/src/explain.ts`, `shared/src/glossary.ts`, `shared/src/index.ts`
- Create: `shared/src/currencies.ts`
- Test: `shared/test/rules.test.ts`, `shared/test/tiers.test.ts`, `shared/test/explain.test.ts`, `shared/test/sources.test.ts`, `shared/test/currencies.test.ts`

**Interfaces:**
- Produces:

```ts
// rules.ts: two new ids, two changed defaults
export type RuleId = /* the twelve */ | 'moonVolumeUsd' | 'moonSilentDays';
// RULE_VALUES: moonLiquidityUsd 25000 (was 50000), moonDemoteLiquidityUsd 15000 (was 25000),
//              moonVolumeUsd 5000 (unit 'usd'), moonSilentDays 7 (unit 'days'); the rest unchanged
export const RULES_EPOCH = 2;   // raised whenever a rule change must be applied to stored tiers once
// tiers.ts: TierInput and TierResult are unchanged in shape; decideTier's behaviour changes as below
// currencies.ts
export const BASE_CURRENCIES: ReadonlyArray<{ mint: string; symbol: string; name: string }>;
export function isBaseCurrency(mint: string): boolean;
```

`BASE_CURRENCIES`, exactly these (mint, symbol, name), each seen in the measurement:

| Mint | Symbol | Name |
|---|---|---|
| `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` | USDC | USD Coin |
| `So11111111111111111111111111111111111111112` | SOL | Wrapped SOL |
| `Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB` | USDT | USDT |
| `3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh` | WBTC | Wrapped BTC (Wormhole) |
| `cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij` | cbBTC | Coinbase Wrapped BTC |
| `7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs` | WETH | Wrapped Ether (Wormhole) |
| `J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn` | JitoSOL | Jito Staked SOL |
| `AvZZF1YaZDziPY2RCK4oJrRVrbN3mTD9NL24hPeaZeUj` | syrupUSDC | Syrup USDC |

`decideTier`, in order (B = `moonLiquidityUsd`, V = `moonVolumeUsd`, D = `moonDemoteLiquidityUsd`, S = `moonSilentDays`):

1. **Entry.** `liquidity >= B` and `volume24h >= V`: moon, streak 0, reason `moonLiquidityUsd` with values `{ liquidityUsd, threshold: B, volume24hUsd, volumeThreshold: V }`.
2. **A previous moon stays one** unless a rule below removes it.
   - **Silent.** `now - lastActiveAt > S days`: not a moon; the reason is `moonSilentDays` with `{ daysSinceActive, threshold: S }`. Checked first.
   - **Low.** `liquidity < D`: the existing "low since" counting, unchanged (`countsAsCheck`, `moonDemoteChecks`); pending while the streak is short; demoted with reason `moonDemoteLiquidityUsd` when it completes.
   - Otherwise a moon, streak 0, `pendingDemotion` false. This includes a moon at or above B whose volume is under V today.
3. Not a moon: asteroid, dust or faded exactly as today.

Wording:
- `moonLiquidityUsd` statement: a memecoin becomes a moon when the liquidity of its deepest pool is at least B and its 24 hour volume is at least V. `moonVolumeUsd` statement: the volume half, and that it is needed to become a moon, not to stay one. Reason: liquidity alone crowned setup and test tokens that nobody trades.
- `moonSilentDays`: a moon that has not traded for S days loses the title. Reason: a moon is a memecoin people trade.
- `explainTier` for a moon: `Moon since <time>: it had at least $25,000 of liquidity and $5,000 of 24 hour volume. Now: liquidity $61,200, 24 hour volume $420.` With no `tierSince`, it starts `Moon: it had at least ...`. `pending` is the existing low-since sentence (with D), or, when `lastActiveAt` is more than a day old, `No trading since <time>; it loses the title after 7 days without trading.` The low-since sentence wins when both apply.
- `explainEvent`: `promoted` prints both values from the event (`Became a moon: liquidity $61,200 and 24 hour volume $7,400, at or above $25,000 and $5,000.`), falling back to the liquidity-only sentence when the event has no `volume24hUsd` (events written before this release). `demoted` with rule `moonSilentDays`: `Demoted: no trading for 7 days.` With rule `moonVolumeUsd` (the one-time pass of Task 2): `Demoted when the rule changed: 24 hour volume $0 is under $5,000.` (or the liquidity form when that is what failed).
- Glossary: the moon entry states entry and both ways out, from the rule values. A new `LIMITS` entry (`shownIn: 'tables'`): a token that is itself a listed tokenized asset, or one of the currencies stocks are quoted in, is not counted as a memecoin.

- [ ] **Step 1: Write the failing tests.**

```ts
// rules.test.ts
it('holds the new product values', () => {
  expect(RULE_VALUES).toMatchObject({ moonLiquidityUsd: 25000, moonDemoteLiquidityUsd: 15000, moonVolumeUsd: 5000, moonSilentDays: 7 });
  expect(RULES_EPOCH).toBe(2);
});
it('the moon rules state both halves of entry with values built from the data', () => {
  const r = buildRules({ moonLiquidityUsd: 31000, moonVolumeUsd: 7100, moonSilentDays: 9 });
  expect(r.moonLiquidityUsd.statement).toContain('$31,000'); expect(r.moonLiquidityUsd.statement).toContain('$7,100');
  expect(r.moonSilentDays.statement).toContain('9 days');
});
// tiers.test.ts (base: now = 100 days, lastActiveAt = now, previousTier null, streak 0, countsAsCheck true)
it('deep and traded is a moon', () => expect(decide({ liquidityUsd: 25000, volume24hUsd: 5000 }).tier).toBe('moon'));
it('deep but untraded is not', () => expect(decide({ liquidityUsd: 400000, volume24hUsd: 0 }).tier).toBe('dust'));
it('traded but shallow is not', () => expect(decide({ liquidityUsd: 24999, volume24hUsd: 900000 }).tier).toBe('asteroid'));
it('one dollar short of the volume bar is not', () => expect(decide({ liquidityUsd: 25000, volume24hUsd: 4999 }).tier).toBe('asteroid'));
it('a moon on a quiet day stays a moon', () => expect(decide({ previousTier: 'moon', liquidityUsd: 60000, volume24hUsd: 0, lastActiveAt: now - 6 * DAY })).toMatchObject({ tier: 'moon', pendingDemotion: false }));
it('a moon silent for more than 7 days is demoted for silence', () => {
  const r = decide({ previousTier: 'moon', liquidityUsd: 60000, volume24hUsd: 0, lastActiveAt: now - 7 * DAY - 1 });
  expect(r.tier).toBe('dust'); expect(r.reason.ruleId).toBe('moonSilentDays');
});
it('a moon between the bars stays a moon', () => expect(decide({ previousTier: 'moon', liquidityUsd: 15000, volume24hUsd: 10 }).tier).toBe('moon'));
it('a moon under the demotion bar is pending, then demoted on the confirming check', () => {
  expect(decide({ previousTier: 'moon', liquidityUsd: 14999, volume24hUsd: 10, lowLiquidityStreak: 0 })).toMatchObject({ tier: 'moon', pendingDemotion: true, lowLiquidityStreak: 1 });
  expect(decide({ previousTier: 'moon', liquidityUsd: 14999, volume24hUsd: 10, lowLiquidityStreak: 1 }).tier).toBe('asteroid');
});
it('a reading that does not count never demotes', () => expect(decide({ previousTier: 'moon', liquidityUsd: 1, volume24hUsd: 10, lowLiquidityStreak: 1, countsAsCheck: false }).tier).toBe('moon'));
// currencies.test.ts
it('lists eight currencies, every mint a Solana address, no duplicate', ...);
it('knows USDC and wrapped SOL and does not know a memecoin', ...);
// explain.test.ts: one test per sentence above with the exact strings, a promoted event without volume24hUsd, and no sentence printing a number for a null fact
// sources.test.ts: the existing "no typed default" tests still pass with the new defaults; the new LIMITS entry has no digit
```

- [ ] **Step 2:** `npx vitest run shared/`; expect the new tests to fail.
- [ ] **Step 3:** Implement. Existing tier tests that pin the old numbers are updated to the new ones; list each in the report.
- [ ] **Step 4:** `npm run build && npm run typecheck && npm test`. The recorder and web workspaces must still compile: where a `Record<RuleId, ...>` in `web/` now lacks the two new keys, add a plain title for each (`The moon volume bar`, `The silence limit`) so the build passes; Task 4 does the rest of the web work.
- [ ] **Step 5:** Commit, pull request, review, merge.

### Task 2: What cannot be a memecoin, and applying the rule change once

**Files:**
- Modify: `recorder/src/ingest.ts`, `recorder/src/main.ts`, `recorder/src/publish/snapshot.ts`
- Create: `recorder/src/rule-change.ts`
- Test: `recorder/test/ingest.test.ts`, `recorder/test/rule-change.test.ts`, `recorder/test/publish-snapshot.test.ts`, `recorder/test/publish-build.test.ts`

**Interfaces:**
- Consumes: `isBaseCurrency`, `RULES_EPOCH`, `decideTier` (Task 1).
- Produces:

```ts
// ingest.ts
export function canBeMemecoin(db: Db, mint: string): boolean;   // false for a base currency or a mint in company_tokens
// rule-change.ts
export function applyRuleChange(db: Db, now: number, log: (line: string) => void): { judged: number; demoted: number } | null;   // null when already applied
```

Decisions:
- `ingestPools` skips a row whose `baseMint` cannot be a memecoin: the pool is not stored and no memecoin is created. It still stores every other row of the page.
- The publisher's snapshot leaves out every memecoin whose mint cannot be a memecoin, before anything is counted. So such a token is in no table, no planet file, no body, no count, and its stock is a star unless it has real memecoins. Events for such tokens are left out of the arrivals query the same way.
- `applyRuleChange` runs at recorder start, before the first tick, in one transaction, only when meta key `rules_epoch` is missing or below `RULES_EPOCH`:
  - every memecoin whose tier is `moon` is decided again with `previousTier: null` from its stored liquidity, volume and last-active time;
  - one that is no longer a moon gets its new tier, `tier_since = now`, streak 0 and no low-since clock, an observation, and a `demoted` event with rule `moonVolumeUsd` and detail `{ liquidityUsd, threshold, volume24hUsd, volumeThreshold }`;
  - then `rules_epoch` is set. It logs one line with both counts.
  - Tokens that newly meet the rule are not promoted here; the next ordinary recompute does that with its own event.
- The publisher never calls `applyRuleChange` and never writes to the recorder's database.

- [ ] **Step 1: Write the failing tests.**

```ts
it('a pool whose base token is a listed stock token is not stored and makes no memecoin', ...);
it('a pool whose base token is USDC is not stored; its neighbours on the page are', ...);
it('the snapshot leaves out stored memecoins that are stock tokens or currencies, and their events', ...);
it('a company whose only memecoins were such tokens is published as a star', ...);
it('the rule change demotes a deep moon with no volume and records why', () => { /* event kind demoted, rule_id moonVolumeUsd, detail has both values and both thresholds; tier dust; tier_since = now; streak 0 */ });
it('the rule change keeps a moon that meets the new rule', ...);
it('it runs once: a second call returns null and writes nothing', ...);
it('it runs again only when RULES_EPOCH is above the stored epoch', ...);
it('a database with no moons gets the epoch and no event', ...);
```

- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm run build && npm run typecheck && npm test`.
- [ ] **Step 5:** Commit, pull request, review, merge.

### Task 3: The wider collection

**Files:**
- Create: `recorder/src/wide.ts`, `recorder/test/fixtures/token-pools.json`
- Modify: `recorder/src/db.ts`, `recorder/src/ingest.ts`, `recorder/src/jobs.ts`, `recorder/src/governor.ts`, `recorder/src/meta.ts`, `shared/src/schedule.ts`, `shared/src/sources.ts`, `shared/src/glossary.ts`, `recorder/scripts/capture-fixtures.ts`
- Test: `recorder/test/wide.test.ts`, `recorder/test/ingest.test.ts`, `recorder/test/jobs.test.ts`, `recorder/test/governor.test.ts`, `recorder/test/db.test.ts`, `shared/test/sources.test.ts`

**Interfaces:**
- Consumes: `canBeMemecoin` (Task 2); `PoolRow`, `ingestPools`, `finishSweep`; table `stock_tokens`.
- Produces:

```ts
// governor.ts: JobName gains 'wideActive' (share 0.8); meta.ts JOB_NAMES gains it at the end
// schedule.ts: SCHEDULE gains wideActiveSec: 7200
// ingest.ts
export type SweepKind = 'partial' | 'active' | 'full' | 'wide';
// ingestPools(db, rows, { now, sweep, sweepStartedAt?, source? }) where source is 'wide' | undefined
// finishSweep(db, { now, sweep: 'active' | 'full' | 'wide', seen, sweepStartedAt, complete, zeroOlderThan? })
// wide.ts
export const WIDE_MAX_PAGES_PER_TOKEN = 10;
export function wideTargets(db: Db): string[];                                  // stock mints to read, sorted
export function parseTokenPools(json: unknown, stockMint: string, stockSymbol: string): { rows: PoolRow[]; rawCount: number | null; lastVolume: number | null };
export async function wideActive(cg: CgClient, db: Db, o: { now: () => number; sleep: (ms: number) => Promise<void>; signal?: AbortSignal; log?: (line: string) => void }): Promise<{ tokens: number; pages: number; complete: boolean }>;
```

- Column: `pools.source TEXT` (NULL means the main listing; `'wide'` for a pool first stored by this job), added like the earlier additive columns.

Decisions:
- **Targets.** `company_tokens` mints that have a `stock_tokens` row with `liquidity_usd > 0`, and that never appear as `quote_mint` of a pool whose `source` is NULL.
- **Reading one token.** `GET /onchain/networks/solana/tokens/<mint>/pools` with `include=base_token,quote_token,dex`, `sort=h24_volume_usd_desc`, `page=N`. Stop after a page with fewer than 20 rows, or whose last row has a known 24h volume under `RULES.activeVolumeUsd.value`, or at `WIDE_MAX_PAGES_PER_TOKEN`. A missing volume on the last row means keep going. 150 ms between calls; the abort signal is checked between calls.
- **Turning a pool into a row.** The memecoin is the token that is not `stockMint`; `baseMint` of the row is the memecoin and `quoteMint` is `stockMint`, whichever way round the pool lists them. `baseSymbol` and `baseName` come from the memecoin's included token. `priceUsd` is the memecoin's price: `base_token_price_usd` when the memecoin is the pool's base, `quote_token_price_usd` when it is the pool's quote. `change24hPct` is `price_change_percentage.h24` only when the memecoin is the pool's base, else `null`. Liquidity, volume, DEX and creation time are the pool's.
- **Skipped rows:** a pool where neither side is `stockMint`; one whose other side fails the base58 check; one whose other side cannot be a memecoin.
- **Zeroing, each listing its own.** The main sweep's zeroing query gains `AND source IS NULL`. A complete wider pass zeroes pools with `source = 'wide'`, volume at or above the active bar, not seen in this pass, and not refreshed since the previous complete wider pass began. Meta key `wideActive:prev_complete_start`, as the active sweep has.
- **A pass is complete** only when every target was read to its natural end with no failure. A token whose call fails is skipped and the pass goes on; two failures in a row end the pass; the first error is rethrown at the end so the scheduler backs off. Access refusal and abort propagate at once. A pass that stopped at the page cap for a token is still complete for zeroing only if that token's last page ended under the active bar; otherwise incomplete.
- **A wider reading counts as a check** for the moon rule's low-since clock, as a sweep does.
- **Job** `wideActive` every `SCHEDULE.wideActiveSec`, last in the order. It records the pages of its last complete pass in meta (`job:wideActive:pages`) and logs one line per pass: tokens, pages, pools seen, whether complete.
- **Most active** reads 2 pages a minute, not 3 (`jobs.ts`).
- `SOURCES` gains an entry for `wideActive` (endpoint `/onchain/networks/solana/tokens/{mint}/pools`, every `wideActiveSec`); its `supplies` says: the traded pools of stock tokens the main listing does not return, either way round. `LIMITS` gains (`shownIn: 'tables'`): for stocks whose tokens the main listing does not cover, only memecoins that trade are collected, so their dust is incomplete and a new one appears only once it trades.
- **The fixture** is captured with 2 real calls through `capture-fixtures.ts token-pools`: page 1 for one Backpack stock token whose pools include one with the stock first (the Take-Two token is one), trimmed to 20 rows. Strip image addresses in the capture function.

- [ ] **Step 1: Write the failing tests.**

```ts
// wide.test.ts
it('a pool listed stock-first becomes a row with the memecoin as base, its own name and price, and no 24h change', ...);
it('a pool listed memecoin-first keeps its 24h change', ...);
it('skips currencies, listed stock tokens, addresses that are not base58 and pools the stock is not in', ...);
it('reads the fixture: every row has the stock as quote and a memecoin as base', ...);
it('stops a token at the first page that ends under the active bar, and at the page cap', ...);
it('a missing volume on the last row means another page', ...);
it('targets are stock tokens with on-chain liquidity that the main listing never returned as a quote', ...);
it('106 tokens of one page each cost 106 calls', ...);
it('one failing token does not stop the pass; two in a row do; the first error is rethrown; the pass is incomplete', ...);
it('an access refusal or an abort stops at once and zeroes nothing', ...);
// ingest.test.ts
it('a pool first stored by the wider pass is marked wide; one the main listing stored first keeps its mark', ...);
it('a complete main sweep never zeroes a wide pool', ...);
it('a complete wider pass zeroes a wide pool it missed twice, and never a main pool', ...);
it('an incomplete wider pass zeroes nothing', ...);
it('a memecoin with a main pool and a wide pool against the same company sums both volumes and takes the deeper liquidity', ...);
it('a wider reading can confirm a pending demotion; a partial call cannot', ...);
// jobs.test.ts, governor.test.ts, db.test.ts, sources.test.ts
it('buildJobs returns ten jobs; most active reads 2 pages; wideActive runs every SCHEDULE.wideActiveSec', ...);
it('wideActive stops at 80% of the cap', ...);
it('adds pools.source to a database made before it, keeping its rows', ...);
it('every job has a source', ...);     // extend the existing list
```

- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Implement; capture the fixture (2 API calls).
- [ ] **Step 4:** `npm run build && npm run typecheck && npm test && npm run check:sensitive`.
- [ ] **Step 5:** Commit, pull request, review, merge.

### Task 4: The web app follows, and popovers open in view

**Files:**
- Modify: `web/src/cards/Popover.tsx`, `web/src/cards/cards.css`, `web/src/how/HowItWorks.tsx` (and the files beside it that hold rule titles and "how often" wording), `web/src/cards/TierBadge.tsx` only if its facts need `lastActiveAt` passed through
- Test: `web/test/Popover.test.tsx`, `web/test/TierBadge.test.tsx`, `web/test/HowItWorks.test.tsx`, `web/test/css.test.ts`

**The defect (owner, 5 Dec, on the live site):** opening a badge's reason in the side panel makes the panel scroll sideways, and the reason is out of view. Cause: the popover is `position: fixed`, but the panel card keeps a `transform` from its slide-in animation, and a transformed ancestor becomes the containing block of fixed descendants, so viewport coordinates are applied inside the panel.

Decisions:
- `Popover` renders through `createPortal` into `document.body`, so no ancestor can capture it. Its `id` still matches the button's `aria-controls`. Focus order: when it opens by keyboard, focus stays on the button; Tab from the button moves into the popover's link and then on; Esc and an outside click close it as now. Clicks inside it still do not reach a table row.
- Placement is unchanged in intent: under the button, or over it when there is no room; clamped inside the viewport on both axes with an 8 px margin; never wider than the viewport minus 16 px; recomputed on scroll and resize.
- The panel-card animation no longer leaves a transform behind: the keyframes end at `transform: none` and `animation-fill-mode` does not hold a transform (`backwards`, not `both`). This alone does not fix the defect on browsers that keep a containing block during the animation; the portal does. Both are done.
- Rule titles for the two new rules, "how often" wording for `wideActiveSec`, and the new source row and limits appear on "How it works" through the existing data paths. The moon badge prints Task 1's sentences.
- The dialog and the under-900 px overlay set the app behind them `inert`; a popover in `document.body` must not be made inert by that, and must close when its owner goes away (existing behaviour).

- [ ] **Step 1: Write the failing tests.**

```tsx
it('the popover is a child of document.body, not of its button's container', ...);
it('its id matches aria-controls on the button', ...);
it('place() keeps the box inside a 320 px wide viewport and a 400 px high one', ...);     // pure function, numbers in, numbers out
it('a click inside a portalled popover does not open the table row behind it', ...);
it('unmounting the owner removes the popover from document.body', ...);
it('a moon badge prints the entry rule with both values and the current figures', ...);
it('a moon silent for two days shows the silence line', ...);
it('How it works has a section for each of the fourteen rules and a row for the wider collection', ...);
it('the panel animation holds no transform after it ends', () => { /* cards.css: the panel-in rule uses fill-mode backwards and its last keyframe is transform: none */ });
```

- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm run build && npm run typecheck && npm test`.
- [ ] **Step 5: In a real browser** (controller; `npm run preview -w web` from a shell, then the browser pane, at 1440x900 and 800x900): open a planet, open a moon's card, click the badge. Required: the reason is fully visible without scrolling; `scrollWidth === clientWidth` on the side panel and on the document; the same for a figure's source note and for a badge in a table row; Esc closes it. Screenshots go to the owner with the report.
- [ ] **Step 6:** Commit, pull request, review, merge.

### Task 5: Runbook and design as built

**Files:**
- Modify: `docs/runbook.md`, `docs/superpowers/specs/2026-12-03-solarsystem-design.md`, `README.md`

Decisions:
- **Runbook 15.5, corrected** (found by the owner on 5 Dec): a dry run of upload 2 that lists only the two deletes is normal when the three pages are already in the bucket, because `aws s3 sync` skips a file of the same size that is not newer. Add the check that settles it: `grep -o 'assets/[^"]*\.js' web/dist/index.html` and `curl -s "$SITE/" | grep -o 'assets/[^"]*\.js'` must print the same path; if they differ, stop and ask.
- **New section 16, "Moon rule and wider collection (releases recorder-v6 and site-v2)"**, in the existing style:
  - 16.1 what changes: the moon rule, what is no longer a memecoin, the second listing; no `cdk deploy`; one update run; recording pauses up to 5 minutes.
  - 16.2 on the server: `sudo solarsystem-update recorder-v6`, once; copy the `roll back with` line; `sudo solarsystem-status` shows ten `Last success` lines, the last `wideActive`, which shows a time within about 10 minutes of the start; `sudo journalctl -u solarsystem-recorder -n 50 --no-pager` shows one line `rule change applied: judged <n> moons, demoted <m>` and, after the first pass, one `wideActive` line with tokens, pages and `complete`.
  - 16.3 the site: build and upload `site-v2` exactly as 15.4 and 15.5 (first-upload expectations: three page uploads, no deletes).
  - 16.4 checks in the browser: the Moons tab no longer lists "Noah fee vault setup"; it lists tokens paired with stocks that showed no memecoins before (Take-Two and DraftKings are planets); a moon's badge opens its reason in view; "How it works" shows fourteen rules.
  - 16.5 going back: the section 8 rollback to `recorder-v5` runs the old rule and its sweep zeroes the wider pools' volume; going forward again restores them within about two hours. Site: upload `site-v1` again as 15.7 describes.
- **Design:** a "Changes since approval (plan 3b, 5 Dec 2026)" section listing the five owner decisions and the nine calls above with the measurements; section 5's tier table and demotion text, section 8.1's polling table (most active, the new row, the budget line) updated to as built.
- **README:** one line under the endpoints used.

- [ ] **Step 1:** Write the documents. Scan them for hidden characters; `npm run check:sensitive`.
- [ ] **Step 2:** Commit, pull request, review (the reviewer follows each command against the code), merge.
- [ ] **Step 3 (controller, local only):** rebuild `docs/runbook.pdf` from the merged runbook (pandoc to HTML, headless Chrome to PDF, as on 5 Dec). The PDF is not tracked.

### Task 6: Review, release `recorder-v6` and `site-v2`

- [ ] **Step 1:** Whole-change review of this plan on the most capable model, with one fix wave. It triages every deferred minor.
- [ ] **Step 2:** On `main`: `npm ci && npm run build && npm run typecheck && npm test && npm run check:sensitive && npm audit --audit-level=high`, all clean. `npm run rehearse` ends with `REHEARSAL OK`.
- [ ] **Step 3: Live run** (scratch worktree, 25 minutes, about 2,600 API calls): recorder and publisher against the real API on a fresh database. Record in the ledger: calls by job; the wider pass's tokens, pages and duration; whether it was complete; the moon list with liquidity and volume; whether Super Inu, ALLINU, GTA VI and Sand Kitten are moons and, for any that is not, the exact figures that kept it out; that no published memecoin is a listed stock token or a currency; that no "fee vault setup" token is a moon; planets before and after; the key in no file.
- [ ] **Step 4: The rule change on old data.** Copy a database made by `recorder-v5` code (build the tag in a scratch worktree and run it for the same 25 minutes, or reuse the Step 3 database with `rules_epoch` removed and the old rule's moons restored by a script; say which), start this code against it, and record the `rule change applied` line and the before-and-after moon lists.
- [ ] **Step 5: Rollback proof.** `recorder-v5`'s `status.js` and `publish.js --once` run and exit 0 against a copy of a database this code has written.
- [ ] **Step 6:** Tag `recorder-v6` and `site-v2` on `main`, push the tags, hand the owner runbook section 16 and the rebuilt PDF.

### Owner steps

- Start Docker Desktop when Task 6 asks.
- After Task 4: look at the screenshots of the badge reason.
- After Task 6: runbook section 16 (one server update, one site upload, checks). About 30 minutes.

## Left for later, by the owner's decision

- An owner-kept list of established tokens that are not memecoins (HYPE, ORE and the like), printed on "How it works". Optional, after the planned work.
