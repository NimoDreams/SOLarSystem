// Readers of the files made of memecoin rows: planet files, moons.json and table chunks.
import { isSolanaAddress, type MemecoinRow, type MoonsFile, type PlanetFile, type TableChunk, type TableRow, type TokenDetails } from '@solarsystem/shared';
import { bool, companyId, each, file, list, num, obj, optionalAddress, text, tier } from './validate-common.js';

/** A market cap or FDV: a finite number above zero, else null (the row is kept). */
const positive = (x: unknown): number | null => {
  const n = num(x);
  return n !== null && n > 0 ? n : null;
};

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
    marketCapUsd: positive(o['marketCapUsd']),
    fdvUsd: positive(o['fdvUsd']),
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
