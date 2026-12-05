// Captures real CoinGecko responses as test fixtures, only the ones named on the command line.
// Usage: tsx scripts/capture-fixtures.ts <name>...   (names: megafilter, rwas, tokens-multi, token-info, pools-multi, token-pools)
// Each name costs a few read-only GET calls: megafilter 2, rwas 3, tokens-multi 1, token-info 1, pools-multi 1, token-pools 1 or 2.
// The key comes only from loadApiKey(); this script prints file names and sizes, nothing else.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from '../src/db.js';
import { createCgClient, type CgClient } from '../src/cg.js';
import { loadApiKey } from '../src/env.js';
import { createGovernor } from '../src/governor.js';

const FIXTURES = ['megafilter', 'rwas', 'tokens-multi', 'token-info', 'pools-multi', 'token-pools'] as const;
type Fixture = (typeof FIXTURES)[number];
const wanted = process.argv.slice(2);
if (wanted.length === 0 || !wanted.every((w): w is Fixture => (FIXTURES as readonly string[]).includes(w))) {
  console.log(`usage: capture-fixtures <name>...  where name is one of: ${FIXTURES.join(', ')}`);
  process.exit(wanted.length === 0 ? 0 : 1);
}

const outDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'test', 'fixtures');
mkdirSync(outDir, { recursive: true });

const cg: CgClient = createCgClient({
  apiKey: loadApiKey(),
  governor: createGovernor({ db: openDb(':memory:'), dailyCap: 1000, now: () => Math.floor(Date.now() / 1000) }),
});

function save(name: string, json: unknown): void {
  const text = JSON.stringify(json, null, 1) + '\n';
  writeFileSync(resolve(outDir, name), text);
  console.log(`${name} ${Buffer.byteLength(text)} bytes`);
}

const megafilter = (sort: string) =>
  cg.get('/onchain/pools/megafilter', {
    networks: 'solana',
    quote_token_preset: 'rwa_stock',
    include: 'quote_token,dex,base_token',
    sort,
    page: 1,
  });

async function captureMegafilter(): Promise<void> {
  save('megafilter-newest.json', await megafilter('pool_created_at_desc'));
  save('megafilter-volume.json', await megafilter('h24_volume_usd_desc'));
}

async function captureRwas(): Promise<void> {

  // Keep the first 5 entries plus nvidia.
  const list = await cg.get('/rwas/list');
  const isNvidia = (e: unknown): boolean => JSON.stringify(e).toLowerCase().includes('"nvidia"');
  function trim(entries: unknown[]): unknown[] {
    const keep = entries.slice(0, 5);
    const nvidia = entries.find(isNvidia);
    if (nvidia !== undefined && !keep.includes(nvidia)) keep.push(nvidia);
    return keep;
}
if (Array.isArray(list)) save('rwas-list.json', trim(list));
else if (list && typeof list === 'object' && Array.isArray((list as { data?: unknown }).data))
  save('rwas-list.json', { ...(list as object), data: trim((list as { data: unknown[] }).data) });
else save('rwas-list.json', list);

save('rwas-markets.json', await cg.get('/rwas/markets', { per_page: 5 }));
save('rwa-nvidia.json', await cg.get('/rwas/nvidia', { tokens: 'true' }));
}

/** Five public stock-token mints: the distinct quote tokens of the volume-sorted megafilter fixture. */
async function captureTokensMulti(): Promise<void> {
  const volume = JSON.parse(readFileSync(resolve(outDir, 'megafilter-volume.json'), 'utf8')) as { data: Array<{ relationships?: { quote_token?: { data?: { id?: string } } } }> };
  const mints = [...new Set(volume.data.map((d) => d.relationships?.quote_token?.data?.id).filter((id): id is string => typeof id === 'string'))]
    .map((id) => id.replace(/^solana_/, ''))
    .slice(0, 5);
  save('tokens-multi.json', await cg.get(`/onchain/networks/solana/tokens/multi/${mints.join(',')}`, { include: 'top_pools' }));
}

interface VolumeRow {
  attributes?: { address?: string };
  relationships?: { base_token?: { data?: { id?: string } }; quote_token?: { data?: { id?: string } } };
}
const readVolumeFixture = (): VolumeRow[] => (JSON.parse(readFileSync(resolve(outDir, 'megafilter-volume.json'), 'utf8')) as { data: VolumeRow[] }).data;

