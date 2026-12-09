import { createHash } from 'node:crypto';
import {
  ARRIVALS_LIMIT,
  ARRIVAL_KINDS,
  RULES,
  TABLE_CHUNK_ROWS,
  TIER_CODES,
  activity,
  type ArrivalEvent,
  type ArrivalsFile,
  type Body,
  type CompanyEntry,
  type Issuer,
  type MemecoinRow,
  type MetaFile,
  type MoonsFile,
  type PlanetEntry,
  type PlanetFile,
  type RuleId,
  type SystemFile,
  type TableChunk,
  type TableRow,
  type Tier,
  type TokenDetails,
} from '@solarsystem/shared';
import { publishText } from './text.js';
import type { Snapshot } from './snapshot.js';

export interface PlanetNorm {
  avgDailyVolume7dUsd: number;
  usualActivityUsd: number;
  daysRecorded: number;
}

type SnapshotCompany = Snapshot['companies'][number];
type SnapshotMemecoin = Snapshot['memecoins'][number];

/** Plain code-unit order, so the result does not depend on the machine's locale. */
const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const finite = (n: number | null | undefined): number | null => (typeof n === 'number' && Number.isFinite(n) ? n : null);
const zero = (n: number | null | undefined): number => finite(n) ?? 0;
const dollars = (n: number | null | undefined): number => Math.round(zero(n));

const MAX_DEXES = 8;

/** Whole dollars, or null when the figure is unknown (a known zero stays 0). */
const dollarsOrNull = (n: number | null | undefined): number | null => {
  const v = finite(n);
  return v === null ? null : Math.round(v);
};

function detailsRow(d: TokenDetails | null): TokenDetails | null {
  if (d === null) return null;
  return {
    holders: finite(d.holders),
    top10Pct: finite(d.top10Pct),
    mintAuthority: d.mintAuthority,
    freezeAuthority: d.freezeAuthority,
    detailsFetchedAt: finite(d.detailsFetchedAt),
    lockedLiquidityPct: finite(d.lockedLiquidityPct),
    lockedFetchedAt: finite(d.lockedFetchedAt),
  };
}

/** Distinct, cleaned, sorted by code unit, at most MAX_DEXES. */
function dexList(dexes: string[]): string[] {
  const cleaned = new Set<string>();
  for (const d of dexes) {
    const c = publishText(d);
    if (c !== null) cleaned.add(c);
  }
  return [...cleaned].sort(byCodeUnit).slice(0, MAX_DEXES);
}

const TIERS: Tier[] = ['moon', 'asteroid', 'dust', 'faded'];

function memecoinRow(m: SnapshotMemecoin): MemecoinRow {
  return {
    mint: m.mint,
    name: publishText(m.name),
    symbol: publishText(m.symbol),
    originDex: publishText(m.originDex),
    tier: m.tier,
    tierSince: zero(m.tierSince),
    firstPoolCreatedAt: finite(m.firstPoolCreatedAt),
    lastActiveAt: finite(m.lastActiveAt),
    liquidityUsd: finite(m.liquidityUsd),
    volume24hUsd: finite(m.volume24hUsd),
    priceUsd: finite(m.priceUsd),
    lowSince: finite(m.lowSince),
    poolCount: zero(m.poolCount),
    topPool: m.topPool,
    change24hPct: finite(m.change24hPct),
    marketCapUsd: finite(m.marketCapUsd),
    fdvUsd: finite(m.fdvUsd),
    quoteMint: m.quoteMint,
    dexes: dexList(m.dexes),
    details: detailsRow(m.details),
  };
}

const tableRow = (m: SnapshotMemecoin): TableRow => ({ companyId: m.companyId, ...memecoinRow(m) });

function groupBy<T>(items: T[], key: (t: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const it of items) {
    const k = key(it);
    const list = out.get(k);
    if (list) list.push(it);
    else out.set(k, [it]);
  }
  return out;
}

/** Memecoins of each company, ordered by mint. */
function memecoinsByCompany(s: Snapshot): Map<string, SnapshotMemecoin[]> {
  const sorted = [...s.memecoins].sort((a, b) => byCodeUnit(a.mint, b.mint));
  return groupBy(sorted, (m) => m.companyId);
}

/** The companies that appear in the system, by id, each with its kind. */
function listed(s: Snapshot): Array<{ company: SnapshotCompany; kind: 'planet' | 'star'; coins: SnapshotMemecoin[] }> {
  const coins = memecoinsByCompany(s);
  const out: Array<{ company: SnapshotCompany; kind: 'planet' | 'star'; coins: SnapshotMemecoin[] }> = [];
  for (const company of [...s.companies].sort((a, b) => byCodeUnit(a.id, b.id))) {
    const own = coins.get(company.id) ?? [];
    if (own.length > 0) out.push({ company, kind: 'planet', coins: own });
    else if (company.hasSolana && !company.unlisted) out.push({ company, kind: 'star', coins: own });
  }
  return out;
}

