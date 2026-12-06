# SOLarSystem: design

Status: approved by the owner on 3 Dec 2026, reconciled with the visual direction. Plan 1 (the recorder and its AWS home), plan 2 (the publisher and the public address), plan 3 (stock tokens, token details, and the web app's tables, panels, cards and "How it works" page), plan 3b (the moon rule with a volume bar, what cannot be a memecoin, and the wider collection), plan 4 (the sky scene), plan 5 (replay) and plan 6 (the Solana and CoinGecko constellations, search, source and age on the tables, the planets by keyboard, and the sky as a strip on small screens) are built. Not built: the Superteam constellation (no shape approved). Where they differ from the approved text, the text below describes what was built, and the seven lists that follow say what changed and why.
Repository: NimoDreams/SOLarSystem (public). Entry for the CoinGecko "Long Tail" hackathon, deadline 15 Dec 2026 23:59 UTC.

Items marked **(call)** were decided by the design author, not by the owner. They can be changed without reopening the rest.

## Changes since approval (plan 1, 3 Dec 2026)

These record how plan 1 implemented the design and what building it taught. Two owner decisions changed afterwards, on 4 Dec 2026: the moon bars and wait, and the issuer rings (the two bullets that name the owner).

- **Moon demotion is "low since", not "two consecutive active sweeps"** (5). Counting sweeps let one stale reading count twice; the rule now needs a fresh reading at least 24 hours after the first low one (20 minutes when first built; see the 4 Dec change below).
- **New rule `moonDemoteMinGapSec` (24 hours; 20 minutes when first built)** in `shared/src/rules.ts` (5, 6a). It is what makes the second reading a real second look.
- **A memecoin can be recorded before its stock is known** (5). It is held under a stand-in company and joined to the real one later without losing history, so no launch is missed while the company list catches up.
- **Sweeps end on evidence, not on an empty-looking page** (8.1). A page the recorder cannot read makes the sweep incomplete, and an incomplete sweep zeroes nothing; one bad page once zeroed about 1,300 pools in review.
- **Pools are zeroed only after two complete sweeps missed them** (8.1). One missed sweep is too weak a signal for a 20-day unattended run.
- **Sweep intervals adapt to the universe** (8.1), as the design asked ("lengthen the sweep intervals rather than drop coverage"); the formulas are below.
- **Failures back off; crashes count as failures** (8.1). A retry every 5 minutes with no backoff could burn the quota on a page that always fails.
- **Every request has a 30 s timeout and never follows redirects** (8.1). A hang must not stall the loop, and a redirect would forward the key header to another host.
- **Access refusal ends the recording only after an hour** (8.1). A single 401 or 403 could be a blip; the recorder now probes and resumes by itself.
- **"Stock tokens on Solana" and "token details" jobs moved to plan 3** (8.1). They feed the panels and cards, which plan 3 builds.
- **Infrastructure for plan 1 is the recorder's home only** (8.4). CloudFront, the public site, CloudWatch logs and the alarm moved to plan 2. Other changes from review: a pinned image id, hand-written agent permissions with no general parameter read, a versioned bucket, a fixed service user id, release directories with `solarsystem-update`. Cost is about $17-18 a month, not $10.
- **A planet can have more than two issuer rings** (4, 5). Live data shows Nvidia with four Solana issuers. Settled by the owner on 4 Dec: every issuer gets a ring, and the rings thin to share one band (`docs/visual-direction.md` 5.2).
- **Moon bars raised and the wait lengthened (owner's decision, 4 Dec 2026)** (5, 10). A moon now needs $50,000 of liquidity (was $25,000) and is demoted only after staying under $25,000 (was $20,000) for 24 hours (was 20 minutes). Moons are meant to be a company's main memecoins and should rarely lose the title. Newly graduated pools are seeded with about $20,000 to $21,000, so the old bars sat on the edge of a dense pile of tokens. On the 2 Dec snapshot the new entry bar gives about 22 moons on 12 planets, against 49 on 16. Moons with no trading are still moons; volume drives their brightness. Changed again by the owner on 5 Dec 2026 (plan 3b, below): a volume bar to enter, a lower liquidity bar, and a silence limit.

## Changes since approval (plan 2, 4 Dec 2026)

These record how plan 2 implemented published data, CloudFront, the alarm and logs, and what building it taught. The first seven are the plan's own decisions; the rest came out of building and review.

- **The publisher is its own process and systemd unit, not a recorder job** (8.1, 8.2). Recorder jobs run one at a time and a sweep takes 5 to 8 minutes, so a job could not publish every minute. The process that writes public files also holds no API key and never calls CoinGecko; it opens the recorder's database read-only.
- **Replay files moved to plan 5** (8.2). They are derived from `events` and `observations`, which the recorder already stores, so nothing is lost by building them with the replay itself.
- **Table chunks are published under a versioned path**, `tables/<version>/memecoins-<n>.json`, with `meta.json` naming the current version (8.2). A reader can never mix chunks from two runs. Old versions expire after 2 days.
- **Planet history for heat lives in a small second database**, `publisher.db`, on the data volume: one sample per planet per hour (8.2, 8.4). It is not backed up; losing it resets "usual activity" to the days since.
- **Two alarms, not one** (8.4). The design's single alarm assumed the recorder wrote `meta.json`. Now that the publisher does, one alarm covers "nothing published" and a second "the recorder made no API call".
- **No custom domain yet** (8.4). The owner has none; the stack outputs the `cloudfront.net` address.
- **Logs to CloudWatch were built as a separable part** (8.4). Nothing else depends on them. They shipped.
- **Planet file names use `~` escapes, never percent-encoding** (8.2). A company id is turned into a file name of letters, digits, `.`, `_` and `-`, with every other byte written as `~` and two hex digits (`planets/unlisted~3aQ1.json`). S3 and static servers decode the request path before the lookup, so a stored key containing `%3A` could never be requested. The web app must build these names with `keys.planet` from `shared`.
- **No TLS 1.2 minimum yet** (8.4, 9). The default `cloudfront.net` certificate fixes the security policy at TLS 1.0, and a TLS 1.2 minimum cannot be requested without an own certificate. Viewers are HTTPS only; the minimum comes with a custom domain.
- **The user data no longer embeds the update script, and the update script updates itself** (8.4). First boot clones the repository at `recorderRef` and installs `solarsystem-update` from it; `solarsystem-update` installs a newer copy of itself from the release it is updating to and runs it in its own place, once. So a change to the update script no longer changes the user data (which stops and starts the instance), and one run adopts new behaviour. The move from `recorder-v3` to `recorder-v4` is the one exception: the old script on the running server does not know how to update itself, so that update is run twice. A rollback never puts back an older update script.
- **A rehearsal checks the server side before every release** (10). `npm run rehearse` lints the server scripts and runs the real build and the update script's whole life (the update from `recorder-v3`, the self-update, the publisher, a rollback and a roll forward, the first-boot bootstrap) in an Amazon Linux 2023 arm64 container, with stand-ins for systemd and no AWS. Agents run it before tagging a release.
- **Log shipping is optional by construction** (8.4). It is set up after the recorder and publisher have started, and each of its steps can only print one warning; none can fail an update or touch the recorder. A rollback to a release without its files leaves it running as it is.
- **The alarms fire later than their thresholds suggest** (8.4). Both use two 5-minute periods and treat missing data as breaching, so "nothing published" fires about 10 to 15 minutes after the last successful publish, and "recorder idle" (900 s without an API call) about 20 to 25 minutes after the recorder's last call. Because the publisher sends both metrics, a stopped publisher sets off both.
- **`404.html` is part of the site** (8.4). CloudFront answers every missing or forbidden path with 404 and that page, so `site/` must contain it; without it a miss would return S3's own error text. The placeholder page in `infra/site/` provides it until the web app does.

## Changes since approval (plan 3, 5 Dec 2026)

These record how plan 3 built the stock-token and token-details jobs, what the published files gained, and the first web app (tables, panels, cards and the "How it works" page, released as `site-v1` on the server release `recorder-v5`). The first twenty are the plan's own decisions; the rest came out of building and review.

**Measured on 4 Dec 2026, before the plan (9 API calls).** The batched endpoints the design called unverified work on this key (8.1). `/onchain/networks/solana/tokens/multi/{mints}` answers 30, 31 and 50 mints in one call, with price, total reserve in USD and 24h volume but no change of its own; with `include=top_pools` the top pool carries the 24h price change. `/onchain/networks/solana/pools/multi/{addresses}` answers 30 and 40 pools in one call, each with `locked_liquidity_percentage`. `/onchain/networks/solana/tokens/{mint}/info` has no batched form; it gives the holder count, the top-10 share and the mint and freeze authorities as `"yes"` or `"no"`. Megafilter pools already carry the 24h price change. The new jobs therefore cost about 1,400 calls a day against the design's 1,700: stock tokens of planets about 290, of stars about 110, token details at most 1,008.

- **The new jobs stop first when the day's budget runs short** (8.1). Governor shares: stock tokens of stars 60%, token details 65%, stock tokens of planets 70%, all below the lowest existing share (75%). Late in a busy UTC day, cards show older details, with their age.
- **Asteroid details refresh in turn, not every 24 hours** (6a, 8.1). About 1,850 asteroids do not fit in 1,000 calls a day. Moons refresh every 6 hours; then asteroids never fetched, most traded first; then the oldest. The "How it works" page computes "in turn, about every N days" from today's counts instead of promising a period.
- **A company's Solana figures** (6): price and 24h change come from its token with the most liquidity; liquidity and 24h volume are summed over its tokens (`solanaFigures` in `shared`).
- **A stock's 24h change is its top pool's change, and only when the stock token is that pool's base token** (8.1). Otherwise it is "not available".
- **A new published file, `moons.json`** (8.2): the full row of every moon, each minute, so the Moons tab and a planet's moon list are live and complete from a few kilobytes.
- **The Asteroids tab is built from the 30-minute table chunks, overlaid each minute with the live tier, liquidity and volume from `system.json`** (8.3). A coin launched since the last chunk takes its name from `arrivals.json`; the tab says "Full list as of <time>".
- **`Issuer.mints` became `Issuer.tokens`** (8.2): mint, symbol and Solana figures per token; a body's liquidity and volume may be `null`. The schema version stays 1.
- **`arrivals.json` holds launches, promotions, demotions and star-to-planet events only** (6, 8.2). Faded and revived events are left out, or from about 22 Dec they would fill the 200 rows; a fade shows on the token's badge and in the tables.
- **No sky yet, so no Sky/Tables switch** (6, 8.3). The tables fill the page, the panel and card sit on the right, the arrivals feed on the left on wide screens. The WebGL check and its notice are built and tested but switched off behind one constant until plan 4.
- **URLs are query strings on `/`** (8.3), like `/?tab=asteroids&company=<id>&coin=<mint>`, not paths: CloudFront answers unknown paths with 404, and query strings need no stack change.
- **The "How it works" page covers what plan 3 shows** (6a). Belts, factories, constellations, and what sizes, positions and colours mean are written in plan 4 with the scene.
- **A text filter above each table stands in for search** (6). Global search, small-screen mode and "replay this coin's life" stay in plans 5 and 6.
- **Text face by measurement** (8.3): Libre Baskerville if its files have tabular lining figures, otherwise Source Serif 4; display face Bodoni Moda; Latin subsets only, self-hosted. The outcome is below.
- **No images** (6, 9). A token logo's address is API text, and no link or address is built from API text.
- **Link patterns are fixed and few** (6, 9): Solscan for a mint, GeckoTerminal for a pool, and a DEX link only for a DEX whose pattern was loaded and seen to work (pump.fun, PumpSwap and three Raydium kinds). No CoinGecko coin-page link, because its id is API text.
- **A sample snapshot for contributors** (10): a real snapshot from the pre-release run, gzipped in `web/sample/` (about 1.9 MB), served by the dev server and labelled "Sample data from <date>".
- **`decideTier` is unchanged** (5). The held-moon reason is fixed where it is shown, in `explainTier`.
- **No schema-version bump** (8.2). The new tables and columns are additive; `recorder-v4`'s publisher and status were run against a `recorder-v5` database before the release, so `recorder-v4` stays a rollback target.
- **The site is built on the owner's Mac** from a `site-v<n>` tag and uploaded with two `aws s3 sync` commands (8.4). Site and server are released separately.
- **The runbook gained section 15** rather than a new section 10, so no existing section number or cross-reference changed.

What building taught:

- **The text face is Source Serif 4** (8.3). Libre Baskerville's digits are proportional, with no tabular figures, so the rule chose the fallback. A test reads the font files and measures the digits.
- **Only about 200 of the 1,436 issuer tokens have on-chain figures** (6, 8.1). The rest are unknown to the on-chain endpoint and show "not available".
- **Token details separate "checked" from "read"** (8.1, 8.2). Each details table keeps `checked_at`, which schedules the next look, and `fetched_at`, which moves only when values are written; the published `detailsFetchedAt` and `lockedFetchedAt` are the read times, so an age shown is the age of the values.
- **A 404 never erases stored details** (8.1). A token or pool that answers "not found" keeps the values it had; only `checked_at` moves. A failed info call stamps that token, ends the run's info calls and still tries the pools call once, so an outage costs about two calls a run instead of seven retry cycles.
- **The 24h change is written as read** (8.1). A later reading without a change clears the stored one instead of keeping a stale value with no age.
- **A stand-in's quote token is published under an issuer `unknown`** (8.2), with its Solana figures, so an unlisted planet's panel has figures too.
- **A failing batch of stock tokens no longer blocks the batches after it** (8.1). Each batch fails alone; two failures in a row end the run, and the first error is rethrown so the job backs off.
- **The web re-validates every file and verifies its content hash** (8.3). Everything read from `/data/v1/` is checked field by field as untrusted input, and a file whose bytes do not match the hash `meta.json` names is treated as not yet updated, so the page never shows a half-updated mix.
- **Each file is dated by the `meta.json` that first named it** (6a, 8.3). A time shown beside data is the publish time of the file it came from, never a time that moves on its own.
- **Money in explanations is truncated to whole dollars** (6a). Rounding could print "$50,000 is under the $50,000 bar"; truncating can only show up to 99 cents low.
- **Tier lists in URLs are canonical** (8.3): moon, asteroid, dust, faded, in that order, so a shared link reads back to the same view.
- **Vite and its React plugin are pinned to releases at least a week old** (9). The newest patch releases were two days old when the build was set up.
- **The rehearsal checks that the server release holds no web packages** (10): no `react`, `react-dom` or `@vitejs/plugin-react`. Vite itself is present legitimately, as a peer of the root test runner.
- **The server build gains a test library from the next release after `recorder-v5`** (8.4): jsdom, about 22 MB, a dependency of the root test runner. It is never loaded by the recorder; the build takes slightly longer.
- **Platform functions handed to the data layer are wrapped** (10). A browser refuses `window.setTimeout` called without its receiver, which jsdom allows; a test now guards the wiring, and every web task was also checked in a real browser under the live Content-Security-Policy.
- **A `moons.json` may be absent** (8.2, 8.3). The site can be newer than the server, or the server rolled back to `recorder-v4`: the page then loads what it has and says "not available" for the rest.

## Changes since approval (plan 3b, 5 Dec 2026)

These record how plan 3b changed the moon rule, left out tokens that cannot be memecoins, and added a second pool listing, the wider collection (released as `recorder-v6` and `site-v2`). The first five are the owner's decisions; the next nine are the plan's own calls; the rest came out of building and review.

**Measured on 5 Dec 2026, before the plan (820 API calls).** The main listing (megafilter with `quote_token_preset=rwa_stock`) returns almost only xStocks-quoted pools (6,885 of 6,896 sample rows, 42 distinct quote mints), and never a pool whose stock token is the base token; `base_token_preset` is ignored. `GET /onchain/networks/solana/tokens/{mint}/pools` lists a token's pools either way round, 20 a page, sortable by 24h volume or transactions, with no newest-first sort. 106 stock tokens outside xStocks have on-chain figures, and their pool universe is far larger than ours (one token over 12,800 pools), so collecting all of it is impossible inside the budget; but the traded pools sit at the top (per token, the last pool with any 24h volume is at position 11 at the median, 54 at the 90th percentile), and one pass that reads each token until volume runs out costs about 153 calls. Stock tokens are also pooled against currencies (USDC with 88 companies, wrapped SOL 79, USDT 11). Of 27 moons in the sample, 13 were setup or test tokens with $0 volume, 7 were themselves listed stock or commodity tokens, and 7 traded and were not stock tokens. The rule "liquidity at least $25,000 and 24h volume at least $5,000" on the combined set gives 26 moons (12 known, 14 new) and no setup token.

The owner's decisions (5 Dec 2026):

- **A memecoin becomes a moon when the liquidity of its deepest pool is at least $25,000 and its 24h volume is at least $5,000** (5, 6a). Was: liquidity of at least $50,000.
- **A moon loses the title in two ways only** (5): its liquidity stays under $15,000 for 24 hours (the existing "low since" rule, its bar lowered from $25,000), or it has not traded for 7 days. A quiet day costs nothing.
- **A token that is itself a listed tokenized asset is not a memecoin** (5). It leaves the memecoin tables and counts.
- **The wider collection runs every 2 hours and reads only pools that trade** (8.1). It is paid for by reading 2 pages of "most active" each minute instead of 3.
- **An owner-kept list of established tokens that are not memecoins is not built now** (5). It is an optional improvement after the planned work.

The plan's calls:

- **Currencies are not memecoins either** (5). A fixed list by mint address of the tokens stocks are quoted in (`BASE_CURRENCIES` in `shared`: USDC, SOL, USDT and five more). Without it the wider collection would have crowned USDC a moon of 88 planets. It holds currencies only; it is not the deferred list of established tokens.
- **When the new rule first runs, every existing moon is judged again as if it were new** (5). One that does not meet the entry rule at that moment is demoted with a recorded reason; otherwise the setup tokens would have kept the title for up to 7 days.
- **Rows of tokens that cannot be memecoins stay in the database and are left out of every published file** (5, 8.2). History is never deleted. A stock whose only "memecoins" were such tokens becomes a star again.
- **Pools found by the wider collection are marked, and each listing zeroes only its own** (8.1). The active sweep never sees them, so without the mark it would zero them.
- **The wider collection reads every listed stock token with on-chain liquidity that the main listing does not cover** (8.1), following the data, not an issuer name. As built, "covers" means the main listing has returned that token as the quote token of at least ten pools (below).
- **For those stocks only traded memecoins are collected** (6a). Their dust counts are incomplete, and a new memecoin appears only once it trades, up to 2 hours late as planned; as built, on a token with nothing traded yet it can be several passes late (below). "How it works" says so.
- **The wider job's budget share is 80%** (8.1), above the company list (75%) and below the full sweep (85%).
- **The sample snapshot is not recaptured** (10). It stays a dated snapshot under the old rules; the page prints the rule values from the data it loads.
- **Rolling back to `recorder-v5` is safe but lossy** (8.4): it runs the old rule values and its active sweep zeroes the wider pools' volume. Going forward again restores them within a pass.

What building taught:

- **The rule change is applied once, at recorder start, with a recorded reason** (5, 8.1). It runs in one transaction with a stored rule epoch (`RULES_EPOCH` in `shared`), so a restart, a rollback to `recorder-v5` and a roll forward never run it again. A demoted moon's event names only the bar it missed ("Demoted when the rule changed: 24 hour volume $0 is under $5,000"). The log line counts every stored moon, including stored tokens the site never shows. A consequence: a token re-promoted under the old rule during a rollback is not judged again on the way forward; it leaves through the silence rule.
- **Each listing zeroes only its own pools** (8.1). `pools.source` records which listing first stored a pool and never changes. The active sweep zeroes only pools first stored by the main listing; the wider collection zeroes only its own, under its own completeness.
- **Completeness is per stock token, not per pass** (8.1). The plan made a wider pass complete only when every token was read to its end. Review showed that one busy token still trading at the page cap, or one token failing every pass, would then have stopped all wider zeroing for good, so a wider moon whose pool stopped trading would never have lost the title. As built, a token read to its natural end records the pass, and its wider pools missed by two such reads are zeroed; a capped, failing or unreached token withholds zeroing for its own pools only.
- **Moons the listing did not show are read directly** (8.1). Every stored wider pool of a moon that a pass did not see is refreshed through `pools/multi` (at most 3 calls a pass, 40 pools a call), so a moon never depends on the listing alone and the silence rule can always fire.
- **A stock token is left to the main listing only once that listing has returned it as the quote token of at least ten pools** (8.1). The main listing returns a stray pool or two for tokens it does not really cover; one stray pool must not take a token, and the moons on it, out of the wider collection. A few tokens are read by both listings.
- **The live run found 233 targets, not the 106 measured** (8.1). The ten-pool rule above keeps as targets 121 stock tokens the main listing covers only thinly, xStocks tokens among them, beside the other issuers' tokens. A full read of all of them took 197 pages (2,060 pools, 114 s); read in mint order under a fixed stop, the same tokens at the end of the order would never have been read.
- **Hot tokens every pass, cold tokens in turn, under a 150-call stop** (8.1). A wider pass stops at 150 calls, pages and moon refreshes together (the moon refresh keeps its 3-call reserve inside them), so the job costs at most 1,800 calls a day, inside the planned 1,836. A target is hot when one of its stored wider pools trades at the active bar or its memecoin is a moon, and cold otherwise. Each pass reads the hot tokens first and the cold ones with the calls left; each tier starts where the stop last cut it short (a stored mint, not an index, since the tiers change between passes) and wraps round. So a token known to trade is read every 2 hours, and a memecoin on a token with nothing traded yet can be several passes late. (Built first with a 200-call stop and mint order; changed before release.)
- **A token with wider pools stays a target** (8.1), whatever its count of main pools. Otherwise a token reaching ten main pools would have left the targets while its wider pools still traded, and those pools would have been zeroed with nothing reading them again (seen live: a token at nine main pools with five wider ones).
- **One named token excluded by the owner** (5; owner decision, 5 Dec 2026). "Anthropic - Backpack Securities" (ANT, mint `ANTBTZQ1EUuTxUs3tfeampxdqTWPHmwyJmcWj4xoAyNe`) is a tokenized asset that CoinGecko's stock list does not carry, so the listed-asset rule could not see it; in the live run it was the top moon of one planet. It is listed in `EXCLUDED_TOKENS` beside `BASE_CURRENCIES` and left out wherever the currencies are: not stored by either listing, never refreshed or counted hot by the wider pass, and rows stored earlier are left out of every published file. Only this mint; the wider owner-kept list stays deferred.
- **The live run, 5 Dec 2026** (5, 8.1). After the rule change and wider passes: 27 moons, the four named tokens among them; every "fee vault setup" row is dust; 102 planets against 40 before.
- **The silence rule depends on stored volume being corrected** (5, 8.1). Silence counts from the last reading with 24h volume of $1 or more; a pool that is no longer read keeps its last volume until it is zeroed, which would keep a moon "active" for ever. So every sweep kind also recomputes moons that have been silent for 7 days, and the wider collection zeroes its own pools when they drop out. A moon trading $2 a day is never silent; demotion lands about 7 to 8 days after the last trade, plus up to one full-sweep interval.
- **The web explains only the rules the server reports** (6a). A rule missing from `meta.json` is not in force there: an explanation never states it, and "How it works" neither lists it nor shows the sources and limits that ship with it. So `site-v2` on `recorder-v5` data says what that server does. The reverse is not true: `site-v1` on `recorder-v6` data states the moon rule without its volume half and words the rule-change and silence demotions as low-liquidity ones. So the release order is site first, then server, and going back is server first, then site.
- **Popovers render in a top-level layer** (6). On the live site a tier badge's reason opened in the side panel made the panel scroll sideways and sat out of view: the popover is fixed-position, and the card's slide-in transform made the card its containing block. It now renders into the page's top level, only while open, placed and clamped to stay fully in view; the cards slide in by their margin instead of a transform.
- **No schema-version bump** (8.2). One column (`pools.source`) and one table (`wide_tokens`) are additive; the published file shapes do not change, and `meta.rules` gains two keys (`moonVolumeUsd`, `moonSilentDays`).

## Changes since approval (plan 4, 5 Dec 2026)

These record how plan 4 built the sky scene, released as `site-v3`: the web app only, with no recorder release and no stack change, reading `recorder-v5` and `recorder-v6` data. The plan made sixteen calls, approved by the owner with the plan; the first list says what became of each. Then come the owner's two decisions during the build, the rulings made while building that changed the plan, what building taught, and what was left out. Every number that shapes the scene is in `SCENE` in `web/src/scene/legend.ts`.

The plan's calls, as built:

- **1. The band keeps the approved spacing rule: replaced.** It was built as approved (one band, arcs by `radius × 3.4 + 34`), plus a label rule that stands: a planet's label is hidden when it would overlap the label of a bigger planet, and shows on hover and selection. At the owner's first look the single band, with about 100 planets, was too crowded. It became three loose rows (below).
- **2. No recorder release: stands.** The scene reads `system.json`, `moons.json`, `arrivals.json` and the planet files as they are. So two things the visual direction asks for are not drawn: dust fading over its last days (a body in `system.json` carries no last-active time), and a smaller per-minute file for visitors (data use stays as in plan 3).
- **3. Under 900 px wide, the tables only: stands** (6, "Small screens").
- **4. Constellations, replay and search are not in this plan: stands.** Their "How it works" entries stay hidden; the compass strip's box has no scrubber yet, and the top right is empty.
- **5. One belt point is one memecoin, nothing else: stands.** No decorative particles; a thin belt looks thin.
- **6. A launch is fresh for 24 hours: stands.** Gold, in the outer 14% of the belt, the same window as the panel's "launched in 24h".
- **7. The scales the documents left open: stand, one changed.** Asteroid brightness runs from 30% with no trading to 100% at $100,000 of 24h volume, by logarithm. A moon's radius runs from 3 px at $1,000 of 24h volume or less to a quarter of its planet's radius at $1,000,000, by logarithm. A star's core (0.75 to 2 px) and glow (3 to 12 px) grow with market cap from $10 million to $1 trillion, by logarithm. A piece that is not fresh moves inward by the logarithm of its age and reaches the inner edge at 180 days. Changed in review: an asteroid or fresh piece is 1.2 px at $500 of liquidity or less (the plan said 0.6 px), up to 2.5 px at $25,000; dust stays 0.9 px. At 0.6 px a weak asteroid was smaller and fainter than dust, against section 5's "asteroids are visibly larger than dust".
- **8. Ranks and sizes are applied every 5 minutes: stands, with one addition.** Never while the pointer is down or a planet is selected; planets glide for 3 seconds, the shorter way round, and move at once with reduced motion. Added in review: when the set of planets changes (one appears or leaves), the new layout is applied without waiting for the beat, still only with the pointer up and nothing selected, so a new planet never sits on a neighbour for five minutes.
- **9. Unlisted stand-ins are drawn as planets at the quiet end, in grey: stands.** One in the sample.
- **10. Planet body colours from a hand-made file: stands.** `web/src/content/planet-colours.json` colours 51 of the 99 planets of the 5 Dec sample; the other 48 are grey, among them the stand-in and companies whose brand colour is gold (gold is for events only). As built, each colour keeps its brand hue at saturation 30% to 50% and lightness 42% to 58%, a testable form of the visual direction's "roughly 35-45% / 45-55%"; an approved example outside that band is muted into it at the same hue. The owner approved the colours from one image sheet on 5 Dec 2026; more corrections may come later.
- **11. Moons keep their orbit by seniority: stands.** Ruled in review: a planet's moons are its tier-0 bodies in `system.json`, the minute's truth; the `moons.json` row supplies only the name and the moon-since time. A moon without a row is drawn with no name, last in orbit order; a row without a body is not drawn.
- **12. At most 12 launch flights at once: stands.** In a burst the rest land with the gold ring alone.
- **13. Links from before this release still work: stands.** `/?tab=moons` and the like open the sky with that tab chosen in the drawer; `view=tables` opens the drawer.
- **14. The sky is not keyboard-reachable object by object: stands.** The arrow keys turn and tilt it, and Esc steps back one level at a time (an open token card first, then the planet), as the page's own Esc does. The sky keeps the image role; its label says how many planets and stars it shows, that the arrow keys turn it and that the tables hold the same data. The tables remain the complete keyboard route to every body. Plan 6 owns the scene's accessibility.
- **15. The sample snapshot is replaced: stands.** A 30-minute local run of the `recorder-v6` code, 2,587 API calls (the plan estimated about 2,750): 1,117 companies, 99 planets (one of them the stand-in) and 1,018 stars; 25 moons, 2,281 asteroids, 5,060 dust and 1,453 faded. A fresh capture has no heat history, so every ratio is 1 and ranks follow activity alone; the page says "Sample data".
- **16. Left for plan 6: stands.** Source and age on table cells, on the panel's moon list and on feed rows; "how this works" links on launch and new-planet reasons.

The owner's decisions (5 Dec 2026):

- **Three loose rows instead of one band (the owner's first look).** In the owner's words the band was so crowded that "it makes the application useless". The owner asked for smaller planets and at least one more row above and one below the band, not the whole sphere, and for planets that do not look aligned in rows. As built: planets are ordered by heat rank as before (stand-ins last, by id), and the planet at order k goes to row k mod 3: middle (+3°), upper (+13°), lower (−7°), so the three hottest sit together in front. Within its row each planet claims an arc of `radius × 3.4 + 34`, scaled so that the row's arcs fill 360°; the first of a row sits at the row's start, the next to its right, the next to its left, alternating outward. The upper row starts a third of its average arc to the right, the lower row a third to the left. Every planet is then nudged by fixed amounts from its id: up to 22% of its arc sideways (not the hottest, which stays at azimuth 0°) and up to 3.3° up or down. The radius runs from 6 px to 30 px (was 7 to 46). The rows sit 2° higher than first proposed (+1°, +11° and −9°), so that lower-row labels clear the factories, which stay at −15°. On the sample, over the whole circle, no two globes overlap at the landing view. The owner's note for the long term: planet sizes may need to follow the size of the screen.
- **Task 7 cut.** The plan's animations for a promotion, a demotion (visual direction 5.5) and a star becoming a planet (5.6) are not built. They redraw without animation at the next update, and the arrivals feed lists them as before. A candidate for plan 5.

Rulings made while building that changed the plan:

- **The arrival rule** (replaces the plan's "a launch no older than 180 seconds"). A launch's time is the pool's creation time on chain; CoinGecko's indexing lag plus up to a minute for the launch job and a minute for publishing could exceed 180 seconds, so no flight might ever have shown on the live site. As built, the page shows an arrival when it was not in the previous arrivals list and that list was seen no more than 180 seconds earlier on the data's own clock; after a longer gap (a hidden page, a stalled feed) the list counts as a first list and nothing is replayed. A launch must also be less than 24 hours old (the fresh window). So a launch indexed late still flies, with its true age in the feed.
- **Dragging** (departs from the visual direction's "movement follows the pointer exactly"). Sideways movement changes only the direction and vertical movement only the tilt, each at the rate that is exact at the screen centre, so a sideways drag cannot slide the tilt to its limit. Near the screen edges the grabbed point slips a little under the pointer.
- **Two notices, not one.** "WebGL is unavailable" stays for a browser without WebGL. When the sky's script could not be fetched or its WebGL context was lost, the page says "The sky could not be shown this time. Reloading the page will try again; the tables hold the same data." The plan asked for the existing notice, which would have been untrue in those two cases.
- **A choice in the arrivals feed closes the drawer**, as a table row does, so the selection never opens under the drawer.
- **Issuer rings**: a ring's radius is its inner edge for any number of rings, matching "the band from r + 5"; renderers stroke at radius plus half the width.
- **Light over a transparent canvas.** Belts, glows and stars are drawn premultiplied (blend ONE, ONE_MINUS_SRC_ALPHA), not with the plan's additive factors, which assumed an opaque canvas and showed nothing over the separate paper canvas.
- **The double frame's insets scale with the window; its line widths do not**, so hairlines stay hairlines.
- **Scene labels wait for the page's fonts** (with a timeout) before their first draw, and redraw when the fonts arrive; canvas text would otherwise fall back to a system face.

What building taught:

- **The thresholds for a big planet moved down.** With radii up to 30 px, the large label (16 px) and the wider belt (2.7 r) apply above 22 px, not 28 px and 30 px as in the visual direction. The focused zoom `min(3.4, 150 / radius)` is now always 3.4.
- **The code split.** The page is three scripts: the entry (the page around the sky and the tables, about 334 kB, 105 kB gzipped), the sky's own chunk (about 34 kB) and the renderer with three.js (about 558 kB, 142 kB gzipped). The last two are fetched only when the sky is shown, after the page around it is drawn. three.js and `@types/three` are pinned at 0.187.0, published on 30 Oct 2026; `@types/three` brings a few type-only and development packages that are never bundled.
- **Frame rate.** 60 frames a second at 1600 × 900 with 20,000 belt pieces (a development-build stress switch that repeats the sample's bodies), on a development laptop, in a desktop browser window and in headless Chrome; also with a 12-flight burst. The first frame came about 2 seconds after loading under `vite preview` with the sample in headless Chrome (2.3 seconds with 20,000 pieces). That is the built site served on the same machine; the 3-second target over the public address is still to be measured.
- **When many ranks move at once, planets pass through each other** during the 3-second glide, because under three rows one planet moving up a rank moves every planet after it to another slot, row and side. It is left as it is for the owner to judge.
- **With two to four planets**, the outer rows' planets sit far round the circle, so "hotter planets sit nearer the front" does not hold for so few. Not a case the live data has.
- **At 1280 × 720 the arrivals feed covers the left end of the rows.** As specified; the sky can be turned.

What was left out, and why:

- Dust fading over its last days, and a smaller per-minute file for visitors: both need a recorder release (call 2).
- Constellations: a later plan, and each shape needs the owner's approval first.
- Replay and its scrubber: plan 5.
- Search: plan 6. A text filter above each table still stands in for it.
- Small screens: plan 6. Under 900 px the page is the tables only, with no sky strip.
- The sky reachable by keyboard object by object: plan 6 (call 14).
- Source and age on table cells, on the panel's moon list and on feed rows: plan 6 (call 16).
- The promotion, demotion and star-to-planet animations: cut by the owner (above).

## Changes since approval (plan 5, 6 Dec 2026)

These record how plan 5 built replay, released as `recorder-v7` (the publisher only: the recorder's jobs and the database schema are unchanged) and `site-v4`. The owner approved the plan on 5 Dec 2026 with fifteen calls; the first list says what became of them. Then come the owner's look and decision during the build, the rulings made while building, what building taught, what was left out, and what was merged without an independent line-by-line review. The plan made no CoinGecko API call. The numbers the scrubber and the replayed sky work by are in `REPLAY` in `web/src/replay/config.ts`, `REPLAY_STEP_SEC` in `shared/src/replay.ts`, `SCHEDULE.replaySec`, and in `SCENE` (`maxFlights`, `promoteSec`); the caps on the state file are `REPLAY_MAX_STEPS` in `shared/src/replay.ts` and `REPLAY_MAX_BYTES` and `REPLAY_MAX_TOTAL_STEPS` in `web/src/data/validate-replay.ts`.

The plan's calls, as built:

- **1. Launch replay reads the table chunks, not a new file: stands.** Every memecoin in the chunks with a finite launch time (its first pool's creation time) can be replayed; a coin with no launch time or no table row is never drawn in replay. A launch from the last half hour joins the replay when the next chunks are built.
- **2. The tables are fetched when the visitor first reaches for the scrubber, not at page load: stands.** Pointing at, focusing or clicking the scrubber asks for the tables and the state file, once; so does a card's "Replay this coin's life". Until the tables are in, the day bars are empty and play is disabled.
- **3. Before the recorder's start, a coin is drawn from its launch at its present state: stands.** A coin faded today is drawn as dust until `fadeAfterDays` after its last recorded activity, then not at all; a faded coin with no last-active time is not drawn. From the recorder's start on, a coin with recorded states is drawn in its first recorded state until its next recorded change, and so on; a coin with none is drawn at its present state throughout.
- **4. Recorded states to the hour, money to steps of about 19%: stands.** A coin's liquidity and 24h volume are each a level `1 + round(2 × log2(usd))`, packed with the tier into one number per step (`packState`). Measured on the real database (below), the file is far under the limit set for the hour step, so `REPLAY_STEP_SEC` stays 3,600 seconds. No panel or card prints a replayed figure.
- **5. While replaying, panels, cards, tables and the feed show today's figures: stands.** The line under the ruler says "Belts, launches and moons as they were. Planets, panels and tables are today's."; the feed dims to 40%.
- **6. Planets keep today's size, place and rings while replaying: stands.** A star becoming a planet is not replayed.
- **7. Two play speeds: stands.** The speed button reads "30 days in 12 s" (the whole ruler in `REPLAY.playSec`) or "1 hour a second" (`REPLAY.slowRate`, one hour of data a second). Under reduced motion play moves one day a second, in whole days. With the playhead focused, Left and Right move one hour, Shift with an arrow one day, Home goes to the ruler's start, End to live, Space plays and pauses (one ruling below changed how a step works).
- **8. Replayed launches fly only when played or stepped forward: stands.** A drag redraws without flights. At most `SCENE.maxFlights` (12) fly per step and at most `REPLAY.maxRings` (40) more land with a ring; the rest only appear. As built, only launches from the five factories fly, as on the live sky, and a coin that is not drawn at that moment (faded, or past its fade date) is neither flown nor ringed.
- **9. The replay time is not in the URL: stands.** A link opens the live sky; "How it works" says so.
- **10. One state file, `replay/state.json`, rebuilt every 30 minutes and named in `meta.json` by its hash: stands.** No bucket rule and no `cdk deploy`. A coin is listed only if its state changed at least once while recorded, or it has reconstructed observations. Measured below: 145 KB gzipped and 150 ms, against the limits of 2 MB and 5 s.
- **11. A failed or slow replay build never stops publishing: stands.** It is caught and logged (`replay state failed: ...`) and the last good file stays named; one ruling below sets when it is tried again.
- **12. The reconstruction job is not in this plan: stands.** The file carries a `reconstructed` mark per coin, the scrubber labels such a life "Includes reconstructed history", and a coin's life can start before the 30-day ruler. The facts for the owner's 9 Dec decision are under "What building taught".
- **13. The sample snapshot is rebuilt from a copy of the backup: stands.** The owner fetched the nightly backup of 6 Dec (observations from 4 Dec 17:57:53 to 6 Dec 02:59:20 UTC); the publisher was run once against it locally, read-only (its checksum was unchanged afterwards). The sample is 118 files, about 2.95 MB gzipped, with a replay state file of 144 KB gzipped, so the dev server replays real recorded history. No API call.
- **14. Promotion and demotion are animated in the last task, which may be cut: built** (the owner's decision, below). On the live sky and in a replay alike, a promotion shows over `SCENE.promoteSec` (1.6 s): a gold point travels from the coin's belt piece to its moon, easing out, the moon's disc grows from nothing, its orbit line draws itself in behind the point, and from 60% of the move a thin gold ring closes on the moon and fades. A demotion is the reverse in ink: the disc shrinks at the moon's place while an ink point travels to the belt piece and the old orbit fades, with no ring. Only the redraw is shown under reduced motion, for a planet out of view or behind the viewer, when the coin's earlier place cannot be found in the model drawn now or the one before it (a position is never invented), and when six moves (`MAX_MOVES`) are already running. When six are already running, a move on the selected planet takes the slot of one not yet drawn that is not on the selected planet, and is shown. The moves are drawn over the scene; the model is never changed. In a replay a change plays only when played or stepped forward, as launches do, and shows at the start of its recorded hour (call 4). A star becoming a planet is still not animated.
- **15. Either release may be installed first: stands.** `site-v4` on `recorder-v5` or `recorder-v6` (no `replay` field in `meta.json`) replays launches only over the whole ruler and says so; `site-v3` ignores the new field. The runbook (section 18) installs the server first so the site finds the state file at once.

The owner's look and decision (6 Dec 2026): after the sky replayed the last 30 days (before the coin-life button), the owner looked at the built site and answered "Looks right, go on"; no corrections. Asked whether to build or cut the promotion and demotion animation (call 14), the owner said "Build Task 8"; it was built.

Rulings made while building that changed or completed the plan, each with its reason:

- **The replay clock holds one more field**, the reduced-motion play time not yet spent on a whole day (`heldSec`). The plan asked for play to move in whole days under reduced motion and for the clock to be a pure reducer; the time between ticks has to be kept somewhere. Cost: none.
- **A state file whose `from` is null** (only reconstructed coins, no observation of the recorder's own) **is read as "no recorded period"**: those coins follow call 3. Nothing in such a file says which hour its steps count from. It cannot occur in this plan (no reconstruction job); a plan 5b that adds reconstruction must give such a file a base time.
- **`from` is the first hour of a memecoin observation the recorder made itself**, filtered as the coins are. The file describes memecoins only. Cost: `from` can be a little later than `meta.json`'s `recordingStartedAt`; the scrubber uses the file's `from` (on the live data, 4 Dec 2026, 17:00 UTC).
- **A coin is listed for a reconstructed row only when that row has one of the four tiers.** A listed coin must have at least one step, or the site's reader would drop it. Cost: none.
- **Every failed replay build, the first included, waits 30 minutes before the next try**, as the plan's own sentence said ("retried after replayEvery, not every minute"). Cost: after a failed first build `meta.json` names no state file for up to 30 minutes, and the site shows launches only meanwhile.
- **The state file alone is read with caps**: 32 MB decoded (refused by its announced length before reading, or by its length before hashing and parsing, and treated as a failed fetch), 2,000,000 steps in all (the file is refused), and a bound on a step's hour (that coin is dropped). The plan's review focus expected caps to hold against a 50 MB body. Other published files keep their unbounded read (same origin, as before).
- **The scrubber's code stays out of the entry script.** `history.ts`, the scrubber and the replayed sky are reached only through the sky's chunk; the entry holds only the clock, `REPLAY` and the replay store, so a tables-only page fetches no scene or replay code beyond those. The build still has exactly three scripts.
- **An arrow key moves exactly one step** (replaces the plan's "a step is a seek to t plus the step"). The snap to live, within the last 1.5% of the ruler, belongs to the pointer only; with it, a step back of one hour from live landed inside the 10.8-hour snap zone and snapped back, so the arrow keys could never leave live. A step is clamped at the ruler's start and goes live only on reaching its end.
- **In a coin's life the fast speed reads "This life in 12 s"**: "30 days in 12 s" is untrue on a life's ruler. Cost: one more interface string.
- **While replaying, a selection is never cleared because the coin is not in the replayed sky.** The plan asked for selection, focus, hover and the drawer to work as when live; dropping the coin closed its card for good and removed it from the URL. The card stays open with today's figures (call 5), nothing is ringed while the coin is not a body, and the ring returns when a later moment has it. Cost: a card can be open for a coin the replayed sky does not show; the scrubber's line already says panels are today's.
- **The arrivals watcher is off whenever the clock replays**, not only once the replay's history is ready: the plan's rule was that it is "not called at all" during a replay.
- **On leaving a replay the arrivals watcher starts afresh**, so the next list is treated as a first list whatever the replay's length. The plan's stated outcome is that nothing old flies; relying on the 180-second gap alone would have flown arrivals after a short replay. Cost: a launch published during a short replay does not fly.
- **During a coin's life the white ring follows the life, not the open card.** Esc closes the card and the replay goes on; the ring is there so the eye can follow the coin. Cost: a ring with no card open until the life ends. As built the ring holds while that coin's company stays selected.
- **A life pressed before the launch record has loaded starts playing by itself when the record arrives**, rather than waiting paused at the launch: the button says "Replay", and a second press on the small play button was a stumble seen in the controller's look. A pause, seek, step or stop made meanwhile is kept: it ends the wait, and the life does not start over it.
- **A test that failed now and then in CI** ("a cached planet file keeps its own time", in the token card's tests) **was fixed at its cause in Task 4's branch**, as its own commit, rather than in Task 7, which touched that file: it had failed CI once and a local gate once in this plan.
- **The state file is cached for 30 seconds (`CACHE_SECONDS.replay`, as `moons`), not the plan's 300**, after the whole-plan review: the file sits at one fixed address and is checked against the hash named in `meta.json`, so an edge copy kept for five minutes would give a fresh visitor a launches-only replay, with the wrong reason on screen, for up to five of every thirty minutes. Cost: none; the site fetches the file only when its hash changes.

What building taught:

- **The state file, measured on the real database** (the 6 Dec backup, one publisher run at `main` 3d231c8): 3,354 coins with 11,376 steps, 145,248 bytes gzipped (269,105 raw), built in 150 ms; the whole publish cycle took 470 ms for 118 files. The database held 66,559 observations, none reconstructed, and these events: 10,345 launches, 5 promotions, 13 demotions, 29 fades, 114 revivals, 107 stars becoming planets.
- **The facts for the 9 Dec decision, as of the backup of 6 Dec 2026, 02:59 UTC.** No memecoin launched since recording began had become a moon. Five promotion events have a launch event for the same coin, but every one of those launches predates the recording (a launch event carries the pool's creation time). 1,133 coins had launched since recording began. The closest real story: the Nvidia memecoin launched on 3 Dec at 23:42 UTC, 18 hours before recording began (the plan's candidate `Poop`), was recorded being promoted from asteroid to moon on 5 Dec at 16:56:59 UTC.
- **Frame rate while playing** (the built site under `vite preview` with the sample, headless Chrome with the GPU on, as in plan 4; the desktop browser pane was throttled and its numbers meant nothing). At 1600 × 900: live 60 frames a second; fast play 57.7 (worst frame 83 ms), the ruler in 12.1 s; slow play across the 1 Dec burst 59.3 to 59.7 (worst frame 33 ms); 60 again after going live. At 1280 × 720: live 60; fast play 56.8 (worst 67 ms), 12.2 s; slow play across the burst 58.3 to 58.7. With reduced motion forced at 1600 × 900: 60, and play moved one day a second (the ruler in 30.1 s).
- **The replayed sky is cheap.** On the sample, a moment's companies took 0.2 to 0.5 ms with launches only, and 18 ms for the first call then 1.2 ms with a synthetic full state file; building the history took 5 to 10 ms.
- **The compass box grew from 104 to 114 px** to hold the scrubber. At 1280 × 720 the factory row is about 10 px more covered, and the `pump.fun` label does not show above the box; the sky can be tilted to see it.
- **The scripts.** Still three: the entry about 342 kB (107 kB gzipped), the sky's chunk about 48 kB (18 kB gzipped), the renderer about 562 kB (141 kB gzipped), up 4 kB with the promotion and demotion moves.
- **A replayed promotion was first crowded out.** At the controller's first browser look at a promotion (the sample's Nvidia moon, played slowly over 5 Dec 16:00 UTC), no move played: the same replay step carried 14 demotions on other planets (from the 5 Dec rule change) ahead of it, and they filled the cap of six moves before any frame could drop those whose planets were out of view. Now a change for a planet out of view takes no slot, and the selected planet's change takes the slot of a move that has not been drawn yet. At the second look the move played at 60 frames a second (worst frame 17 ms). A test replays that step of the sample.
- **A recorded promotion shows up to an hour early.** That Nvidia coin's promotion was recorded at 16:56:59 UTC and shows at the 16:00 step, because states are kept to the hour (call 4).
- **A narrow page stays light.** Under 900 px wide the page fetches no scene code, no tables for replay and no state file, checked in a real browser.

What was left out, and why:

- **The reconstruction job** (fetching candles for coins the owner names): the owner's decision of 9 Dec, by design (call 12). The facts for it are above.
- **The replay time in the URL** (call 9): a replayed moment cannot be shared as a link; adding it later is one URL field.
- **Replayed figures in panels and cards** (call 5): the design asks only for belts, launches and moons to follow the replay; panels show today's figures and say so.
- **A star becoming a planet in replay** (call 6): planets keep today's size, place and rings, because re-ranking every past moment needs far more stored history.

Minor points found in review and left as they are: a promotion or demotion whose planet is out of view when it happens is not shown, even if the camera turns there within the 1.6 seconds; while a promoted moon's orbit draws itself in, other overlay marks crossing that orbit are briefly cleared, and the orbit's small tick marks stay visible; the in-view test ignores a planet's place during a re-rank glide and its label's room, and the moving disc ignores the glide's size; `packState` has no run-time guard on the tier and `levelUsd` accepts any level; the "names no content hash" branch of the sample capture script is untested; the tests of a 50 MB body and of 2,000,000 steps are heavy; a body read without a stream falls back to an unbounded read (an empty body, no exposure); a listed moon whose moon state began at its first recorded step has no "moon since" in replay, where an unlisted one has its row's date; the legend has one extra "launches only" sentence; a coin held open during a replay that is also gone from today's data keeps its card open, unringed, after going live; a hover on a star that survives a step back stays.

Merged without an independent line-by-line review: only the regenerated sample data under `web/sample/` (commit f8c5f6d). It is a machine capture of the publisher's output; it passed the sensitive-data check, the content-hash checks and the validators' test over the whole sample, and the test repairs that went with it were reviewed. Every other change of the plan had an independent review before it merged.

## Changes since approval (plan 6, 6 Dec 2026)

These record how plan 6 built the Solana and CoinGecko constellations, search, source and age on the tables, lists and feed, the planets by keyboard, a feed that folds and the sky as a strip on small screens, released as `site-v5`: the web app only, with no recorder release, no publisher change and no stack change. The owner approved the plan on 6 Dec 2026 with twelve calls; the first list says what became of each. Then come the owner's part during the build, the rulings made while building, what building taught, what was left out, and what was merged without an independent review. The plan made no CoinGecko API call. The numbers the new parts work by are in `SCENE` in `web/src/scene/legend.ts` (`constellationZoom`, the line and vertex values, `feedFoldBelowPx`, `stripZoom`, `stripTextMinPx`) and `SEARCH` in `web/src/search/search.ts`; the constellations themselves are `web/src/content/constellations.json`.

The plan's calls, as built:

- **1. One release, `site-v5`, site only: stands.** Nothing new is published. `site-v5` reads `recorder-v5`, `recorder-v6` and `recorder-v7` as `site-v4` does: on the two older servers its replay shows launches only over the whole ruler and says so, and both constellations, search, the source lines and the strip work on all three. A test mounts the whole page on the `recorder-v5` and `recorder-v6` meta files, read by the real data layer: the sky page, the strip page under 900 px with WebGL, and the tables page without WebGL.
- **2. Constellations sit centred at elevation +23°, not the visual direction's +20°: stands.** The three planet rows reach about +16° before belts and moons, so at +20° the Solana shape's lower bar would sit among the upper row. At +23° the shape spans 17.7° to 26.6°; at 1600 × 900 its top bar is just above the landing view and comes in with a small tilt. The CoinGecko constellation is centred at the same elevation, at azimuth −72°, and spans 18.8° to 26.8°. The owner was shown the placement on 6 Dec 2026; another elevation is one field (`centre.el`) of the data file.
- **3. Which stock sits at which vertex means nothing, and a rule picks them: stands.** The twelve largest lit stars by all-chains market cap on 6 Dec 2026 (ties by id) sit at Solana's twelve vertices in that order, and the next six are its reserves; CoinGecko's eleven vertices take the next eleven (ranks 19 to 29) and ranks 30 to 35 are its six reserves. Most are ETFs. "How it works" says the choice is arbitrary and is not a ranking or a recommendation. Swapping a stock is a data edit.
- **4. A vertex star is drawn at its vertex, not at its own place in the field: stands.** If a vertex's stock becomes a planet or leaves the data, the next unused reserve takes that vertex; with no reserve left the vertex has no star and the lines still meet there. A stock is never at two vertices, and no decorative star is ever drawn. With two constellations, every constellation's own vertex stocks are seated before any reserve is handed out, so one constellation's reserve never takes another's own stock. This replaces the approved text's "keeps the point and draws it as a marker" (section 5, and a ruling below).
- **5. Solana ships as approved; CoinGecko and Superteam ship only if the owner approves a shape for each: Solana and CoinGecko shipped; Superteam is not approved.** A script, `web/scripts/constellation-sheet.mjs`, draws candidate shapes as one image sheet; three candidates each for CoinGecko and Superteam were drawn from plain descriptions of the public marks (no artwork, path data or tracing) and shown to the owner on 6 Dec 2026. The owner approved the CoinGecko candidate with eleven points the same day, and it shipped: id `coingecko`, centred at azimuth −72° and elevation +23°, eleven vertices and nine lines (vertex 10 has no line, as approved), with its eleven vertex stocks and six reserves (call 3). The owner rejected the three Superteam candidates; two further sheets with five more candidates had no approval by the time of writing, so Superteam is not in `constellations.json` and is not shipped in `site-v5`. No unapproved candidate's coordinates are in the repository. The data file marks each shape `approved`; an unapproved one is never drawn, listed or linked. The reader now drops a line that repeats an earlier line of the same entry, either way round.
- **6. A selected constellation is in the URL as `constellation=<id>`: stands.** It stays while no company is selected or the selected company is one of its stars; any other selection clears it, and Esc steps back coin, then company, then constellation. An unknown or unapproved id is dropped on read, and a link from before this release opens as before. As built, "a company that is not one of its stars wins" is settled by the sky on the sky page and by the side panel on the tables-only page, each replacing the history entry rather than adding one (found in review).
- **7. Search covers companies at once and memecoins once the tables are in: stands.** The tables are fetched when the search box is first focused. A company is found by name or ticker, a memecoin by name, symbol or address; at most `SEARCH.maxResults` (8) results; the query is cleaned and cut to `SEARCH.maxQuery` (64) characters, and searching starts at `SEARCH.minChars` (2). The query is not in the URL, and the text filter above each table stays. The `/` key, typed anywhere outside a text field and not behind "How it works", moves to the box. If the tables cannot be loaded, companies stay searchable and the box says memecoins could not be loaded.
- **8. In the tables, source and age are stated per column, not per cell: stands, amended by a ruling.** One line above each table names each figure's source and the time of the file, and every numeric cell carries the same sentence as its hover title; the panel's moon list and the feed each end with one such line. The ruling (below): a figure taken from this minute's `system.json` carries that file's time, and the line says so.
- **9. The sky is reached by keyboard planet by planet, not object by object: stands.** With the sky focused, Page Down and Page Up select the next and previous planet, hottest first, and wrap; each step is announced ("<name>, heat rank 2 of 106"). Constellations are buttons on the compass strip, moons are buttons in the planet's panel, and stars and every memecoin are reached through search and the tables. The sky's role is `application`, described as a sky map, and its label says how many planets and stars it shows and how the keys work.
- **10. Under 900 px the page is the tables with the sky as a strip above (Task 7): built, with three rulings (below).** The owner was asked on 6 Dec 2026 whether to build or cut it and said to build it. Under 900 px wide, with WebGL, the strip sits between the name and the tables, between 200 and 340 px tall, and lands level at `SCENE.stripZoom` (2.6). Dragging sideways, or the left and right arrow keys, turn it; a tap selects a planet or a star (or a constellation in view) and opens its panel; Page Down and Page Up step through the planets as on the sky. It has no feed over it, no compass, no scrubber, no hover tip and no coin-life replay; the visitor cannot tilt it, and a vertical swipe scrolls the page. Phones with WebGL now download the sky's chunk and the renderer with three.js. Without WebGL the page is the tables with a notice saying why, at any width.
- **11. Over the sky the arrivals feed can be folded away: stands.** A button in its title row folds and opens it; it starts folded when the window is under `SCENE.feedFoldBelowPx` (800) px tall, so at 1280 × 720 it no longer covers the leftmost planets at landing.
- **12. Not in this plan: stands.** The reconstruction job (the owner's 9 Dec decision), dust fading and a smaller per-minute file (both need a recorder release), planet sizes following the screen, the re-rank glide, a star becoming a planet as an animation, the replay time in the URL, and the `pump.fun` label hidden above the compass box and the tight line under the ruler at 1280 × 720 (left for the owner's word).

The owner's part during the build (6 Dec 2026): after Task 2, two screenshots of the Solana constellation (at landing and selected) were sent for the placement and the vertex stocks; after Task 3, the sheet of six candidate shapes, with a yes or no asked for each organisation: the owner approved the CoinGecko candidate with eleven points and none of the Superteam ones, and two further Superteam sheets (five more candidates) had no answer by the time of writing; a screenshot of the CoinGecko constellation selected was sent once it was built. Before Task 7, whether to build or cut the strip: the owner said to build it, and two screenshots of the built strip at 375 × 812 were sent. The plan did not wait for the placement or the sheets; Task 7 was started only after the owner's word.

Rulings made while building that changed or completed the plan, each with its reason:

- **Tests live in `web/test/`, not beside the source** as the plan's file lists said: the repository keeps every web test there. Cost: none.
- **Plan call 4 governs over the design's "keeps the point and draws it as a marker"**: the owner approved the plan after the design. Section 5 now says what is built. Cost: none.
- **The sheet script's test is `web/test/constellation-sheet.test.ts`**, run by the web project's test files, not a `.test.mjs` beside the script, which no test run would ever pick up. Cost: none.
- **The glossary's constellation sentence says what is built**: a name, a tribute line and its member stocks, with no "short story", which the data file does not have. An untrue sentence on "How it works" would break section 6a. Cost: one sentence of site text.
- **A figure taken from `system.json` carries that file's time** (amends call 8). Call 8 assumed every cell of a column has the same file time; for memecoins in the sky now, the Asteroids tab (and the Moons tab without `moons.json`) overwrite liquidity, 24h volume and tier with this minute's `system.json` figures. Those cells' titles carry that file's time, and the line above such a table adds one sentence naming it. Design 6a's "every number shows its source and its age" binds, and an age hours older than the figure would be untrue. Cost: the time is per row for those three columns, and the line is one sentence longer.
- **A planet with no heat rank is announced "<name>, no heat rank"** when a Page key reaches it (the stand-in for an unlisted quote token is last in the order). The brief gave no wording; this is true and plain. Cost: none.
- **In the strip the visitor cannot tilt, but a selection turns the camera to it.** A tap, a table row, search, a link, Page Down or Page Up turns the strip to the selection's azimuth and elevation (within the 30° tilt limit), and stepping back (Esc, closing the panel, or the data letting go of the selection) levels it. Why: at the strip's zoom a level camera shows only about ±10° to ±15° of elevation, so no constellation (at +23°) and few stars would ever be in view. Cost: a constellation cannot be tapped from the strip as it opens, only after it or one of its stars is chosen from search, a table or a link.
- **The strip stays interactive while a panel is open; only the tables under the panel are inert.** Why: otherwise a strip turned up to a selection never takes input, and a constellation in it could never be tapped. Cost: a stray touch on the strip changes the open panel.
- **Text drawn in the strip is never smaller than 10 px** (`SCENE.stripTextMinPx`). In the strip a planet's label is its name alone, a selected planet draws no issuer or moon-name callouts, and a selected constellation draws its lines and name without vertex tickers; the panel lists them. Why: scaled to a phone, the sky's text was about 5 px, and at 10 px the callouts and tickers ran into each other. Cost: the strip shows fewer words than the sky (no body count, no gold "surging" word); the panel still has them.

What building taught:

- **A constellation's name must clear its tickers.** At the first browser look the name "Solana" ran into the ticker of the vertex level with it; the name is now placed to the right of every ticker. The panel's issuer and price cells were cut short at first; they now wrap.
- **An unlit vertex star shines.** A star without market data is a grey point in the field, but at a vertex it is drawn with the white core and gold glow of the visual direction, with or without market data, so the shape never has a dark point where a stock is.
- **The constellation marks on the compass strip are buttons**, so the keyboard reaches them as call 9 needs.
- **A second constellation needs seating across all of them.** Seating one constellation at a time let an earlier one's reserve take a later one's own stock; seating now claims every constellation's own stocks first (call 4).
- **On the strip page the page grows with its content and the document scrolls.** At first the page kept the sky page's fixed screen height, so the tables ran under the footer. Now the tables and an open panel sit in an area one screen tall, and the footer follows it. A narrow page without WebGL says why it has no sky, as a wide one does.
- **Not verified: a vertical swipe on a real touch screen.** The strip hands a vertical swipe to the page (`touch-action: pan-y`); this was checked with a mouse and in tests only. Known and left: the strip does not follow a selected planet that moves to a new place when the planets re-rank.
- **The candidate sheet.** Six candidates, 10 to 12 vertices each, at least 1.41° between any two vertices, every one accepted by the same reader as the shipped file.
- **Search is quick.** On the sample, building the index took 5 to 8 ms and a search 0.3 to 3 ms.
- **Frame rate.** The built site under `vite preview` with the sample, headless, with the Solana constellation drawn: 60 frames a second at landing and 58.7 with it selected (worst frame 83 ms, during the camera move) at 1600 × 900; 60 at landing and selected at 1280 × 720; 60 with reduced motion. With both constellations: 60.1 to 60.4 at 1600 × 900 and at 1280 × 720. The strip: 60.1 to 60.4 at 375 × 812 and at 768 × 1024.
- **The scripts.** Still three: the entry about 360 kB (114 kB gzipped), with search, the constellation data and its panel in it; the sky's chunk about 53 kB (20 kB gzipped); the renderer about 564 kB (144 kB gzipped).
- **Load time over the public address.** To be measured on the live site before the tag: three runs, cold cache, headless at 1600 × 900, from navigation to the first sky frame.

What was left out, and why:

- **The Superteam constellation**: no shape is approved (call 5). Adding it after a yes is an entry in `constellations.json` with `approved` set and its stocks by the same rule, and no other change.
- Everything call 12 names.

Minor points found in review and left as they are: a coin whose company is missing from the data shows that company's id in its search result's second line; the empty search status line is hidden from the page, which some screen readers miss; choosing a search result writes the sky view even on the tables page, and Enter with nothing highlighted chooses the first result; the Tier cell's hover title sits under the badge's own popover; a Page key that lands on the planet already selected is not announced again; the keys entry of "How it works" mentions constellations whatever the build's switch says; on the Moons tab, a moon in this minute's `system.json` that the `moons.json` of the same minute does not list yet is called "not yet in the full list"; a vertex with no line is accepted by the data file's reader (CoinGecko's vertex 10 has none, as approved); the strip does not follow a selected planet through a re-rank.

Merged without an independent line-by-line review: nothing. Every change of the plan had an independent review before it merged.

## 1. Intent

On Solana, people launch memecoins quoted in tokenized stocks (a coin called WARREN paired against BRK.Bx, for example). SOLarSystem shows that whole corner in one place, as a space scene backed by sortable tables.

The user is a Solana trader. They want to see how much activity a tokenized stock has on Solana, discover new memecoins paired to it, and look up any tokenized stock on Solana.

The bar is the old StonkFun tracker: useful and obvious within seconds, with the "everything in one place" view as the wow. The space scene is the presentation of the data, not a separate product. It has to be beautiful.

## 2. Goals, non-goals, anti-goals

Goals
- Every tokenized stock on Solana and every memecoin paired against one, visible in one scene and in tables.
- New launches appear within about a minute and are visible as events.
- A time replay that shows belts forming and tokens growing.
- Public, open source, and secure from the first commit.
- Transparent: a user can find out why anything on screen looks the way it does (section 6a).
- A three-minute demo that meets section 12.

Non-goals
- Trading, swaps, wallet connection, accounts or logins.
- Tokens on any chain other than Solana.
- The "Nursery" and "Graveyard" ideas.
- The video commercial (separate work).
- On-demand lookups, a public API, or WebSockets in the first version.

Anti-goals (these make it a failure even if it works)
- A secret in the repo, its git history, or anything a browser receives.
- Any invented, staged or placeholder value presented as data.
- A "clever number" product that needs explaining.
- Looking like a re-skin of the Builder Kit `trading-screener` or `rwa-analytics` recipes.
- A scene that is pretty but tells the trader nothing.
- A rule, threshold or limitation that affects what the user sees but that the user cannot find.

## 3. Constraints

- CoinGecko Pro API, base `https://pro-api.coingecko.com/api/v3`, header `x-cg-pro-api-key`. 500 calls a minute. 500,000 calls in total; about 2,700 used as of 3 Dec. The site must stay live through at least 22 Dec (end of judging). The owner expects API access to end after the hackathon unless the entry wins, so budget the quota for 3 to 22 Dec and do not rely on a reset.
- "Data by CoinGecko API" must be visible on every view.
- Read-only. No transaction is ever built, signed or sent.
- Hosting is AWS, region `us-east-1`. Build agents never hold AWS credentials; the owner runs every deploy.
- The owner's Mac is short on resources. It may run the recorder for a short proving run (hours, not days) and nothing may accumulate on it: the recorder and its data move to AWS as soon as the first deploy is possible.
- Node 24 LTS (already installed under nvm on the Mac), pinned in `.nvmrc`. The Mac's default Node is left alone.
- The repository is already public. Everything pushed is visible at once.
- The key is in `../.env` as `COINGECKO-API-KEY` (hyphenated; parse the file by hand, and also accept `COINGECKO_API_KEY`). Never print it, never commit it, send it only to CoinGecko.
- All visual decisions come from `docs/visual-direction.md` (agreed 3 Dec). This document says what exists and how it behaves, not how it looks. Where the two disagree on look, layout or motion, the visual direction wins; where they disagree on data, rules or content, this document wins.

## 4. What the data looks like (measured 2 to 3 Dec 2026)

Sources: `../probes/p5_stock_universe.py`, `../probes/p6_rwa_stocks.py` and their outputs in `../probes/out/`. Re-run them rather than trusting these numbers later.

- `GET /onchain/pools/megafilter?networks=solana&quote_token_preset=rwa_stock&include=quote_token,dex,base_token&sort=…&page=N` returns the universe, 20 pools a page. Sorts verified: `pool_created_at_desc`, `h24_volume_usd_desc`.
- 6,442 pools, 6,188 distinct memecoins, quoted in 45 stock tokens. 130 memecoins have more than one pool.
- Launch rate was about 35 a day until 22 Nov, then 500 to 900 a day. Expect the universe to roughly triple by the deadline.
- 87% of pools have $1k to $5k liquidity. 67% had under $1 of 24h volume.
- `market_cap_usd` is null on 98% of pools. `fdv_usd` is unreliable (40 tokens over $1M with under $10k liquidity). Neither may drive any tier or size.
- Zero-volume pools back to July 2025 are still returned, so megafilter does retain dead pools in this corner. This is observed, not guaranteed.
- A newest-first sweep missed 10 of the 1,200 pools found by a volume-sorted sweep. Always take the union of sweeps.
- DEX ids seen: pump-fun 4,093, stonkfun 751, raydium 316, raydium-clmm 305, pumpswap 291, letsbonk-fun 246, meteora-damm-v2 127, raydium-launchlab 119, orca 89, meteora-dbc 66, meteora 26, others under 10.
- `GET /rwas/list` returns 1,909 assets on all chains. `GET /rwas/{id}?tokens=true` gives each asset's tokens with `platforms.solana` (the mint) and `issuer_details`. 1,117 assets have a Solana mint (950 stocks, 166 ETFs, 1 commodity), as 1,432 tokens. 252 assets have two or more Solana tokens.
- Issuers on Solana: xStocks 844, Ondo Finance 481, Backpack Securities 78, Securitize 9, PreStocks 8, nine others 12.
- One company can have many issuers: Nvidia has four on Solana in live data (xStocks, Ondo Finance, Backpack Securities, Securitize). See the open question in section 14.
- 44 of those tokens have a paired memecoin (42 xStocks, 2 Ondo). `CHADx` has 11 paired pools but is not in the RWA list.
- `GET /rwas/markets?per_page=250&page=N` gives price, market cap and volume, aggregated across all chains. 359 of the Solana assets have no market cap there.
- Per pool by address: OHLCV down to 1-second candles (1,000 per call), trades (30-day window, 300 a page). Token info gives holders, mint and freeze authority, launchpad details. Pool detail gives `locked_liquidity_percentage`.

## 5. The model

These definitions are the product. Thresholds live in one config file.

**Company.** One tokenized asset from the RWA list (stock, ETF or commodity) with at least one Solana mint. Identified by its CoinGecko RWA id. A company has one or more Solana tokens, each with an issuer. Quote tokens not in the RWA list (CHADx today) become a company with only the fields megafilter supplies, flagged `unlisted`.
- As built: the same stand-in is used when a quote token is simply not known yet (the company list runs once a day). When the company list later maps that mint to a real company, the memecoin is joined to it: its observations and events move across, and only duplicates the join itself would create (a second launch event, a second star-to-planet event, a second memecoin row) are dropped. So a memecoin's stock can be unknown at first without losing any history. A stand-in is not counted as a planet.

**Memecoin.** A base token with at least one pool quoted in a company's Solana token. Identified by mint. If a memecoin has pools against two companies, it is one memecoin per company.
- As built (plan 3b): a pool found by the wider collection (8.1) may list the stock token first; it is stored the other way round, so the memecoin is always the token that is not the stock, with its own name, price and 24h change.
- **What is not a memecoin** (plan 3b). A token that is itself a listed tokenized asset (a stock token pooled against another stock token), and the currencies stocks are quoted in (`BASE_CURRENCIES` in `shared`: USDC, SOL, USDT and five more). As built, also one token the owner excluded by hand (`EXCLUDED_TOKENS` in `shared`: "Anthropic - Backpack Securities", ANT), a tokenized asset that CoinGecko's stock list does not carry; one predicate, `isNeverMemecoin`, answers for both fixed lists, by mint only. New pools of such tokens are not stored. Rows stored before the rule stay in the database, so history is never deleted, and are left out of every published file and count; a stock whose only "memecoins" were such tokens is a star again. An owner-kept list of other established tokens that are not memecoins is not built.
- Liquidity = `reserve_in_usd` of its deepest pool against that company **(call)**.
- Volume = sum of `volume_usd.h24` across its pools against that company **(call)**.
- Origin = the DEX id of its earliest pool.
- `last_active_at` = the latest time the recorder saw its 24h volume at $1 or more. If never seen, its earliest pool creation time **(call)**.

**Tiers of a memecoin.**

| Tier | Rule |
|---|---|
| Moon | Liquidity ≥ $25,000 and 24h volume ≥ $5,000 to become one; keeps the title until one of the two ways out below |
| Asteroid | Not a moon, and 24h volume ≥ $1 |
| Dust | Not a moon, and 24h volume < $1 |
| Faded | Dust whose `last_active_at` is more than 30 days ago |

- Both bars are needed at the same reading to become a moon (owner's decision, 5 Dec 2026). Liquidity alone crowned setup and test tokens that nobody trades. The volume bar is for entry only: a moon keeps the title on a quiet day.
- **A moon loses the title in two ways only.** One: low liquidity. To stop flicker, a moon is demoted only on two separate readings under $15,000 **(call)**. As built, the rule is "low since": the first time a sweep (active or full) sees its liquidity under $15,000, the time is noted; it is demoted when a fresh reading of its deepest pool, taken at least 24 hours after that (`moonDemoteMinGapSec`), is still under $15,000. A reading of $15,000 or more in between resets the clock, which starts again at the next drop. Partial calls (new launches, most active) never start the clock or demote by themselves, though a liquidity value they read can serve as the fresh reading when the next sweep looks at that memecoin. Between $15,000 and $25,000 a moon stays a moon. Two: silence. A moon that has not traded for 7 days (`moonSilentDays`: no reading with 24h volume of $1 or more since its `last_active_at`) loses the title. A moon trading $2 a day is never silent; demotion lands about 7 to 8 days after the last trade, plus up to one full-sweep interval.
- When the rule changed (plan 3b), every stored moon was judged once against the new entry rule and demoted with a recorded reason if it missed it (`applyRuleChange`, run once per rule epoch).
- Two known limits, accepted as rare: the confirming reading is of the memecoin's deepest pool at that moment, which can be a different pool from the one that dropped; and when a stand-in memecoin is joined to its company, its low-since clock carries over even if the joined pool was above $15,000 in between. A third follows from the 24-hour wait: the confirming reading comes from a sweep, so a moon whose deepest pool has stopped trading is read only by the full sweep, so both noticing the drop and confirming it can wait one full-sweep interval (12 hours today, longer if the universe grows).
- Faded memecoins are not drawn in the scene. They stay in the tables forever. A faded memecoin that trades again returns to the belt.

**Planet.** A company with at least one memecoin ever recorded. It stays a planet even if all its memecoins have faded **(call)**.
- The viewer stands at the centre of a sky and planets sit in a band around them (visual direction, section 2). Two separate signals place a planet:
- **Size = weight**, how substantial its corner is overall **(call on the formula)**. `W = 0.4 × log10(1 + L) + 0.4 × log10(1 + V7) + 0.2 × log10(1 + N)`, where L is the combined liquidity of its non-faded memecoins, V7 is their average daily volume over the trailing seven days, and N is how many there are. Radius maps linearly from the smallest W to the largest W onto the visual direction's radius range. Until seven days are recorded, V7 is the average of the days available.
- **Direction = heat**, how unusual its activity is right now **(call on the formula)**. Activity `A = 24h memecoin volume + $1,000 × launches in 24h`. Norm `M` = the trailing seven-day daily average of A (the launch part is known from pool creation times from day one; the volume part uses the days recorded). `ratio = min(20, (A + 10,000) / (M + 10,000))`. `heat = log10(1 + A) × ratio`. Rank 1 faces the viewer on arrival. The $10,000 term stops a tiny planet from ranking first on a few hundred dollars.
- **Surging** (the gold halo): ratio ≥ 3 and A ≥ $25,000 **(call)**.
- The recorder publishes weight, heat, ratio and rank each minute. The browser applies rank changes on the slow beat in the visual direction (section 2.4).
- As built (plan 4): planets sit in three loose rows, not one band (owner's first look, 5 Dec 2026). By heat rank, the planet at order k goes to row k mod 3, middle (+3°), upper (+13°) or lower (−7°); within a row planets alternate right and left of the row's start, each claiming an arc of `radius × 3.4 + 34` scaled to fill the row's 360°, and each is nudged by fixed amounts from its id (up to 22% of its arc, up to 3.3° in elevation). The hottest planet sits at azimuth 0°. The radius maps weight linearly onto 6 px to 30 px. A stand-in (not counted as a planet in the counts) is drawn as one, in grey, after the last heat rank. New ranks and sizes are applied every 5 minutes (`SCENE.rerankEverySec`), at once when the set of planets changes, never while the pointer is down or a planet is selected, and the planets glide for 3 seconds.
- Its issuers show as rings in the issuer colours, one per issuer. Live data has a company with four issuers (section 4), so a planet can have more than two rings. Every issuer gets a ring; the rings thin so that any number of them fills the same band (`docs/visual-direction.md` 5.2).
- The stock's own Solana price, liquidity and volume are shown in the panel and tables but no longer drive size. Use Solana on-chain figures for these, not the cross-chain RWA figure.

**Star.** A company with no memecoin recorded. Tinted by issuer. Dimmer when CoinGecko has no market data for it. A star becomes a planet when its first memecoin is recorded; that is an event in the arrivals feed.
- As built (plan 4): a star with market data has a warm white core (0.75 px to 2 px) and a glow in its first issuer's colour (3 px to 12 px), both growing with market cap from $10 million to $1 trillion, by logarithm; without market data it is a small grey point. Its place comes from its id alone. A star becoming a planet is not animated: the new planet appears in the rows at once (the layout applies without waiting for the beat).

**Asteroid belt.** All of a planet's asteroids and dust.
- Radial position is age: new launches enter at the outer edge and drift inward as they age.
- Brightness is activity (24h volume, log scale).
- Asteroids are visibly larger than dust.
- From the system view a belt must read as one continuous structure.
- As built (plan 4): one point per memecoin that is not a moon or faded. A launch less than 24 hours old is gold, in the outer 14% of the belt; an older one moves inward by the logarithm of its age, reaching the inner edge at 180 days, and about 70% of older pieces gather on four ringlets. An asteroid's size is the liquidity of its deepest pool, 1.2 px at $500 or less to 2.5 px at $25,000 or more; its brightness is its 24h volume, 30% with none to 100% at $100,000. Dust is 0.9 px at one faint brightness. Dust does not fade over its last days before the cut-off: `system.json` carries no last-active time (plan 4, call 2).

**Moon.** Leaves the belt and orbits alone. Volume drives its brightness or size. Promotion and demotion are animated when they happen while the user is watching or replaying.
- As built (plan 4): a planet's moons are its tier-0 bodies in `system.json`; `moons.json` supplies the name and moon-since time. Volume drives size: a radius of 3 px at $1,000 of 24h volume or less, up to a quarter of the planet's radius at $1,000,000, by logarithm. Orbits go by seniority, the longest-held moon innermost. Promotion and demotion are not animated (Task 7 was cut by the owner): the body is redrawn in its new form at the next update.
- As built (plan 5): promotion and demotion are animated, on the live sky and in a replay, over 1.6 s (`SCENE.promoteSec`): on a promotion a gold point travels from the coin's belt piece to its moon, the disc grows, the orbit line draws itself in behind the point and a thin gold ring closes on the moon and fades; a demotion is the reverse in ink, the orbit fading, with no ring. Only the redraw is shown under reduced motion, for a planet out of view or behind the viewer, when the coin's earlier place cannot be found, and when six moves are already running. See "Changes since approval (plan 5)", call 14.

**Asteroid Factory.** A launchpad, drawn as a structure that fires each new memecoin toward its planet. Five factories: `pump-fun`, `stonkfun`, `letsbonk-fun`, `raydium-launchlab`, `meteora-dbc`. A memecoin from any other origin has no factory and no flight: it appears at the outer edge of its belt with the same gold arrival ring **(call)**. Factories fire on first launch only; a later migration to another DEX shows on the token card.
- As built (plan 4): the five factories sit 72° apart from azimuth +6°, at −15°. The page shows an arrival when it was not in the previous arrivals list and that list was seen no more than 180 seconds earlier on the data's clock (after a longer gap nothing is replayed); a launch must also be less than 24 hours old. A launch whose origin is one of the five factories flies (2.5 seconds, easing out, with a dashed gold trace), up to 12 flights per update; the rest, and every launch from another launchpad, land with the gold ring alone. With reduced motion every launch shows its ring without the flight. Each landing also sends a gold ring from its planet's dot on the compass strip.

**Constellation.** A hand-authored shape made of stars, defined in `web/src/content/constellations.json`: id, name, a short story, the member companies, and the shape as ordered 2D points with line segments. Stars outside any constellation form the background field.
- Launch set: three, evoking the CoinGecko, Superteam and Solana logos. Real logo artwork is not used.
- Members are the largest stars by market cap **(call)**. If a member becomes a planet, the constellation keeps the point and draws it as a marker.
- Hovering or selecting a constellation traces its lines through the stars with a brief glow and shows its name and story.
- Adding a constellation is an edit to that file only.
- As built (plan 4): not built. Constellations come in a later plan; their "How it works" entries are hidden until then.
- As built (plan 6, `site-v5`): two constellations. Solana, the approved shape of the visual direction (5.7), centred at azimuth +10° and elevation +23° (not +20°: the planet rows reach about +16°); and CoinGecko, the shape the owner approved on 6 Dec 2026 (coordinates in 5.7 of the visual direction), centred at azimuth −72° and elevation +23°. Each entry of `constellations.json` has an id, a name, a tribute line, an `approved` mark, a centre, vertex offsets, lines, the stocks at its vertices and its reserves. There is no story: a constellation has a name and a tribute line, which the panel shows with its member stocks.
- As built (plan 6): the stocks at the vertices are chosen by a rule, not by hand: the twelve largest stars with market data by all-chains market cap on 6 Dec 2026 sit at Solana's twelve vertices, and the next six are its reserves; the next eleven sit at CoinGecko's eleven vertices, and the six after them are its reserves. Every constellation's own vertex stocks are seated before any reserve is handed out. Which stock sits at which vertex means nothing, and "How it works" says so. A vertex star is drawn at its vertex, not at its own place in the field. If a member becomes a planet or leaves the data, the next unused reserve takes that vertex; with no reserve left the vertex has no star and the lines still meet there. No marker and no decorative star is ever drawn. This replaces "keeps the point and draws it as a marker" above.
- As built (plan 6): hovering a constellation brightens its lines and name; selecting one (click, or its button on the compass strip) turns the camera to it and zooms `SCENE.constellationZoom` (1.7) times, keeps the lines lit, names the stock at each vertex, and opens a panel with its name, tribute line and member stars. It is in the URL as `constellation=<id>` (section 6, "Links").
- As built (plan 6): the Superteam shape is not shipped in `site-v5`. Candidates for CoinGecko and Superteam were shown to the owner on 6 Dec 2026; the owner approved one for CoinGecko (above) and none for Superteam, and two further Superteam sheets had no approval by the time of writing. No unapproved candidate's coordinates are in the repository. An unapproved constellation is never drawn, listed or linked.

## 6. What is on screen

Layout and styling come from `docs/visual-direction.md`. Behaviour:

**System view (landing).** The sky facing the hottest planet: planets with their moons and belts in a band the user can turn through, stars and constellations above and around, factories below, the arrivals feed, the compass strip, the replay scrubber, search, a Sky/Tables switch, a freshness indicator and the CoinGecko attribution. Nothing has to be clicked to understand it.
- As built (plan 4): on a window at least 900 px wide with WebGL, the sky is the page: planets in three loose rows with their belts and moons, stars, the factories below, and over the sky the wordmark and freshness label, the arrivals feed, the Sky/Tables switch, the compass strip, "How it works" and the attribution. No constellations, replay scrubber or search yet (plan 5 added the replay scrubber, in the compass strip's box: below, under "Replay"). Drag turns the sky (sideways) and tilts it (vertically, within ±30°); the arrow keys do the same; clicking the compass strip turns the sky to that direction. The page around the sky is drawn first; the sky joins it when its script has arrived.
- As built (plan 6, `site-v5`): the Solana constellation sits above the planet rows, a little right of the hottest planet, and the CoinGecko constellation at the same height, 72° to the left of the hottest planet, out of view at landing; each has a gold mark on the compass strip, which is a button; search sits top right. With the sky focused, Page Down and Page Up select the next and previous planet, hottest first, and each step is announced; the sky's role is `application`. The arrivals feed over the sky can be folded by a button in its title row and starts folded in a window under `SCENE.feedFoldBelowPx` (800) px tall.

**Planet view.** Selecting a planet moves the camera to it and opens a panel: the stock's Solana price, liquidity and 24h volume; cross-chain market cap labelled as such; issuers and Solana tokens with mints; count of paired memecoins by tier; their combined 24h volume; launches in the last 24 hours; its moons by name; a "see all in table" link. More detail appears as the user zooms in. There is no free flight.
- As built (plan 4): the camera turns so the planet sits 13% of the screen width left of centre and zooms 3.4 times; every other planet lies under a paper-coloured veil at 72%; moons are named and the belt's pieces can be hovered and clicked, opening the token card. Esc steps back one level (an open card first, then the planet); clicking empty sky steps back to the landing zoom, keeping the direction.

**Token card.** Opens from a moon, an asteroid, a piece of dust, an arrivals entry or a table row. Price, liquidity, 24h volume, age, origin launchpad, current DEXes, the stock token it is quoted in. Moons and asteroids also show holders, mint authority, freeze authority and locked liquidity percentage, with the time those were last refreshed. Links to CoinGecko/GeckoTerminal, the DEX and a Solana explorer. No trade button.

**Star card.** Company, issuers, Solana tokens, market data where it exists.

**New arrivals feed.** The latest launches across all planets, newest first, with time, name, planet and factory. Clicking one moves the camera to its planet and opens the token card. Also lists "star became a planet" and "became a moon" events.
- As built (plan 4): choosing a row while the tables' drawer is open also closes the drawer, as a table row does.
- As built (plan 6): the feed ends with a line naming its source and the time of its file, each row's time carries the full UTC time as its title, and a launch's or a new planet's reason links to its "How it works" section.

**Tables.** A drawer with four tabs, as in the visual direction (section 7.7). Every column sorts.
- Planets: name, ticker, type, issuers, heat rank, Solana price, Solana 24h volume, market cap (all chains), paired memecoins, moons, launches in 24h.
- Moons: name, planet, liquidity, 24h volume, 24h change, age, origin, moon since.
- Asteroids: every memecoin that is not a moon, **including dust and faded**, so the full record is here **(call)**. Columns: name, planet, tier, liquidity, 24h volume, age, origin, last active. Filters: planet, tier (default hides faded), origin, age range, minimum liquidity.
- Stars: name, ticker, type, issuers, Solana price, market cap (all chains).
- Clicking a row goes to that body in the sky. Tab, sort and filters are part of the URL.
- As built (plan 4): "Tables" raises the drawer over the lower two-thirds of the sky; a row closes it, turns the sky to that body and selects it. The drawer is in the URL as `view=tables` (the sky is the default and is not written); a link from before the sky opens the sky with its tab remembered.
- As built (plan 6): one line above each table names the source of each column's figures and the time of the file, and each numeric cell carries the same sentence as its hover title (6a).

**Search.** Company name, ticker, memecoin name or mint. Selecting a result goes to the body.
- As built (plan 6, `site-v5`): one search box, top right over the sky and under the name on the tables page and the strip page. Companies are searchable at once, by name or ticker; memecoins by name, symbol or address once the table chunks have loaded, which the first focus of the box starts. At most `SEARCH.maxResults` (8) results, best first; the query is text only, cleaned and cut to `SEARCH.maxQuery` (64) characters, and is not in the URL. The `/` key moves to the box from anywhere outside a text field. Choosing a result closes the drawer, selects the body and turns the sky to it, and leaves a running replay running. A memecoin pooled against two companies is offered once for each. If the tables cannot be loaded, companies stay searchable and the box says memecoins could not be loaded. The text filter above each table stays.

**Links.** Each company and memecoin has its own URL **(call)**.
- As built (plan 6): companies and memecoins already had theirs (`company`, `coin`); a selected constellation adds `constellation=<id>`. It stays while no company is selected or the selected company is one of its stars; another company wins and clears it. An unknown or unapproved id is dropped on read.

**Freshness.** Shows the age of the data. If the newest data file is more than five minutes old, say so plainly **(call)**.

**Replay.** The scrubber in the visual direction (section 7.6): a 30-day ruler.
- Launches replay from pool creation times across all 30 days.
- Tiers, liquidity and volume replay from recorded snapshots, from the day the recorder started. Before that date, tokens appear at their present state and the ruler marks the period "launches only".
- While replaying, belts, launches and moons reflect the replay time. Planets keep today's size and direction; the scrubber says so.
- **Coin life replay (call).** A token card has "replay this coin's life". It sets the ruler to that coin's own lifetime, however long ago, turns to its planet, and plays from its launch to now. This is how the demo follows one memecoin to moon, and how a reconstructed case older than 30 days is shown.
- As built (plan 5, release `site-v4`): on the sky page the scrubber sits in the compass box under a hairline: a play button and a speed button at the left, the 30-day ruler with one bar per day of launches (fetched the first time the visitor reaches for the scrubber), `LIVE` or `REPLAY` over the date to the hour, in UTC, at the right, and a line under the ruler. Launches replay from each memecoin's first pool creation time, read from the table chunks; tiers, liquidity and volume replay from `replay/state.json` (8.2), to the hour, from the recorder's start (4 Dec 2026, 17:00 UTC on the scrubber). Before that, every memecoin appears at its launch in its present state (one faded today is drawn as dust until the fade rule's days after its last activity), and the ruler hatches that stretch `launches only`. Two speeds: the whole ruler in 12 seconds, or one hour of data a second for a burst; under reduced motion one day a second. Dragging the playhead redraws without flights and snaps to live within the last 1.5% of the ruler; the arrow keys step one hour (with Shift one day), Home goes to the start, End to live, Space plays and pauses. Pressing play while live plays from the ruler's start. While replaying, belts, launches and moons follow the replay time; planets keep today's size, place and rings, and panels, cards, tables and the feed show today's figures, which the line under the ruler says (the feed dims to 40%). Launches that are played, or stepped forward by an hour, fly as on the live sky (at most 12 flights and 40 more rings a step), and a recorded promotion or demotion in that step is animated as on the live sky (section 5, Moon); the arrivals watcher is off. The replay time is not in the URL. A coin's card has "Replay this coin's life": the ruler runs from that coin's launch to now (however long ago, at least an hour), the line under it reads "The life of <symbol>" with "Back to 30 days", the speed button reads "This life in 12 s", the life plays at once (or by itself when the launch record arrives, if it was pressed before), and the coin keeps a white ring while its company is selected; the card's button turns to "Stop the replay". A life that includes reconstructed history says so. Under 900 px wide there is no scrubber and nothing for replay is fetched. Every rule and ruling behind this is in "Changes since approval (plan 5)".

**Reconstructed history (fallback, section 11).** For a hand-picked memecoin, its past can be rebuilt from candles so replay can follow it from launch to moon before the recorder existed. Anything rebuilt is labelled "reconstructed" on screen.

**Small screens.** Below about 900 px wide the app opens on the tables, with the sky as a draggable strip above, as the visual direction suggests **(call)**.
- As built (plan 4): under 900 px wide the page is the tables page of plan 3, unchanged, with no sky and no strip; the sky's scripts are not fetched. The same page, with a notice saying why, is shown when the browser has no WebGL, and after the sky failed (its script did not load, or the browser took its WebGL context away) until a reload. Small-screen mode is left for plan 6.
- As built (plan 6, `site-v5`): the sky as a strip is built (plan 6, call 10, and its rulings). Under 900 px wide with WebGL, the page is the tables, with search and the source lines, and the sky as a strip between the name and the tables: turned by dragging sideways, a tap selecting a planet or star and opening its panel, with no feed over it, no compass, no scrubber and no tilt by the visitor; a selection turns the strip to it and stepping back levels it, and a vertical swipe scrolls the page. The page grows with its content and the document scrolls. Without WebGL, or after the sky failed, the page is the tables only with a notice saying why, and fetches no scene code.

**Where the visual direction is silent (calls).** It was written before some of this document, so these are placed in its style:
- Search sits top right.
- A "How it works" link sits beside the attribution, and the page is a full-screen panel in the atlas style.
- The "LIVE" label doubles as the freshness indicator: it shows the data's age on hover and changes to a non-gold "delayed" with the age when data is over five minutes old.
- The planet panel and token card carry everything listed in this section and in 6a, which is more than the mockups showed. A long card scrolls inside itself.
- Tier badges and event rows open their reason in place (6a).
- Planet body colours are authored by the builder as a data file and reviewed by the owner.
- **Constellation shapes need the owner's explicit approval, one by one.** The Solana shape from the visual session's mockup is approved and is to be reused as it was. The CoinGecko and Superteam mockup shapes were rejected as placeholders. The builder proposes new shapes for those two (several candidates each, shown as images) and ships none without the owner's yes. An unapproved constellation is not shown on the public site.
  As built (plan 6): Solana ships as approved. Three candidates each for CoinGecko and Superteam were shown to the owner on 6 Dec 2026. The owner approved the CoinGecko candidate with eleven points, which ships in `site-v5`, and rejected the three Superteam ones; two further Superteam sheets (five more candidates) had no approval by the time of writing, so Superteam is not shipped.
- Factory coverage is deliberately the popular launchpads only; gaps are accepted. Adding a factory is a config entry.

## 6a. Transparency

Owner requirement: the decisions and constraints behind the app are shown to users, and that applies throughout, not on one page only.

**One source of truth.** Every rule and threshold in section 5 lives in `shared/` as data (as built: `shared/src/rules.ts`): its value, a plain-language statement of the rule, and the reason for it. The recorder applies the rule from that data, and the interface prints its explanations from the same data. A threshold changed in config changes the explanation with it. No explanatory number is typed by hand into interface text. A test fails if a rule has no statement or no reason.
- As built, the rule text shown to users is generated from `shared/src/rules.ts`: each rule's `statement` quotes its current value and its `reason` says why. The demotion rule is three entries: `moonDemoteLiquidityUsd` ($15,000 since plan 3b; $25,000 before), `moonDemoteChecks` (2 readings) and the new `moonDemoteMinGapSec` (24 hours between them, the clock restarting after a recovery). Plan 3b added `moonVolumeUsd` ($5,000, the entry volume bar) and `moonSilentDays` (7 days), fourteen rules in all.

**A "How it works" page**, linked from every view. It contains:
- What a planet, star, moon, asteroid, dust, faded token, belt, factory and constellation each are, with the exact rule and current threshold.
- Why each rule is what it is. For example: why liquidity and not market cap decides a moon (market cap is missing on 98% of pools and FDV is misleading); why a moon also needs volume to enter (liquidity alone crowned setup and test tokens that nobody trades); why a moon is demoted only after staying under $15,000 for 24 hours (moons are a company's main memecoins and should rarely lose the title); why dust fades after 30 days.
- What sizes, positions, brightness, colours and pulses mean.
- Where the data comes from: each CoinGecko endpoint used, what it supplies, and how often it is refreshed.
- Known limits, stated plainly: data is up to a minute old; token details refresh every 6 hours for moons and in turn for asteroids (as built, the page works out "about every N days" from today's counts), and not for dust; the pool listing may omit pools; replay before the recorder's start date shows launches only; cross-chain market cap is not Solana-only; unlisted quote tokens have thinner data; constellations are hand-made tributes, not data. As built (plan 3b), two more: listed tokenized assets, the currencies stocks are quoted in and a short fixed list of other tokenized assets the stock list does not carry (currently one) are not counted as memecoins; for stocks the main listing does not cover, only memecoins that trade are collected, so their dust is incomplete and a new memecoin appears only once it trades.
- What the app does not do: no trading, no wallet, no advice, no affiliation.
- Live figures that affect what the user sees: recorder start date, time of the last update, and counts by tier.
- As built (plan 3): the page opens over the app from "How it works" on every view, and at a section from any explanation (`/?how=rule-<id>`). It has a section per rule (statement, reason and the value the recorder runs with, from `meta.json`), what each body is, how heat is worked out, the sources with their endpoints and how often each is read (from `SCHEDULE` in `shared`), token details, known limits, what the app does not do, and the live figures. Only what plan 3 shows is described: belts, factories, constellations and what sizes, positions and colours mean come with the scene in plan 4.
- As built (plan 4): the page gains "Reading the sky", twelve entries printed from `LEGEND` in `web/src/scene/legend.ts`: planet size, where a planet sits, the gold halo, rings, body colour, where a memecoin sits in the belt, brightness and size in the belt, gold points, moons, stars, factories and launches, and what is not drawn. Every number in them comes from `SCENE` or from the rules, never typed into the text; the body-colour entry says the colour is chosen by hand and means nothing about the data. Entries for constellations and replay stay hidden until those are built. As built (plan 5): "Reading the sky" gains a "Replay" entry (the ruler, the two speeds and the keys, what is today's while replaying, the hour step and the money levels, how often the replay data is rebuilt, the launches-only stretch, UTC dates, and that a link opens the live sky), with every number from `REPLAY`, `REPLAY_STEP_SEC` and `SCHEDULE`; "Known limits" shows its two replay entries (replay before the recorder's start shows launches only; rebuilt history is labelled reconstructed). As built (plan 6): "Reading the sky" gains "Constellations" (what one is, that each point is a real stock and which stock sits where means nothing, what happens when a stock stops being a star, and that they are hand-made tributes, not data) and "The sky by keyboard" (the arrow keys, the Page keys, Esc's order, the `/` key, and how constellations, moons, stars and memecoins are reached), the constellation entry of "What each body is" says what is built, and "Known limits" says memecoins are searchable once their list has loaded.

Scope of transparency: anything that shapes what a user sees or how they should read it. Internal operating metrics (API call counts, quota, the budget cap, infrastructure details) are not shown in the app. CoinGecko is credited as the data source.

**In context, everywhere.**
- Every tier badge can be opened to show why this token has that tier, with its own numbers: "Moon: liquidity $61,200, at or above the $50,000 bar since 2 Dec 14:00 UTC." As built (plan 3b): "Moon since <date>: it had at least $25,000 of liquidity and $5,000 of 24 hour volume. Now: liquidity <amount>, 24 hour volume <amount>."
- Every event carries its reason and the values at the time: "Demoted to asteroid: liquidity under $25,000 on two checks at least 24 hours apart ($23,400, then $21,900)." As built (plan 3b) the bar is $15,000, and there are two more reasons: "Demoted: no trading for 7 days." and, once, "Demoted when the rule changed: 24 hour volume $0 is under $5,000." This is stored in the `events` table when the event happens, not worked out later.
- A demotion that is pending says so: "Liquidity has been under $25,000 since 3 Dec 09:00 UTC; will be demoted if a fresh reading at least 24 hours after that is still under." As built (plan 3b) the bar is $15,000, and a moon that has not traded for a day says "No trading since <date>; it loses the title after 7 days without trading."
- Every number shows its source and its age on hover or tap.
- As built (plan 4): still not on table cells, on the panel's moon list or on feed rows; left for plan 6. The scene's own marks explain themselves on "How it works" (above).
- As built (plan 6): on every table, one line above it names each column's source and the time of its file with its age ("As of 6 Dec 04:05 UTC, 15 h ago."), and every numeric cell carries the same sentence as its hover title. A figure taken from this minute's `system.json` (a memecoin in the sky now, on the Asteroids tab, and on the Moons tab when `moons.json` is absent) carries that file's time instead, and the line above the table adds a sentence naming that newer time. The panel's moon list and the arrivals feed each end with one such line. Figures on panels and cards already opened their source and time (plan 3).
- A value CoinGecko did not supply is shown as "not available", never as zero or a guess.
- Reconstructed history, the sample snapshot, "launches only" replay periods and all-chains figures are each labelled where they appear.
- Each explanation links to its section of the "How it works" page.
- As built (plan 3): tier badges, heat, events in the arrivals feed and pending demotions explain themselves from `explainTier`, `explainHeat` and `explainEvent` in `shared`, with money truncated to whole dollars. Every figure on a panel or card opens its source and the time of the file it came from. The sample snapshot is labelled "Sample data from <date>" in place of "LIVE", and company figures from all chains are labelled as such beside the Solana ones.
- As built (plan 3b): explanations state only the rules in force, the rules `meta.json` names. A rule it does not name (on a `recorder-v5` server, the volume bar and the silence limit) is never stated, and "How it works" neither lists it nor shows the source and limits that ship with it.

## 7. Approaches considered

A. **Static site plus a private recorder (chosen).** Site and data files in S3 behind CloudFront. One small EC2 instance with no inbound access polls CoinGecko, keeps history in SQLite and publishes data files to S3 every minute. Browsers re-fetch the files. About $10 a month. Nothing is fetched on demand, and data is up to a minute old.

B. **EC2 app server behind an ALB.** Allows on-demand lookups and instant push. Costs more, exposes a server that must be hardened and rate-limited, and lets visitors spend the API quota.

C. **Serverless (Lambda, DynamoDB, API Gateway).** No server to patch, but the most wiring, the hardest to run locally and the riskiest to assemble unattended in two weeks.

A was chosen because every visitor sees the same data, it has the smallest public footprint, and it can be built and tested locally. An on-demand API can be added later without redoing anything.

## 8. Architecture

One repository, TypeScript throughout **(call)**, npm workspaces:

```
recorder/   Node 24 service: poll CoinGecko, store, publish
web/        Vite + React (panels, tables, cards) + three.js (scene)
shared/     types and the model rules of section 5, used by both
infra/      AWS CDK app
docs/       this design, visual direction, runbook
```

### 8.1 Recorder

A single long-running process. Storage is one SQLite file (`better-sqlite3`) **(call)**.

Tables (minimum):
- `pools`: address, base mint, quote mint, dex, created_at, first_seen_at. As built also the latest liquidity, volume and price, `updated_at`, and `liquidity_read_at`: when a liquidity value was last actually read (written only when a row carries a liquidity). The demotion rule's "fresh reading" uses this, never `updated_at`, which also moves when a pool is zeroed. Since plan 3b also `source`: NULL for a pool first stored by the main listing, `'wide'` for one first stored by the wider collection; it never changes afterwards, so each listing zeroes only its own.
- `memecoins`: mint, company id, name, symbol, origin dex, first_pool_created_at, last_active_at, current tier, tier_since. As built also `low_liquidity_streak` and `last_check_sweep`, which despite its name holds the time of the first low reading, the start of "low since" (section 5).
- `observations`: mint, company id, observed_at, liquidity, volume_h24, price, tier. A row is written only when a value changed by more than 1% or the tier changed.
- `events`: time, kind (`launch`, `star_to_planet`, `promoted`, `demoted`, `faded`, `revived`), subject ids, the rule that fired and the values that triggered it (section 6a). As built: `rule_id` and `detail_json`, the values at the time, written when the event happens.
- `companies`, `company_tokens`: from the RWA endpoints, with issuer.
- `token_details`: holders, authorities, locked liquidity, fetched_at. As built: `token_details` (holders, top-10 share, mint and freeze authority) and `pool_details` (locked share of a memecoin's deepest pool), each with `checked_at` (when last looked at, which schedules the next look) and `fetched_at` (when the values were last read; null when never). Also `stock_tokens`: price, liquidity, 24h volume and 24h change of each Solana stock token, with `fetched_at`. `pools` and `memecoins` gained the 24h price change, written as read.
- `api_calls`: per-day counter.
- As built (plan 3b): `wide_tokens`, one row per stock token the wider collection reads, with the start times of its last two passes that read it to its end.

Polling schedule. The cap is 22,000 a day, which lasts through 22 Dec with a reserve. The rows below sum to about 16,000 calls a day at the sweep sizes measured on 3 Dec; the headroom absorbs the sweeps growing as the universe grows. At the designed ceiling, when the two sweeps have grown to their shares of the cap (45% and 12%, 12,540 calls together), the total is 21,404 (new launches 1,500, most active 2,880, the sweeps 12,540, stock markets 800, company list 300, stock tokens 576, token details 1,008, wider collection 1,800), still under the cap:

| Job | Every | What | Calls a day |
|---|---|---|---|
| New launches | 60 s | megafilter newest-first, page 1, plus page 2 if page 1 was all new | ~1,500 |
| Most active | 60 s | megafilter volume-sorted, pages 1 and 2 (1 to 3 before plan 3b) | ~2,880 |
| Active sweep | 30 min | megafilter volume-sorted until a page's volume falls under $1 | ~5,300 |
| Full sweep | 12 h | megafilter newest-first until empty; union with the above | ~1,800 |
| Stock markets | 15 min | `/rwas/markets`, all pages | ~800 |
| Stock tokens on Solana | 15 min for planets, 6 h for stars | `tokens/multi`, 50 mints a call, with the top pool | ~580 (~400 before plan 3b) |
| Company list | 24 h | `/rwas/list`, then `/rwas/{id}?tokens=true` only for new or changed ids. Full refresh weekly | ~300 |
| Token details | every 10 min: 6 token info calls and 1 `pools/multi` call; moons every 6 h, asteroids in turn | token info and locked liquidity | at most 1,008 |
| Wider collection | 2 h | `tokens/{mint}/pools`, volume-sorted, for each stock token the main listing covers thinly or not at all, until its pools stop trading: hot tokens every pass, cold ones in turn; plus `pools/multi` for moon pools it did not see | ~1,800 (at most 150 a pass) |

- The stock-token and token-details rows were built in plan 3 (release `recorder-v5`); the wider collection, and most active at two pages, in plan 3b (release `recorder-v6`); plan 1 ran the rest. Measured in the 20-minute pre-release run: the three new jobs' first runs took about 36 calls together; steady state is about 1,300 to 1,400 calls a day for the three (planets about 290: 3 calls every 15 min; stars about 110: 27 calls every 6 h; details at most 1,008). Since plan 3b the wider collection has made more companies planets: planet mints rose from about 100 to about 246, five calls every 15 minutes, so the stock-token rows take about 580 a day. Of 1,436 issuer tokens, about 200 have on-chain figures; the rest are unknown to the endpoint.
- A budget governor counts calls. At a configurable daily cap (default 22,000) it suspends the lower rows first and never suspends "new launches". It logs when it does. As built, each job stops at a share of the cap: stock tokens of stars 60%, token details 65%, stock tokens of planets 70%, company list 75%, wider collection 80%, full sweep 85%, stock markets 90%, active sweep 95%, most active 100%; new launches never.
- On 429, a 5xx or a network error, back off and retry (2, 4, 8, 16 s); never crash the loop. As built: every request times out after 30 s (counted as a network error); redirects are never followed, because the key header would go to another host; unread bodies are cancelled.
- If the key stops working (401 or 403) or the quota runs out, the recorder keeps publishing what it has with a `recording_ended_at` time in `meta.json`. The site then shows "Recording ended on <date>" in place of "LIVE", and everything recorded stays browsable and replayable **(call)**. As built, one refusal does not end the recording: the recorder stops all jobs and probes with one call every 10 minutes; only after an hour of confirmed refusal does it set `recording_ended_at`; it then probes hourly and resumes by itself when a probe succeeds. A probe that fails for another reason (a timeout, a 500) changes nothing.

How the jobs behave, as built:
- **A sweep ends on evidence.** It is complete only on a page with no rows at all, or, for the active sweep, a page whose last row has a known 24h volume under $1 (a missing volume means keep going). A page without a data array, or with rows none of which can be read, makes the sweep incomplete. A stop, an error or the page cap also make it incomplete.
- **Zeroing.** When an active sweep completes, pools it did not see have their volume set to zero only if nothing has refreshed them since the previous complete active sweep began, that is, after two complete sweeps missed them. An incomplete sweep zeroes nothing. The status shows incomplete sweeps in a row. Since plan 3b the active sweep zeroes only pools whose `source` is NULL (first stored by the main listing); the wider collection zeroes its own (below).
- **Adaptive intervals.** Active sweep every max(30 min, pages × 86,400 s / (0.45 × cap)); full sweep every max(12 h, pages × 86,400 s / (0.12 × cap)), from the page count of the last complete sweep. So the sweeps keep to about 45% and 12% of the cap as the universe grows, and the log says when an interval lengthens.
- **Failure backoff.** A failed job is retried after min(its interval, 300 s × 2^(failures − 1)); the count resets on success. The time of the last success is never moved by a failure.
- **Crash backoff.** A job is marked as running while it runs; a mark still set when the process starts counts as one failure, so a crash loop cannot skip the backoff.
- **Abortable shutdown.** SIGTERM aborts the running job between pages and inside waits and requests; it is retried on the next start and not counted as a run. The service's stop timeout is 300 s.
- Each page is ingested with its own time, so readings within a long sweep are dated correctly.
- The first run does a full sweep and the full company refresh (about 2,300 calls).
- The whole-universe sweep grows with the launch rate. If the daily total would pass the cap, lengthen the sweep intervals rather than drop coverage.
- Batched token endpoints: verified on 4 Dec 2026 (see "Changes since approval (plan 3)"). `tokens/multi` and `pools/multi` are batched; token info is one token a call. Megafilter volume filters are not used.
- **Stock tokens, as built.** Planet mints are the tokens of companies with a memecoin plus the quote tokens of unlisted stand-ins; star mints are the rest. A mint in a response is written with `fetched_at`, even with all values null; a mint missing from a response keeps its row. Liquidity is `total_reserve_in_usd`; the 24h change is the top pool's, only when the stock token is that pool's base token. A failing batch does not block the later ones; two failures in a row end the run.
- **The wider collection, as built (plan 3b).** Targets: every listed stock token with on-chain liquidity that the main listing has not returned as the quote token of at least ten pools (`MAIN_LISTING_MIN_POOLS`), or that has a stored wider pool. Hot targets (a stored wider pool trading at the active bar, or a moon) are read first every pass, then cold ones with the calls left; each tier resumes at the mint where the call stop last cut it short (`wideActive:hot_next`, `wideActive:cold_next` in `meta`), wrapping round. Each target is read volume-first, 20 pools a page, until a page is short or its last pool has under $1 of 24h volume (its natural end), or 10 pages (capped while still trading). Pools are stored with the memecoin as the memecoin whichever way round the pair is listed, and marked `source = 'wide'`; a pool whose other token cannot be a memecoin is skipped. Completeness is per token: a token read to its natural end records the pass start in `wide_tokens`, and its wider pools missed by two such reads are zeroed; a capped, failing or unreached token zeroes nothing of its own. Wider pools of tokens that left the target list are zeroed when nothing refreshed them since the previous pass with targets began; a pass with no targets zeroes nothing. Then every stored wider pool of a moon that the pass did not see is read directly through `pools/multi` (at most 3 calls, 40 pools each), and one that is gone is zeroed, so a moon never depends on the listing alone. A pass stops at 150 calls, pages and refreshes together. A failing token is skipped; two in a row end the token reads; the first error is rethrown at the end, after the refresh and the zeroing, so the job backs off. One log line per pass, with the hot and cold tokens read of each; the status counts passes in a row with any token not read to its end.
- **Silent moons are recomputed by every sweep** (plan 3b). Each sweep kind also judges moons whose `last_active_at` is more than 7 days old, as it does idle dust, so a moon whose pools are no longer read still loses the title.
- **Token details, as built.** Order: moons not looked at for 6 hours, oldest first; then asteroids never looked at, most traded first; then the asteroids looked at longest ago, each at most once a day. Dust and faded tokens are never fetched. A "not found" keeps stored values and moves only `checked_at`; a failed info call ends that run's info calls. `"yes"` and `"no"` become true and false, anything else unknown.

### 8.2 Published data

As built (plan 2): the publisher, a second process beside the recorder (`recorder/src/publish.ts`, its own systemd unit), reads the recorder's database read-only once a minute and writes JSON to the bucket's `data/v1/` prefix, gzipped, with `Content-Encoding: gzip` and `Cache-Control: public, max-age=<n>`. The shapes are defined once in `shared/src/published.ts`. All times are integer Unix seconds, UTC; money is USD. Every name and symbol from the API passes through `publishText` (control, bidi and zero-width characters and lone surrogates removed, length capped, `null` when nothing is left); no file contains HTML.

| File | Contents | Written | Cache |
|---|---|---|---|
| `meta.json` | schema version, `generatedAt`, `state` (`live`, `paused` while access is refused, `ended`), recording start, end and last-recorded times, counts (pools, companies, planets, unlisted stand-ins, stars, memecoins by tier; a stand-in is not counted as a planet), the rule values the recorder ran with, and a content hash for every other current file plus the current table version | every 60 s, last in each cycle | 15 s |
| `system.json` | all companies, by id: planet or star, unlisted flag, asset type, issuers with their tokens (mint, symbol and Solana figures: price, liquidity, 24h volume, 24h change, `fetchedAt`; a stand-in's quote token under the issuer `unknown`), market fields; per planet its sums (liquidity, 24h volume, launches in 24h), 7-day average volume, usual activity, days of history, tier counts, and a compact array of its non-faded memecoins (mint, tier, first pool time, liquidity, volume; liquidity and volume `null` when unknown) | 60 s, when changed | 30 s |
| `arrivals.json` | the latest 200 events of four kinds (`launch`, `promoted`, `demoted`, `star_to_planet`; faded and revived are left out), rebuilt from scratch every cycle, so a relinked memecoin never shows an event twice | 60 s, when changed | 15 s |
| `planets/<key>.json` | full rows for that planet's non-faded memecoins; `<key>` is `keys.planet(id)` from `shared` (`~` escapes) | when changed, at most every 60 s | 30 s |
| `moons.json` | the full row of every moon, ordered by company, then mint | 60 s, when changed | 30 s |
| `tables/<version>/memecoins-<n>.json` | every memecoin, faded included, in chunks of 2,000 rows; `<version>` is the time the set was built | every 30 min | 1 day; expire after 2 days |
| `replay/state.json` | as built (plan 5, `recorder-v7`): one file, the replay state. Launches are not in it: launch replay reads the table chunks. For each memecoin whose state changed at least once while recorded (or that has reconstructed observations), its company (as an index into a sorted list of company ids), its mint, a reconstructed mark, and its steps: pairs of an hour, counted from `from` (the first hour of a memecoin observation the recorder made itself), and one number packing the tier with a liquidity level and a volume level (`1 + round(2 × log2(usd))`, so steps of about 19%). A step is written only when the tier or a level changes within an hour; a coin keeps at most 9,000 steps, newest kept. `meta.json` names it as `files.replay` with its hash and build time (`null` before the first good build) | every 30 min (`SCHEDULE.replaySec`); a failed build is logged, keeps the last good file named and is tried again 30 minutes later | 30 s |

- A file whose bytes have not changed since its last upload is not uploaded again. `meta.json` is always written, and always last: it never names a file that is not already in place. If an upload fails half-way, that cycle writes no `meta.json` and the next cycle retries.
- "Usual activity" (heat) comes from `publisher.db`, a small second database beside the recorder's: one sample per planet per hour, averaged over the trailing days. It is not backed up; losing it resets the history to the days since. If it cannot be opened, the publisher publishes without it.
- Before the recorder has created its database, or while it is incomplete, the publisher waits and retries every 30 s; it never creates or changes the recorder's database.
- A full row (planet files, table chunks, `moons.json`) carries, beside the plan 2 fields, the 24h price change, the quote mint of the deepest pool, its DEX ids (cleaned, sorted, at most 8) and `details`: holders, top-10 share, the two authorities and their read time, and the locked share of the deepest pool with its read time; `details` is `null` when neither half was ever fetched, and each half's values and time are `null` when that half was not read. `meta.json` names `moons.json` by its hash.
- The publisher reads the plan 3 tables and columns only if they exist, so it runs unchanged against a `recorder-v4` database and publishes without the new fields.
- As built (plan 3b): tokens that cannot be memecoins (section 5) are left out of every file and count, including rows stored before the rule. The rule values in `meta.json` name the rules the recorder runs; `recorder-v6` adds `moonVolumeUsd` and `moonSilentDays`, and the web treats a rule `meta.json` does not name as not in force (6a). No file shape changes.
- Run locally, the publisher writes the same tree to a folder instead of the bucket (`SOLARSYSTEM_PUBLISH_DIR`).

The browser never calls CoinGecko and never receives anything but these files and the site's own assets.

### 8.3 Web

- Vite, React for interface chrome, three.js for the scene, written directly against three.js rather than through a wrapper **(call)**. The look needs no lighting, shadows or post-processing: follow the visual direction's section 9 (instanced additive points, pre-drawn planet textures, one background image, shared glow sprites, a 2D canvas overlay for thin lines if quicker). Fonts are self-hosted.
- Positions are computed in the browser from `system.json` using the rules in `shared/`, and must be deterministic: the same data gives the same picture.
- Target: the system view is interactive within 3 seconds on a mid-range laptop on a normal connection, and holds 50 frames a second or better with 20,000 belt members.
- If WebGL is unavailable, show the tables with a notice.
- Poll `meta.json` every 30 seconds and re-fetch what changed. New launches animate from factory to planet.

As built (plan 3, release `site-v1`; `web/`): the tables, panels, cards and the "How it works" page; no scene yet.
- Vite 8 and React 19, nothing else at run time: no router, no state library, no three.js yet. Vite and its React plugin are pinned to exact releases at least a week old. The build is two pages (`index.html`, `404.html` with its own `404.css`) and hashed files under `assets/`: one script, one stylesheet and the fonts.
- **The view lives in the query string on `/`** (`tab`, `sort`, `q`, the table filters, `company`, `coin`, `how`). A mangled or hostile query string opens the defaults and says what was not found. Changing tab or opening a panel, a card or the "How it works" page adds a history entry.
- **The data layer** polls `meta.json` every 30 seconds and fetches a file only when its hash changed. Every file is re-validated field by field and checked against the hash `meta.json` names; a file that does not match yet is retried, and the page keeps its last good data. A round that takes too long, or a failure, keeps that data and turns the label beside the name from "LIVE" to "Delayed: data is <n> minutes old". Each file is dated by the first `meta.json` that named it. `moons.json` and the planet files are read when present; without them (a server on `recorder-v4`) the page shows what it has and "not available" for the rest.
- **Tables only, until plan 4.** Four tabs, Planets, Moons, Asteroids and Stars, each with a text filter in place of search and sortable columns where a missing value sorts last both ways; the Asteroids tab is the 30-minute table chunks overlaid with the live figures from `system.json`, windowed so thousands of rows stay quick. A planet panel and a star card open on the right (issuers, Solana figures beside all-chains figures, moons), a token card over them (figures, details, links); the arrivals feed sits on the left on wide screens. Under 900 px a panel covers the tables. The WebGL check and its notice are built and switched off behind one constant (`SCENE_BUILT`).
- **Links** come only from `shared/src/links.ts` (Solscan, GeckoTerminal, and a few DEX patterns), built from a base58-checked address, and open in a new tab with `noopener noreferrer`. No images.
- **Fonts** are self-hosted from two `@fontsource` packages, Latin subsets only: Bodoni Moda for display, Source Serif 4 (400 and 700, roman and italic) for text. A test measures the digits of the text face.
- Everything from the published files is rendered as text: no HTML sink anywhere in `web/`, and the build passes the live Content-Security-Policy unchanged (no inline script, style element or style attribute).
- `npm run dev:web` serves the sample snapshot in `web/sample/` at `/data/v1/`, labelled "Sample data from <date>"; it never reaches a build.

As built (plan 4, release `site-v3`; `web/src/scene/`, `web/src/shell/`): the sky is the page on wide screens, and the plan 3 page above is what narrow screens and browsers without WebGL get.
- **three.js 0.187.0**, pinned exactly, imported by name from `three` (never from its examples or add-ons), with `@types/three` 0.187.0 for development. Nothing else was added at run time. No lighting, shadows or post-processing: belts and stars are points in WebGL, and a surging planet's halo is a soft sprite there; each engraved globe is drawn once to a texture and reused (redrawn finer when focused); the paper is drawn once to a 2D canvas behind, and launch flights, thin lines, labels and rings are drawn on a 2D canvas in front.
- **Three scripts.** The entry (the page around the sky and the tables, about 334 kB, 105 kB gzipped) draws at once; the sky's own chunk (about 34 kB) and the renderer with three.js (about 558 kB, 142 kB gzipped) are fetched only when the sky is shown. A browser that cannot draw WebGL, or a window under 900 px, never downloads them. The build passes the live Content-Security-Policy unchanged: no worker, no inline script or style, no `eval`.
- **When the sky is shown** (`pageMode` in `web/src/state/scene.ts`): the build has the sky switched on (`FEATURES.sky`, which replaced plan 3's `SCENE_BUILT`), the window is at least 900 px wide, the browser can create a WebGL context, and the sky has not failed since the page loaded. Otherwise the plan 3 page is shown, with a notice when there is a reason to give: no WebGL, or the sky's script did not load or its WebGL context was lost, where reloading tries again.
- **The URL** gains `view`: `view=tables` raises the tables' drawer; the sky is the default and is not written. Selecting a body writes `company` and `coin` as before, one history entry per click, so Back steps back through selections.
- **Deterministic.** The scene model is built from the published files and the data's own clock; every place, tilt and nudge comes from a hash of an id, never from a random number, so the same data gives the same picture.
- **All scene sizes** are for the 1600 × 900 reference frame and scale by `min(width / 1600, height / 900)`. Every number that shapes the scene is in `SCENE`, and "How it works" prints them from there.
- **Untrusted text in the scene** is drawn with canvas `fillText`, cleaned of control, bidi and zero-width characters and cut to 24 characters with an ellipsis.
- **Reduced motion:** camera moves and panels cut, belt drift, twinkle and pulses stop, planets move to new ranks at once, and a launch shows its ring without the flight.
- **Measured:** 60 frames a second at 1600 × 900 with 20,000 belt pieces (a stress switch of the development build, absent from the release), on a development laptop, in a desktop browser window and in headless Chrome. The first frame came about 2 seconds after loading under `vite preview` with the sample (2.3 seconds with 20,000 pieces). The frame rate meets the target above. The first-frame time is of the built site served on the same machine, with no transfer over the internet; the time over the public address is still to be measured.

As built (plan 6, release `site-v5`): the constellation data is read and checked by `web/src/constellations/defs.ts` and seated by `web/src/scene/sky/constellations.ts`; its lines and names are drawn in the 2D overlay. Search is `web/src/search/`, a pure index over the loaded companies and table chunks with a combobox. The build still has exactly three scripts: search, the constellation data and the constellation panel are in the entry, so the tables-only page (no WebGL, or the sky failed) has them and fetches no scene code. Under 900 px with WebGL the strip is the same sky chunk and renderer as the wide sky, in compact mode (`compact` on `SkyView` and the renderer), so a narrow window with WebGL now downloads them; a page without WebGL still never does. No dependency was added.

### 8.4 Infrastructure

AWS CDK, one stack, parameterised by region and an optional domain.

**As built for plans 1 to 3** (`infra/`, `docs/runbook.md`; plan 3 changed only the page uploaded to `site/`).
- One private bucket: all public access blocked, encrypted, TLS only, versioned, kept if the stack is deleted. Three prefixes: `backups/`, `data/` (published files) and `site/` (the web page). `backups/` objects expire after 14 days and earlier versions 14 days after that; earlier versions of `data/` files expire after 1 day and `data/v1/tables/` objects after 2 days; the other current `data/` objects and everything in `site/` never expire.
- CloudFront in front of the bucket through origin access control: HTTPS only (HTTP redirects), HTTP/2 and HTTP/3, IPv6, price class 100, no access logs. The default behaviour serves `site/` (`index.html` at the root); `/data/*` serves `data/` with a cache policy that honours each file's own `Cache-Control` and keeps `Accept-Encoding` out of the cache key, because the files are stored gzipped. Every response carries HSTS (one year), `nosniff`, `X-Frame-Options: DENY`, `strict-origin-when-cross-origin` and a Content-Security-Policy (`default-src 'none'`, scripts, styles, fonts and connections from the site itself, images also from the two CoinGecko image hosts). Missing or forbidden paths answer 404 with `/404.html`. The bucket policy lets this one distribution read `site/*` and `data/*` only; `backups/` is not reachable by any path. No custom domain: the address is the `cloudfront.net` one (output `SiteUrl`), whose default certificate fixes the minimum TLS version.
- The page is the web app (8.3), from `site-v1` on. The owner builds it on the Mac from the release tag and uploads it with two `aws s3 sync` commands (runbook 15.4 to 15.6): the hashed files under `site/assets/` first, kept for a year (`public, max-age=31536000, immutable`), then the pages with `max-age=60` and `--delete` limited to everything outside `assets/`. The default behaviour honours each object's own `Cache-Control`, so a new page shows within about a minute with no invalidation. Old asset files stay, for visitors with an older page open. The placeholder page of plan 2 (plain HTML, CSS and one script) remains only at the `recorder-v4` tag, in `infra/site/`, as a way back.
- One `t4g.small` Amazon Linux 2023 instance in a public subnet, no NAT, security group with no inbound rules and outbound TCP 443 only, IMDSv2 required, no SSH key. The image id is pinned: the owner looks it up once and passes it at every deploy, so a new Amazon Linux release never replaces the instance by accident. The image mapping covers `us-east-1` only.
- A separate 10 GB encrypted data volume, kept if the stack is deleted, found by its serial number and mounted by UUID with `nofail`. It holds the recorder's database and `publisher.db`.
- The instance role has no managed policy. A hand-written copy of the Session Manager agent's actions replaces `AmazonSSMManagedInstanceCore`, which would also allow reading every parameter in the account. Beyond that: `ssm:GetParameter` on the one key parameter, `kms:Decrypt` only through SSM for that parameter, `s3:PutObject` on `backups/*` and `data/*`, `cloudwatch:PutMetricData` limited to the `SOLarSystem` namespace, and three log actions on the one log group. No S3 read, list or delete, so the instance cannot read or destroy old backups; versioning keeps overwritten ones.
- The API key is an SSM Parameter Store SecureString that the owner creates by hand. CDK refers to it by name and never contains its value; it is never logged, nor are request headers.
- The service user has the fixed uid and gid 2400, so a replacement instance owns the files on the retained volume.
- Code lives in release directories, `/opt/solarsystem/releases/<ref>-<sha>`, root-owned and read-only to the service; `/opt/solarsystem/current` points to the active one. First boot clones the repository at `recorderRef`, installs `solarsystem-update` from it and runs it; every later update uses the same command, which builds and checks a release before it stops anything, and can roll back. It updates itself from the release it is updating to; a rollback keeps the newest copy. A deploy never changes the running code.
- systemd runs the recorder with a stop timeout of 300 s and restarts it 30 s after any exit, and runs the publisher the same way (stop timeout 30 s); a release without a publisher, an older rollback target, leaves the publisher stopped and disabled. A timer backs the database up daily at 03:00 UTC with SQLite's online backup. Logs stay in the journal, capped at 200 MB.
- Logs to CloudWatch: a small unit copies the recorder's, publisher's and backup's journal lines to one file, rotated by logrotate, and the CloudWatch agent ships that file to the log group `/solarsystem/recorder` (one stream per instance, kept 30 days). Optional by construction: a failure prints one warning and changes nothing else.
- Two alarms on metrics the publisher sends every minute (namespace `SOLarSystem`, no dimensions), both treating missing data as breaching, evaluated over two 5-minute periods, notifying one SNS topic on alarm and on recovery: `PublishedOk` (nothing published; fires about 10 to 15 minutes after the last success) and `RecorderIdleSec` (no API call by the recorder for 900 s; fires after about 20 to 25 minutes). The owner subscribes an email address by hand.
- Cost about $21-24 a month: instance about $12.30, public IPv4 address $3.65, 18 GB of gp3 $1.44, uploads by the publisher about $2.50-4, two metrics $0.60, two alarms $0.20, logs under $1, CloudFront within the free tier at this traffic, the rest under $0.50.

Not built yet, from the full design:

- Optional: a Route 53 domain with an ACM certificate, enabled by one CDK parameter, which also brings a TLS 1.2 minimum.
- No ALB, no public API, no database server (and none planned).

Deploys are run by the owner from `docs/runbook.md`: bootstrap, create the key parameter, `cdk deploy`, upload the site, move the recorder database from the Mac to the instance, update the recorder, roll back. Every step lists the exact command and what to check afterwards.

## 9. Security and open-source hygiene

- `.gitignore` covers `.env` and variants before any other commit. A `.env.example` holds names only.
- Secret scanning (gitleaks) runs as a pre-commit hook and in CI over the full history. CI fails on a finding.
- The key is read from the environment locally and from SSM on the instance. As built, the instance fetches it at each start into a shell variable and hands it to the recorder's environment only; it is never written to disk or passed on a command line, and the instance role can read no other parameter. It is never written to disk in the repo, logs, error messages, data files or the web bundle. A test asserts that no published file and no built asset contains the key value or the header name.
- Everything from the API is untrusted text. Token names and symbols are attacker-controlled: render them as text only, never as HTML, and cap their length. Never build a link from API text other than a known address in a fixed URL pattern.
- Images load only from an allow-list of CoinGecko image hosts, enforced by the CSP; anything else gets a placeholder.
- Outbound links use `rel="noopener noreferrer"`.
- Dependencies are pinned by lockfile; `npm audit` runs in CI; keep the dependency count low.
- CI (GitHub Actions) needs no secrets: lint, type-check, unit tests, build, secret scan.
- MIT licence **(call)**. The README states the project is a hackathon entry and is not affiliated with CoinGecko, Superteam, Solana or any issuer or launchpad, and that nothing in it is financial advice.

### 9.1 Nothing sensitive reaches the repository

The owner's rule: no secret and no personal or sensitive data in the repo, by any route, unless the owner has approved that specific item.

- Not allowed in any file, commit message, branch name, pull request, fixture or log: API keys or tokens; real names, email addresses or usernames of the owner; local paths that reveal a user name (`/Users/...`); AWS account ids, ARNs containing them, instance ids, IP addresses or bucket names from the real deployment; anything from `../` (the parent folder's report, probes and outputs stay out).
- Deployment-specific values come from the owner's environment or CDK context at deploy time and are never committed. Examples use obvious placeholders.
- Commits are authored with a GitHub no-reply address. The plan's first step checks the git identity and stops if it would publish a personal email.
- Test fixtures are captured API responses of public market data only, checked for the above before commit.
- CI and the pre-commit hook run the secret scan plus a pattern check for emails, `/Users/` paths, 12-digit AWS account ids and IP addresses, with a small reviewed allow-list. A hit fails the build.
- Work happens on feature branches. Nothing reaches `main` except by a pull request whose checks pass. Agents may merge their own pull requests when checks pass. Branch protection on `main` enforces this (the owner switches it on; it is a repository setting).
- If something sensitive is ever pushed, stop all work and tell the owner at once; a later commit that deletes it does not remove it from history.

### 9.2 Where the owner is in the loop

Only here; everything else the builder decides within the two documents.
- Starting the short proving run of the recorder on the Mac.
- Every AWS deploy.
- The first look at the sky with real data.
- Constellation shapes, one by one.
- Planet body colours.
- The 9 Dec fallback decision.
- A final review before the 13 Dec freeze.

## 10. Testing

- The rules in section 5 (tiers, demotion delay, fading, planet/star, pulse, positions) are pure functions in `shared/` with unit tests written first.
- The recorder is tested against saved real API responses in `recorder/test/fixtures/`, captured by a script, with the budget governor, back-off and union-of-sweeps covered. Fixtures are for tests only and are never served.
- The publisher is tested for schema, for size limits, and for the absence of secrets.
- The server side (the release build and every path of `solarsystem-update`) is rehearsed in an Amazon Linux container with `npm run rehearse` before each release (as built, plan 2).
- The web app has component tests for tables, filters, cards and URL state, and a smoke test that loads a recorded snapshot and checks the scene initialises.
- Local development: the recorder writes to a local folder and the web dev server reads from it. A contributor without a key can run the web app against a dated real snapshot clearly labelled as a sample in the UI.

## 11. Order of work and dates

1. **Recorder and its home (first, together).** Repo hygiene from section 9, `shared/` rules, the recorder with storage and the "new launches", sweep and company jobs, and the minimum infrastructure to host it: the CDK stack with the bucket, the instance, the key parameter reference and the nightly backup, plus the runbook. The owner does a short proving run on the Mac (about an hour: the database holds the full universe and the call counter matches the schedule), then deploys, and the recorder runs on EC2 from then on. The Mac run's database is discarded or uploaded, the owner's choice; launch history is recoverable from the API either way.
2. **Publisher and CloudFront.** Published files and the public distribution. Done when `meta.json` on CloudFront updates every minute.
3. **Tables and cards.** The product is already useful at this point, with no scene.
4. **Scene.** The sky, planet view, belts, moons, stars, factories, arrivals, compass strip.
5. **Replay.** Launch replay, then recorded-state replay.
6. **Constellations, search, links, small-screen mode, polish.**

Dates
- **9 Dec:** if the recorder has not captured a real asteroid-to-moon promotion good enough for the demo, build reconstructed history: for memecoins the owner names, fetch candles and trades by pool address, derive hourly price and volume, estimate liquidity from price for constant-product pools, write `observations` flagged `reconstructed`, and label them in the UI. The storage flag and the `replay/index.json` field exist from step 1 so this is an addition, not a redesign.
- **13 Dec:** feature freeze. The last two days are polish, the video and submission.

## 12. Done, for the demo

Storyboard (three minutes):

| Time | On screen | Point |
|---|---|---|
| 0:00 to 0:20 | System view, live | Everything in one place |
| 0:20 to 0:45 | A factory fires; the feed ticks; click an arrival, camera goes to its planet | Live, and discovery is one click |
| 0:45 to 1:15 | Planet view, panel, moons, belt; open a moon's card | Useful numbers from CoinGecko |
| 1:15 to 1:50 | Replay the Berkshire burst of 1 Dec, about 23:00 UTC; the belt thickens | The corner reacts to news |
| 1:50 to 2:15 | Replay follows one memecoin from launch to asteroid to moon | The life of a memecoin |
| 2:15 to 2:40 | Tables: sort, filter, click a row back into space; trace a constellation | Same data, second way in; every tokenized stock is here |
| 2:40 to 3:00 | Architecture and repo | Key never in the browser; open source; attribution |

Done means all of these are true:
- The public site loads the system view within 3 seconds on an ordinary laptop and animates smoothly with the whole universe.
- Every storyboard step works on live or recorded data. No value anywhere is invented.
- The recorder has run on EC2 continuously since its first deploy and replay covers that whole period.
- The moon story exists: recorded, or reconstructed and labelled.
- No secret is in the repo, its history, the data files or the bundle, and CI proves it.
- The README covers setup, architecture, every CoinGecko endpoint used and what it is used for, how the project differs from the two Builder Kit recipes, and the deploy runbook.
- "Data by CoinGecko API" is visible on every view.
- The "How it works" page exists, is generated from the same rule data the recorder runs on, and every tier badge and event on screen can be opened to show its reason.

As built (plan 6): the storyboard is written as steps to perform, each with its exact control and the recorded data it uses, in `docs/demo-script.md`. One step has no recorded data yet: as of 6 Dec 2026 no memecoin launched since recording began has become a moon, so "one memecoin from launch to asteroid to moon" can be shown only as a recorded promotion of an older coin (asteroid to moon) until the owner's 9 Dec decision on reconstructed history settles it. The README covers setup, the architecture, every endpoint, the two Builder Kit recipes and the runbook. The load time over the public address is to be measured before the tag ("Changes since approval (plan 6)", "What building taught").

## 13. Left to the builder

File and field names, the SQLite schema beyond the minimum, component structure, the exact position maths (within the rules of section 5), state management, test tooling, and the CDK construct layout.

## 14. Open items (owner)

- The first deploy, following `docs/runbook.md`. None of the infrastructure has been run yet; the runbook lists which steps are unverified until then.

- Review the builder's planet body colours and constellation shapes when they exist.
  As built (plan 4): the planet body colours were approved by the owner on 5 Dec 2026, with more corrections possible later. Constellation shapes do not exist yet.
  As built (plan 6): the Solana constellation is built from its approved shape; its placement (elevation +23°) and its vertex stocks (chosen by a rule) were shown to the owner on 6 Dec 2026 and can be changed by a data edit. The CoinGecko constellation is built from the candidate the owner approved on 6 Dec 2026, its stocks by the same rule; a screenshot of it selected was sent.
- The historical memecoins to reconstruct, only if the 9 Dec fallback triggers. As of 6 Dec 2026 no memecoin launched since recording began has become a moon (plan 5, "What building taught").
- A domain, whenever convenient.
- Approve the CoinGecko and Superteam constellation shapes when candidates are shown. The approved Solana shape's coordinates are in `docs/visual-direction.md`, section 5.7.
  As built (plan 6): three candidates each were shown to the owner on 6 Dec 2026. CoinGecko: approved (the candidate with eleven points) and shipped in `site-v5`. Superteam: the three were rejected; two further sheets with five more candidates had no approval by the time of writing, so it is not shipped. Still open: a Superteam shape.
- Build or cut the sky as a strip on small screens (plan 6, Task 7): asked on 6 Dec 2026; the owner said to build it, and it is built (plan 6, call 10).
