import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { CACHE_SECONDS, keys as fileKeys, SCHEDULE, TABLE_CHUNK_ROWS, type MetaFile } from '@solarsystem/shared';
import { RULES } from '@solarsystem/shared';
import { openDb, type Db } from '../src/db.js';
import { ingestPools, relinkUnlisted } from '../src/ingest.js';
import type { PoolRow } from '../src/megafilter.js';
import type { Heartbeat } from '../src/publish/heartbeat.js';
import { createPublisher, runCycles } from '../src/publish/cycle.js';
import { contentHash } from '../src/publish/build.js';
import type { SampleStore } from '../src/publish/samples.js';
import type { Sink } from '../src/publish/sink.js';

const T = 1_800_000_000;

function pool(o: Partial<PoolRow> = {}): PoolRow {
  return {
    address: 'P1', createdAt: T - 600, dex: 'pump-fun', baseMint: 'M1', baseSymbol: 'MEME', baseName: 'Meme Coin',
    quoteMint: 'Q1', quoteSymbol: 'TSLAx', liquidityUsd: 3000, volume24hUsd: 50, priceUsd: 0.5, change24hPct: null, marketCapUsd: null, fdvUsd: null, ...o,
  };
}

interface Put { key: string; body: Buffer; cache: number }
function memorySink(): Sink & { puts: Put[]; fail: Set<string>; last(key: string): Buffer | undefined } {
  const puts: Put[] = [];
  const fail = new Set<string>();
  return {
    puts, fail,
    async put(key, body, cache) {
      if (fail.has(key) || [...fail].some((f) => f.endsWith('*') && key.startsWith(f.slice(0, -1)))) throw new Error(`put failed: ${key}`);
      puts.push({ key, body, cache });
    },
    last: (key) => [...puts].reverse().find((p) => p.key === key)?.body,
  };
}
const noSamples: SampleStore = { record: () => false, norms: () => new Map(), close: () => {} };
function heartbeat(): Heartbeat & { reports: Array<{ publishedOk: number; recorderIdleSec: number }> } {
  const reports: Array<{ publishedOk: number; recorderIdleSec: number }> = [];
  return { reports, report: async (m) => { reports.push(m); } };
}

let db: Db;
afterEach(() => {
  if (db?.open) db.close();
});
function setup(o: { samples?: SampleStore; tablesEverySec?: number; replayEverySec?: number; hb?: Heartbeat } = {}) {
  db = openDb(':memory:');
  ingestPools(db, [pool(), pool({ address: 'P2', baseMint: 'M2' })], { now: T - 10, sweep: 'partial' });
  const sink = memorySink();
  const hb = (o.hb ?? heartbeat()) as ReturnType<typeof heartbeat>;
  const logs: string[] = [];
  const publisher = createPublisher({
    db, samples: o.samples ?? noSamples, sink, heartbeat: hb, log: (l) => logs.push(l),
    ...(o.tablesEverySec !== undefined ? { tablesEverySec: o.tablesEverySec } : {}),
    ...(o.replayEverySec !== undefined ? { replayEverySec: o.replayEverySec } : {}),
  });
  return { publisher, sink, hb, logs };
}
const keysOf = (puts: Put[]): string[] => puts.map((p) => p.key);
const meta = (sink: ReturnType<typeof memorySink>): MetaFile => JSON.parse(sink.last('meta.json')!.toString());

