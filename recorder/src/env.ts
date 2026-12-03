import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const NAMES = ['COINGECKO_API_KEY', 'COINGECKO-API-KEY'];

function defaultEnvFile(): string {
  // recorder/src or recorder/dist -> repo root -> its parent folder
  return resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '.env');
}

function parseKey(content: string): string | undefined {
  for (const raw of content.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 0) continue;
    if (!NAMES.includes(line.slice(0, eq).trim())) continue;
    let v = line.slice(eq + 1).trim();
    if (v.length >= 2 && (v[0] === '"' || v[0] === "'") && v.endsWith(v[0]!)) v = v.slice(1, -1);
    if (v !== '') return v;
  }
  return undefined;
}

export function loadApiKey(o: { env?: Record<string, string | undefined>; envFile?: string } = {}): string {
  const env = o.env ?? process.env;
  const fromEnv = env['COINGECKO_API_KEY'];
  if (fromEnv) return fromEnv;
  const file = o.envFile ?? env['SOLARSYSTEM_ENV_FILE'] ?? defaultEnvFile();
  try {
    const key = parseKey(readFileSync(file, 'utf8'));
    if (key) return key;
  } catch {
    // fall through; never include file contents or the underlying error
  }
  throw new Error('CoinGecko key not found');
}
