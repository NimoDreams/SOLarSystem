# Plan 5: Replay Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The scrubber under the compass strip plays the last 30 days back in the sky: launches from pool creation times for the whole ruler, and tiers, liquidity and volume from the recorder's own observations from the day it started; a token card can replay one coin's life.

**Architecture:** Launch replay needs no new data: the table chunks the site already loads hold every memecoin, faded ones included, with its launch time. State replay needs one new published file, `replay/state.json`, which the publisher builds from the `observations` table every 30 minutes (the recorder process itself does not change). In the browser, everything that decides what the sky looked like at a moment is pure TypeScript under `web/src/replay/`; it hands the existing sky model the bodies of that moment, so the renderer is untouched. Two releases: `recorder-v7` (publisher only) and `site-v4`. Each works with the other's previous release.

**Tech Stack:** TypeScript, Node 24, better-sqlite3 (read-only, in the publisher), React 19.3.1, Vite 8.4.0, three.js 0.187.0, vitest with jsdom. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-03-solarsystem-design.md` (section 6 "Replay" and "Reconstructed history", 6a, 8.2, 11, 12) and `docs/visual-direction.md` (7.4, 7.5, 7.6; it wins on look, layout and motion). Executors read both.

## What the live data says today (measured 6 Dec 2026, 02:17 UTC, from the published files)

- 10,121 memecoins are in the tables, 1,620 of them faded. 7,424 were launched in the last 30 days; the busiest day had 1,050.
- The recorder's database starts on **4 Dec 2026, 17:57 UTC** (`recordingStartedAt`). Everything before that is "launches only".
- **The Berkshire burst is in the data:** 188 Berkshire memecoins launched in the hour from 23:00 UTC on 1 Dec and 97 in the next hour. 285 of them are still dust, asteroids or a moon, so the belt visibly thickens on replay. It lies in the "launches only" period.
- **No memecoin has yet gone from launch to moon under the recorder's eye.** Of the 26 moons, 7 were already moons when recording began and 19 became moons at the rule change of 5 Dec; none was launched after recording began. The storyboard's "one memecoin from launch to moon" therefore needs either a real promotion in the coming days or the reconstructed history of design section 11 (the owner's 9 Dec decision). Two candidates for reconstruction, both launched shortly before recording began and moons today: `Warren` on Berkshire Hathaway (launched in the burst, 1 Dec 23:17 UTC) and `Poop` on Nvidia (3 Dec 23:42 UTC).

## Calls made in writing this plan, and what each costs if wrong

1. **Launch replay reads the table chunks, not a new file.** They already carry every memecoin with its launch time, launchpad, name, present tier and last-active time (about 1.2 MB gzipped today). *Cost:* the first use of the scrubber downloads the tables if the visitor has not opened a memecoin tab; they are at most 30 minutes old, so a launch from the last half hour joins the replay late.
2. **The tables are fetched when the visitor first points at or focuses the scrubber, not at page load.** *Cost:* the day bars above the ruler are empty until then. Loading them for every visitor would triple the page's data use.
3. **Before the recorder's start, a coin is drawn from its launch at its present state** (design section 6). A coin that is faded today is drawn as dust from its launch until `fadeAfterDays` after its last recorded activity, then not at all: that is the fade rule applied to what is recorded. *Cost:* a coin that is a moon today shows as a moon from its launch throughout the "launches only" period; the ruler marks that period.
4. **Recorded states are published to the hour, and money to steps of about 19%.** A coin's liquidity and 24h volume are each stored as a level, `1 + round(2 × log2(usd))`; a step is written only when the tier or a level changes within an hour. The sky draws size and brightness on log scales far coarser than this. *Cost:* a promotion shows up to an hour early (at the start of its hour); replayed sizes differ from the recorded dollars by under 19%. No panel or card shows a replayed figure, so no rounded number is ever printed.
5. **While replaying, panels, cards, tables and the feed show today's figures**, and the scrubber says so. The design asks only for belts, launches and moons to follow the replay time. *Cost:* a visitor who opens a card mid-replay reads present numbers beside a past sky.
6. **Planets keep today's size, place and rings while replaying** (visual direction 7.6). A company that had no memecoin yet at the replay time is still drawn as a planet, with an empty belt. *Cost:* "a star becomes a planet" is not replayed.
7. **Two play speeds.** The visual direction's "about 12 seconds for the ruler" plays the Berkshire burst in a thirtieth of a second. A second speed, one hour of data per second, is added for watching a burst; the arrow keys step one hour. *Cost:* one more small button in the scrubber.
8. **Replayed launches fly only when they are played or stepped forward by an hour; dragging the playhead redraws without flights.** At most `SCENE.maxFlights` (12) fly per step and at most 40 land with a ring; the rest only appear. *Cost:* a fast replay shows fewer rings than launches; the day bars and the belts still count every one.
9. **The replay time is not in the URL.** A link opens the live sky. *Cost:* a replayed moment cannot be shared as a link; adding it later is one URL field.
10. **`replay/state.json` is one file, rebuilt every 30 minutes, named in `meta.json` by its hash.** No new bucket rule, no `cdk deploy`: the server may already write under `data/`. A coin is listed only if its state changed at least once while recorded, or it has reconstructed observations. *Cost:* the file grows with recorded days. Task 2 measures it on a real database; if it is over 2 MB gzipped or takes over 5 s to build, the step becomes 3 hours before release (one constant).
11. **A failed or slow replay build never stops publishing.** It is caught, logged, and the last good file stays named. *Cost:* replay can lag the live data by more than 30 minutes after a failure.
12. **The reconstruction job itself (fetching candles for owner-named coins) is not in this plan.** The file carries a `reconstructed` mark per coin, the site labels it, and a coin's life can start before the 30-day ruler, so the 9 Dec decision is an addition of one recorder job and its runbook step, not a redesign. *Cost:* if the owner decides for reconstruction, it is a short plan 5b.
13. **The sample snapshot is rebuilt from a copy of last night's backup** (the owner fetches it; runbook section 10), by running the publisher locally against it: no API calls, and the sample then holds real recorded history for the replay. *Cost:* tests that pin sample content are repaired once more. If no backup is to hand, the sample stays as it is and the dev server replays launches only.
14. **Promotion and demotion are animated in the last task (Task 8), which may be cut.** Without it a replayed promotion redraws between two frames, as on the live sky today. The controller asks the owner before starting it.
15. **Either release may be installed first.** `site-v4` on `recorder-v6` replays launches only for the whole ruler and says so; `site-v3` ignores the new `meta.json` field. The runbook installs the server first so the site finds the state file at once.

## Global Constraints

- The repository is public. Nothing personal or secret in files, commit messages, branch names, pull requests or fixtures: no API keys, real names, emails, `/Users/` paths, AWS account ids, instance ids, IP addresses, bucket names or the real CloudFront address. Run `npm run check:sensitive` before every commit. The git identity is a GitHub no-reply address; check it, never change it.
- **This plan makes no CoinGecko API call.** The key in `../.env` is not read by anyone. Nothing from `../` is copied into the repo; the backup database stays outside the repository and is deleted when the plan ends.
- Never run `aws` or `cdk deploy`. Nothing in `infra/` changes. The owner runs every update and upload.
- A server is live. The recorder process (`recorder/src/main.ts` and its jobs) is not changed; the database schema is not changed; the publisher opens the database read-only and must never write to it.
- The publisher must publish every minute as it does today. Nothing added to its cycle may throw past the cycle, and a replay build may take the cycle no more than 5 s on the measured database.
- No fabricated results: every body and every launch in a replay is a real memecoin from the published files, placed by a recorded time. Where nothing was recorded, the screen says "launches only"; a rebuilt history says "reconstructed".
- Everything from the published files is untrusted: validated on read, drawn as text only, length-capped, never used to build a link. A mint must be base58; a company id is used only as a map key and through `keys.planet`.
- The browser never calls CoinGecko: it reads only the published files and the site's own assets.
- The built site must pass the live Content-Security-Policy unchanged (`web/vite.config.ts`, `CSP`): no inline script, no `<style>` element, no `style` attribute in markup, no `eval`, no worker. Positions that change (the playhead, the bars) are set through SVG attributes or CSSOM from script, as the compass strip does.
- The build keeps exactly three scripts (entry, `SkyView`, renderer). A page under 900 px wide or without WebGL fetches no scene code and no replay file.
- Node 24: `source ~/.nvm/nvm.sh && nvm use` at the start of every shell.
- Never write raw control, bidi or zero-width characters into files; use `\u` escapes. Scan every new or changed file for U+0000 to U+001F (except tab and newline), U+007F, U+200B to U+200F, U+202A to U+202E, U+2060 to U+2069 and U+FEFF before committing.
- Never force-push; never rewrite pushed history.
- Colours come from `docs/visual-direction.md` section 3. Gold is for events and "LIVE" only. No number that explains replay is typed into interface text: it comes from `REPLAY` in `web/src/replay/config.ts`, `SCENE`, `SCHEDULE` or `RULES`.
- All dates on screen are UTC and say so.
- "Data by CoinGecko API" stays visible on every view.
- `prefers-reduced-motion`: play advances one day a second in whole-day cuts; launches show rings without flights; nothing eases.
- Every task ends with `npm run build && npm run typecheck && npm test && npm run check:sensitive` clean. Every web change gets a look in a real browser by the controller (`npm run preview -w web -- --port 4173 --strictPort` from a background shell; frame rates only with the browser pane in view). A recorder change also needs `npm run rehearse` (Docker) before its release.

## Review Focus

1. **The tables or the state file fail to load, load slowly, or arrive while the playhead is being dragged.** Expected: the scrubber says what is missing in words, play is disabled until the launch record is there, live view is never disturbed, nothing throws. Tests in Tasks 3 and 5.
2. **Old meets new:** `site-v4` reading a `recorder-v6` `meta.json` (no `replay` field), and a state file that is missing though named. Expected: launches-only replay over the whole ruler, labelled; no error. Tests in Task 3.
3. **A hostile or broken state file:** hours out of order, a code outside the range, a company index past the list, a mint that is not base58, a million steps for one coin, a 50 MB body. Expected: bad entries dropped, neighbours kept, caps enforced, the file refused whole only when its frame is wrong. Tests in Task 3.
4. **Coins the two sources disagree on:** in the state file but not in the tables (launched since the last table build, or relinked to another company), in the tables but with no launch time, a launch time in the future, a faded coin with no last-active time. Expected: a coin without a launch time or a table row is never drawn in replay; the others follow call 3; no NaN. Tests in Task 4.
5. **The tab is hidden during play, or the machine sleeps.** Expected: on return the replay continues from where it was, having advanced by at most a quarter of a second of play; no burst of flights. Test in Task 4 (`tick` caps its step).
6. **New data arrives during a replay** (a poll brings a new `meta.json`, new tables, a new state file). Expected: the ruler does not move under the pointer, the replayed moment does not change, and going back to live shows the newest data. Tests in Tasks 4 and 6.
7. **A burst:** 300 launches inside one step. Expected: at most 12 flights and 40 rings, the belt gains all 300, the frame rate holds. Test in Task 6.

---

## File structure

```
shared/src/replay.ts               the state file's shape, the money levels, packing; REPLAY_STEP_SEC
shared/src/published.ts            (modify) keys.replayState, CACHE_SECONDS.replay, MetaFile.files.replay
shared/src/schedule.ts             (modify) SCHEDULE.replaySec
shared/src/glossary.ts             (modify) replay entries for "How it works"
recorder/src/publish/replay.ts     buildReplayState(db, now): observations -> ReplayStateFile
recorder/src/publish/cycle.ts      (modify) build and put it every replaySec; name it in meta
recorder/src/publish/build.ts      (modify) buildMeta takes files.replay
scripts/capture-sample.mjs         (modify) also copies the replay file meta names
scripts/rehearse-in-container.sh   (modify) the publisher's one-shot run must name a replay file
web/src/data/validate-replay.ts    readReplayState: untrusted JSON -> ReplayStateFile | null
web/src/data/validate-system.ts    (modify) readMeta reads files.replay
web/src/data/store.ts              (modify) needReplay(); Data.replay
web/src/replay/
  config.ts          REPLAY constants (ruler days, speeds, snap, step rate, caps)
  clock.ts           the replay state machine: live | replaying, seek, play, tick, life
  history.ts         buildHistory, bodiesAt, companiesAt, moonRowsAt, launchesBetween, tierChangesBetween, dayBars
  store.ts           one replay store for the page (external store + hooks); owns the animation frame
  Scrubber.tsx       the control inside the compass box (visual direction 7.6)
  scrubber.css