describe('cycle', () => {
  it('the first cycle writes system, arrivals, every planet, the table chunks and meta last', async () => {
    const { publisher, sink } = setup();
    const r = await publisher.cycle(T);
    const keys = keysOf(sink.puts);
    expect(keys).toContain('system.json');
    expect(keys).toContain('arrivals.json');
    expect(keys).toContain('moons.json');
    expect(keys).toContain('planets/unlisted~3aQ1.json');
    expect(keys).toContain(`tables/${T}/memecoins-0.json`);
    expect(keys[keys.length - 1]).toBe('meta.json');
    expect(r.written).toEqual(keys);
    expect(meta(sink).files.tables).toEqual({ version: T, chunks: 1 });
    const cache = new Map(sink.puts.map((p) => [p.key, p.cache]));
    expect(cache.get('meta.json')).toBe(CACHE_SECONDS.meta);
    expect(cache.get('system.json')).toBe(CACHE_SECONDS.system);
    expect(cache.get('arrivals.json')).toBe(CACHE_SECONDS.arrivals);
    expect(cache.get('moons.json')).toBe(CACHE_SECONDS.moons);
    expect(cache.get('planets/unlisted~3aQ1.json')).toBe(CACHE_SECONDS.planet);
    expect(cache.get(`tables/${T}/memecoins-0.json`)).toBe(CACHE_SECONDS.table);
  });

  it('every key put needs no URL escaping, so the stored key and the URL path are the same', async () => {
    const { publisher, sink } = setup();
    await publisher.cycle(T);
    expect(sink.puts.map((p) => p.key)).toContain('planets/unlisted~3aQ1.json');
    for (const { key } of sink.puts) {
      expect(key).toMatch(/^[A-Za-z0-9._~/-]+$/);
      expect(decodeURIComponent(key)).toBe(key);
    }
  });

  it('a second cycle with no change writes meta.json only, and logs the counts', async () => {
    const { publisher, sink, logs } = setup();
    await publisher.cycle(T);
    const before = sink.puts.length;
    const r = await publisher.cycle(T + 60);
    expect(keysOf(sink.puts.slice(before))).toEqual(['meta.json']);
    expect(r).toEqual({ written: ['meta.json'], skipped: 4 });
    expect(logs[logs.length - 1]).toMatch(/^published 1 files, 4 unchanged, \d+ ms$/);
  });

  it('a change to one memecoin rewrites its planet file, system.json and meta.json, and nothing else', async () => {
    const { publisher, sink } = setup();
    await publisher.cycle(T);
    ingestPools(db, [pool({ liquidityUsd: 3100 })], { now: T + 30, sweep: 'partial' });
    const before = sink.puts.length;
    await publisher.cycle(T + 60);
    expect(keysOf(sink.puts.slice(before)).sort()).toEqual(['meta.json', 'planets/unlisted~3aQ1.json', 'system.json'].sort());
  });

  it('meta.files hashes equal the hashes of the bytes that were put', async () => {
    const { publisher, sink } = setup();
    await publisher.cycle(T);
    const m = meta(sink);
    expect(m.files.system).toBe(contentHash(sink.last('system.json')!));
    expect(m.files.arrivals).toBe(contentHash(sink.last('arrivals.json')!));
    expect(m.files.moons).toBe(contentHash(sink.last('moons.json')!));
    for (const [id, h] of Object.entries(m.files.planets)) {
      expect(h).toBe(contentHash(sink.last(`${fileKeys.planet(id)}`)!));
    }
  });

  it('tables are rebuilt after 1,800 s under a new version, and meta names it once all chunks are in', async () => {
    const { publisher, sink } = setup();
    await publisher.cycle(T);
    await publisher.cycle(T + 1740);
    expect(keysOf(sink.puts).filter((k) => k.startsWith('tables/'))).toEqual([`tables/${T}/memecoins-0.json`]);
    expect(meta(sink).files.tables?.version).toBe(T);
    await publisher.cycle(T + 1800);
    expect(keysOf(sink.puts)).toContain(`tables/${T + 1800}/memecoins-0.json`);
    expect(meta(sink).files.tables).toEqual({ version: T + 1800, chunks: 1 });
  });

  it('a table with more rows than one chunk puts every chunk', async () => {
    db = openDb(':memory:');
    const rows = Array.from({ length: TABLE_CHUNK_ROWS + 5 }, (_, i) => pool({ address: `P${i}`, baseMint: `M${i}` }));
    ingestPools(db, rows, { now: T - 10, sweep: 'partial' });
    const sink = memorySink();
    await createPublisher({ db, samples: noSamples, sink, heartbeat: heartbeat(), log: () => {} }).cycle(T);
    expect(keysOf(sink.puts)).toEqual(expect.arrayContaining([`tables/${T}/memecoins-0.json`, `tables/${T}/memecoins-1.json`]));
    expect(meta(sink).files.tables).toEqual({ version: T, chunks: 2 });
  });

  it('a failed put of system.json: no meta, publishedOk 0, and the next cycle puts system.json again', async () => {
    const { publisher, sink, hb } = setup();
    sink.fail.add('system.json');
    await expect(publisher.cycle(T)).rejects.toThrow(/system\.json/);
    expect(keysOf(sink.puts)).not.toContain('meta.json');
    expect(hb.reports[0]).toMatchObject({ publishedOk: 0 });
    sink.fail.clear();
    await publisher.cycle(T + 60);
    expect(keysOf(sink.puts)).toContain('system.json');
    expect(keysOf(sink.puts)[sink.puts.length - 1]).toBe('meta.json');
    expect(hb.reports[1]).toMatchObject({ publishedOk: 1 });
  });

  it('a failed table chunk leaves meta naming the previous table version, until the retry succeeds', async () => {
    const { publisher, sink } = setup();
    await publisher.cycle(T);
    const metas = sink.puts.filter((p) => p.key === 'meta.json').length;
    sink.fail.add(`tables/${T + 1800}/*`);
    await expect(publisher.cycle(T + 1800)).rejects.toThrow(/tables/);
    expect(sink.puts.filter((p) => p.key === 'meta.json')).toHaveLength(metas);
    expect(meta(sink).files.tables?.version).toBe(T);
    sink.fail.clear();
    await publisher.cycle(T + 1860);
    expect(meta(sink).files.tables?.version).toBe(T + 1860);
  });

  it('moons.json goes up before meta.json, is skipped while unchanged, and goes up again when a moon changes', async () => {
    const { publisher, sink } = setup();
    ingestPools(db, [pool({ address: 'PM', baseMint: 'MM', liquidityUsd: RULES.moonLiquidityUsd.value + 10000, volume24hUsd: RULES.moonVolumeUsd.value })], { now: T - 5, sweep: 'active', sweepStartedAt: T - 5 });
    await publisher.cycle(T);
    const keys = keysOf(sink.puts);
    expect(keys.indexOf('moons.json')).toBeGreaterThan(-1);
    expect(keys.indexOf('moons.json')).toBeLessThan(keys.indexOf('meta.json'));
    expect(keys.indexOf('moons.json')).toBeGreaterThan(keys.indexOf('system.json'));
    const moons = JSON.parse(sink.last('moons.json')!.toString()) as { version: number; moons: Array<{ mint: string; companyId: string; tier: string }> };
    expect(moons.moons.map((r) => [r.mint, r.tier])).toEqual([['MM', 'moon']]);
    expect(moons.moons[0]?.companyId).toBe('unlisted:Q1');
    const before = sink.puts.length;
    await publisher.cycle(T + 60);
    expect(keysOf(sink.puts.slice(before))).toEqual(['meta.json']);
    ingestPools(db, [pool({ address: 'PM', baseMint: 'MM', liquidityUsd: RULES.moonLiquidityUsd.value + 20000, volume24hUsd: RULES.moonVolumeUsd.value })], { now: T + 70, sweep: 'active', sweepStartedAt: T + 70 });
    const mid = sink.puts.length;
    await publisher.cycle(T + 120);
    expect(keysOf(sink.puts.slice(mid))).toContain('moons.json');
    expect(meta(sink).files.moons).toBe(contentHash(sink.last('moons.json')!));
  });

  it('a failed put of moons.json: no meta, and the next cycle puts it again', async () => {
    const { publisher, sink } = setup();
    sink.fail.add('moons.json');
    await expect(publisher.cycle(T)).rejects.toThrow(/moons\.json/);
    expect(keysOf(sink.puts)).not.toContain('meta.json');
    sink.fail.clear();
    await publisher.cycle(T + 60);
    expect(keysOf(sink.puts)).toContain('moons.json');
    expect(keysOf(sink.puts)[sink.puts.length - 1]).toBe('meta.json');
  });

  it('a relink between cycles: arrivals show each event once', async () => {
    const { publisher, sink } = setup();
    ingestPools(db, [pool({ liquidityUsd: 3100 })], { now: T - 5, sweep: 'partial' });
    await publisher.cycle(T);
    db.prepare("insert into company_tokens (mint, company_id, token_id, symbol) values ('Q1', 'tesla', 'tid', 'TSLAx')").run();
    db.prepare("insert or ignore into companies (id, symbol, name, unlisted, has_solana) values ('tesla', 'TSLA', 'Tesla', 0, 1)").run();
    expect(relinkUnlisted(db, T + 10)).toBeGreaterThan(0);
    await publisher.cycle(T + 60);
    const arrivals = JSON.parse(sink.last('arrivals.json')!.toString()) as { events: Array<{ at: number; kind: string; mint: string; companyId: string }> };
    const ids = arrivals.events.map((e) => `${e.companyId}|${e.mint}|${e.kind}|${e.at}`);
    expect(new Set(ids).size).toBe(ids.length);
    expect(arrivals.events.every((e) => e.companyId === 'tesla')).toBe(true);
    expect(arrivals.events.filter((e) => e.mint === 'M1' && e.kind === 'launch')).toHaveLength(1);
  });

  it('recorderIdleSec is 0 while api calls grow and counts up when they stop', async () => {
    const { publisher, hb } = setup();
    const calls = (n: number): void => {
      db.prepare("insert into api_calls (day, calls) values ('2026-12-04', ?) on conflict(day) do update set calls = excluded.calls").run(n);
    };
    calls(1);
    await publisher.cycle(T);
    calls(2);
    await publisher.cycle(T + 60);
    await publisher.cycle(T + 120);
    await publisher.cycle(T + 180);
    expect(hb.reports.map((r) => r.recorderIdleSec)).toEqual([0, 0, 60, 120]);
    calls(3);
    await publisher.cycle(T + 240);
    expect(hb.reports[4]?.recorderIdleSec).toBe(0);
  });

  it('a throwing heartbeat does not fail the cycle, and is logged', async () => {
    const { publisher, logs } = setup({ hb: { report: async () => { throw new Error('no cloudwatch'); } } });
    await expect(publisher.cycle(T)).resolves.toBeDefined();
    expect(logs.join('\n')).toContain('no cloudwatch');
  });
});

