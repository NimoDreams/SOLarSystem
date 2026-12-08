import { SCENE } from '../legend.js';
import type { SkyPlanet } from '../types.js';

/** The width of the ring of a planet with one issuer, in reference px (visual direction 5.2). */
const oneIssuerWidth = (radius: number): number => Math.max(1.6, radius * 0.045);

/** How many times the one-issuer width the ring of `n` issuers is: wider by SCENE.issuerRingStep for each issuer more, up to SCENE.issuerRingWidest. */
const widthShare = (n: number): number => 1 + SCENE.issuerRingStep * (Math.min(n, SCENE.issuerRingWidest) - 1);

/**
 * The one ring of a planet whose tokens come from `n` issuers (round-two design, 2): its inner edge 5 px outside the
 * body, its width saying how many issuers. Null when it has none.
 */
export function issuerRing(radius: number, n: number): { radius: number; width: number } | null {
  if (!(n >= 1)) return null;
  return { radius: radius + 5, width: oneIssuerWidth(radius) * widthShare(n) };
}

/**
 * A planet's ring round the same planet at another radius: the ring `issuerRing` gives there for the same count of
 * issuers (which the ring's width says).
 */
export function reseatIssuerRing(ring: { radius: number; width: number }, from: number, to: number): { radius: number; width: number } {
  const n = Math.round((ring.width / oneIssuerWidth(from) - 1) / SCENE.issuerRingStep + 1);
  return issuerRing(to, Math.max(1, n))!;
}

/** Names past this many are counted, not named. */
const NAMED = 3;

/**
 * The note that names a planet's issuers, in issuer order: "Issued by A", "Issued by A and B", "Issued by A, B and C",
 * and with four or more "Issued by A, B, C and N more". The names are cleaned already; empty ones are left out, and
 * none gives ''.
 */
export function issuerNote(names: ReadonlyArray<string>): string {
  const named = names.filter((n) => n !== '');
  if (named.length === 0) return '';
  if (named.length === 1) return `Issued by ${named[0]}`;
  if (named.length <= NAMED) return `Issued by ${named.slice(0, -1).join(', ')} and ${named.at(-1)}`;
  return `Issued by ${named.slice(0, NAMED).join(', ')} and ${named.length - NAMED} more`;
}

/** From a planet's centre to the outer edge of its issuer ring (its body's edge when it has none), in reference px. */
export function outerRingRadius(p: Pick<SkyPlanet, 'place' | 'rings'>): number {
  let outer = p.place.radius;
  for (const ring of p.rings) outer = Math.max(outer, ring.radius + ring.width);
  return outer;
}
