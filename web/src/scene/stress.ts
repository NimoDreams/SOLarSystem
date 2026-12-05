// The stress switch, for measuring in `vite dev` only: `/?stress=20000` repeats the data's belt bodies until that many
// exist, and the page says so. Every use is behind `import.meta.env.DEV`, so a production build leaves this file out.
import type { Body } from '@solarsystem/shared';
import type { CompanyView } from '../data/merge.js';

export const STRESS_LABEL = 'Stress test: sample bodies repeated';

const TIER_MOON = 0;
const MAX = 200_000;

/** The number of belt bodies `?stress=` asks for, or null when it asks for none. */
export function stressTarget(search: string): number | null {
  const raw = new URLSearchParams(search).get('stress');
  if (raw === null || !/^\d{1,6}$/.test(raw)) return null;
  const n = Number(raw);
  return n > 0 && n <= MAX ? n : null;
}

/** The companies with their belt bodies (never their moons) repeated, planet by planet, until `target` exist in all. */
export function repeatBodies(companies: ReadonlyArray<CompanyView>, target: number): CompanyView[] {
  const belts = companies.map((c) => (c.planet?.bodies ?? []).filter((b) => b[1] !== TIER_MOON));
  let total = belts.reduce((n, b) => n + b.length, 0);
  if (total === 0) return [...companies];
  const extra: Body[][] = companies.map(() => []);
  for (let round = 1; total < target; round += 1) {
    for (let i = 0; i < companies.length && total < target; i += 1) {
      for (const b of belts[i]!) {
        if (total >= target) break;
        extra[i]!.push([`${b[0]}~${round}`, b[1], b[2], b[3], b[4]]);
        total += 1;
      }
    }
  }
  return companies.map((c, i) => (c.planet === undefined || c.planet === null || extra[i]!.length === 0 ? c : { ...c, planet: { ...c.planet, bodies: [...c.planet.bodies, ...extra[i]!] } }));
}
