// Captures real CoinGecko responses as test fixtures, only the ones named on the command line.
// Usage: tsx scripts/capture-fixtures.ts <name>...   (names: megafilter, rwas, tokens-multi)
// Each name costs a few read-only GET calls: megafilter 2, rwas 3, tokens-multi 1.
// The key comes only from loadApiKey(); this script prints file names and sizes, nothing else.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from '../src/db.js';
import { createCgClient, type CgClient } from '../src/cg.js';
import { loadApiKey } from '../src/env.js';
import { createGovernor } from '../src/governor.js';

const FIXTURES = ['megafilter', 'rwas', 'tokens-multi'] as const;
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

for (const name of wanted as Fixture[]) {
  if (name === 'megafilter') await captureMegafilter();
  else if (name === 'rwas') await captureRwas();
  else await captureTokensMulti();
}
