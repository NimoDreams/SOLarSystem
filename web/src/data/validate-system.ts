// Readers of meta.json and system.json.
import {
  buildRules,
  isSolanaAddress,
  RULE_VALUES,
  type Body,
  type CompanyEntry,
  type Issuer,
  type IssuerToken,
  type MetaFile,
  type PlanetEntry,
  type Rule,
  type RuleId,
  type SystemFile,
} from '@solarsystem/shared';
import { companyId, counts, each, file, hash, list, num, obj, text } from './validate-common.js';

/** The rules whose values are dollars. */
const USD_RULES: ReadonlySet<RuleId> = new Set((Object.values(buildRules()) as Rule[]).filter((r) => r.unit === 'usd').map((r) => r.id));

/** Far above any real table (2,000 rows a chunk), and low enough that a corrupt meta cannot start a flood of requests. */
const MAX_CHUNKS = 1000;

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
  // recorder-v6 and older name no state file; a malformed entry names none either.
  const r = obj(files['replay']);
  const replayState = hash(r?.['state']);
  const builtAt = r?.['builtAt'];
  const replay =
    replayState !== null && typeof builtAt === 'number' && Number.isInteger(builtAt) && builtAt >= 0 ? { state: replayState, builtAt } : null;
  // A rule the file does not carry takes its default, as buildRules would.
  const ruleValues = obj(o['rules']) ?? {};
  const rules = { ...RULE_VALUES };
  for (const id of Object.keys(RULE_VALUES) as RuleId[]) {
    const v = num(ruleValues[id]);
    // Dollar bars are whole dollars, cut down: a sentence can then never print "$X ... under $X".
    rules[id] = v === null ? RULE_VALUES[id] : USD_RULES.has(id) ? Math.trunc(v) : v;
  }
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
      // '' means the server publishes no moons.json (recorder-v4 and older): meta names none. Test it with hasMoonsFile.
      moons: hash(files['moons']) ?? '',
      planets,
      tables,
      replay,
    },
  };
}

/**
 * The rules meta carries as numbers: the rules its recorder runs. readMeta fills a missing rule with its
 * default so every value is a number, but a rule meta does not carry is not in force on that server
 * (recorder-v5 has no volume bar and no silence limit), and no explanation may state it.
 */
export function readRulesInForce(json: unknown): ReadonlySet<RuleId> {
  const values = obj(obj(json)?.['rules']) ?? {};
  return new Set((Object.keys(RULE_VALUES) as RuleId[]).filter((id) => num(values[id]) !== null));
}

/** Whether meta names a moons.json. A server older than plan 3 publishes none (readMeta writes ''). */
export function hasMoonsFile(meta: MetaFile): boolean {
  return meta.files.moons !== '';
}

export function readSystem(json: unknown): SystemFile | null {
  const companies = list(file(json)?.['companies']);
  return companies === null ? null : { version: 1, companies: each(companies, companyEntry) };
}
