// Every published file is untrusted: the server can be older than the site, rolled back, or wrong.
// Each reader returns a fully typed value or null and never throws. A malformed entry inside a file is
// dropped and its neighbours kept. Every string is cleaned again, every address must be base58, and a
// number that is not finite becomes null, never 0 (and a 0 stays 0).
import {
  cleanText,
  isSolanaAddress,
  RULE_VALUES,
  TIER_CODES,
  type ArrivalEvent,
  type ArrivalsFile,
  type Body,
  type CompanyEntry,
  type Issuer,
  type IssuerToken,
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

type Obj = Record<string, unknown>;

const obj = (x: unknown): Obj | null => (typeof x === 'object' && x !== null && !Array.isArray(x) ? (x as Obj) : null);
const list = (x: unknown): unknown[] | null => (Array.isArray(x) ? x : null);
const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const bool = (x: unknown): boolean | null => (typeof x === 'boolean' ? x : null);
const text = (x: unknown): string | null => cleanText(x);
/** A file of version 1, as an object. */
const file = (x: unknown): Obj | null => {
  const o = obj(x);
  return o !== null && o['version'] === 1 ? o : null;
};
/** Maps and drops the entries the mapper refuses. */
const each = <T>(xs: unknown[], f: (x: unknown) => T | null): T[] => xs.map(f).filter((x): x is T => x !== null);

/** A company id is used as a key and a file name, so it must already be clean text; anything else is refused. */
const companyId = (x: unknown): string | null => (typeof x === 'string' && cleanText(x, 200) === x ? x : null);
/** An address that may be absent: null stays null; anything else must be base58 or the entry is dropped. */
const optionalAddress = (x: unknown): { ok: true; value: string | null } | { ok: false } =>
  x === null || x === undefined ? { ok: true, value: null } : isSolanaAddress(x) ? { ok: true, value: x } : { ok: false };
/** A content hash as the publisher writes it, so that a hash this site could never match is refused at once. */
const hash = (x: unknown): string | null => (typeof x === 'string' && /^[0-9a-f]{16}$/.test(x) ? x : null);

const TIERS = Object.keys(TIER_CODES) as Tier[];
const tier = (x: unknown): Tier | null => (TIERS.includes(x as Tier) ? (x as Tier) : null);
/** Tier counts: each must be a finite number, or the counts are refused. */
function counts(x: unknown): Record<Tier, number> | null {
  const o = obj(x);
  if (o === null) return null;
  const out = {} as Record<Tier, number>;
  for (const t of TIERS) {
    const n = num(o[t]);
    if (n === null) return null;
    out[t] = n;
  }
  return out;
}

// ---- rows ----

function details(x: unknown): TokenDetails | null {
  const o = obj(x);
  if (o === null) return null;
  // Kept as published, even when every value is null: the fetched-at fields say what was checked.
  return {
    holders: num(o['holders']),
    top10Pct: num(o['top10Pct']),
    mintAuthority: bool(o['mintAuthority']),
    freezeAuthority: bool(o['freezeAuthority']),
    detailsFetchedAt: num(o['detailsFetchedAt']),
    lockedLiquidityPct: num(o['lockedLiquidityPct']),
    lockedFetchedAt: num(o['lockedFetchedAt']),
  };
}

const MAX_DEXES = 8;
/** Far above any real table (2,000 rows a chunk), and low enough that a corrupt meta cannot start a flood of requests. */
const MAX_CHUNKS = 1000;

function memecoinRow(x: unknown): MemecoinRow | null {
  const o = obj(x);
  if (o === null || !isSolanaAddress(o['mint'])) return null;
  const t = tier(o['tier']);
  const tierSince = num(o['tierSince']);
  const poolCount = num(o['poolCount']);
  const topPool = optionalAddress(o['topPool']);
  const quoteMint = optionalAddress(o['quoteMint']);
  if (t === null || tierSince === null || poolCount === null || !topPool.ok || !quoteMint.ok) return null;
  return {
    mint: o['mint'],
    name: text(o['name']),
    symbol: text(o['symbol']),
    originDex: text(o['originDex']),
    tier: t,
    tierSince,
    firstPoolCreatedAt: num(o['firstPoolCreatedAt']),
    lastActiveAt: num(o['lastActiveAt']),
    liquidityUsd: num(o['liquidityUsd']),
    volume24hUsd: num(o['volume24hUsd']),
    priceUsd: num(o['priceUsd']),
    lowSince: num(o['lowSince']),
    poolCount,
    topPool: topPool.value,
    change24hPct: num(o['change24hPct']),
    quoteMint: quoteMint.value,
    dexes: each(list(o['dexes']) ?? [], text).slice(0, MAX_DEXES),
    details: details(o['details']),
  };
}

function tableRow(x: unknown): TableRow | null {
  const id = companyId(obj(x)?.['companyId']);
  const r = memecoinRow(x);
  return id === null || r === null ? null : { companyId: id, ...r };
}

// ---- system ----

const nullFigures = { priceUsd: null, liquidityUsd: null, volume24hUsd: null, change24hPct: null, fetchedAt: null };

function token(x: unknown): IssuerToken | null {
  const o = obj(x);
  if (o === null || !isSolanaAddress(o['mint'])) return null;
  return {
    mint: o['mint'],
    symbol: text(o['symbol']),
    priceUsd: num(o['priceUsd']),
    liquidityUsd: num(o['liquidityUsd']),
    volume24hUsd: num(o['volume24hUsd']),
    change24hPct: num(o['change24hPct']),
    fetchedAt: num(o['fetchedAt']),
  };
}

function issuer(x: unknown): Issuer | null {
  const o = obj(x);
  const id = companyId(o?.['id']);
  if (o === null || id === null) return null;
  const tokens = list(o['tokens']);
  // recorder-v4 published `mints` only: the tokens are known, their figures are not.
  const old = (): IssuerToken[] =>
    (list(o['mints']) ?? []).filter(isSolanaAddress).map((mint) => ({ mint, symbol: null, ...nullFigures }));
  return { id, name: text(o['name']), tokens: tokens === null ? old() : each(tokens, token) };
}

function bodyOf(x: unknown): Body | null {
  const a = list(x);
  if (a === null || !isSolanaAddress(a[0])) return null;
  const code = a[1];
  if (code !== 0 && code !== 1 && code !== 2) return null;
  return [a[0], code, num(a[2]), num(a[3]), num(a[4])];
}

function planetEntry(x: unknown): PlanetEntry | null {
  const o = obj(x);
  if (o === null) return null;
  const c = counts(o['counts']);
  const bodies = list(o['bodies']);
  const required = {
    liquidityUsd: num(o['liquidityUsd']),
    volume24hUsd: num(o['volume24hUsd']),
    launches24h: num(o['launches24h']),
    avgDailyVolume7dUsd: num(o['avgDailyVolume7dUsd']),
    usualActivityUsd: num(o['usualActivityUsd']),
    daysRecorded: num(o['daysRecorded']),
  };
  if (c === null || bodies === null || Object.values(required).some((v) => v === null)) return null;
  return { becamePlanetAt: num(o['becamePlanetAt']), ...(required as Record<keyof typeof required, number>), counts: c, bodies: each(bodies, bodyOf) };
}

function companyEntry(x: unknown): CompanyEntry | null {
  const o = obj(x);
  const id = companyId(o?.['id']);
  if (o === null || id === null) return null;
  const kind = o['kind'];
  if (kind !== 'planet' && kind !== 'star') return null;
  const base: CompanyEntry = {
    id,
    symbol: text(o['symbol']),
    name: text(o['name']),
    assetType: text(o['assetType']),
    kind,
    unlisted: o['unlisted'] === true,
    issuers: each(list(o['issuers']) ?? [], issuer),
    priceUsd: num(o['priceUsd']),
    marketCapUsd: num(o['marketCapUsd']),
    volumeUsd: num(o['volumeUsd']),
    marketsUpdatedAt: num(o['marketsUpdatedAt']),
  };
  if (kind === 'star') return base;
  // A planet without its planet figures cannot be shown as a planet.
  const planet = planetEntry(o['planet']);
  return planet === null ? null : { ...base, planet };
}

// ---- arrivals ----

function detailRecord(x: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(obj(x) ?? {})) {
    const n = num(v);
    if (n !== null && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(k)) out[k] = n;
  }
  return out;
}

