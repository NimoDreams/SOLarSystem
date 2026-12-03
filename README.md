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

## Deploying

The recorder runs on a small AWS server described in `infra/`. Every step, from the first deploy to updates, backups and tear-down, is in the [runbook](docs/runbook.md).

SOLarSystem is not affiliated with or endorsed by CoinGecko. Nothing here is financial advice.
