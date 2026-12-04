# SOLarSystem

SOLarSystem records live Solana token market data from the CoinGecko API into a local database and turns it into a visual "solar system" of tokens. This repository is a TypeScript monorepo with a recorder, shared types and infrastructure code.

Data by CoinGecko API.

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

## Deploying

The recorder runs on a small AWS server described in `infra/`. Every step, from the first deploy to updates, backups and tear-down, is in the [runbook](docs/runbook.md).

A public CloudFront address now serves the live data files the publisher writes (under `/data/v1/`, starting with `meta.json`) and a one-page placeholder with a live status line (`infra/site/`). The web app will replace the placeholder.

SOLarSystem is not affiliated with or endorsed by CoinGecko. Nothing here is financial advice.
