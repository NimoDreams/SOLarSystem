// Shared checks for the readers of published files (validate.ts). Pure; never throw.
import { cleanText, isSolanaAddress, TIER_CODES, type Tier } from '@solarsystem/shared';

export type Obj = Record<string, unknown>;

export const obj = (x: unknown): Obj | null => (typeof x === 'object' && x !== null && !Array.isArray(x) ? (x as Obj) : null);
export const list = (x: unknown): unknown[] | null => (Array.isArray(x) ? x : null);
export const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);
export const bool = (x: unknown): boolean | null => (typeof x === 'boolean' ? x : null);
const ENTITIES: Readonly<Record<string, string>> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&apos;': "'" };
/**
 * Clean text, with the HTML entities the API escapes names with decoded in one pass ("&amp;lt;" becomes "&lt;",
 * never "<"). The result is still untrusted and rendered only as React text. Not for company ids (see `companyId`).
 */
export const text = (x: unknown): string | null =>
  cleanText(x)?.replace(/&(?:amp|lt|gt|quot|#39|apos);/g, (e) => ENTITIES[e] ?? e) ?? null;
/** A file of version 1, as an object. */
export const file = (x: unknown): Obj | null => {
  const o = obj(x);
  return o !== null && o['version'] === 1 ? o : null;
};
/** Maps and drops the entries the mapper refuses. */
export const each = <T>(xs: unknown[], f: (x: unknown) => T | null): T[] => xs.map(f).filter((x): x is T => x !== null);

/** A company id is used as a key and a file name, so it must already be clean text; anything else is refused. */
export const companyId = (x: unknown): string | null => (typeof x === 'string' && cleanText(x, 200) === x ? x : null);
/** An address that may be absent: null stays null; anything else must be base58 or the entry is dropped. */
export const optionalAddress = (x: unknown): { ok: true; value: string | null } | { ok: false } =>
  x === null || x === undefined ? { ok: true, value: null } : isSolanaAddress(x) ? { ok: true, value: x } : { ok: false };
/** A content hash as the publisher writes it, so that a hash this site could never match is refused at once. */
export const hash = (x: unknown): string | null => (typeof x === 'string' && /^[0-9a-f]{16}$/.test(x) ? x : null);

const TIERS = Object.keys(TIER_CODES) as Tier[];
export const tier = (x: unknown): Tier | null => (TIERS.includes(x as Tier) ? (x as Tier) : null);
/** Tier counts: each must be a finite number, or the counts are refused. */
export function counts(x: unknown): Record<Tier, number> | null {
  const o = obj(x);
  if (o === null) return null;
  const out = {} as Record<Tier, number>;
  for (const t of TIERS) {
    const n = num(o[t]);
    if (n === null) return null;
    out[t] = n;
  }
  return out;
}