function issuersOf(s: Snapshot, companyId: string): Issuer[] {
  const tokens = s.tokens.filter((t) => t.companyId === companyId);
  const groups = groupBy(tokens, (t) => t.issuerId ?? 'unknown');
  return [...groups.keys()].sort(byCodeUnit).map((id) => {
    const group = groups.get(id) ?? [];
    const ordered = [...group].sort((a, b) => byCodeUnit(a.mint, b.mint));
    // the name of the first token (by mint) that has a publishable one
    const named = ordered.map((t) => publishText(t.issuerName)).find((n) => n !== null);
    const tokens = ordered.map((t) => ({
      mint: t.mint,
      symbol: publishText(t.symbol),
      priceUsd: finite(t.priceUsd),
      liquidityUsd: finite(t.liquidityUsd),
      volume24hUsd: finite(t.volume24hUsd),
      change24hPct: finite(t.change24hPct),
      fetchedAt: finite(t.fetchedAt),
    }));
    return { id, name: named ?? null, tokens };
  });
}

/** A planet's liquidity and 24h volume: the sums over its memecoins that have not faded. */
export function liveTotals(coins: SnapshotMemecoin[]): { liquidityUsd: number; volume24hUsd: number } {
  let liquidityUsd = 0;
  let volume24hUsd = 0;
  for (const m of coins) {
    if (m.tier === 'faded') continue;
    liquidityUsd += zero(m.liquidityUsd);
    volume24hUsd += zero(m.volume24hUsd);
  }
  return { liquidityUsd, volume24hUsd };
}

function planetEntry(s: Snapshot, companyId: string, coins: SnapshotMemecoin[], norms: Map<string, PlanetNorm>): PlanetEntry {
  const counts: Record<Tier, number> = { moon: 0, asteroid: 0, dust: 0, faded: 0 };
  for (const m of coins) counts[m.tier]++;
  const live = coins.filter((m) => m.tier !== 'faded');
  const { liquidityUsd: liquidity, volume24hUsd: volume } = liveTotals(coins);
  const launches24h = s.launches24h.get(companyId) ?? 0;
  const norm = norms.get(companyId) ?? { avgDailyVolume7dUsd: volume, usualActivityUsd: activity(volume, launches24h), daysRecorded: 0 };
  // creation time, a missing one last, then mint
  live.sort((a, b) => {
    const x = finite(a.firstPoolCreatedAt);
    const y = finite(b.firstPoolCreatedAt);
    if (x !== y) return x === null ? 1 : y === null ? -1 : x - y;
    return byCodeUnit(a.mint, b.mint);
  });
  const bodies: Body[] = live.map((m) => [
    m.mint,
    TIER_CODES[m.tier as 'moon' | 'asteroid' | 'dust'],
    finite(m.firstPoolCreatedAt),
    dollarsOrNull(m.liquidityUsd),
    dollarsOrNull(m.volume24hUsd),
  ]);
  return {
    becamePlanetAt: finite(s.becamePlanetAt.get(companyId)),
    liquidityUsd: dollars(liquidity),
    volume24hUsd: dollars(volume),
    launches24h: zero(launches24h),
    avgDailyVolume7dUsd: zero(norm.avgDailyVolume7dUsd),
    usualActivityUsd: zero(norm.usualActivityUsd),
    daysRecorded: zero(norm.daysRecorded),
    counts,
    bodies,
  };
}

export function buildSystem(s: Snapshot, norms: Map<string, PlanetNorm>): SystemFile {
  const companies: CompanyEntry[] = listed(s).map(({ company, kind, coins }) => {
    const entry: CompanyEntry = {
      id: company.id,
      symbol: publishText(company.symbol),
      name: publishText(company.name),
      assetType: publishText(company.assetType),
      kind,
      unlisted: company.unlisted,
      issuers: issuersOf(s, company.id),
      priceUsd: finite(company.priceUsd),
      marketCapUsd: finite(company.marketCapUsd),
      volumeUsd: finite(company.volumeUsd),
      marketsUpdatedAt: finite(company.marketsUpdatedAt),
    };
    if (kind === 'planet') entry.planet = planetEntry(s, company.id, coins, norms);
    return entry;
  });
  return { version: 1, companies };
}

/** Company id -> file, planets only, in company id order. A file holds the non-faded memecoins (empty when all have faded). */
export function buildPlanets(s: Snapshot): Map<string, PlanetFile> {
  const out = new Map<string, PlanetFile>();
  for (const { company, kind, coins } of listed(s)) {
    if (kind !== 'planet') continue;
    out.set(company.id, { version: 1, companyId: company.id, memecoins: coins.filter((m) => m.tier !== 'faded').map(memecoinRow) });
  }
  return out;
}

