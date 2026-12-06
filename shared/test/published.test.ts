import { describe, expect, it } from 'vitest';
import {
  ARRIVALS_LIMIT,
  ARRIVAL_KINDS,
  CACHE_SECONDS,
  DATA_PREFIX,
  PUBLISHED_VERSION,
  TABLE_CHUNK_ROWS,
  TIER_CODES,
  keys,
} from '../src/published.js';
import { packState } from '../src/replay.js';

describe('published contract', () => {
  it('builds file keys', () => {
    expect(keys.meta).toBe('meta.json');
    expect(keys.system).toBe('system.json');
    expect(keys.moons).toBe('moons.json');
    expect(keys.arrivals).toBe('arrivals.json');
    expect(keys.replayState).toBe('replay/state.json');
    expect(keys.planet('nvidia')).toBe('planets/nvidia.json');
    expect(keys.planet('unlisted:Q1')).toBe('planets/unlisted~3aQ1.json');
    expect(keys.planet('a/b ?')).toBe('planets/a~2fb~20~3f.json');
    expect(keys.planet('~')).toBe('planets/~7e.json');
    expect(keys.planet('a.b_c-d')).toBe('planets/a.b_c-d.json');
    expect(keys.planet('\u00e9')).toBe('planets/~c3~a9.json');
    expect(keys.planet('')).toBe('planets/~.json');
    expect(keys.planet('.')).toBe('planets/~2e.json');
    expect(keys.planet('..')).toBe('planets/~2e~2e.json');
    expect(keys.planet('.a')).toBe('planets/.a.json');
    expect(keys.table(1764871200, 3)).toBe('tables/1764871200/memecoins-3.json');
  });
  it('fixes the tier codes and constants', () => {
    expect(Object.keys(TIER_CODES)).toEqual(['moon', 'asteroid', 'dust', 'faded']);
    expect(Object.values(TIER_CODES)).toEqual([0, 1, 2, 3]);
    expect(CACHE_SECONDS).toEqual({ meta: 15, system: 30, arrivals: 15, planet: 30, moons: 30, table: 86400, replay: 300 });
    expect(ARRIVAL_KINDS).toEqual(['launch', 'star_to_planet', 'promoted', 'demoted']);
    expect(PUBLISHED_VERSION).toBe(1);
    expect(DATA_PREFIX).toBe('data/v1/');
    expect(TABLE_CHUNK_ROWS).toBe(2000);
    expect(ARRIVALS_LIMIT).toBe(200);
  });
  it('packs the tier into the low bits as TIER_CODES', () => {
    expect(packState(TIER_CODES.faded, 0, 0)).toBe(3);
  });
});
