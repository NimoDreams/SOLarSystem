import Database from 'better-sqlite3';
import { RULES, activity } from '@solarsystem/shared';
import { liveTotals, type PlanetNorm } from './build.js';
import type { Snapshot } from './snapshot.js';

const HOUR = 3600;
const DAY = 86400;
/** Samples older than this are deleted on write. */
const KEEP_DAYS = 30;

export interface SampleStore {
  /** Stores one sample per planet for the hour containing snapshot.takenAt, once per hour. Returns whether it wrote. */
  record(s: Snapshot): boolean;
  /** Per planet: mean 24h volume and mean activity over samples in the trailing RULES.normDays days, and the days covered (0 to normDays, one decimal). */
  norms(now: number): Map<string, PlanetNorm>;
  close(): void;
}

/** Opens or creates the publisher's own database (WAL). */
export function openSampleStore(path: string): SampleStore {
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS planet_samples (
      company_id TEXT NOT NULL, hour INTEGER NOT NULL,
      volume_24h_usd REAL NOT NULL, launches_24h INTEGER NOT NULL, liquidity_usd REAL NOT NULL,
      PRIMARY KEY (company_id, hour)
    )
  `);
  const hasHour = db.prepare('SELECT 1 FROM planet_samples WHERE hour = ? LIMIT 1');
  const insert = db.prepare(
    'INSERT OR IGNORE INTO planet_samples (company_id, hour, volume_24h_usd, launches_24h, liquidity_usd) VALUES (?, ?, ?, ?, ?)',
  );
  const prune = db.prepare('DELETE FROM planet_samples WHERE hour < ?');
  const inWindow = db.prepare(
    'SELECT company_id, volume_24h_usd, launches_24h FROM planet_samples WHERE hour > ? AND hour <= ?',
  );
  const span = db.prepare(
    `SELECT company_id, MIN(hour) AS oldest, MAX(hour) AS newest FROM planet_samples
     WHERE hour > ? AND hour <= ? GROUP BY company_id`,
  );

  const write = db.transaction((s: Snapshot, hour: number): boolean => {
    if (hasHour.get(hour)) return false;
    const byCompany = new Map<string, Snapshot['memecoins']>();
    for (const m of s.memecoins) {
      const list = byCompany.get(m.companyId);
      if (list) list.push(m);
      else byCompany.set(m.companyId, [m]);
    }
    for (const [companyId, coins] of byCompany) {
      const { liquidityUsd, volume24hUsd } = liveTotals(coins);
      insert.run(companyId, hour, volume24hUsd, s.launches24h.get(companyId) ?? 0, liquidityUsd);
    }
    prune.run(hour - KEEP_DAYS * DAY);
    return true;
  });

  return {
    record: (s) => write(s, Math.floor(s.takenAt / HOUR) * HOUR),
    norms(now) {
      const from = now - RULES.normDays.value * DAY;
      const sums = new Map<string, { n: number; volume: number; act: number }>();
      for (const r of inWindow.all(from, now) as Array<{ company_id: string; volume_24h_usd: number; launches_24h: number }>) {
        const cur = sums.get(r.company_id) ?? { n: 0, volume: 0, act: 0 };
        cur.n++;
        cur.volume += r.volume_24h_usd;
        cur.act += activity(r.volume_24h_usd, r.launches_24h);
        sums.set(r.company_id, cur);
      }
      const out = new Map<string, PlanetNorm>();
      for (const r of span.all(from, now) as Array<{ company_id: string; oldest: number; newest: number }>) {
        const t = sums.get(r.company_id);
        if (!t) continue;
        const days = Math.min(RULES.normDays.value, Math.round(((r.newest - r.oldest + HOUR) / DAY) * 10) / 10);
        out.set(r.company_id, { avgDailyVolume7dUsd: t.volume / t.n, usualActivityUsd: t.act / t.n, daysRecorded: days });
      }
      return out;
    },
    close: () => {
      db.close();
    },
  };
}
