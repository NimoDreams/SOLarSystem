// Captures a few real CoinGecko responses as test fixtures (about 5 read-only GET calls).
// The key comes only from loadApiKey(); this script prints file names and sizes, nothing else.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from '../src/db.js';
import { createCgClient } from '../src/cg.js';
import { loadApiKey } from '../src/env.js';
import { createGovernor } from '../src/governor.js';

const outDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'test', 'fixtures');
mkdirSync(outDir, { recursive: true });

const cg = createCgClient({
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

save('megafilter-newest.json', await megafilter('pool_created_at_desc'));
save('megafilter-volume.json', await megafilter('h24_volume_usd_desc'));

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
