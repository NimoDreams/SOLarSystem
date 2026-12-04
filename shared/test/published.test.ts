import { describe, expect, it } from 'vitest';
import {
  ARRIVALS_LIMIT,
  CACHE_SECONDS,
  DATA_PREFIX,
  PUBLISHED_VERSION,
  TABLE_CHUNK_ROWS,
  TIER_CODES,
  keys,
} from '../src/published.js';

describe('published contract', () => {
  it('builds file keys', () => {
    expect(keys.meta).toBe('meta.json');
    expect(keys.system).toBe('system.json');
    expect(keys.arrivals).toBe('arrivals.json');
    expect(keys.planet('nvidia')).toBe('planets/nvidia.json');
    expect(keys.planet('a/b ?')).toBe('planets/a%2Fb%20%3F.json');
    expect(keys.table(1764871200, 3)).toBe('tables/1764871200/memecoins-3.json');
  });
  it('fixes the tier codes and constants', () => {
    expect(Object.keys(TIER_CODES)).toEqual(['moon', 'asteroid', 'dust', 'faded']);
    expect(Object.values(TIER_CODES)).toEqual([0, 1, 2, 3]);
    expect(CACHE_SECONDS).toEqual({ meta: 15, system: 30, arrivals: 15, planet: 30, table: 86400 });
    expect(PUBLISHED_VERSION).toBe(1);
    expect(DATA_PREFIX).toBe('data/v1/');
    expect(TABLE_CHUNK_ROWS).toBe(2000);
    expect(ARRIVALS_LIMIT).toBe(200);
  });
});
