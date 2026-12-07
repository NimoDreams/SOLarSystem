# SOLarSystem

SOLarSystem records live Solana token market data from the CoinGecko API into a local database and publishes it as public data files that a web app reads. The web app draws them as a sky, an engraved star atlas you stand inside: every tokenized stock with memecoins paired against it is a planet, with its memecoins as a glowing belt and those with deep liquidity and real trading as moons; every other tokenized stock on Solana is a star; and a new launch from one of the five launchpads drawn as factories flies in gold from its factory to its planet. The same data is in sortable tables, in a drawer over the sky, with panels, cards and a "How it works" page that explains every rule and every mark in the sky. A scrubber under the sky replays the last 30 days: the belts fill as memecoins launch and, from the recorder's start, moons come and go as recorded, and a memecoin's card can replay that one coin's life. Above the planets, three hand-made constellations, Solana, CoinGecko and Superteam, are drawn through real tokenized stocks; a search box finds any company or memecoin by name, ticker or address; every table says where its figures come from and how old they are; and the planets can be stepped through by keyboard. On a phone the sky is a strip above the tables. This repository is a TypeScript monorepo with a recorder (and its publisher), shared types and rules, the web app and infrastructure code.

Data by CoinGecko API.

## Architecture

```
            CoinGecko Pro API
                    ^
                    |  HTTPS, the key in a header (the key lives only on the server)
                    |
  +-----------------+--------------------------------------------+
  | AWS server (one small instance, no inbound ports)            |
  |                                                              |
  |   recorder  --writes-->  SQLite database  --read only-->     |
  |   (jobs on a schedule,   (separate data disk,   publisher    |
  |    a daily call budget)   backed up nightly)    (no key)     |
  +--------------------------------------------------+-----------+
                                                     |  every minute: JSON files
                                                     v
  +--------------------------------------------------------------+
  | private S3 bucket:  data/ (published files)  site/ (web app) |
  +----------------------------------+---------------------------+
                                     |
                                     v
                       CloudFront (HTTPS, strict content policy)
                                     |
                                     v
  +--------------------------------------------------------------+
  | browser: the web app (React for the page, three.js for the   |
  | sky). It reads only meta.json and the files it names; it     |
  | never calls CoinGecko and never sees the key.                |
  +--------------------------------------------------------------+
```

The rules and thresholds (what makes a moon, when a coin fades, how heat is worked out) live once, as data, in `shared/`: the recorder applies them and the web app's "How it works" page prints them from the same values. The recorder is `recorder/`, the web app `web/`, the infrastructure `infra/` (AWS CDK).

## CoinGecko endpoints used

Only the recorder calls CoinGecko; the browser never does. How often each is read comes from `SCHEDULE` in `shared/src/schedule.ts`, and the web app's "How it works" page lists the same endpoints with the same timings.