/** Drops what the recorder never reads and what carries text or links from the token's own team. */
const DROPPED_KEYS = new Set(['description', 'websites', 'image_url', 'image', 'banner_image_url', 'developer_address']);
function stripInfo(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(stripInfo);
  if (v === null || typeof v !== 'object') return v;
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(v)) {
    if (DROPPED_KEYS.has(k) || k.endsWith('_url') || k.endsWith('_handle')) continue;
    out[k] = stripInfo(val);
  }
  return out;
}

/** One memecoin's info: the first base token of the volume fixture that is not also a quote token (a stock token). */
async function captureTokenInfo(): Promise<void> {
  const rows = readVolumeFixture();
  const quotes = new Set(rows.map((d) => d.relationships?.quote_token?.data?.id));
  const base = rows.map((d) => d.relationships?.base_token?.data?.id).find((id): id is string => typeof id === 'string' && !quotes.has(id));
  if (!base) throw new Error('no memecoin base token in the volume fixture');
  save('token-info.json', stripInfo(await cg.get(`/onchain/networks/solana/tokens/${base.replace(/^solana_/, '')}/info`)));
}

/** Five pool addresses from the volume fixture. */
async function capturePoolsMulti(): Promise<void> {
  const addresses = readVolumeFixture().map((d) => d.attributes?.address).filter((a): a is string => typeof a === 'string').slice(0, 5);
  save('pools-multi.json', await cg.get(`/onchain/networks/solana/pools/multi/${addresses.join(',')}`));
}

/**
 * Backpack Securities' Take-Two and SanDisk tokens, from the published sample (web/sample/data/v1/system.json.gz):
 * stock tokens the main listing does not return, pooled with the stock as the first token.
 */
const BACKPACK_TTWO = 'TTWofwAge91oFhZs7kpQdyrVRkmevgM88xijGvQFbKo';
const BACKPACK_SNDK = 'SNDKbwMUQvZhnLnxLduradgLHG5KrPuKwpnrkkGRhfH';
const TOKEN_POOLS_ROWS = 20;

interface TokenPoolsBody {
  data?: Array<{ relationships?: { base_token?: { data?: { id?: string } } } }>;
  included?: unknown[];
}
/** Keeps the first rows and drops every image or other address from the included tokens. */
function trimTokenPools(json: unknown): TokenPoolsBody {
  const body = json as TokenPoolsBody;
  const data = Array.isArray(body.data) ? body.data.slice(0, TOKEN_POOLS_ROWS) : [];
  const included = Array.isArray(body.included) ? body.included.map(stripUrls) : [];
  return { ...body, data, included };
}
function stripUrls(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(stripUrls);
  if (v === null || typeof v !== 'object') return v;
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(v)) if (!k.endsWith('_url')) out[k] = stripUrls(val);
  return out;
}
const tokenPoolsPage = async (mint: string): Promise<TokenPoolsBody> =>
  trimTokenPools(
    await cg.get(`/onchain/networks/solana/tokens/${mint}/pools`, { include: 'base_token,quote_token,dex', sort: 'h24_volume_usd_desc', page: 1 }),
  );
const hasStockFirst = (body: TokenPoolsBody, mint: string): boolean =>
  (body.data ?? []).some((d) => d.relationships?.base_token?.data?.id === `solana_${mint}`);

/** Page 1 of Take-Two's pools; SanDisk's instead (one more call) when no Take-Two pool has the stock first. */
async function captureTokenPools(): Promise<void> {
  const ttwo = await tokenPoolsPage(BACKPACK_TTWO);
  if (hasStockFirst(ttwo, BACKPACK_TTWO)) return save('token-pools.json', ttwo);
  const sndk = await tokenPoolsPage(BACKPACK_SNDK);
  if (!hasStockFirst(sndk, BACKPACK_SNDK)) throw new Error('neither page has a pool with the stock first');
  save('token-pools.json', sndk);
}

for (const name of wanted as Fixture[]) {
  if (name === 'megafilter') await captureMegafilter();
  else if (name === 'rwas') await captureRwas();
  else if (name === 'tokens-multi') await captureTokensMulti();
  else if (name === 'token-info') await captureTokenInfo();
  else if (name === 'token-pools') await captureTokenPools();
  else await capturePoolsMulti();
}