function detailOf(json: string | null): Record<string, number> {
  if (json === null) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return {};
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(parsed)) {
    // defineProperty, so a key such as "__proto__" stays an ordinary property
    if (typeof v === 'number' && Number.isFinite(v)) Object.defineProperty(out, k, { value: v, enumerable: true, writable: true, configurable: true });
  }
  return out;
}

/** The snapshot's latest events in its order, each joined to its memecoin by company and mint. */
export function buildArrivals(s: Snapshot): ArrivalsFile {
  const byKey = new Map<string, SnapshotMemecoin>();
  for (const m of s.memecoins) byKey.set(`${m.companyId}\u0000${m.mint}`, m);
  // the snapshot query already filters; this keeps the file right for any snapshot
  const shown = s.latestEvents.filter((e) => (ARRIVAL_KINDS as readonly string[]).includes(e.kind)).slice(0, ARRIVALS_LIMIT);
  const events: ArrivalEvent[] = shown.map((e) => {
    const m = byKey.get(`${e.companyId}\u0000${e.mint}`);
    return {
      at: zero(e.at),
      kind: e.kind,
      mint: e.mint,
      companyId: e.companyId,
      symbol: publishText(m?.symbol),
      name: publishText(m?.name),
      originDex: publishText(m?.originDex),
      ruleId: e.ruleId,
      detail: detailOf(e.detailJson),
    };
  });
  return { version: 1, events };
}

/** Every memecoin, faded included, by company id then mint, in chunks of TABLE_CHUNK_ROWS. */
export function buildTables(s: Snapshot, tableVersion: number): TableChunk[] {
  const sorted = [...s.memecoins].sort((a, b) => byCodeUnit(a.companyId, b.companyId) || byCodeUnit(a.mint, b.mint));
  const chunks = Math.max(1, Math.ceil(sorted.length / TABLE_CHUNK_ROWS));
  const out: TableChunk[] = [];
  for (let i = 0; i < chunks; i++) {
    const rows = sorted.slice(i * TABLE_CHUNK_ROWS, (i + 1) * TABLE_CHUNK_ROWS).map(tableRow);
    out.push({ version: 1, tableVersion, chunk: i, chunks, rows });
  }
  return out;
}

/** Every moon, as table rows, by company id then mint. */
export function buildMoons(s: Snapshot): MoonsFile {
  const moons = s.memecoins
    .filter((m) => m.tier === 'moon')
    .sort((a, b) => byCodeUnit(a.companyId, b.companyId) || byCodeUnit(a.mint, b.mint))
    .map(tableRow);
  return { version: 1, moons };
}

export function buildMeta(s: Snapshot, files: MetaFile['files']): MetaFile {
  const shown = listed(s);
  const memecoins: Record<Tier, number> = { moon: 0, asteroid: 0, dust: 0, faded: 0 };
  for (const m of s.memecoins) memecoins[m.tier]++;
  const rules = {} as Record<RuleId, number>;
  for (const id of Object.keys(RULES).sort(byCodeUnit) as RuleId[]) rules[id] = RULES[id].value;
  const planets = Object.fromEntries(Object.keys(files.planets).sort(byCodeUnit).map((id) => [id, files.planets[id] as string]));
  return {
    version: 1,
    generatedAt: s.takenAt,
    state: s.state,
    recordingStartedAt: s.recordingStartedAt,
    recordingEndedAt: s.recordingEndedAt,
    lastRecordedAt: s.lastRecordedAt,
    counts: {
      pools: zero(s.poolCount),
      companies: shown.length,
      planets: shown.filter((c) => c.kind === 'planet' && !c.company.unlisted).length,
      standIns: shown.filter((c) => c.kind === 'planet' && c.company.unlisted).length,
      stars: shown.filter((c) => c.kind === 'star').length,
      memecoins: Object.fromEntries(TIERS.map((t) => [t, memecoins[t]])) as Record<Tier, number>,
    },
    rules,
    files: {
      system: files.system,
      arrivals: files.arrivals,
      moons: files.moons,
      planets,
      tables: files.tables === null ? null : { version: files.tables.version, chunks: files.tables.chunks },
      replay: files.replay === null ? null : { state: files.replay.state, builtAt: files.replay.builtAt },
    },
  };
}

/** Canonical bytes of a file: JSON with no whitespace. */
export function encode(file: unknown): Buffer {
  return Buffer.from(JSON.stringify(file), 'utf8');
}

/** First 16 hex characters of the SHA-256 of the bytes. */
export function contentHash(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex').slice(0, 16);
}