web/src/shell/Compass.tsx          (modify) renders its `foot` prop under the strip
web/src/scene/SkyView.tsx          (modify) draws the replayed moment; plays replayed launches
web/src/cards/ArrivalsFeed.tsx     (modify) dims to 40% while replaying
web/src/cards/TokenCard.tsx        (modify) "Replay this coin's life"
web/src/state/scene.ts             (modify) FEATURES.replay = true
web/src/scene/legend.ts            (modify) LEGEND gains the replay entries
web/sample/                        (replace, Task 3) rebuilt from the backup
docs/runbook.md                    (modify) section 18
```

The dev-only switch `web/src/scene/replay.ts` (`?replaySample=`) is another thing and stays as it is; nothing in this plan imports it.

---

### Task 0 (owner, before the build starts): a copy of last night's backup

The controller asks the owner for this once, in these words, and goes on without it if the owner declines (call 13):

> From the repository folder, with `BUCKET` set as in runbook 9.4: run `aws s3 ls --region us-east-1 "s3://$BUCKET/backups/"`, then for the newest date `aws s3 cp --region us-east-1 "s3://$BUCKET/backups/<date>.db.gz" ../plan5-backup.db.gz && gunzip ../plan5-backup.db.gz`. Expect a file `plan5-backup.db` beside the repository folder, a few hundred megabytes. Tell me when it is there.

The file is the recorder's database: public market data and call counters, no key. It stays outside the repository, is opened read-only, and the controller deletes it when the plan is finished and says so.

---

### Task 1: The state file's shape (shared)

**Files:**
- Create: `shared/src/replay.ts`, `shared/test/replay.test.ts`
- Modify: `shared/src/published.ts`, `shared/src/schedule.ts`, `shared/src/index.ts`, `shared/test/published.test.ts`, `shared/test/schedule.test.ts`

**Interfaces:**
- Produces (all exported from `@solarsystem/shared`):

```ts
/** Seconds per replay step: states are published to this resolution. */
export const REPLAY_STEP_SEC = 3600;
export const REPLAY_MAX_LEVEL = 63;
/** A coin's steps are capped at this many pairs, newest kept (about a year of hourly changes). */
export const REPLAY_MAX_STEPS = 9000;