function arrivalEvent(x: unknown): ArrivalEvent | null {
  const o = obj(x);
  if (o === null || !isSolanaAddress(o['mint'])) return null;
  const at = num(o['at']);
  const kind = text(o['kind']);
  const id = companyId(o['companyId']);
  if (at === null || kind === null || id === null) return null;
  return {
    at,
    kind,
    mint: o['mint'],
    companyId: id,
    symbol: text(o['symbol']),
    name: text(o['name']),
    originDex: text(o['originDex']),
    ruleId: text(o['ruleId']),
    detail: detailRecord(o['detail']),
  };
}

// ---- the readers ----

export function readMeta(json: unknown): MetaFile | null {
  const o = file(json);
  const files = obj(o?.['files']);
  const c = obj(o?.['counts']);
  if (o === null || files === null || c === null) return null;
  const generatedAt = num(o['generatedAt']);
  const state = o['state'];
  const system = hash(files['system']);
  const arrivals = hash(files['arrivals']);
  const memecoins = counts(c['memecoins']);
  const countValues = {
    pools: num(c['pools']),
    companies: num(c['companies']),
    planets: num(c['planets']),
    standIns: num(c['standIns']),
    stars: num(c['stars']),
  };
  if (generatedAt === null || (state !== 'live' && state !== 'paused' && state !== 'ended')) return null;
  if (system === null || arrivals === null || memecoins === null) return null;
  if (Object.values(countValues).some((v) => v === null)) return null;
  // fromEntries defines each key as an own property, so an id such as "__proto__" stays a plain key.
  const planets: Record<string, string> = Object.fromEntries(
    Object.entries(obj(files['planets']) ?? {}).flatMap(([id, h]) => {
      const v = hash(h);
      return v !== null && companyId(id) !== null ? [[id, v]] : [];
    }),
  );
  const t = obj(files['tables']);
  const version = num(t?.['version']);
  const chunks = num(t?.['chunks']);
  const tables =
    version !== null && chunks !== null && Number.isInteger(version) && Number.isInteger(chunks) && chunks >= 1 && chunks <= MAX_CHUNKS
      ? { version, chunks }
      : null;
  // A rule the file does not carry takes its default, as buildRules would.
  const ruleValues = obj(o['rules']) ?? {};
  const rules = { ...RULE_VALUES };
  for (const id of Object.keys(RULE_VALUES) as RuleId[]) rules[id] = num(ruleValues[id]) ?? RULE_VALUES[id];
  return {
    version: 1,
    generatedAt,
    state,
    recordingStartedAt: num(o['recordingStartedAt']),
    recordingEndedAt: num(o['recordingEndedAt']),
    lastRecordedAt: num(o['lastRecordedAt']),
    counts: { ...(countValues as Record<keyof typeof countValues, number>), memecoins },
    rules,
    files: {
      system,
      arrivals,
      // recorder-v4 publishes no moons file: '' means none is named.
      moons: hash(files['moons']) ?? '',
      planets,
      tables,
    },
  };
}

