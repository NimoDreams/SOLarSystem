// The stress switch, for measuring in `vite dev` only: `/?stress=20000` repeats the data's belt bodies until that many
// exist, and the page says so. Every use is behind `import.meta.env.DEV`, so a production build leaves this file out.
import type { Body } from '@solarsystem/shared';
import type { CompanyView } from '../data/merge.js';
import { replayLabel, replayMode } from './replay.js';

export const STRESS_LABEL = 'Stress test: sample bodies repeated';
export const MOONS_LABEL = 'Test scene: sample moons repeated';

const TIER_MOON = 0;
const MAX = 200_000;
const MAX_MOONS = 40;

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

/** The moons per planet `?moons=` asks for (1 to 40), or null when it asks for none. */
export function moonsTarget(search: string): number | null {
  const raw = new URLSearchParams(search).get('moons');
  if (raw === null || !/^\d{1,2}$/.test(raw)) return null;
  const n = Number(raw);
  return n > 0 && n <= MAX_MOONS ? n : null;
}

/** The companies with each planet's own moon bodies cycled, as copies with new mints, until it has `perPlanet` moons. */
export function repeatMoons(companies: ReadonlyArray<CompanyView>, perPlanet: number): CompanyView[] {
  return companies.map((c) => {
    if (c.planet === undefined || c.planet === null) return c;
    const own = c.planet.bodies.filter((b) => b[1] === TIER_MOON);
    if (own.length === 0 || own.length >= perPlanet) return c;
    const extra: Body[] = [];
    for (let i = 0; own.length + extra.length < perPlanet; i += 1) {
      const b = own[i % own.length]!;
      extra.push([`${b[0]}~${Math.floor(i / own.length) + 1}`, b[1], b[2], b[3], b[4]]);
    }
    return { ...c, planet: { ...c.planet, bodies: [...c.planet.bodies, ...extra] } };
  });
}

/** What the page says while a test scene is on (the stress label, else the replay label; plus the crowded-moons label), or null. */
export function testSceneNote(stress: number | null, replayLabel: string | null, crowded: number | null): string | null {
  const labels = [stress !== null ? STRESS_LABEL : replayLabel, crowded !== null ? MOONS_LABEL : null].filter((l) => l !== null);
  return labels.join('; ') || null;
}

/** The same note, read from a page's query string: what the tables page says while a test scene is on (dev only). */
export function testSceneNoteFor(search: string): string | null {
  const mode = replayMode(search);
  return testSceneNote(stressTarget(search), mode === null ? null : replayLabel(mode), moonsTarget(search));
}