/** 0 for null, not finite, or under $1; else 1 + round(2 * log2(usd)), at most REPLAY_MAX_LEVEL. */
export function usdLevel(usd: number | null): number;
/** null for level 0; else 2 ** ((level - 1) / 2). */
export function levelUsd(level: number): number | null;
/** tier code (0 moon, 1 asteroid, 2 dust, 3 faded) | liquidity level << 2 | volume level << 8. */
export function packState(tier: 0 | 1 | 2 | 3, liquidityLevel: number, volumeLevel: number): number;
export function unpackState(code: number): { tier: 0 | 1 | 2 | 3; liquidityLevel: number; volumeLevel: number };

/** [index into companies, mint, 1 when any observation was reconstructed, steps]. */
export type ReplayCoinEntry = [number, string, 0 | 1, number[]];

export interface ReplayStateFile {
  version: 1;
  builtAt: number;
  /** Start of the hour of the first observation the recorder made itself; null when it has made none. */
  from: number | null;
  stepSec: number;
  /** Company ids, sorted; coins refer to them by index. */
  companies: string[];
  /**
   * Ordered by company index, then mint. `steps` is a flat list of pairs, [hour, code, hour, code, ...]: `hour`
   * counts steps from `from` (negative for a reconstructed observation before it), strictly ascending; `code` is
   * packState's. A state holds from the start of its hour until the next pair.
   */
  coins: ReplayCoinEntry[];
}
```

- `keys.replayState = 'replay/state.json'`; `CACHE_SECONDS.replay = 300`; `SCHEDULE.replaySec = 1800`.
- `MetaFile['files']` gains `replay: { state: string; builtAt: number } | null` (the hash and build time of the state file; null when none has been built).

- [ ] **Step 1: Write the failing tests** in `shared/test/replay.test.ts`:

```ts
it('levels: nothing under a dollar, about 19% a step, capped', () => {
  expect(usdLevel(null)).toBe(0);
  expect(usdLevel(0)).toBe(0);
  expect(usdLevel(0.99)).toBe(0);
  expect(usdLevel(Number.NaN)).toBe(0);
  expect(usdLevel(1)).toBe(1);
  expect(usdLevel(25_000)).toBe(30); // 1 + round(2 * 14.61)
  expect(usdLevel(1e30)).toBe(63);
  expect(levelUsd(0)).toBeNull();
  for (const usd of [1, 3, 500, 25_000, 5e6]) {
    const back = levelUsd(usdLevel(usd))!;
    expect(Math.abs(back / usd - 1)).toBeLessThan(0.19);
  }
});
it('packs and unpacks every field at its limits', () => {
  for (const tier of [0, 1, 2, 3] as const)
    for (const [l, v] of [[0, 0], [63, 0], [0, 63], [63, 63], [30, 17]] as const)
      expect(unpackState(packState(tier, l, v))).toEqual({ tier, liquidityLevel: l, volumeLevel: v });
});
```

In `shared/test/published.test.ts`: `keys.replayState` is `'replay/state.json'`, and the tier bits of `packState` are `TIER_CODES` (`packState(TIER_CODES.faded, 0, 0) === 3`). In `shared/test/schedule.test.ts`: `SCHEDULE.replaySec === 1800`.

- [ ] **Step 2: Run** `npx vitest run shared/test/replay.test.ts`. Expected: FAIL, the module does not exist.
- [ ] **Step 3: Implement** the exports above. `packState` and `unpackState` clamp each level to 0..63 and floor it; `unpackState` of a number that is not a non-negative integer under 2^14 throws a `RangeError` (readers check before calling).
- [ ] **Step 4: Fix what the new `MetaFile` field breaks:** every place that builds a `MetaFile['files']` literal (the publisher's `cycle.ts`, test fixtures in `recorder/test` and `web/test/data-fixtures.ts`) gains `replay: null`. No behaviour changes in this task.
- [ ] **Step 5: Run the gate.** Expected: PASS.
- [ ] **Step 6: Commit** `feat(shared): the replay state file's shape and money levels (plan 5, task 1)`.

---

### Task 2: The publisher builds and names the state file (release `recorder-v7`)

**Files:**
- Create: `recorder/src/publish/replay.ts`, `recorder/test/publish-replay.test.ts`
- Modify: `recorder/src/publish/cycle.ts`, `recorder/src/publish/build.ts` (`buildMeta` passes `files.replay` through), `recorder/test/publish-cycle.test.ts`, `recorder/test/publish-process.test.ts`, `scripts/rehearse-in-container.sh`

**Interfaces:**
- Consumes: Task 1's exports; `Db`; `canBeMemecoinSql` and `hasTable` from `snapshot.ts` (export them).
- Produces:

```ts
/** Reads `observations` (read-only) and gives the state file. Throws only on a database error. */
export function buildReplayState(db: Db, now: number): ReplayStateFile;
```

`createPublisher` gains the option `replayEverySec?: number` (default `SCHEDULE.replaySec`).

**How `buildReplayState` works** (the tests below pin each point):
1. One statement, iterated, never `.all()`: `SELECT company_id, mint, observed_at, liquidity_usd, volume_24h_usd, tier, reconstructed FROM observations WHERE <canBeMemecoinSql('mint')> ORDER BY company_id, mint, observed_at, rowid`. The existing index `observations_series` serves this order. If the table does not exist, the file has `from: null` and no coins.
2. `from` is `floor(min(observed_at) / stepSec) * stepSec` over rows with `reconstructed = 0`, from one `SELECT MIN(...)` first; null when there is none (then only reconstructed rows could exist; their hours count from the hour of the earliest of them).
3. Per coin, each row gives `hour = floor((observed_at - from) / stepSec)` and `code = packState(TIER_CODES[tier], usdLevel(liquidity), usdLevel(volume))`; a row whose tier is not one of the four is skipped. A later row in the same hour replaces the earlier one. A pair whose code equals the coin's previous pair's code is dropped.
4. A coin is listed when it has two or more pairs, or any row with `reconstructed = 1`. More than `REPLAY_MAX_STEPS` pairs: the newest are kept.
5. `companies` holds only ids that a listed coin uses, sorted by code unit; coins are ordered by company index, then mint.

**In the cycle:** after `moons.json` and before the tables, when no replay build has succeeded yet or `now - lastReplayAt >= replayEvery`: time the build with `Date.now()`, `put` it under `keys.replayState` with `CACHE_SECONDS.replay`, remember `{ state: hash, builtAt: now }`, and log `replay state: <coins> coins, <pairs> steps, <bytes> bytes gzipped, <ms> ms`. The whole block is inside one `try`: on any error it logs `replay state failed: <describeError>`, keeps what was remembered before, and sets `lastReplayAt = now` so a failing build is retried after `replayEvery`, not every minute. `buildMeta` is given the remembered value (null before the first success).

- [ ] **Step 1: Write the failing tests** in `recorder/test/publish-replay.test.ts`, each on a fresh in-memory database made with `openDb(':memory:')` and rows inserted directly:

