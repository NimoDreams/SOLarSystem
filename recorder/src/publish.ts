import { dirname, join, resolve } from 'node:path';
import { CloudWatchClient, PutMetricDataCommand, type PutMetricDataCommandInput } from '@aws-sdk/client-cloudwatch';
import { PutObjectCommand, S3Client, type PutObjectCommandInput } from '@aws-sdk/client-s3';
import { openDbReadOnly, type Db } from './db.js';
import { withTimeout } from './publish/aws-call.js';
import { describeError, failureStreak } from './publish/errors.js';
import { displayPath, resolveDbPath } from './paths.js';
import { createPublisher } from './publish/cycle.js';
import { cloudWatchHeartbeat, noHeartbeat, type Heartbeat } from './publish/heartbeat.js';
import { openSampleStore, type SampleStore } from './publish/samples.js';
import { dirSink, s3Sink, type Sink } from './publish/sink.js';
import { abortableSleep } from './sleep.js';

const USAGE =
  'Usage: publisher [--once]\n' +
  '  env: SOLARSYSTEM_PUBLISH_DIR or SOLARSYSTEM_PUBLISH_BUCKET (exactly one), SOLARSYSTEM_DB, SOLARSYSTEM_PUBLISHER_DB';
const CYCLE_MS = 60_000;
const RETRY_OPEN_MS = 30_000;
const log = (line: string): void => console.log(`${new Date().toISOString()} ${line}`);
const now = (): number => Math.floor(Date.now() / 1000);
const MAX_FAILED_CYCLES = 10;

function parseArgs(argv: string[]): { once: boolean } | 'help' | null {
  if (argv.length === 0) return { once: false };
  if (argv.length === 1 && (argv[0] === '--help' || argv[0] === '-h')) return 'help';
  if (argv.length === 1 && argv[0] === '--once') return { once: true };
  return null;
}

/** The sample store is optional: if it cannot be opened the publisher still publishes, without planet history. */
function openSamples(path: string): SampleStore {
  try {
    return openSampleStore(path);
  } catch (e) {
    log(`could not open the planet history, publishing without it: ${describeError(e)}`);
    return { record: () => false, norms: () => new Map(), close: () => {} };
  }
}

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  if (args === 'help') {
    console.log(USAGE);
    return 0;
  }
  if (args === null) {
    console.error(USAGE);
    return 2;
  }
  const dir = process.env['SOLARSYSTEM_PUBLISH_DIR'];
  const bucket = process.env['SOLARSYSTEM_PUBLISH_BUCKET'];
  if (Boolean(dir) === Boolean(bucket)) {
    console.error(`Set exactly one of SOLARSYSTEM_PUBLISH_DIR and SOLARSYSTEM_PUBLISH_BUCKET\n${USAGE}`);
    return 2;
  }

  const ac = new AbortController();
  const stop = (): void => {
    if (!ac.signal.aborted) log('stopping after the current put');
    ac.abort();
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);

  let inner: Sink;
  let heartbeat: Heartbeat;
  if (bucket) {
    // Default credential chain; the clients exist only when a bucket is configured.
    const region = process.env['AWS_REGION'] ?? process.env['AWS_DEFAULT_REGION'];
    const s3 = new S3Client(region ? { region } : {});
    const cw = new CloudWatchClient(region ? { region } : {});
    const s3Send = withTimeout<PutObjectCommandInput>((input, options) => s3.send(new PutObjectCommand(input), options));
    const cwSend = withTimeout<PutMetricDataCommandInput>((input, options) => cw.send(new PutMetricDataCommand(input), options));
    inner = s3Sink({ bucket, send: s3Send });
    heartbeat = cloudWatchHeartbeat(cwSend);
  } else {
    inner = dirSink(resolve(dir as string));
    heartbeat = noHeartbeat;
  }
  // Once a stop is asked for, no further put starts; the one in flight finishes.
  const sink: Sink = {
    put: async (key, body, cache) => {
      if (ac.signal.aborted) throw new Error('stopping');
      await inner.put(key, body, cache);
    },
  };

  // The recorder may not have run yet: a missing, empty or half-created database is "not ready", not an error.
  const dbPath = resolveDbPath();
  let db: Db | null = null;
  let warned = false;
  while (db === null && !ac.signal.aborted) {
    try {
      db = openDbReadOnly(dbPath);
    } catch (e) {
      if (args.once) {
        console.error(`the recorder database is not ready: ${describeError(e)}`);
        return 1;
      }
      if (!warned) log(`the recorder database is not ready (${describeError(e)}), retrying every 30 s`);
      warned = true;
      await abortableSleep(RETRY_OPEN_MS, ac.signal);
    }
  }
  if (db === null) return 0;

  const samples = openSamples(process.env['SOLARSYSTEM_PUBLISHER_DB'] ?? join(dirname(dbPath), 'publisher.db'));
  try {
    const publisher = createPublisher({ db, samples, sink, heartbeat, log });
    log(`publisher started, database ${displayPath(dbPath)}`);
    if (args.once) {
      try {
        await publisher.cycle(now());
        return 0;
      } catch (e) {
        console.error(`publish failed: ${describeError(e)}`);
        return 1;
      }
    }
    const streak = failureStreak(MAX_FAILED_CYCLES);
    while (!ac.signal.aborted) {
      const started = Date.now();
      try {
        await publisher.cycle(now());
        streak.ok();
      } catch (e) {
        if (!ac.signal.aborted) log(`publish cycle failed: ${describeError(e)}`);
        // Systemd restarts the unit, which gives the next cycle a fresh database handle and credentials.
        if (streak.fail()) {
          log(`${MAX_FAILED_CYCLES} publish cycles failed in a row, exiting so that systemd restarts the publisher`);
          return 1;
        }
      }
      await abortableSleep(Math.max(0, started + CYCLE_MS - Date.now()), ac.signal);
    }
    log('publisher stopped');
    return 0;
  } finally {
    try {
      samples.close();
    } finally {
      db.close();
    }
  }
}

main().then(
  (code) => { process.exitCode = code; },
  (e) => {
    console.error(`fatal: ${describeError(e)}`);
    process.exitCode = 1;
  },
);
