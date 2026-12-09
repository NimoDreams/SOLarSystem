import type { RuleId } from './rules.js';
import type { TokenFigures } from './solana.js';
import type { Tier } from './tiers.js';

/** The shape of every public data file. All times are Unix seconds, UTC; money is USD. */
export const PUBLISHED_VERSION = 1;
export const DATA_PREFIX = 'data/v1/';
export const TIER_CODES = { moon: 0, asteroid: 1, dust: 2, faded: 3 } as const;
export const TABLE_CHUNK_ROWS = 2000;
export const ARRIVALS_LIMIT = 200;
/** The event kinds the arrivals feed shows. Fades and revivals are left out: they would fill its 200 rows. */
export const ARRIVAL_KINDS = ['launch', 'star_to_planet', 'promoted', 'demoted'] as const;
export const CACHE_SECONDS = { meta: 15, system: 30, arrivals: 15, planet: 30, moons: 30, table: 86400, replay: 30 } as const;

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
  moons: 'moons.json',
  replayState: 'replay/state.json',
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
    moons: string;
    planets: Record<string, string>;
    tables: { version: number; chunks: number } | null;
    /** The hash and build time of the replay state file; null when none has been built. */
    replay: { state: string; builtAt: number } | null;
  };
}

/** A token of an issuer with its Solana figures; every figure is null when the recorder has none. */
export interface IssuerToken extends TokenFigures {
  symbol: string | null;
}

/** An issuer of a company's Solana tokens. The id `unknown` gathers tokens with no known issuer, including a stand-in planet's quote token. */
export interface Issuer {
  id: string;
  name: string | null;
  /** Ordered by mint. */
  tokens: IssuerToken[];
}

/** [mint, tier code, first pool created at, liquidity USD, 24h volume USD]; USD rounded to whole dollars, null when unknown. */
export type Body = [string, 0 | 1 | 2, number | null, number | null, number | null];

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
  assetType: string | null;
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

/** Each half is null when the recorder has not fetched it. */
export interface TokenDetails {
  holders: number | null;
  /** Share of the supply held by the top 10 holders, in percent (0 to 100). */
  top10Pct: number | null;
  /** True when the mint authority still exists: more tokens can be minted. */
  mintAuthority: boolean | null;
  /** True when the freeze authority still exists: holders' accounts can be frozen. */
  freezeAuthority: boolean | null;
  /** When holders, top10Pct and the authorities were read; null when never read. */
  detailsFetchedAt: number | null;
  /** Locked share of the deepest pool's liquidity, in percent (0 to 100). */
  lockedLiquidityPct: number | null;
  /** When the locked share of the deepest pool was read; null when never read. */
  lockedFetchedAt: number | null;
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
  /** The recorder stores a missing reading as 0, so 0 can mean the listing gave no value. */
  liquidityUsd: number | null;
  /** The recorder stores a missing reading as 0, so 0 can mean the listing gave no value. */
  volume24hUsd: number | null;
  priceUsd: number | null;
  /** A moon under the demotion bar: when it first dropped. */
  lowSince: number | null;
  poolCount: number;
  /** Address of the deepest pool. */
  topPool: string | null;
  /** Price change over 24 hours, in percent, as of the deepest pool's last reading; it has no age of its own. */
  change24hPct: number | null;
  /** CoinGecko's market cap for the token, as of the deepest pool's last reading; null when it has none. */
  marketCapUsd: number | null;
  /** Fully diluted value, as of the deepest pool's last reading; null when it has none. */
  fdvUsd: number | null;
  /** Quote mint of the deepest pool. */
  quoteMint: string | null;
  /** Distinct DEX ids of its pools against this company, sorted, at most 8. */
  dexes: string[];
  /** Null when neither the token nor its deepest pool has been fetched. */
  details: TokenDetails | null;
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

/** Every moon, by company id then mint. */
export interface MoonsFile {
  version: 1;
  moons: TableRow[];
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