```ts
const H = 3600;
const T0 = 1_796_400_000; // an exact hour
it('gives a step only when the tier or a level changes, to the hour', () => {
  obs('c1', MINT_A, T0 + 10, 600, 50, 'dust');
  obs('c1', MINT_A, T0 + 20, 603, 50, 'dust');          // same levels: dropped
  obs('c1', MINT_A, T0 + H + 5, 30_000, 9_000, 'asteroid');
  obs('c1', MINT_A, T0 + H + 900, 30_000, 9_000, 'moon'); // same hour: the later row wins
  const f = buildReplayState(db, T0 + 2 * H);
  expect(f.from).toBe(T0);
  expect(f.companies).toEqual(['c1']);
  expect(f.coins).toEqual([[0, MINT_A, 0, [0, packState(2, usdLevel(600), usdLevel(50)), 1, packState(0, usdLevel(30_000), usdLevel(9_000))]]]);
});
it('leaves out a coin whose state never changed, a currency, and an unknown tier', ...);   // one obs only; a BASE_CURRENCIES mint; tier 'weird'
it('lists a reconstructed coin with hours before the start as negative', ...);            // reconstructed = 1 at T0 - 5 * H -> hour -5, mark 1; `from` still T0
it('orders companies and coins and indexes them', ...);                                    // companies ['a','b'], coins by index then mint
it('keeps only the newest REPLAY_MAX_STEPS pairs', ...);
it('an empty or missing observations table gives from null and no coins', ...);
```

In `recorder/test/publish-cycle.test.ts`:

```ts
it('puts replay/state.json on the first cycle, names it in meta, and not again until replayEverySec has passed', ...);
it('a replay build that throws does not stop the cycle: meta is written, files.replay keeps its last value, the log says why', ...); // db whose observations query throws on the second build
it('meta.json is still the last file written', ...);
```

