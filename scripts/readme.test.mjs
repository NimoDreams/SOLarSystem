import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const envExample = readFileSync(new URL('../.env.example', import.meta.url), 'utf8');
describe('README', () => {
  it('has the sections the hackathon asks for, by their exact names', () => {
    for (const h of ['## How Coingecko API is used', '## How Solana is used', '## Built during the hackathon']) expect(readme).toContain(`\n${h}\n`);
  });
  it('names the releases that are live and says launchpads, not factories', () => {
    expect(readme).toContain('site-v13');
    expect(readme).toContain('recorder-v8');
    expect(readme.replace(/`[^`]*`/g, '')).not.toMatch(/factor(y|ies)/i); // file names in code spans may keep the old word
  });
  it('keeps the attribution and the not-affiliated line', () => {
    expect(readme).toContain('Data by CoinGecko');
    expect(readme).toMatch(/not affiliated with or endorsed by/i);
  });
  it('names every launchpad the code knows', () => {
    for (const n of ['pump.fun', 'StonkFun', 'LetsBonk', 'Raydium LaunchLab', 'Meteora']) expect(readme).toContain(n);
  });
});
describe('.env.example', () => {
  it('lists every variable the code reads, each with an empty or plainly example value', () => {
    for (const v of ['COINGECKO_API_KEY', 'SOLARSYSTEM_DB', 'SOLARSYSTEM_PUBLISHER_DB', 'SOLARSYSTEM_DAILY_CAP', 'SOLARSYSTEM_PUBLISH_DIR', 'SOLARSYSTEM_PUBLISH_BUCKET', 'SOLARSYSTEM_RESUME']) expect(envExample).toMatch(new RegExp(`^#? ?${v}=`, 'm'));
    expect(envExample).not.toMatch(/CG-[A-Za-z0-9]{10,}/);
  });
});
