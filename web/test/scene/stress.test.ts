import { buildRules, type Body } from '@solarsystem/shared';
import { describe, expect, it } from 'vitest';
import { companyViews } from '../../src/data/merge.js';
import { repeatBodies, stressTarget } from '../../src/scene/stress.js';
import { addr, body, company, meta, planetEntry, system } from '../data-fixtures.js';

const views = (bodies: Body[][]) =>
  companyViews(
    system(bodies.map((b, i) => company({ id: `c${i}`, planet: planetEntry({ bodies: b }) }))),
    buildRules(meta().rules),
  );

describe('the dev-only stress switch', () => {
  it('reads a whole number of bodies from ?stress=, and nothing else', () => {
    expect(stressTarget('?stress=20000')).toBe(20000);
    for (const s of ['', '?stress=', '?stress=0', '?stress=-5', '?stress=1e4', '?stress=9999999', '?stress=abc']) expect(stressTarget(s), s).toBeNull();
  });

  it('repeats belt bodies (never moons) with new mints until exactly the target exist', () => {
    const companies = views([
      [body(addr('m1'), 0, 1e5, 1e4), body(addr('a1'), 1, 100, 10), body(addr('d1'), 2, 1, 0)],
      [body(addr('a2'), 1, 100, 10)],
    ]);
    const out = repeatBodies(companies, 50);
    const all = out.flatMap((c) => c.planet?.bodies ?? []);
    const pieces = all.filter((b) => b[1] !== 0);
    expect(pieces).toHaveLength(50);
    expect(all.filter((b) => b[1] === 0)).toHaveLength(1);
    expect(new Set(all.map((b) => b[0])).size).toBe(all.length);
    // Already at or over the target: nothing changes.
    expect(repeatBodies(companies, 2).flatMap((c) => c.planet?.bodies ?? [])).toHaveLength(4);
  });
});