describe('the replay state file', () => {
  const replayPuts = (sink: ReturnType<typeof memorySink>): Put[] => sink.puts.filter((p) => p.key === fileKeys.replayState);

  it('puts replay/state.json on the first cycle, names it in meta, and not again until replayEverySec has passed', async () => {
    const { publisher, sink, logs } = setup({ replayEverySec: 600 });
    await publisher.cycle(T);
    const keys = keysOf(sink.puts);
    expect(keys).toContain('replay/state.json');
    expect(keys.indexOf('replay/state.json')).toBeGreaterThan(keys.indexOf('moons.json'));
    expect(keys.indexOf('replay/state.json')).toBeLessThan(keys.indexOf(`tables/${T}/memecoins-0.json`));
    expect(replayPuts(sink)[0]?.cache).toBe(CACHE_SECONDS.replay);
    const state = JSON.parse(sink.last('replay/state.json')!.toString()) as { version: number; builtAt: number };
    expect(state).toMatchObject({ version: 1, builtAt: T });
    expect(meta(sink).files.replay).toEqual({ state: contentHash(sink.last('replay/state.json')!), builtAt: T });
    expect(logs.join('\n')).toMatch(/replay state: \d+ coins, \d+ steps, \d+ bytes gzipped, \d+ ms/);

    await publisher.cycle(T + 60);
    await publisher.cycle(T + 599);
    expect(replayPuts(sink)).toHaveLength(1);
    expect(meta(sink).files.replay).toEqual({ state: contentHash(replayPuts(sink)[0]!.body), builtAt: T });

    await publisher.cycle(T + 600);
    expect(replayPuts(sink)).toHaveLength(2);
    expect(meta(sink).files.replay).toEqual({ state: contentHash(sink.last('replay/state.json')!), builtAt: T + 600 });
  });

  it('with no override, the replay file is rebuilt exactly SCHEDULE.replaySec after the last build', async () => {
    const { publisher, sink } = setup();
    await publisher.cycle(T);
    await publisher.cycle(T + SCHEDULE.replaySec - 1);
    expect(replayPuts(sink)).toHaveLength(1);
    await publisher.cycle(T + SCHEDULE.replaySec);
    expect(replayPuts(sink)).toHaveLength(2);
  });

  it('a replay build that throws does not stop the cycle: meta is written, files.replay keeps its last value, the log says why', async () => {
    const { publisher, sink, logs, hb } = setup({ replayEverySec: 600 });
    await publisher.cycle(T);
    const first = meta(sink).files.replay;
    expect(first).not.toBeNull();
    // the observations query now fails: a database error in the second build
    db.exec('ALTER TABLE observations RENAME COLUMN tier TO tier_gone');
    const before = sink.puts.length;
    await expect(publisher.cycle(T + 600)).resolves.toBeDefined();
    expect(keysOf(sink.puts.slice(before))).not.toContain('replay/state.json');
    expect(keysOf(sink.puts)[sink.puts.length - 1]).toBe('meta.json');
    expect(meta(sink).files.replay).toEqual(first);
    expect(meta(sink).generatedAt).toBe(T + 600);
    expect(logs.filter((l) => l.startsWith('replay state failed: '))).toHaveLength(1);
    expect(logs.join('\n')).toContain('tier');
    expect(hb.reports[hb.reports.length - 1]).toMatchObject({ publishedOk: 1 });

    // a failing build is retried after replayEverySec, not every minute
    await publisher.cycle(T + 660);
    expect(logs.filter((l) => l.startsWith('replay state failed: '))).toHaveLength(1);
    await publisher.cycle(T + 1200);
    expect(logs.filter((l) => l.startsWith('replay state failed: '))).toHaveLength(2);

    db.exec('ALTER TABLE observations RENAME COLUMN tier_gone TO tier');
    await publisher.cycle(T + 1800);
    expect(meta(sink).files.replay?.builtAt).toBe(T + 1800);
  });

  it('a replay build that throws before any success leaves files.replay null, and is retried after replayEverySec', async () => {
    const { publisher, sink, logs } = setup({ replayEverySec: 600 });
    db.exec('ALTER TABLE observations RENAME COLUMN tier TO tier_gone');
    await publisher.cycle(T);
    expect(keysOf(sink.puts)).not.toContain('replay/state.json');
    expect(meta(sink).files.replay).toBeNull();
    expect(logs.filter((l) => l.startsWith('replay state failed: '))).toHaveLength(1);
    await publisher.cycle(T + 60);
    expect(logs.filter((l) => l.startsWith('replay state failed: '))).toHaveLength(1);
    db.exec('ALTER TABLE observations RENAME COLUMN tier_gone TO tier');
    await publisher.cycle(T + 600);
    expect(meta(sink).files.replay).toEqual({ state: contentHash(sink.last('replay/state.json')!), builtAt: T + 600 });
  });

  it('a failed put of replay/state.json does not stop the cycle, and meta keeps the last good file', async () => {
    const { publisher, sink, logs } = setup({ replayEverySec: 600 });
    await publisher.cycle(T);
    const first = meta(sink).files.replay;
    sink.fail.add('replay/state.json');
    await publisher.cycle(T + 600);
    expect(meta(sink).files.replay).toEqual(first);
    expect(logs.join('\n')).toContain('replay state failed: put replay/state.json');
    expect(keysOf(sink.puts)[sink.puts.length - 1]).toBe('meta.json');
  });

  it('meta.json is still the last file written', async () => {
    const { publisher, sink } = setup({ replayEverySec: 600 });
    for (const t of [T, T + 60, T + 600, T + 1800]) {
      const before = sink.puts.length;
      await publisher.cycle(t);
      const keys = keysOf(sink.puts.slice(before));
      expect(keys[keys.length - 1], `cycle at ${t}`).toBe('meta.json');
      expect(keys.filter((k) => k === 'meta.json')).toHaveLength(1);
    }
    expect(replayPuts(sink)).toHaveLength(3);
  });
});

