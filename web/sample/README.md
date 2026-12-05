# Sample data

A real snapshot of the published data, captured on 2026-12-05 (UTC). It is real data, not live.

It is used for local development and tests and is never deployed. Each file is gzipped and keeps
its published name under `data/v1/`, with `.gz` added.

`npm run dev:web` serves these files at `/data/v1/<name>` (without `.gz`), as the public address does,
and the app labels them "Sample data from <date>" instead of "LIVE". They never reach a build:
`web/test/dist.test.ts` fails if a mint from the sample appears in `web/dist/`.
