import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const envExample = readFileSync(new URL('../.env.example', import.meta.url), 'utf8');
describe('README', () => {
  it('has the sections the hackathon asks for, by their exact names', () => {
    for (const h of ['## How Coingecko API is used', '## How Solana is used', '## Built during the hackathon']) expect(readme).toContain(`\n${h}\n`);
  });
  it('names the last releases and says launchpads, not factories', () => {
    expect(readme).toContain('its last releases were `site-v14`');
    expect(readme).toContain('recorder-v8');
    expect(readme.replace(/`[^`]*`/g, '')).not.toMatch(/factor(y|ies)/i); // file names in code spans may keep the old word
  });
  it('keeps the attribution and the not-affiliated line', () => {
    expect(readme).toContain('Data by CoinGecko');
    expect(readme).toMatch(/not affiliated with or endorsed by/i);
  });
  it('says the live site is retired, does not link it, and links the video once above the first section', () => {
    const top = readme.slice(0, readme.indexOf('\n## '));
    expect(top).toContain('was retired on 23 December 2026');
    expect(readme).not.toContain('solarsystem.nimodreams.com');
    expect(top.match(/\]\(https:\/\/x\.com\/[A-Za-z0-9_]+\/status\/\d+\)/g) ?? []).toHaveLength(1);
  });
  it('shows exactly three pictures, each a file under docs/images of at most 2.5 MB, with alt text', () => {
    const images = [...readme.matchAll(/!\[([^\]]*)\]\(([^)]+)\)/g)];
    expect(images).toHaveLength(3);
    for (const [, alt, path] of images) {
      expect(alt.trim().length).toBeGreaterThan(20);
      expect(path).toMatch(/^docs\/images\/[a-z0-9-]+\.png$/);
      const file = new URL(`../${path}`, import.meta.url);
      expect(existsSync(file)).toBe(true);
      expect(statSync(file).size).toBeLessThanOrEqual(2.5 * 1024 * 1024);
    }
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