describe('error descriptions in the log', () => {
  const awsError = (): Error => Object.assign(Object.assign(new Error('User arn:aws:sts::ACCT-ID:assumed-role/R/i-0abc is not authorized on arn:aws:s3:::some-bucket'), { name: 'AccessDenied' }), { $metadata: { httpStatusCode: 403 } });

  it('a failed put throws the key, the error name and the status, never the SDK message', async () => {
    const { publisher, sink } = setup();
    sink.put = async () => { throw awsError(); };
    const err = await publisher.cycle(T).catch((e: Error) => e);
    expect((err as Error).message).toBe('put system.json: AccessDenied (403)');
  });

  it('a failing heartbeat is logged by name and status only', async () => {
    const { publisher, logs } = setup({ hb: { report: async () => { throw awsError(); } } });
    await publisher.cycle(T);
    const text = logs.join('\n');
    expect(text).toContain('heartbeat failed: AccessDenied (403)');
    expect(text).not.toMatch(/arn:|ACCT-ID|some-bucket/);
  });
});

describe('sample store failures and recording', () => {
  it('a throwing samples.record, samples.norms never stop publishing', async () => {
    const bad: SampleStore = {
      record: () => { throw new Error('disk full'); },
      norms: () => { throw new Error('corrupt'); },
      close: () => {},
    };
    const { publisher, sink, logs } = setup({ samples: bad });
    await publisher.cycle(T);
    expect(keysOf(sink.puts)).toContain('meta.json');
    expect(logs.join('\n')).toContain('disk full');
    expect(logs.join('\n')).toContain('corrupt');
  });

  it('records a sample from a snapshot with memecoins, and not from one without', async () => {
    let recorded = 0;
    const counting: SampleStore = { record: () => { recorded++; return true; }, norms: () => new Map(), close: () => {} };
    const { publisher } = setup({ samples: counting });
    await publisher.cycle(T);
    expect(recorded).toBe(1);
    const empty = openDb(':memory:');
    try {
      await createPublisher({ db: empty, samples: counting, sink: memorySink(), heartbeat: heartbeat(), log: () => {} }).cycle(T);
    } finally {
      empty.close();
    }
    expect(recorded).toBe(1);
  });
});

