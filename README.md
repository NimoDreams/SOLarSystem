# SOLarSystem

SOLarSystem draws Solana's tokenized stocks as planets, and the memecoins traded against them as moons, belt pieces and dust, live, from CoinGecko's onchain data. It was built for the CoinGecko "Long Tail" hackathon, Analytics, Data & Media track.

**Demo video:** [2 min 33 s, on X](https://x.com/NimoDreams/status/2132635401416270118)

The live site ran during the hackathon and was retired on 23 December 2026. To see the sky, [run the web app locally](#run-the-web-app-locally): it needs no API key and shows a real, dated sample of the data.

On Solana, people launch memecoins whose pools are quoted in a tokenized stock (a coin called WARREN paired against BRK.Bx, for example). There are thousands of these pools and most are quiet, so the activity is hard to see in a list. SOLarSystem shows the whole corner in one sky you stand inside:

- Every tokenized stock with memecoins paired against it is a **planet**, placed in one of four rows.
- Its memecoins circle it as a **belt**. A memecoin with deep liquidity and real trading (at least $25,000 in its deepest pool and $5,000 of 24-hour volume) leaves the belt as a **moon**. A memecoin with under $1 of 24-hour volume is **dust**; dust not seen trading for 30 days is no longer drawn, but stays in the tables.
- Every other tokenized stock on Solana is a **star**.
- A new launch flies in gold from its **launchpad** (pump.fun, StonkFun, LetsBonk, Raydium LaunchLab or Meteora) to its planet.
- A scrubber under the sky **replays** the last 30 days of recorded history, and a memecoin's card can replay that one coin's life.

Above the planets, four constellations are made of real tokenized stocks: Solana, CoinGecko and Superteam are drawn in lines, and Theo - NIO, opposite Solana, is a cloud of 700 stars that make a face, which the wheel zooms in on once it is selected. A search box finds any company or memecoin by name, ticker or address. The same data is in sortable tables, and a "How it works" page explains every rule and every mark in the sky. Every table says where its figures come from and how old they are. On a phone the sky is a strip above the tables. The site shows the market; it gives no score, no buy or sell signal and no advice.

![The landing view: tokenized stocks as planets in four rows, the new-arrivals feed on the left and the compass strip and scrubber below](docs/images/system.png)

![Nvidia selected, with its belt and moons, the card of its moon Super Inu and the planet's panel](docs/images/planet.png)

![The Theo - NIO constellation selected: 700 stars that together make a face, with the panel listing its stocks](docs/images/theo-nio.png)

Data by CoinGecko API.

## How Coingecko API is used

A recorder on the server is the only part that calls the CoinGecko Pro API. The key stays on the server; the browser reads files the server publishes every minute. Each endpoint feeds one part of the picture:

- `/onchain/pools/megafilter` and `/onchain/networks/solana/tokens/{mint}/pools` find every pool quoted in a tokenized stock: the belts, the moons and dust, the launches and the "New arrivals" feed, and the history that replay plays back. New launches and the most active pools are read from the first every minute; the second, the wider collection, is read every 2 hours.
- `/rwas/list` and `/rwas/{id}` say which tokenized stocks exist, with their issuers and Solana mints: every planet and star.
- `/rwas/markets` gives each stock's market cap and 24h figures, every 15 minutes: the stars' size and the planet panel.
- `/onchain/networks/solana/tokens/multi/{mints}` gives each stock token's Solana price, liquidity and volume: the planet panel and the tables.
- `/onchain/networks/solana/tokens/{mint}/info` and `/onchain/networks/solana/pools/multi/{addresses}` give holders, mint and freeze authority and locked liquidity: a memecoin's card.

The full list, with how often each endpoint is read, is under "CoinGecko endpoints used" below.

## How Solana is used

SOLarSystem maps one corner of Solana, read through CoinGecko's onchain data for the `solana` network:

- the Solana mints of the tokenized stocks, their issuers, and each stock token's price, liquidity and volume on Solana;
- every pool quoted in one of those stock tokens, with its DEX, liquidity, 24-hour volume and creation time, and the memecoin on the other side;
- each memecoin's launchpad, taken from the DEX of its earliest pool, which decides where its launch flies from;
- for moons and asteroids: holders, the share held by the ten largest holders, whether a mint or freeze authority still exists, and locked liquidity.

A memecoin's card links to the token on Solscan, GeckoTerminal and DEX Screener. SOLarSystem reads chain data and sends no transactions. It never asks for a wallet or connects to one.

## Built during the hackathon

The first commit in this repository is dated 2026-12-03. Everything in it was built during the hackathon window, which began on 1 December 2026.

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

You need Node 24 (`nvm use` reads `.nvmrc`) and a CoinGecko Pro API key, either in the environment as `COINGECKO_API_KEY` or in a `.env` file in the folder above the repository. `.env.example` shows that line and lists the recorder's and publisher's other settings; only the key is read from the file, the others are read from the environment.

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

Vite prints a local address (`Local: http://localhost:<port>/`); open it in a browser. On a window at least 900 px wide with WebGL, the page is the sky: drag or use the arrow keys to turn it, click a planet to open its panel, and click "Tables" for the tables; point at the scrubber under the compass strip and press play to replay the sample's last 30 days; click the gold Solana constellation above the planets (or a gold mark on the compass strip for any of the four constellations; the fourth, Theo - NIO, is a cloud of 700 stars behind you at landing, and with it selected the wheel or `+` zooms in on it), or press `/` and type a ticker to search. On a narrower window the sky is a strip above the tables: drag it sideways to turn it, and click a planet or star to open its panel. Without WebGL, the page shows the tables only. The sample is a real, dated snapshot of the published files, kept gzipped in `web/sample/` (see its README). It is not live: the label beside the name says "Sample data from <date>" instead of "LIVE". It holds the replay file too, built from a copy of a real recording, so replay shows recorded history. Stop the server with Ctrl-C.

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

The site can also be served on a domain of your own. Two optional deploy-time values, `siteDomain` and `siteCertId`, turn this on (runbook section 25). Once they are set, every later `cdk deploy` must carry them, or the domain is taken off the site.

A deployment has a public CloudFront address that serves the data files the publisher writes (under `/data/v1/`, starting with `meta.json`) and the web app, built from `web/` and uploaded by hand. The hackathon's own deployment was taken down on 23 December 2026; its last releases were `site-v14` (the web app) and `recorder-v8` (the server). Runbook sections 15 to 24 add each release: the sky arrived with `site-v3` (section 17), replay with `recorder-v7` and `site-v4` (section 18), the constellations, search and the strip on a phone with `site-v7` (section 19), the launchpads drawn as rocket pads with `site-v8` (section 20), the four rows with `site-v10` (section 22), and a memecoin's market cap and the close-up of a selected planet with `recorder-v8` and `site-v12` (section 24). `site-v13` is `site-v12` with one fix: a selected star's ticker stays in capitals. `site-v14` adds the fourth constellation, Theo - NIO (section 26). `site-v5` and `site-v6` were tagged but never uploaded.

SOLarSystem is a hackathon entry. It is not affiliated with or endorsed by CoinGecko, Superteam, Solana, or any issuer or launchpad. Nothing in it is financial advice.
