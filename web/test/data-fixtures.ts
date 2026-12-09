// Small published files for the data layer's tests. Every value follows shared/src/published.ts.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import type {
  ArrivalEvent,
  ArrivalsFile,
  Body,
  CompanyEntry,
  MetaFile,
  MoonsFile,
  PlanetEntry,
  ReplayCoinEntry,
  ReplayStateFile,
  SystemFile,
  TableChunk,
  TableRow,
} from '@solarsystem/shared';
import { WEB } from './helpers.js';

/** A valid base58 address of 40 characters made from a short tag (never l, I, O or 0). */
export const addr = (tag: string): string => (tag + 'x'.repeat(40)).slice(0, 40);

export const T0 = 1_796_430_000;

export function row(o: Partial<TableRow> = {}): TableRow {
  return {
    companyId: 'nvidia',
    mint: addr('coin'),
    name: 'Coin',
    symbol: 'COIN',
    originDex: 'pump-fun',
    tier: 'asteroid',
    tierSince: T0 - 600,
    firstPoolCreatedAt: T0 - 86400,
    lastActiveAt: T0 - 60,
    liquidityUsd: 3000,
    volume24hUsd: 500,
    priceUsd: 0.001,
    lowSince: null,
    poolCount: 1,
    topPool: addr('pond'),
    change24hPct: 1.5,
    marketCapUsd: null,
    fdvUsd: null,
    quoteMint: addr('quote'),
    dexes: ['pump-fun'],
    details: null,
    ...o,
  };
}

export function planetEntry(o: Partial<PlanetEntry> = {}): PlanetEntry {
  return {
    becamePlanetAt: T0 - 864000,
    liquidityUsd: 100000,
    volume24hUsd: 20000,
    launches24h: 2,
    avgDailyVolume7dUsd: 15000,
    usualActivityUsd: 16000,
    daysRecorded: 7,
    counts: { moon: 0, asteroid: 1, dust: 0, faded: 0 },
    bodies: [],
    ...o,
  };
}

export function company(o: Partial<CompanyEntry> = {}): CompanyEntry {
  return {
    id: 'nvidia',
    symbol: 'nvda',
    name: 'NVIDIA',
    assetType: 'stock',
    kind: 'planet',
    unlisted: false,
    issuers: [
      {
        id: 'xstocks-ecosystem',
        name: 'xStocks',
        tokens: [
          {
            mint: addr('stock'),
            symbol: 'nvdax',
            priceUsd: 180,
            liquidityUsd: 50000,
            volume24hUsd: 9000,
            change24hPct: -1,
            fetchedAt: T0 - 300,
          },
        ],
      },
    ],
    priceUsd: 181,
    marketCapUsd: 4e12,
    volumeUsd: 1e9,
    marketsUpdatedAt: T0 - 900,
    planet: planetEntry(),
    ...o,
  };
}

export const body = (mint: string, code: 0 | 1 | 2, liq: number | null, vol: number | null, created: number | null = T0 - 3600): Body => [
  mint,
  code,
  created,
  liq,
  vol,
];

export const system = (companies: CompanyEntry[]): SystemFile => ({ version: 1, companies });

export function arrival(o: Partial<ArrivalEvent> = {}): ArrivalEvent {
  return {
    at: T0 - 120,
    kind: 'launch',
    mint: addr('new'),
    companyId: 'nvidia',
    symbol: 'NEW',
    name: 'Newcomer',
    originDex: 'pump-fun',
    ruleId: null,
    detail: { liquidityUsd: 2500 },
    ...o,
  };
}

export const arrivals = (events: ArrivalEvent[]): ArrivalsFile => ({ version: 1, events });
export const moons = (rows: TableRow[]): MoonsFile => ({ version: 1, moons: rows });
export const chunk = (rows: TableRow[], o: Partial<TableChunk> = {}): TableChunk => ({
  version: 1,
  tableVersion: T0 - 1200,
  chunk: 0,
  chunks: 1,
  rows,
  ...o,
});

export function meta(o: Partial<MetaFile> = {}, files: Partial<MetaFile['files']> = {}): MetaFile {
  return {
    version: 1,
    generatedAt: T0,
    state: 'live',
    recordingStartedAt: T0 - 864000,
    recordingEndedAt: null,
    lastRecordedAt: T0 - 30,
    counts: {
      pools: 10,
      companies: 2,
      planets: 1,
      standIns: 0,
      stars: 1,
      memecoins: { moon: 0, asteroid: 1, dust: 0, faded: 0 },
    },
    rules: {
      moonLiquidityUsd: 50000,
      moonVolumeUsd: 5000,
      moonSilentDays: 7,
      moonDemoteLiquidityUsd: 25000,
      moonDemoteChecks: 2,
      moonDemoteMinGapSec: 86400,
      activeVolumeUsd: 1,
      fadeAfterDays: 30,
      heatLaunchUsd: 1000,
      heatCushionUsd: 10000,
      heatRatioCap: 20,
      surgeRatio: 3,
      surgeActivityUsd: 25000,
      normDays: 7,
    },
    files: {
      system: 'aaaaaaaaaaaaaaaa',
      arrivals: 'bbbbbbbbbbbbbbbb',
      moons: 'cccccccccccccccc',
      planets: { nvidia: 'dddddddddddddddd' },
      tables: { version: T0 - 1200, chunks: 1 },
      replay: null,
      ...files,
    },
    ...o,
  };
}

/** A replay coin: [company index, mint, reconstructed mark, steps]. */
export const replayCoin = (index: number, mint: string, steps: number[] = [0, 1, 3, 5], mark: 0 | 1 = 0): ReplayCoinEntry => [index, mint, mark, steps];

export function replayState(o: Partial<ReplayStateFile> = {}): ReplayStateFile {
  return {
    version: 1,
    builtAt: T0 - 600,
    from: T0 - 86400,
    stepSec: 3600,
    companies: ['apple', 'nvidia'],
    coins: [replayCoin(0, addr('aapp')), replayCoin(1, addr('coin'), [-2, 6, 0, 5, 7, 1], 1)],
    ...o,
  };
}

/** A deep copy through JSON, as a file read from the network would be. */
export const json = <T>(x: T): unknown => JSON.parse(JSON.stringify(x));

/** The sample snapshot's directory and its files, gunzipped, by published key. */
export const SAMPLE = path.join(WEB, 'sample', 'data', 'v1');

export function sampleFiles(): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  const walk = (dir: string, prefix: string): void => {
    for (const name of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, name.name);
      if (name.isDirectory()) walk(full, `${prefix}${name.name}/`);
      else if (name.name.endsWith('.gz')) out.set(prefix + name.name.slice(0, -3), gunzipSync(readFileSync(full)));
    }
  };
  walk(SAMPLE, '');
  return out;
}
