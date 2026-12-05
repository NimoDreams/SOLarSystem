// Issuer colours (visual direction 3.2): one colour per issuer, everywhere it appears.

interface IssuerLike {
  id: string;
  name: string | null;
}

/** The known issuers, in their fixed order, matched case-insensitively on the name or the id. */
const KNOWN: ReadonlyArray<{ match: string; colour: string }> = [
  { match: 'xstocks', colour: '--issuer-xstocks' },
  { match: 'ondo', colour: '--issuer-ondo' },
  { match: 'backpack', colour: '--issuer-backpack' },
];

/** Further issuers take these in order; any beyond them, and the `unknown` issuer, are grey. */
const FURTHER = ['--issuer-4', '--issuer-5', '--issuer-6'] as const;
const UNKNOWN = '--issuer-unknown';

/** The position of a known issuer in the fixed order, or null for any other. */
export function knownRank(issuer: IssuerLike): number | null {
  const text = `${issuer.id} ${issuer.name ?? ''}`.toLowerCase();
  const i = KNOWN.findIndex((k) => text.includes(k.match));
  return i < 0 ? null : i;
}

const isOther = (issuer: IssuerLike): boolean => issuer.id !== 'unknown' && knownRank(issuer) === null;

/** The CSS custom property of an issuer's colour. `indexAmongOthers` is its place in `otherIssuerOrder`. */
export function issuerColour(issuer: IssuerLike, indexAmongOthers: number): string {
  if (issuer.id === 'unknown') return UNKNOWN;
  const rank = knownRank(issuer);
  if (rank !== null) return KNOWN[rank]!.colour;
  return FURTHER[indexAmongOthers] ?? UNKNOWN;
}

/** The further issuers (neither known nor `unknown`) in colour order: most companies first, then id. */
export function otherIssuerOrder(companies: ReadonlyArray<{ issuers: IssuerLike[] }>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const c of companies) for (const i of c.issuers) if (isOther(i)) counts.set(i.id, (counts.get(i.id) ?? 0) + 1);
  const ids = [...counts.keys()].sort((a, b) => counts.get(b)! - counts.get(a)! || (a < b ? -1 : a > b ? 1 : 0));
  return new Map(ids.map((id, i) => [id, i]));
}

/** A company's issuers in display order: the known ones in their fixed order, then the others in colour order. */
export function orderIssuers<T extends IssuerLike>(issuers: T[], others: Map<string, number>): T[] {
  const place = (i: T): number => knownRank(i) ?? (i.id === 'unknown' ? 1e9 : KNOWN.length + (others.get(i.id) ?? 1e6));
  return [...issuers].sort((a, b) => place(a) - place(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