export function readSystem(json: unknown): SystemFile | null {
  const companies = list(file(json)?.['companies']);
  return companies === null ? null : { version: 1, companies: each(companies, companyEntry) };
}

export function readArrivals(json: unknown): ArrivalsFile | null {
  const events = list(file(json)?.['events']);
  return events === null ? null : { version: 1, events: each(events, arrivalEvent) };
}

export function readPlanet(json: unknown): PlanetFile | null {
  const o = file(json);
  const id = companyId(o?.['companyId']);
  const memecoins = list(o?.['memecoins']);
  return id === null || memecoins === null ? null : { version: 1, companyId: id, memecoins: each(memecoins, memecoinRow) };
}

export function readMoons(json: unknown): MoonsFile | null {
  const moons = list(file(json)?.['moons']);
  return moons === null ? null : { version: 1, moons: each(moons, tableRow) };
}

export function readChunk(json: unknown): TableChunk | null {
  const o = file(json);
  const rows = list(o?.['rows']);
  const tableVersion = num(o?.['tableVersion']);
  const chunk = num(o?.['chunk']);
  const chunks = num(o?.['chunks']);
  if (rows === null || tableVersion === null || chunk === null || chunks === null) return null;
  return { version: 1, tableVersion, chunk, chunks, rows: each(rows, tableRow) };
}
