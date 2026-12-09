// Pure merging of validated files into what the tables and cards show.
import {
  activity,
  heat,
  rankByHeat,
  solanaFigures,
  TIER_CODES,
  weight,
  type ArrivalEvent,
  type ArrivalsFile,
  type CompanyEntry,
  type MoonsFile,
  type Rule,
  type RuleId,
  type SystemFile,
  type TableChunk,
  type TableRow,
  type Tier,
} from '@solarsystem/shared';

export interface CompanyView extends CompanyEntry {
  solana: ReturnType<typeof solanaFigures>;
  /** 1 = hottest; null for stars and unlisted stand-ins, which are not ranked. */
  heatRank: number | null;
  ratio: number | null;
  surging: boolean;
  /** A planet with no day recorded yet: its usual activity is not a norm. */
  newPlanet: boolean;
  /** Planet size; null for a star. */
  weight: number | null;
}

/**
 * A memecoin row as shown. `tierSince` and `poolCount` are null for a coin known only from a body in
 * system.json (launched since the last table chunk); `tierSince` and `lowSince` are null when the live tier
 * differs from the row's: the data does not say when that tier began.
 */
export interface CoinView extends Omit<TableRow, 'tierSince' | 'poolCount'> {
  tierSince: number | null;
  poolCount: number | null;
  /** In a body of system.json this minute; nothing else makes a row live. */
  live: boolean;
  /** The file the name, symbol and origin came from; null when no file had them. */
  nameFrom: 'tables' | 'arrivals' | 'moons' | 'planet' | null;
  /** What this minute's system.json supplied: every figure of a row known only from a body, else the fields its body overwrote. */
  fromSystem: 'all' | readonly SystemField[];
}

/** The fields a body of system.json overwrites in a row known from another file. */
export type SystemField = 'tier' | 'liquidityUsd' | 'volume24hUsd';

const TIER_BY_CODE: Record<number, Tier> = Object.fromEntries(Object.entries(TIER_CODES).map(([t, c]) => [c, t as Tier]));

/** One key per coin of a company. A mint is base58, so the first '|' ends it. */
const keyOf = (mint: string, companyId: string): string => `${mint}|${companyId}`;
export const coinKey = (c: { mint: string; companyId: string }): string => keyOf(c.mint, c.companyId);

export function companyViews(system: SystemFile, rules: Record<RuleId, Rule>): CompanyView[] {
  const heats: Array<{ id: string; heat: number }> = [];
  const views = system.companies.map((c): CompanyView => {
    const solana = solanaFigures(c.issuers.flatMap((i) => i.tokens));
    const p = c.planet;
    if (c.kind !== 'planet' || p === undefined) {
      return { ...c, solana, heatRank: null, ratio: null, surging: false, newPlanet: false, weight: null };
    }
    const size = weight({
      liquidityUsd: p.liquidityUsd,
      avgDailyVolume7dUsd: p.avgDailyVolume7dUsd,
      count: p.counts.moon + p.counts.asteroid + p.counts.dust,
    });
    const newPlanet = p.daysRecorded === 0;
    if (c.unlisted) return { ...c, solana, heatRank: null, ratio: null, surging: false, newPlanet, weight: size };
    const h = heat(activity(p.volume24hUsd, p.launches24h, rules), p.usualActivityUsd, rules);
    heats.push({ id: c.id, heat: h.heat });
    return { ...c, solana, heatRank: null, ratio: h.ratio, surging: h.surging, newPlanet, weight: size };
  });
  const ranks = rankByHeat(heats);
  return views.map((v) => (ranks.has(v.id) ? { ...v, heatRank: ranks.get(v.id)! } : v));
}

export function coinViews(i: {
  system: SystemFile;
  chunks: TableChunk[];
  moons: MoonsFile | null;
  arrivals: ArrivalsFile | null;
}): CoinView[] {
  const rows = new Map<string, CoinView>();
  for (const c of i.chunks) for (const r of c.rows) rows.set(keyOf(r.mint, r.companyId), { ...r, live: false, nameFrom: 'tables', fromSystem: [] });
  // moons.json is as fresh as system.json: its rows replace the chunk's. Only a body makes a row live.
  for (const r of i.moons?.moons ?? []) rows.set(keyOf(r.mint, r.companyId), { ...r, live: false, nameFrom: 'moons', fromSystem: [] });

  // The newest launch event of each coin, for a coin launched since the last chunk.
  const launches = new Map<string, ArrivalEvent>();
  for (const e of i.arrivals?.events ?? []) {
    if (e.kind !== 'launch') continue;
    const k = keyOf(e.mint, e.companyId);
    const seen = launches.get(k);
    if (seen === undefined || e.at > seen.at) launches.set(k, e);
  }

  for (const company of i.system.companies) {
    for (const [mint, code, created, liquidityUsd, volume24hUsd] of company.planet?.bodies ?? []) {
      const k = keyOf(mint, company.id);
      const tier = TIER_BY_CODE[code]!;
      const known = rows.get(k);
      if (known !== undefined) {
        rows.set(k, {
          ...known,
          tier,
          // Both times belong to the tier the row had; with a new tier the data does not say them.
          tierSince: tier === known.tier ? known.tierSince : null,
          lowSince: tier === known.tier ? known.lowSince : null,
          // A body's null is a reading it does not have: it never hides a known value. A 0 is kept.
          liquidityUsd: liquidityUsd ?? known.liquidityUsd,
          volume24hUsd: volume24hUsd ?? known.volume24hUsd,
          live: true,
          fromSystem: [
            'tier',
            ...(liquidityUsd === null ? [] : (['liquidityUsd'] as const)),
            ...(volume24hUsd === null ? [] : (['volume24hUsd'] as const)),
          ],
        });
        continue;
      }
      const launch = launches.get(k);
      rows.set(k, {
        companyId: company.id,
        mint,
        name: launch?.name ?? null,
        symbol: launch?.symbol ?? null,
        originDex: launch?.originDex ?? null,
        tier,
        tierSince: null,
        firstPoolCreatedAt: created,
        lastActiveAt: null,
        liquidityUsd,
        volume24hUsd,
        priceUsd: null,
        lowSince: null,
        poolCount: null,
        topPool: null,
        change24hPct: null,
        marketCapUsd: null,
        fdvUsd: null,
        quoteMint: null,
        dexes: [],
        details: null,
        live: true,
        nameFrom: launch === undefined ? null : 'arrivals',
        fromSystem: 'all',
      });
    }
  }
  return [...rows.values()];
}
