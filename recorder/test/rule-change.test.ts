import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { RULES, RULES_EPOCH, explainEvent } from '@solarsystem/shared';
import { openDb, type Db } from '../src/db.js';
import { getMeta, setMeta } from '../src/meta.js';
import { applyRuleChange } from '../src/rule-change.js';

const T = Date.parse('2026-12-05T10:00:00Z') / 1000;
const DAY = 86400;
const MOON_BAR = RULES.moonLiquidityUsd.value;
const VOLUME_BAR = RULES.moonVolumeUsd.value;

interface Stored {
  liquidity?: number | null;
  volume?: number | null;
  lastActive?: number | null;
  tier?: string;
  tierSince?: number;
  streak?: number;
  check?: number | null;
  firstCreated?: number | null;
  price?: number | null;
}
function put(db: Db, mint: string, o: Stored = {}): void {
  db.prepare(
    `INSERT INTO memecoins (mint, company_id, name, symbol, first_pool_created_at, last_active_at, liquidity_usd, volume_24h_usd, price_usd,
       tier, tier_since, low_liquidity_streak, last_check_sweep) VALUES (?, 'tesla', 'n', 's', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    mint, o.firstCreated === undefined ? T - 30 * DAY : o.firstCreated, o.lastActive === undefined ? T - 3600 : o.lastActive,
    o.liquidity === undefined ? 90000 : o.liquidity, o.volume === undefined ? 0 : o.volume, o.price === undefined ? 0.5 : o.price,
    o.tier ?? 'moon', o.tierSince ?? T - 10 * DAY, o.streak ?? 0, o.check ?? null,
  );
}
const row = (db: Db, mint: string) => db.prepare('SELECT * FROM memecoins WHERE mint = ?').get(mint) as Record<string, any>;
const events = (db: Db) => db.prepare('SELECT * FROM events ORDER BY id').all() as Array<Record<string, any>>;
const observations = (db: Db) => db.prepare('SELECT * FROM observations ORDER BY rowid').all() as Array<Record<string, any>>;
const silent = () => (): void => {};

describe('applyRuleChange', () => {
  it('the rule change demotes a deep moon with no volume and records why', () => {
    const db = openDb(':memory:');
    put(db, 'SETUP', { liquidity: 90000, volume: 0, streak: 1, check: T - 500 });
    const lines: string[] = [];
    expect(applyRuleChange(db, T, (l) => lines.push(l))).toEqual({ judged: 1, demoted: 1 });
    expect(row(db, 'SETUP')).toMatchObject({ tier: 'dust', tier_since: T, low_liquidity_streak: 0, last_check_sweep: null });
    const [e] = events(db);
    expect(events(db)).toHaveLength(1);
    expect(e).toMatchObject({ at: T, kind: 'demoted', mint: 'SETUP', company_id: 'tesla', rule_id: 'moonVolumeUsd' });
    expect(JSON.parse(e!.detail_json)).toEqual({ liquidityUsd: 90000, threshold: MOON_BAR, volume24hUsd: 0, volumeThreshold: VOLUME_BAR });
    // the site explains it from the event's own values: only the volume half failed
    const said = explainEvent({ kind: 'demoted', ruleId: e!.rule_id, detail: JSON.parse(e!.detail_json) }, RULES).text;
    expect(said).toMatch(/^Demoted when the rule changed: 24 hour volume/);
    expect(said).not.toMatch(/liquidity/);
    expect(observations(db)).toEqual([
      { mint: 'SETUP', company_id: 'tesla', observed_at: T, liquidity_usd: 90000, volume_24h_usd: 0, price_usd: 0.5, tier: 'dust', reconstructed: 0 },
    ]);
    expect(lines).toEqual(['rule change applied: judged 1 moons, demoted 1']);
    expect(getMeta(db, 'rules_epoch')).toBe(RULES_EPOCH);
  });

  it('a demoted moon that still trades becomes an asteroid; one silent past the fade wait fades', () => {
    const db = openDb(':memory:');
    put(db, 'TRADES', { liquidity: 90000, volume: RULES.activeVolumeUsd.value });
    put(db, 'OLD', { liquidity: 90000, volume: 0, lastActive: T - (RULES.fadeAfterDays.value + 1) * DAY });
    // missing figures are read as the recorder reads them: no liquidity, no volume, last active at the first pool
    put(db, 'BLANK', { liquidity: null, volume: null, lastActive: null, firstCreated: T - 2 * DAY });
    expect(applyRuleChange(db, T, silent())).toEqual({ judged: 3, demoted: 3 });
    expect(row(db, 'TRADES').tier).toBe('asteroid');
    expect(row(db, 'OLD').tier).toBe('faded');
    expect(row(db, 'BLANK').tier).toBe('dust');
    const blank = events(db).find((e) => e.mint === 'BLANK')!;
    expect(JSON.parse(blank.detail_json)).toEqual({ liquidityUsd: 0, threshold: MOON_BAR, volume24hUsd: 0, volumeThreshold: VOLUME_BAR });
    expect(events(db).every((e) => e.kind === 'demoted' && e.rule_id === 'moonVolumeUsd')).toBe(true);
  });

  it('the rule change keeps a moon that meets the new rule', () => {
    const db = openDb(':memory:');
    put(db, 'REAL', { liquidity: MOON_BAR, volume: VOLUME_BAR, tierSince: T - 5 * DAY, streak: 1, check: T - 900 });
    const before = row(db, 'REAL');
    expect(applyRuleChange(db, T, silent())).toEqual({ judged: 1, demoted: 0 });
    expect(row(db, 'REAL')).toEqual(before);
    expect(events(db)).toEqual([]);
    expect(observations(db)).toEqual([]);
  });

  it('leaves memecoins that are not moons alone, and promotes nobody', () => {
    const db = openDb(':memory:');
    put(db, 'ROCK', { tier: 'asteroid', liquidity: 90000, volume: 9000 });
    put(db, 'DUST', { tier: 'dust', liquidity: 10, volume: 0 });
    const before = [row(db, 'ROCK'), row(db, 'DUST')];
    expect(applyRuleChange(db, T, silent())).toEqual({ judged: 0, demoted: 0 });
    expect([row(db, 'ROCK'), row(db, 'DUST')]).toEqual(before);
    expect(events(db)).toEqual([]);
  });

  it('it runs once: a second call returns null and writes nothing', () => {
    const db = openDb(':memory:');
    put(db, 'SETUP');
    applyRuleChange(db, T, silent());
    // a moon stored after the pass (by a rolled-back recorder, say) is not judged by a later start
    put(db, 'LATER');
    const lines: string[] = [];
    expect(applyRuleChange(db, T + 60, (l) => lines.push(l))).toBeNull();
    expect(row(db, 'LATER').tier).toBe('moon');
    expect(events(db)).toHaveLength(1);
    expect(lines).toEqual([]);
  });

  it('it runs again only when RULES_EPOCH is above the stored epoch', () => {
    const db = openDb(':memory:');
    setMeta(db, 'rules_epoch', RULES_EPOCH);
    put(db, 'SETUP');
    expect(applyRuleChange(db, T, silent())).toBeNull();
    setMeta(db, 'rules_epoch', RULES_EPOCH + 1);
    expect(applyRuleChange(db, T, silent())).toBeNull();
    expect(getMeta(db, 'rules_epoch')).toBe(RULES_EPOCH + 1);
    setMeta(db, 'rules_epoch', RULES_EPOCH - 1);
    expect(applyRuleChange(db, T, silent())).toEqual({ judged: 1, demoted: 1 });
    expect(getMeta(db, 'rules_epoch')).toBe(RULES_EPOCH);
  });

  it('a database with no moons gets the epoch and no event', () => {
    const db = openDb(':memory:');
    const lines: string[] = [];
    expect(applyRuleChange(db, T, (l) => lines.push(l))).toEqual({ judged: 0, demoted: 0 });
    expect(getMeta(db, 'rules_epoch')).toBe(RULES_EPOCH);
    expect(events(db)).toEqual([]);
    expect(lines).toEqual(['rule change applied: judged 0 moons, demoted 0']);
  });

  it('is one transaction: a failure part way writes nothing, not even the epoch', () => {
    const db = openDb(':memory:');
    put(db, 'A');
    put(db, 'B');
    db.exec("CREATE TRIGGER boom BEFORE INSERT ON events WHEN NEW.mint = 'B' BEGIN SELECT RAISE(ABORT, 'boom'); END");
    expect(() => applyRuleChange(db, T, silent())).toThrow(/boom/);
    expect(row(db, 'A').tier).toBe('moon');
    expect(events(db)).toEqual([]);
    expect(getMeta(db, 'rules_epoch')).toBeUndefined();
  });
});

describe('the publisher', () => {
  it('never imports the rule change', () => {
    const src = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
    const files = [join(src, 'publish.ts'), ...readdirSync(join(src, 'publish'), { recursive: true })
      .map(String).filter((f) => f.endsWith('.ts')).map((f) => join(src, 'publish', f))];
    expect(files.length).toBeGreaterThan(5);
    for (const f of files) expect(readFileSync(f, 'utf8'), f).not.toMatch(/rule-change/);
  });

  it('the recorder applies it after opening the database and before the scheduler exists', () => {
    const main = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'main.ts'), 'utf8');
    const at = main.indexOf('applyRuleChange(db');
    expect(at).toBeGreaterThan(main.indexOf('openDb(dbPath)'));
    expect(at).toBeLessThan(main.indexOf('createScheduler('));
  });
});