describe('secrets and imports', () => {
  it('no put body, key or log line contains a planted key value or the header name', async () => {
    process.env['COINGECKO_API_KEY'] = 'CG-planted-key-0123456789';
    try {
      const { publisher, sink, logs } = setup();
      await publisher.cycle(T);
      await publisher.cycle(T + 60);
      expect(keysOf(sink.puts)).toContain('moons.json');
      const everything = [...sink.puts.flatMap((p) => [p.key, p.body.toString()]), ...logs];
      for (const x of everything) {
        expect(x).not.toContain('CG-planted-key-0123456789');
        expect(x.toLowerCase()).not.toContain('x-cg-pro-api-key');
      }
    } finally {
      delete process.env['COINGECKO_API_KEY'];
    }
  });

  it('the publisher sources never import the client or the key loader', () => {
    const src = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
    const files = [join(src, 'publish.ts'), ...readdirSync(join(src, 'publish')).map((f) => join(src, 'publish', f))];
    expect(files.length).toBeGreaterThan(5);
    for (const f of files) {
      const text = readFileSync(f, 'utf8');
      expect(text, f).not.toMatch(/from\s+['"](\.\.?\/)+(cg|env)(\.js)?['"]/);
      expect(text, f).not.toMatch(/(import|require)\s*\(\s*['"](\.\.?\/)+(cg|env)/);
      expect(text, f).not.toContain('COINGECKO');
    }
  });

  it('no runtime import path from publish.ts reaches the client or the key loader', () => {
    const src = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
    const seen = new Set<string>();
    const walk = (file: string): void => {
      if (seen.has(file)) return;
      seen.add(file);
      const text = readFileSync(file, 'utf8');
      for (const m of text.matchAll(/^(?:import|export)\s(?!type\s)[^;]*?from\s+'(\.[^']*)'/gms)) {
        const target = resolve(dirname(file), (m[1] as string).replace(/\.js$/, '.ts'));
        if (existsSync(target)) walk(target);
      }
    };
    walk(join(src, 'publish.ts'));
    const names = [...seen].map((f) => f.slice(src.length + 1));
    expect(names).toContain('publish/cycle.ts');
    expect(names).toContain('ingest.ts');
    expect(names).not.toContain('cg.ts');
    expect(names).not.toContain('env.ts');
  });

  it('only publish.ts imports the AWS SDK', () => {
    const src = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
    for (const f of readdirSync(join(src, 'publish'))) {
      expect(readFileSync(join(src, 'publish', f), 'utf8'), f).not.toContain('@aws-sdk');
    }
  });
});

describe('the intervals come from SCHEDULE', () => {
  it('the publish interval is 60 s and the table rebuild interval 30 min', () => {
    expect(SCHEDULE.publishSec).toBe(60);
    expect(SCHEDULE.tablesSec).toBe(1800);
  });

  it('with no override, tables are rebuilt exactly SCHEDULE.tablesSec after the last build', async () => {
    const { publisher, sink } = setup();
    await publisher.cycle(T);
    await publisher.cycle(T + SCHEDULE.tablesSec - 1);
    expect(keysOf(sink.puts).filter((k) => k.startsWith('tables/'))).toEqual([`tables/${T}/memecoins-0.json`]);
    await publisher.cycle(T + SCHEDULE.tablesSec);
    expect(keysOf(sink.puts)).toContain(`tables/${T + SCHEDULE.tablesSec}/memecoins-0.json`);
  });

  it('neither source file types its own interval', () => {
    const src = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
    expect(readFileSync(join(src, 'publish.ts'), 'utf8')).toContain('SCHEDULE.publishSec');
    expect(readFileSync(join(src, 'publish.ts'), 'utf8')).not.toMatch(/60_?000/);
    expect(readFileSync(join(src, 'publish', 'cycle.ts'), 'utf8')).toContain('SCHEDULE.tablesSec');
    expect(readFileSync(join(src, 'publish', 'cycle.ts'), 'utf8')).toContain('SCHEDULE.replaySec');
    expect(readFileSync(join(src, 'publish', 'cycle.ts'), 'utf8')).not.toMatch(/1800/);
  });
});

describe('runCycles', () => {
  const failing = (onFail: (n: number) => void): { cycle: (now: number) => Promise<never>; calls: () => number } => {
    let n = 0;
    return { cycle: async () => { onFail(++n); throw new Error(`boom ${n}`); }, calls: () => n };
  };
  const run = (publisher: { cycle: (now: number) => Promise<unknown> }, signal: AbortSignal, logs: string[]) =>
    runCycles({ publisher: publisher as never, signal, now: () => T, log: (l) => logs.push(l), intervalMs: 60_000, maxFailed: 10, sleep: async () => {} });

  it('10 failed cycles in a row exit 1 and say so', async () => {
    const ac = new AbortController();
    const logs: string[] = [];
    const p = failing(() => {});
    expect(await run(p, ac.signal, logs)).toBe(1);
    expect(p.calls()).toBe(10);
    expect(logs.join('\n')).toContain('10 publish cycles failed in a row');
  });

  it('a stop arriving on the 10th failed cycle exits 0 and does not report the failure streak', async () => {
    const ac = new AbortController();
    const logs: string[] = [];
    const p = failing((n) => { if (n === 10) ac.abort(); });
    expect(await run(p, ac.signal, logs)).toBe(0);
    expect(logs.join('\n')).not.toContain('failed in a row');
    expect(logs.join('\n')).not.toContain('publish cycle failed: boom 10');
  });

  it('a success resets the streak', async () => {
    const ac = new AbortController();
    let n = 0;
    // 9 failures, 1 success, 9 failures: the streak never reaches 10; the stop ends the run
    const p = { cycle: async () => { n++; if (n === 10) return; if (n === 19) ac.abort(); throw new Error('x'); } };
    expect(await run(p, ac.signal, [])).toBe(0);
    expect(n).toBe(19);
  });
});