- [ ] **Step 2: Run** `npx vitest run recorder/test/publish-replay.test.ts recorder/test/publish-cycle.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `buildReplayState` and the cycle change as described.
- [ ] **Step 4: The rehearsal.** In `scripts/rehearse-in-container.sh`, after the existing check that `publisher --once` wrote `data/v1/meta.json`, add: `data/v1/replay/state.json` exists and is not empty, and `meta.json` contains `"replay":{"state":"`. Fail with a sentence that says which was missing.
- [ ] **Step 5: Measure on the real database** (controller, only when Task 0 gave one; nothing from it is committed): `SOLARSYSTEM_DB=../plan5-backup.db SOLARSYSTEM_PUBLISH_DIR=<scratch> node recorder/dist/publish.js --once`, read the `replay state:` log line and record coins, steps, gzipped bytes and milliseconds in the ledger. **If over 2,000,000 bytes or 5,000 ms: set `REPLAY_STEP_SEC` to 10800, rerun, record again** (call 10), and say so in the report. Also record `SELECT COUNT(*) FROM observations` and how many `promoted` events have a `launch` event for the same coin (a real launch-to-moon story, for the owner's 9 Dec decision).
- [ ] **Step 6: Run the gate and `npm run rehearse`.** Expected: PASS and `REHEARSAL OK`.
- [ ] **Step 7: Commit** `feat(publisher): replay/state.json from the recorded observations (plan 5, task 2)`.

---

### Task 3: The site reads the state file; the sample gains history

**Files:**
- Create: `web/src/data/validate-replay.ts`, `web/test/validate-replay.test.ts`
- Modify: `web/src/data/validate.ts` (re-export), `web/src/data/validate-system.ts`, `web/src/data/store.ts`, `web/test/validate.test.ts`, `web/test/store.test.ts`, `web/test/data-fixtures.ts`, `scripts/capture-sample.mjs`, `scripts/capture-sample.test.mjs`, `web/sample/` (replaced when Task 0 gave a database), `web/sample/README.md`

**Interfaces:**
- Consumes: Task 1's exports.
- Produces:

```ts
/** A state file read from untrusted JSON, or null when its frame is wrong. Bad coins are dropped, the rest kept. */
export function readReplayState(json: unknown): ReplayStateFile | null;

// Data gains:
replay: {
  /** idle: not asked for. none: the server names no state file. unavailable: named, but it could not be had. */
  status: 'idle' | 'loading' | 'ready' | 'none' | 'unavailable';
  state: ReplayStateFile | null;
};
// Store gains:
/** Called when the visitor first reaches for the scrubber: loads the tables (as needTables) and the state file meta names. */
needReplay(): void;
```

`readMeta` gives `files.replay` as `{ state, builtAt }` when both are well formed (a hash as the other hashes are read, a finite non-negative integer), else `null`.

**`readReplayState` rules:** the frame is wrong (null) when the value is not an object, `version !== 1`, `stepSec` is not an integer from 60 to 86400, `from` is neither null nor a finite non-negative integer, or `companies` / `coins` is not an array. `companies` longer than 5,000 or `coins` longer than 100,000: null. A company id is kept as a string of at most 200 characters (never drawn; it is a key). A coin is dropped when: its company index is not an integer inside `companies`; its mint is not base58 of 32 to 44 characters (the check the other readers use); its mark is not 0 or 1; its steps are not an array of even length from 2 to `2 * REPLAY_MAX_STEPS`; any hour is not an integer or is not greater than the hour before it; any code is not an integer from 0 to 16383.

**The store:** `needReplay()` sets a flag as `needTables()` does and calls `needTables()`. In each poll round, when the flag is set and meta names a state file whose hash differs from the one held, it is fetched with the existing `load(key, hash, reader)` (so a stale or failed fetch keeps the held file, as for the moons file). Status: `none` when meta has no `replay`; `loading` during the first fetch; `ready` with a file held; `unavailable` when the first fetch failed and nothing is held. A new file replaces the held one only when it validates.

- [ ] **Step 1: Write the failing tests.** `web/test/validate-replay.test.ts`:

```ts
it('reads a well-formed file as it is', ...);
it('refuses a wrong frame: version 2, stepSec 0, from -1, coins not an array', ...);
it('drops a coin with hours out of order, a code of 16384, an index past the companies, a mint with a bidi mark (\u202E), odd-length steps', () => {
  // five bad coins and one good one in; exactly the good one out
});
it('refuses 100,001 coins and keeps a coin of exactly REPLAY_MAX_STEPS pairs', ...);
```

`web/test/store.test.ts`:

```ts
it('needReplay loads the tables and the state file meta names; status goes idle, loading, ready', ...);
it('a meta without files.replay gives status none and asks for no state file', ...);            // Review Focus 2
it('a state file that fails to load gives unavailable; a later good one gives ready', ...);     // Review Focus 1
it('a new state file that does not validate keeps the held one', ...);
it('without needReplay no state file is ever requested', ...);
```

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement** the reader, the meta field and the store change.
- [ ] **Step 4: `scripts/capture-sample.mjs`** copies `replay/state.json` when `meta.json` names one, checking its hash as for the other files; its test gains one case with and one without. `web/scripts/sample-data-plugin.ts` already serves any file under the sample folder: add a test line that `/data/v1/replay/state.json` is served when present.
- [ ] **Step 5: The sample** (controller, only with Task 0's database): build, run the publisher once against the backup into a scratch folder (as in Task 2 step 5), run `node scripts/capture-sample.mjs <scratch> web/sample`, restore the README's closing paragraph if the script rewrote it, set its date, and run `npm test`. Tests that pin old sample content fail: the implementer repairs exactly those, listing each in the report with the old and new value. `npm run check:sensitive` must pass on the new sample. Without a database this step is skipped and the report says so.
- [ ] **Step 6: Run the gate.** Expected: PASS.
- [ ] **Step 7: Commit** `feat(web): the site reads the replay state file; the sample holds recorded history (plan 5, task 3)` (two commits when the sample is replaced: code first, sample second).

---

### Task 4: What the sky looked like at a moment (pure)

**Files:**
- Create: `web/src/replay/config.ts`, `web/src/replay/clock.ts`, `web/src/replay/history.ts`, `web/test/replay/clock.test.ts`, `web/test/replay/history.test.ts`

**Interfaces:**
- Consumes: `CoinView`, `CompanyView` (`web/src/data/merge.ts`); `Body`, `ReplayStateFile`, `unpackState`, `levelUsd`, `TIER_CODES`, `FACTORIES`, `RULES` values as numbers (`Record<RuleId, Rule>` from `Data.rules`); `SCENE.maxFlights`, `SceneEvent`.
- Produces:

```ts
// config.ts
export const REPLAY = {
  rulerDays: 30,
  /** Seconds the whole ruler takes at the fast speed. */
  playSec: 12,
  /** Seconds of data per second at the slow speed. */
  slowRate: 3600,
  /** The last share of the ruler that snaps to live. */
  snapShare: 0.015,
  /** How many times a second the sky is rebuilt while playing. */
  stepHz: 10,
  /** The most play time one tick may add, in seconds of wall clock. */
  maxTickSec: 0.25,
  /** Seconds per arrow-key step, and per shifted step. */
  keyStepSec: 3600,
  keyBigStepSec: 86400,
  /** Rings per step beyond the flights. */
  maxRings: 40,
  /** A coin's life is shown on a ruler at least this long. */
  lifeMinSec: 3600,
} as const;

// clock.ts
export type Speed = 'fast' | 'slow';
export interface ReplayClock {
  /** null: live. */
  t: number | null;
  playing: boolean;
  speed: Speed;
  /** The ruler: `to` is the data's time when replay began (or now, while live). */
  from: number;
  to: number;
  /** Set while one coin's life is on the ruler. */
  life: { companyId: string; mint: string } | null;
}
export type ClockAction =
  | { type: 'now'; at: number }                 // the data's time moved on
  | { type: 'seek'; t: number }
  | { type: 'step'; bySec: number }             // arrow keys
  | { type: 'play' } | { type: 'pause' } | { type: 'live' }
  | { type: 'speed'; speed: Speed }
  | { type: 'tick'; dtSec: number; reducedMotion: boolean }
  | { type: 'life'; companyId: string; mint: string; launchedAt: number };
export function liveClock(nowSec: number): ReplayClock;
export function reduceClock(c: ReplayClock, a: ClockAction): ReplayClock;

// history.ts
export interface History {
  /** Start of recorded states; null when there are none (launches only everywhere). */
  recordedFrom: number | null;
  /** Launch times, ascending, of every coin that can be replayed. */
  launchTimes: Float64Array;
}
export function buildHistory(i: { coins: ReadonlyArray<CoinView>; state: ReplayStateFile | null; fadeAfterDays: number }): History;
/** The bodies of one planet at `t`, in the order system.json uses (launch time, then mint). */
export function bodiesAt(h: History, companyId: string, t: number): Body[];
/** Today's companies with each planet's bodies as they were at `t`; everything else is today's. */
export function companiesAt(companies: ReadonlyArray<CompanyView>, h: History, t: number): CompanyView[];
/** The table rows of the coins that were moons at `t`, each with `tierSince` set to when that began (null in the launches-only period). */
export function moonRowsAt(h: History, t: number): CoinView[];
/** Launches with t0 < launch <= t1, oldest first, as scene events: at most SCENE.maxFlights fly, at most REPLAY.maxRings more ring, the rest are left out. */
export function launchesBetween(h: History, t0: number, t1: number, o: { flights: boolean }): SceneEvent[];
/** Coins that became or stopped being moons with t0 < step time <= t1 (recorded period only). */
export function tierChangesBetween(h: History, t0: number, t1: number): SceneEvent[];
/** Launches per ruler day: `days` counts for [to - days * 86400, to), oldest first. */
export function dayBars(h: History, to: number, days: number): number[];
/** Whether one coin has reconstructed observations. */
export function isReconstructed(h: History, companyId: string, mint: string): boolean;
```

**The clock's rules** (`reduceClock`):
- Live: `t` null, `playing` false, `life` null, `to` follows `now`, `from = to - rulerDays * 86400`.
- `now` while replaying changes nothing (the ruler is frozen; Review Focus 6).
- `seek`: clamp to the ruler; at or beyond `to - snapShare * (to - from)` it is `live`. Otherwise `t` is set and `playing` is kept.
- `step`: as `seek(t + bySec)`, from `to` when live and stepping back; stepping forward when live does nothing.
- `play` when live: `t = from`, playing. When replaying: playing from `t`.
- `tick`: only when playing. `dt = min(dtSec, maxTickSec)`. Fast: `t += dt * (to - from) / playSec`. Slow: `t += dt * slowRate`. Under reduced motion: time is accumulated and `t` moves one whole day each second of accumulated time, at either speed. Reaching `to`: live.
- `life`: `from = launchedAt`, `to` stays, but the ruler is at least `lifeMinSec` long (then `from = to - lifeMinSec`); `t = from`, playing, speed fast, `life` set. `live` or reaching `to` clears it and restores the 30-day ruler.
- `speed` and `pause` do only what they say. Every result has finite numbers; a non-finite `seek` or `at` is ignored.

**How a coin is placed at `t`** (`bodiesAt`; the tests pin each line):
1. A coin enters the history only with a table row that has a finite `firstPoolCreatedAt`. It is absent while `t < firstPoolCreatedAt`.
2. If the state file lists it and `t` is at or after `recordedFrom` or at or after the time of its first pair (`from + hour * stepSec`; a reconstructed coin's first pair can lie before `recordedFrom`): the last pair at or before `t` gives tier, liquidity (`levelUsd`) and volume; when no pair is that early, its first pair does.
3. Otherwise (before `recordedFrom` with no pair that early, or no entry in the file): its present tier, liquidity and volume from the table row.
4. A coin whose tier by 2 or 3 is `faded` is not a body, with one exception under 3: when `t < lastActiveAt + fadeAfterDays * 86400` it is a dust body (present liquidity and volume); a faded coin with no `lastActiveAt` is not drawn.
5. A body is `[mint, tier code, firstPoolCreatedAt, liquidity, volume]`, dollars rounded, `null` when unknown.

- [ ] **Step 1: Write the failing tests.** `web/test/replay/clock.test.ts` (times in seconds; `DAY = 86400`, `NOW = 1_796_500_000`):

```ts
it('live follows the data time with a 30-day ruler', () => {
  const c = reduceClock(liveClock(NOW), { type: 'now', at: NOW + 60 });
  expect(c).toMatchObject({ t: null, playing: false, to: NOW + 60, from: NOW + 60 - 30 * DAY, life: null });
});
it('play from live starts at the ruler start; 12 s of ticks at the fast speed reach live', () => {
  let c = reduceClock(liveClock(NOW), { type: 'play' });
  expect(c.t).toBe(NOW - 30 * DAY);
  for (let i = 0; i < 12 * 60 + 2; i++) c = reduceClock(c, { type: 'tick', dtSec: 1 / 60, reducedMotion: false });
  expect(c.t).toBeNull();
  expect(c.playing).toBe(false);
});
it('the slow speed adds an hour of data per second', ...);          // 60 ticks of 1/60 s -> t + 3600 (to within 1 s)
it('a tick after a hidden spell adds at most a quarter second of play', () => {   // Review Focus 5
  const c0 = reduceClock(reduceClock(liveClock(NOW), { type: 'play' }), { type: 'speed', speed: 'slow' });
  const c1 = reduceClock(c0, { type: 'tick', dtSec: 600, reducedMotion: false });
  expect(c1.t! - c0.t!).toBeCloseTo(0.25 * 3600, 5);
});
it('seeking into the last 1.5% of the ruler is live; just before it is not', ...);
it('new data during a replay moves nothing', ...);                   // Review Focus 6
it('under reduced motion play moves one whole day a second', ...);
it('a life sets the ruler to the coin\'s lifetime, plays from its launch, and ends live on the 30-day ruler', ...);
it('a life shorter than an hour gets an hour of ruler; NaN seeks are ignored; stepping forward when live does nothing', ...);
```

`web/test/replay/history.test.ts`, with hand-made `CoinView` rows and a hand-made state file (`from = R`):

```ts
it('before its launch a coin is absent; from its launch it is a body', ...);
it('launches only (t < R): a dust coin is dust, a moon is a moon, at its present figures', ...);
it('a coin faded today is dust until 30 days after its last activity, then gone; with no last activity it is never drawn', ...);
it('recorded: the pair at or before t decides tier and figures, to within a level', () => {
  // steps [0, dust L10 V5, 5, asteroid L24 V20, 9, moon L30 V28]
  // t = R + 4h59m -> tier 2; R + 5h -> tier 1, liquidity levelUsd(24); R + 9h -> tier 0
});
it('in the recorded period a coin uses its first pair until that pair\'s hour, whether it was launched before or after recording began', ...);
it('a reconstructed coin follows its pairs before the recorder\'s start; its neighbours there are at today\'s state', ...);
it('a coin in the state file with no table row, a row with no launch time, and a launch in the future are never drawn', ...); // Review Focus 4
it('bodies come in launch order then mint, with finite or null figures only', ...);
it('companiesAt replaces only planet.bodies: weight, heat rank, issuers and stars are today\'s', ...);
it('moonRowsAt names the moons of the moment and dates them from the step that made them moons', ...);
it('launchesBetween: 300 launches in the span give 12 flights, 40 rings and no more; none when flights are off fly', ...); // Review Focus 7
it('launchesBetween gives a factory only for a launchpad in FACTORIES', ...);
it('tierChangesBetween reports a promotion and a demotion once each, at their hours', ...);
it('dayBars counts launches per day and ignores those outside the ruler', ...);
```

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** `buildHistory` indexes coins by company (kept private in the `History` object behind the functions above; the interface shows only what callers read), sorts by launch time once, and decodes steps lazily. `bodiesAt` for one planet must not scan other planets' coins. `launchesBetween` finds its range by binary search in `launchTimes`.
- [ ] **Step 4: Run the gate.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): the replay clock and the sky of a past moment (plan 5, task 4)`.

---

### Task 5: The scrubber

**Files:**
- Create: `web/src/replay/store.ts`, `web/src/replay/Scrubber.tsx`, `web/src/replay/scrubber.css`, `web/test/replay/Scrubber.test.tsx`, `web/test/replay/store.test.ts`
- Modify: `web/src/shell/Compass.tsx` (a `foot?: ReactNode` prop rendered under the strip, after a hairline; `note` stays for the dev switches), `web/src/shell/shell.css` (`.sky-page` gets `overflow: clip`, so nothing can scroll the page; the box's foot height), `web/src/cards/ArrivalsFeed.tsx` and `cards.css` (the feed dims), `web/src/state/scene.ts` (`replay: true`), `web/src/scene/legend.ts`, `shared/src/glossary.ts`, `web/test/css.test.ts`, `web/test/HowItWorks.test.tsx`, `web/test/ArrivalsFeed.test.tsx`

**Interfaces:**
- Consumes: Task 4's clock and history; `useData`, `useStore`; `REDUCED_MOTION` media query.
- Produces:

```ts
// store.ts: one per page, made in main.tsx beside the data store and given by context
export interface ReplayStore {
  subscribe(fn: () => void): () => void;
  get(): ReplayClock;
  dispatch(a: ClockAction): void;
  /** Starts and stops the animation frame loop that sends `tick`; it runs only while playing. */
  dispose(): void;
}
export function createReplayStore(o: { nowSec: () => number; raf: typeof requestAnimationFrame; caf: typeof cancelAnimationFrame; reducedMotion: () => boolean }): ReplayStore;
export function ReplayProvider(p: { store: ReplayStore; children?: ReactNode }): JSX.Element;
export function useReplayClock(): ReplayClock;
/** Whether a replay is on screen (t is not null). Re-renders only when that flips. */
export function useReplaying(): boolean;
/**
 * The time the sky draws, null when live, and what moved it there. While playing it follows the clock at most
 * REPLAY.stepHz times a second of wall clock (cause 'play'); any other change of the clock is passed on at once:
 * 'keyStep' for a forward step of exactly REPLAY.keyStepSec, 'other' for everything else (a drag, a seek, a day
 * step, a backward step, going live, a life starting). Re-renders only when `t` changes.
 */
export function useReplaySkyTime(): { t: number | null; cause: 'play' | 'keyStep' | 'other' };
export function useReplayDispatch(): (a: ClockAction) => void;

// Scrubber.tsx
export function Scrubber(): JSX.Element;
```

**What the scrubber shows** (visual direction 7.6, inside the compass box under a hairline):
- **Left:** a round play/pause button (`aria-label` "Play the last 30 days" when live, "Play" when paused, "Pause" when playing), and a small text button for the speed, reading `30 days in 12 s` or `1 hour a second` (from `REPLAY`), `aria-pressed` for slow.
- **Centre:** an SVG ruler: a baseline, one tick per day (longer every 5th), one bar per day above it, its height the day's launches as a share of the tallest day (bars gold up to the playhead, ink at 20% after it); a white playhead line with a small knob. From the ruler's start to `recordedFrom` a hatched band under the baseline with the words `launches only`. In a coin's life: no bars or day ticks, the launch date at the left end and `now` at the right.
- **Right:** gold glowing `LIVE` when live; otherwise `REPLAY` over the date, `5 Dec 2026, 14:00 UTC` (to the hour).
- **Under the ruler while replaying, one line:** `Belts, launches and moons as they were. Planets, panels and tables are today's.` and, when the playhead is before `recordedFrom`, `Before <date> only launches were recorded: bodies appear at today's state.` In a life: `The life of <symbol or name, as sceneLabel gives it>` with a text button `Back to 30 days`; and `Includes reconstructed history` when `isReconstructed`.
- **Loading and failure, in words where the date goes:** while the tables load, `Loading the launch record…` (the ellipsis written as `\u2026` in source) and play disabled; when they are unavailable, `Replay is unavailable: the launch record could not be loaded.`; when `Data.replay.status` is `none` or `unavailable`, replay works and the band `launches only` covers the whole ruler.

**How it behaves:**
- The first `pointerenter`, `focusin` or click on the scrubber calls `store.needReplay()` once.
- The playhead is the slider: `role="slider"`, `tabIndex 0`, `aria-valuemin` / `aria-valuemax` the ruler's ends, `aria-valuenow` the time (the ruler's end when live), `aria-valuetext` `Live` or the date. Left and Right step `keyStepSec`; with Shift, `keyBigStepSec`; Home seeks to the start; End goes live. Space on the slider plays or pauses.
- Pressing on the ruler seeks there and drags (pointer capture); a drag never plays launches (Task 6). Releasing in the snap zone is live.
- The playhead and the bars' colours follow the clock without re-rendering the sky: only `Scrubber` subscribes to the full clock.
- Under reduced motion nothing animates; the playhead cuts.
- The feed: `ArrivalsFeed` gets the class `feed-replaying` while `useReplaying()`; the CSS sets its opacity to 0.4. It stays usable.
- `LEGEND` gains one entry, "Replay", built from `REPLAY`, `SCHEDULE.replaySec` and `REPLAY_STEP_SEC`: what the ruler covers, the two speeds, that states are to the hour and money to about a fifth, that planets and panels are today's, and that launches before the recorder's start are placed by pool creation time. The glossary's `replay-start` entry keeps its text; a second, `replay-reconstructed`, says a rebuilt history is labelled where it is shown. Both appear on "How it works" now that `FEATURES.replay` is true.

- [ ] **Step 1: Write the failing tests.** `web/test/replay/store.test.ts`: the frame loop runs only while playing and stops at live and on `dispose`; `useReplaySkyTime` changes about 120 times over a 12 s fast play at 60 frames a second, not 720, and about 10 times a second at the slow speed; a seek while paused is passed on at once with cause `other`, a Right key with `keyStep`; `useReplaying` re-renders only on the flip. `web/test/replay/Scrubber.test.tsx` (with the fixtures' store, a fake `raf`):

```ts
it('shows LIVE, a slider at the ruler end named Live, and no replay line', ...);
it('reaching for it asks for the launch record once; until it is there play is disabled and the label says it is loading', ...); // Review Focus 1
it('with the tables unavailable it says replay is unavailable and stays live', ...);
it('play shows REPLAY over a UTC date to the hour and the line about what is today\'s', ...);
it('thirty bars, the tallest full height, none taller; bars after the playhead carry the dim class', ...);
it('the launches-only band runs from the ruler start to the recorder\'s start, and over the whole ruler when the server has no state file', ...); // Review Focus 2
it('Right steps an hour, Shift+Right a day, Home goes to the start, End goes live, Space plays and pauses', ...);
it('a press on the ruler seeks there; a release in the last 1.5% is live', ...);
it('a hostile coin name in a life line is plain text, cut by sceneLabel', ...); // name '<img src=x onerror=alert(1)>\u202E' + 'A'.repeat(300)
it('has no style attribute in its markup', ...);
```

`web/test/css.test.ts`: `.sky-page` has `overflow: clip`; `.feed-replaying` has `opacity: 0.4`. `web/test/HowItWorks.test.tsx`: the "Replay" legend entry and both glossary entries are shown; with `features.replay` false they are not.

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** `main.tsx` makes the replay store and wraps the app in `ReplayProvider`; `SkyView` passes `<Scrubber />` as the compass's `foot` when `FEATURES.replay`. The clock gets `now` actions from an effect on `meta.generatedAt`. The bars and history are memoised on the tables' version and the state file's `builtAt`.
- [ ] **Step 4: Browser look** (controller): the scrubber at 1600 × 900 and 1280 × 720 against visual direction 7.6; the compass box's new height does not cover the factory row more than before; keyboard use; the built site's console is empty under the policy header.
- [ ] **Step 5: Run the gate.** Expected: PASS; `web/test/dist.test.ts` still finds exactly three scripts.
- [ ] **Step 6: Commit** `feat(web): the replay scrubber (plan 5, task 5)`.

---

### Task 6: The sky replays

**Files:**
- Modify: `web/src/scene/SkyView.tsx`, `web/test/scene/SkyView.test.tsx`
- Create: `web/src/replay/useReplaySky.ts`, `web/test/replay/useReplaySky.test.tsx`

**Interfaces:**
- Consumes: Tasks 4 and 5; `buildSky`; `SkyRenderer.play`; the compass's pings as `SkyView` already makes them for live launches.
- Produces:

```ts
/**
 * What the sky should draw: today's data when live, the replayed moment otherwise; and the events to play since the
 * last step. `events` is empty unless the step came from play or from a one-hour key step forward.
 */
export function useReplaySky(i: { companies: ReadonlyArray<CompanyView>; moons: ReadonlyArray<CoinView>; nowSec: number | null }): {
  companies: ReadonlyArray<CompanyView>;
  moons: ReadonlyArray<CoinView>;
  nowSec: number | null;
  replaying: boolean;
  events: ReadonlyArray<SceneEvent>;
};
```

**Rules:**
- Live: the three inputs are returned as they are (the same arrays, so nothing rebuilds) and `events` is empty.
- Replaying, with the tables ready: `companiesAt`, `moonRowsAt` and the time from `useReplaySkyTime()`; `buildSky` is then given that time as `nowSec`, so a replayed launch is gold and sits in the outer band as a fresh one does.
- Replaying before the tables are ready: today's data, no events.
- `events`: when the sky time moves forward and its cause is `play` or `keyStep`: `launchesBetween(prev, t, { flights: !reducedMotion })` then `tierChangesBetween(prev, t)`, where `prev` is the sky time before. Any other cause: none. At the fast speed one sky step spans about six hours of data, so the caps of call 8 apply to each.
- In `SkyView`: the hook's outputs replace `data.companies`, `data.moons` and the data time in the existing `useMemo`s; each event goes to `renderer.play` and, for a launch, to the compass pings, exactly as live arrivals do. **While replaying the arrivals watcher is not called at all**, so on returning to live its gap rule treats the list as a first list and nothing old flies.
- The sky's label gains `Replaying <date>.` while replaying. Selection, focus, hover and the drawer work as when live.
- New data during a replay (Review Focus 6): the replayed picture depends only on the tables, the state file and the step time; a new `system.json` changes planets' places only through the existing re-rank beat.

- [ ] **Step 1: Write the failing tests.** `web/test/replay/useReplaySky.test.tsx`:

```ts
it('live: gives back the very same arrays and no events', ...);
it('replaying: a planet\'s bodies are those of the sky time; nowSec is the sky time', ...);
it('a tick across a launch gives one launch event; a drag across the same launch gives none', ...);
it('a one-hour key step forward gives its launches; a one-day step and a backward step give none', ...);
it('300 launches in one step give 12 flights and 40 rings', ...);                    // Review Focus 7
it('under reduced motion launches come without flights', ...);
it('a new system.json during a replay changes no body', ...);                         // Review Focus 6
it('before the tables are ready it gives today\'s data', ...);                        // Review Focus 1
```

`web/test/scene/SkyView.test.tsx` (the fake renderer): replaying, `setModel` receives the replayed model and `play` the replayed launch; the arrivals watcher receives no list during a replay, and after going live a list with a new launch plays nothing, then the next new launch plays once; the label says `Replaying` with the date.

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Browser look and measurements** (controller, pane in view, built site under `preview`): play the 30 days at both speeds at 1600 × 900 and 1280 × 720; the frame rate while playing fast (record it; expected at least 50); the Berkshire burst at the slow speed (the belt thickens, flights go up from the factory, rings on the compass); drag across the ruler; keyboard stepping; reduced motion in headless Chrome with the setting forced; the tab hidden for a minute mid-play. Screenshots of the burst and of the launches-only band go to the ledger's `shots/`.
- [ ] **Step 5: Run the gate.** Expected: PASS.
- [ ] **Step 6: Commit** `feat(web): the sky replays the last 30 days (plan 5, task 6)`.

**Owner's look after this task.** The controller builds, serves the site locally and asks the owner to try the scrubber: play, both speeds, the burst of 1 Dec, a drag. It says exactly what to open and what to expect, and takes corrections before Task 7.

---

### Task 7: Replay one coin's life

**Files:**
- Modify: `web/src/cards/TokenCard.tsx`, `web/src/cards/cards.css`, `web/test/TokenCard.test.tsx`, `web/test/replay/Scrubber.test.tsx`, `web/test/scene/SkyView.test.tsx`

**Interfaces:**
- Consumes: `useReplayDispatch`, `useReplayClock`, `useStore().needReplay`, `useView().set`, `FEATURES.replay`, `pageMode` (the button exists only on the sky page).

**Behaviour:**
- On the sky page, a token card whose coin has a launch time shows a text button **"Replay this coin's life"** under its figures. Pressing it calls `needReplay()`, dispatches `{ type: 'life', companyId, mint, launchedAt: firstPoolCreatedAt }` and sets the view to that company and coin (the sky turns to the planet and keeps the card open, as any selection does). While that coin's life is on the ruler the button reads "Stop the replay" and dispatches `live`.
- No button: on the tables-only page (narrow, no WebGL), for a coin without a launch time, and when `FEATURES.replay` is false.
- The scrubber's life line (Task 5) names the coin; `Back to 30 days` and reaching the end both return to live on the 30-day ruler.
- While a life replays, the coin's piece or moon carries the white ring a selected coin already has, so the eye can follow it. When the coin is not a body at the replayed moment (before its launch, or faded) nothing is ringed.
- A life that began before the recorder's start replays launches-only up to that date; the scrubber's existing line says so. A coin with reconstructed observations shows `Includes reconstructed history`.

- [ ] **Step 1: Write the failing tests:** the button's presence and absence in each case above; pressing it dispatches the life with the coin's launch time and selects the coin; the button flips to "Stop the replay" and back; a life for a coin launched 200 days ago gives a ruler from its launch (not 30 days); the life line escapes a hostile name; the tables-only page renders no button and requests no state file.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Browser look** (controller): a life from a moon's card and from a dust coin's card; a coin older than the ruler; stopping midway; Esc closes the card and the replay goes on until stopped (the scrubber's `Back to 30 days` is always there).
- [ ] **Step 5: Run the gate.** Expected: PASS.
- [ ] **Step 6: Commit** `feat(web): replay one coin's life from its card (plan 5, task 7)`.

---

### Task 8: A promotion and a demotion are shown (may be cut; the controller asks the owner first)

This is the promotion and demotion half of plan 4's Task 7, which the owner cut on 5 Dec; the star-becomes-planet half stays cut (call 6 makes it invisible in replay). It serves the live sky and the replay alike.

**Files:**
- Modify: `web/src/scene/render/effects.ts`, `web/src/scene/render/renderer.ts`, `web/src/scene/legend.ts` (`SCENE.promoteSec: 1.6`), `web/test/scene/effects.test.ts`

**Behaviour** (visual direction 5.8; read `docs/superpowers/plans/2026-12-05-plan-4-sky-scene.md`, Task 7, for the approved wording and follow its promotion and demotion steps as written there):
- `play({ kind: 'promoted' })`: over `promoteSec` a gold point travels from where the coin's belt piece was to where its moon now is, and the moon's disc grows from nothing; a thin gold ring closes on the moon at the end. `demoted` is the reverse without the ring, in ink, not gold.
- Under reduced motion, or when the planet is behind the viewer, or when more than 6 such moves are already running: the redraw alone, as today.
- The move is drawn on the 2D effects canvas with the existing clock; it never changes the model.

- [ ] **Step 1: Write the failing tests** in `web/test/scene/effects.test.ts`, in the style of the flight tests there: a promotion draws for `promoteSec` and then nothing; its path ends at the moon's position at that time; reduced motion draws nothing; a seventh simultaneous move draws nothing; a demotion uses the ink colour.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Browser look** (controller): a replayed promotion from the sample's recorded history (find one with `tierChangesBetween` over the sample's range and step to it), at the slow speed and by key steps.
- [ ] **Step 5: Run the gate.** Expected: PASS.
- [ ] **Step 6: Commit** `feat(web): promotions and demotions are shown (plan 5, task 8)`.

---

### Task 9: Documents, whole-plan review, releases `recorder-v7` and `site-v4`

**Files:**
- Modify: `docs/runbook.md` (section 18), `docs/superpowers/specs/2026-12-03-solarsystem-design.md` ("Changes since approval (plan 5)", the `replay/...` row of 8.2, section 6's replay paragraph "as built"), `docs/visual-direction.md` (a dated note under 7.6: the second speed, the launches-only band, what is today's), `README.md`

- [ ] **Step 1: Documents.** Runbook section 18, in the style of 16 and 17:
  - **18.1** what changes and what does not (no `cdk deploy`; the recorder process and the database are untouched; only the publisher's code is new).
  - **18.2** update the server to `recorder-v7` with `solarsystem-update` as in 16.4, keeping the rollback line it prints. Check: within two minutes `curl -s --compressed "$SITE/data/v1/meta.json"` contains `"replay":{"state":"`, and `curl -sI "$SITE/data/v1/replay/state.json" | head -n 1` answers `HTTP/2 200`. If the first is missing after five minutes: the publisher's log line `replay state failed:` says why (how to read the log as in section 9); publishing itself is not affected, so there is no hurry.
  - **18.3** build and upload `site-v4` as in 17.2 and 17.3, **ending with 17.3's "Check the page itself is the new one"**.
  - **18.4** checks in the browser, each with what to expect: the scrubber with `LIVE`; pointing at it fills the day bars; play; the `launches only` band and where it ends (the recorder's start, 4 Dec); the slow speed over 1 Dec 23:00 UTC; a drag; "Replay this coin's life" on a moon's card; the narrow window has no scrubber. What is not a failure: a replay with few flights (call 8), today's numbers in panels (call 5).
  - **18.5** going back: each half alone. `site-v3` on `recorder-v7` is today's site; `recorder-v6` under `site-v4` gives launches-only replay.
  - The compatibility table gains `site-v4` (reads `recorder-v5`, `v6`, `v7`) and `recorder-v7`.
  - Record in the design document every call above as built, the measurements of Task 2 step 5, each ruling made while building, and what was left out (the reconstruction job; the replay time in the URL; replayed figures in panels; a star becoming a planet in replay; Task 8 if cut).
- [ ] **Step 2: Whole-plan review** on the most capable model, against the design, the visual direction and this plan's Review Focus, with the sample and a real browser, and the ledger's deferred items. One fix wave, one scoped re-review.
- [ ] **Step 3: The gate on `main`:** `npm ci && npm run build && npm run typecheck && npm test && npm run check:sensitive && npm audit --audit-level=high`, then `npm run rehearse` ending in `REHEARSAL OK`.
- [ ] **Step 4: Final look** at the built site under `npm run preview`: every check of 18.4 that needs no live server, at 1600 × 900 and 1280 × 720, reduced motion on and off, the frame rate while playing measured again; and once more against a publisher run on the backup database when there is one.
- [ ] **Step 5: Tag** `recorder-v7` and `site-v4` (annotated) on `main` and push the tags. Rebuild `docs/runbook.pdf` and send it. Delete `../plan5-backup.db` and say so. Hand the owner section 18, what was checked, every ruling, anything merged without an independent review, the API calls spent (expected: none), what was left out and why, and the facts for the 9 Dec decision (whether a real launch-to-moon story now exists in the data, with the coin's name).
