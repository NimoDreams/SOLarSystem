import type { RuleId } from './rules.js';
import type { Tier } from './tiers.js';

/** The shape of every public data file. All times are Unix seconds, UTC; money is USD. */
export const PUBLISHED_VERSION = 1;
export const DATA_PREFIX = 'data/v1/';
export const TIER_CODES = { moon: 0, asteroid: 1, dust: 2, faded: 3 } as const;
export const TABLE_CHUNK_ROWS = 2000;
export const ARRIVALS_LIMIT = 200;
export const CACHE_SECONDS = { meta: 15, system: 30, arrivals: 15, planet: 30, table: 86400 } as const;

/**
 * A company id as a file name made only of characters that need no URL escaping, so the stored key and the
 * URL path are byte-identical. Percent-encoding must not be used: S3 and static servers decode the request
 * path before the lookup, so a stored key containing "%3A" could never be requested. UTF-8 bytes that are
 * ASCII letters, digits, ".", "_" or "-" stay; every other byte becomes "~" and two lowercase hex digits
 * ("~" itself too, so the mapping is one-to-one). An id of only dots would be a dot segment, so its dots are
 * escaped; the empty id is "~", which no other id produces.
 */
function planetName(companyId: string): string {
  if (companyId === '') return '~';
  const onlyDots = /^\.+$/.test(companyId);
  let out = '';
  for (const byte of new TextEncoder().encode(companyId)) {
    const ch = String.fromCharCode(byte);
    out += /[A-Za-z0-9_-]/.test(ch) || (ch === '.' && !onlyDots) ? ch : `~${byte.toString(16).padStart(2, '0')}`;
  }
  return out;
}

export const keys = {
  meta: 'meta.json',
  system: 'system.json',
  arrivals: 'arrivals.json',
  planet: (companyId: string): string => `planets/${planetName(companyId)}.json`,
  table: (version: number, chunk: number): string => `tables/${version}/memecoins-${chunk}.json`,
};

export interface MetaFile {
  version: 1;
  generatedAt: number;
  /** paused: access refused, still probing. */
  state: 'live' | 'paused' | 'ended';
  /** MIN(pools.first_seen_at). */
  recordingStartedAt: number | null;
  recordingEndedAt: number | null;
  /** Latest job success. */
  lastRecordedAt: number | null;
  counts: {
    pools: number;
    companies: number;
    /** Listed companies with a memecoin. An unlisted stand-in is not counted here (design section 5). */
    planets: number;
    /** Unlisted stand-ins with a memecoin: in system.json as planets with `unlisted: true`, counted apart. */
    standIns: number;
    stars: number;
    memecoins: Record<Tier, number>;
  };
  /** The values the recorder ran with. */
  rules: Record<RuleId, number>;
  /** Strings are content hashes. */
  files: {
    system: string;
    arrivals: string;
    planets: Record<string, string>;
    tables: { version: number; chunks: number } | null;
  };
}

export interface Issuer {
  id: string;
  name: string | null;
  mints: string[];
}

/** [mint, tier code, first pool created at, liquidity USD, 24h volume USD]; USD rounded to whole dollars. */
export type Body = [string, 0 | 1 | 2, number | null, number, number];

export interface PlanetEntry {
  becamePlanetAt: number | null;
  liquidityUsd: number;
  volume24hUsd: number;
  launches24h: number;
  avgDailyVolume7dUsd: number;
  usualActivityUsd: number;
  daysRecorded: number;
  counts: Record<Tier, number>;
  /** Non-faded, by first pool created at, then mint. */
  bodies: Body[];
}

export interface CompanyEntry {
  id: string;
  symbol: string | null;
  name: string | null;
  kind: 'planet' | 'star';
  unlisted: boolean;
  issuers: Issuer[];
  priceUsd: number | null;
  marketCapUsd: number | null;
  volumeUsd: number | null;
  marketsUpdatedAt: number | null;
  planet?: PlanetEntry;
}

/** Companies ordered by id. */
export interface SystemFile {
  version: 1;
  companies: CompanyEntry[];
}

export interface MemecoinRow {
  mint: string;
  name: string | null;
  symbol: string | null;
  originDex: string | null;
  tier: Tier;
  tierSince: number;
  firstPoolCreatedAt: number | null;
  lastActiveAt: number | null;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  priceUsd: number | null;
  /** A moon under the demotion bar: when it first dropped. */
  lowSince: number | null;
  poolCount: number;
  /** Address of the deepest pool. */
  topPool: string | null;
}

export interface PlanetFile {
  version: 1;
  companyId: string;
  memecoins: MemecoinRow[];
}

export interface TableRow extends MemecoinRow {
  companyId: string;
}

export interface TableChunk {
  version: 1;
  tableVersion: number;
  chunk: number;
  chunks: number;
  rows: TableRow[];
}

export interface ArrivalEvent {
  at: number;
  kind: string;
  mint: string;
  companyId: string;
  symbol: string | null;
  name: string | null;
  originDex: string | null;
  ruleId: string | null;
  detail: Record<string, number>;
}

export interface ArrivalsFile {
  version: 1;
  events: ArrivalEvent[];
}
