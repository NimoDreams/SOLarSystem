# SOLarSystem

SOLarSystem records live Solana token market data from the CoinGecko API into a local database and publishes it as public data files that a web app reads. The web app shows the tables, panels, cards and the "How it works" page; the visual "solar system" of tokens, a drawn sky, is the next part to be built and does not exist yet. This repository is a TypeScript monorepo with a recorder (and its publisher), shared types and rules, the web app and infrastructure code.

Data by CoinGecko API.

## CoinGecko endpoints used

Only the recorder calls CoinGecko; the browser never does. The web app's "How it works" page lists the same endpoints with how often each is read.

- `/onchain/pools/megafilter`: the main pool listing, the Solana pools quoted in a stock token (new launches, most active, the active and full sweeps).
- `/onchain/networks/solana/tokens/{mint}/pools`: the wider collection, every 2 hours: the traded pools of the stock tokens the main listing does not cover, with the pair either way round.
- `/rwas/list` and `/rwas/{id}`: the tokenized assets, their issuers and Solana mints.
- `/rwas/markets`: each stock's cross-chain price, market cap and 24h figures.
- `/onchain/networks/solana/tokens/multi/{mints}`: the Solana price, liquidity and volume of the stock tokens.
- `/onchain/networks/solana/tokens/{mint}/info` and `/onchain/networks/solana/pools/multi/{addresses}`: token details (holders, authorities, locked liquidity), and a direct read of moon pools the wider collection did not see.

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

The web app (`web/`) runs against a sample of the published data, so it needs no API key and no recorder:

```
nvm use
npm ci
npm run dev:web
```

Vite prints a local address (`Local: http://localhost:<port>/`); open it in a browser. The sample is a real, dated snapshot of the published files, kept gzipped in `web/sample/` (see its README). It is not live: the label beside the name says "Sample data from <date>" instead of "LIVE". Stop the server with Ctrl-C.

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

A public CloudFront address serves the live data files the publisher writes (under `/data/v1/`, starting with `meta.json`) and the web app, built from `web/` and uploaded by hand (runbook section 15). The web app replaced the one-page placeholder of earlier releases.

SOLarSystem is a hackathon entry. It is not affiliated with or endorsed by CoinGecko, Superteam, Solana, or any issuer or launchpad. Nothing in it is financial advice.