- `/onchain/pools/megafilter`: the main pool listing, the Solana pools quoted in a stock token. New launches every minute (newest first), the most active pools every minute (by 24h volume), an active sweep at most every 30 minutes (every pool with any 24h volume) and a full sweep at most every 12 hours (every pool).
- `/onchain/networks/solana/tokens/{mint}/pools`: the wider collection, every 2 hours: the traded pools of the stock tokens the main listing covers thinly or not at all, with the pair either way round.
- `/rwas/list` and `/rwas/{id}`: the tokenized assets, their issuers and Solana mints. The list daily; an asset's details when it is new or changed, and all of them weekly.
- `/rwas/markets`: each stock's cross-chain price, market cap and 24h figures, every 15 minutes.
- `/onchain/networks/solana/tokens/multi/{mints}`: the Solana price, liquidity and 24h volume of the stock tokens, every 15 minutes for companies with memecoins and every 6 hours for the others.
- `/onchain/networks/solana/tokens/{mint}/info` and `/onchain/networks/solana/pools/multi/{addresses}`: token details (holders, the largest holders' share, mint and freeze authority, locked liquidity), a few tokens every 10 minutes: moons every 6 hours, then asteroids in turn. `pools/multi` also reads the pools of moons the wider collection did not see.

## How it differs from the Builder Kit recipes

The Long Tail Builder Kit has two recipes near this corner. SOLarSystem shares data sources with them, not a design.

- **`trading-screener`** screens tokens in five steps (screen, checks, score, decide, alert), gives each a score from 0 to 100 with gates that can force "avoid", keeps a log of each decision with its reasons, and can send an alert. SOLarSystem gives no score, no buy or avoid decision and no alert. It maps one corner of the market, the memecoins paired against tokenized stocks, and explains every rule behind what it draws, with each figure's source and age.
- **`rwa-analytics`** is a six-section browser dashboard on tokenized stocks, gold and funds: tokenized share, issuers, Solana pools, holders and trades, and hourly prices split by NYSE session, read from the RWA endpoints and a token's Solana pools. SOLarSystem uses the RWA endpoints only to know which tokenized stocks exist and their market figures; its subject is the memecoins launched against them. A recorder runs all the time and keeps its own history (which is what replay plays back), and the browser reads published files instead of calling the API, so the key never reaches it. The result is shown as one sky of planets, belts, moons and stars, backed by tables, rather than as charts.

## Run the recorder locally

You need Node 24 (`nvm use` reads `.nvmrc`) and a CoinGecko Pro API key, either in the environment as `COINGECKO_API_KEY` or in a `.env` file in the folder above the repository.

```
nvm use
npm ci
npm run build
npm run recorder -- --minutes 60
npm run recorder:status
```

The recorder writes one SQLite file to `./data/solarsystem.db` (git ignores it) and stops after the given minutes; leave out `--minutes` to run until Ctrl-C. Delete `./data/` when you are done.

## Run the publisher locally

The publisher is a second process that reads the recorder's database (read-only) every minute and writes the public JSON files. Run it beside the recorder:

```
SOLARSYSTEM_PUBLISH_DIR=./published npm run publisher
```

It writes `./published/data/v1/` (git ignores it) and waits if the recorder has not created its database yet. Add `-- --once` to publish once and exit. Set `SOLARSYSTEM_PUBLISH_BUCKET` instead of the folder to upload to S3; set exactly one of the two. It keeps a small planet-history file, `publisher.db`, beside the recorder's database.

## Run the web app locally

The web app (`web/`) is Vite and React for the page and three.js for the sky; nothing else runs in the browser. It runs against a sample of the published data, so it needs no API key and no recorder:

```
nvm use
npm ci
npm run dev:web
```

Vite prints a local address (`Local: http://localhost:<port>/`); open it in a browser. On a window at least 900 px wide with WebGL, the page is the sky: drag or use the arrow keys to turn it, click a planet to open its panel, and click "Tables" for the tables; point at the scrubber under the compass strip and press play to replay the sample's last 30 days; click the gold Solana constellation above the planets (or a gold mark on the compass strip for any of the three constellations), or press `/` and type a ticker to search. On a narrower window the sky is a strip above the tables: drag it sideways to turn it, and click a planet or star to open its panel. Without WebGL, the page shows the tables only. The sample is a real, dated snapshot of the published files, kept gzipped in `web/sample/` (see its README). It is not live: the label beside the name says "Sample data from <date>" instead of "LIVE". It holds the replay file too, built from a copy of a real recording, so replay shows recorded history. Stop the server with Ctrl-C.

## Tests

```
npm run build
npm run typecheck
npm test
npm run check:sensitive
```

Run `npm run build` before `npm test`: some web tests read the built site in `web/dist/`. `npm run check:sensitive` checks that no key, personal detail or deployment id is in the repository.

## Deploying

The recorder runs on a small AWS server described in `infra/`. Every step, from the first deploy to updates, backups and tear-down, is in the [runbook](docs/runbook.md).

A public CloudFront address serves the live data files the publisher writes (under `/data/v1/`, starting with `meta.json`) and the web app, built from `web/` and uploaded by hand (runbook sections 15 to 19; the sky arrived with `site-v3`, section 17, replay with `recorder-v7` and `site-v4`, section 18, and the constellations, search and the strip on a phone with `site-v7`, section 19; `site-v5` and `site-v6`, tagged before it, were never uploaded). The web app replaced the one-page placeholder of earlier releases.

SOLarSystem is a hackathon entry. It is not affiliated with or endorsed by CoinGecko, Superteam, Solana, or any issuer or launchpad. Nothing in it is financial advice.
