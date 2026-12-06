// Search (design section 6, "Search"): companies by name or ticker, memecoins by name, symbol or mint. A pure index
// over what is already loaded; the query is text, never a pattern: no regular expression is built from it.
import { cleanText, isSolanaAddress } from '@solarsystem/shared';
import type { CoinView, CompanyView } from '../data/merge.js';
import { coinLabel } from '../format.js';
import { companyLabel, planetLabel } from '../table/columns.js';

export const SEARCH = { maxResults: 8, maxQuery: 64, minChars: 2 } as const;

/** Best first on a tie of rank. */
export type SearchKind = 'planet' | 'star' | 'moon' | 'asteroid' | 'dust' | 'faded';

export interface SearchEntry {
  kind: SearchKind;
  companyId: string;
  /** The coin's mint; null for a company. */
  mint: string | null;
  title: string;
  sub: string;
}

/** Opaque to callers: the entries with their lower-cased keys. */
export interface SearchIndex {
  readonly size: number;
}

const KIND_ORDER: Readonly<Record<SearchKind, number>> = { planet: 0, star: 1, moon: 2, asteroid: 3, dust: 4, faded: 5 };
/** Below this many characters the start of a mint is not looked at. */
const MINT_PREFIX_MIN = 4;
const NO_RANK = 7;
/** Where a new word starts in a name: after anything that is not a letter or a digit. */
const WORD_BREAK = /[^\p{L}\p{N}]/u;

interface Item {
  entry: SearchEntry;
  symbol: string;
  name: string;
  /** Where each word of `name` after the first starts. */
  wordStarts: number[];
  /** Liquidity for a coin, weight for a planet; the larger first on a tie. */
  size: number;
  order: number;
  id: string;
}

interface Index extends SearchIndex {
  items: Item[];
}

const lower = (s: string | null): string => (s === null ? '' : s.toLowerCase());
const finite = (n: number | null): number => (n !== null && Number.isFinite(n) ? n : -Infinity);

function wordStarts(name: string): number[] {
  const starts: number[] = [];
  for (let i = 1; i < name.length; i += 1) if (WORD_BREAK.test(name[i - 1]!) && !WORD_BREAK.test(name[i]!)) starts.push(i);
  return starts;
}

function item(entry: SearchEntry, symbol: string | null, name: string | null, size: number | null): Item {
  const n = lower(name);
  return {
    entry,
    symbol: lower(symbol),
    name: n,
    wordStarts: wordStarts(n),
    size: finite(size),
    order: KIND_ORDER[entry.kind],
    id: `${entry.companyId}|${entry.mint ?? ''}`,
  };
}

/** Built once per data version: every company, and every memecoin row (a mint under two companies is two rows). */
export function buildIndex(companies: ReadonlyArray<CompanyView>, coins: ReadonlyArray<CoinView>): SearchIndex {
  const byId = new Map(companies.map((c) => [c.id, c]));
  const items: Item[] = [];
  for (const c of companies) {
    const kind: SearchKind = c.kind === 'planet' ? 'planet' : 'star';
    const what = kind === 'planet' ? 'Planet' : 'Star';
    const sub = c.symbol === null ? what : `${c.symbol.toUpperCase()} · ${what}`;
    items.push(item({ kind, companyId: c.id, mint: null, title: companyLabel(c), sub }, c.symbol, c.name, c.weight));
  }
  for (const r of coins) {
    const p = byId.get(r.companyId);
    const on = p === undefined ? r.companyId : planetLabel(p);
    items.push(item({ kind: r.tier, companyId: r.companyId, mint: r.mint, title: coinLabel(r), sub: `${r.tier} on ${on}` }, r.symbol, r.name, r.liquidityUsd));
  }
  const index: Index = { size: items.length, items };
  return index;
}

/** The rank of an item for a query (0 is best), NO_RANK when it does not match. `q` is lower-cased, `raw` is not. */
function rank(it: Item, q: string, raw: string, short: boolean, mint: boolean): number {
  if (short) return it.symbol === q ? 1 : NO_RANK;
  const m = it.entry.mint;
  if (mint && m === raw) return 0;
  if (it.symbol === q) return 1;
  if (it.symbol.startsWith(q)) return 2;
  if (it.name.startsWith(q)) return 3;
  if (it.wordStarts.some((i) => it.name.startsWith(q, i))) return 4;
  if (it.name.includes(q)) return 5;
  if (m !== null && raw.length >= MINT_PREFIX_MIN && m.startsWith(raw)) return 6;
  return NO_RANK;
}

/** Negative when `a` comes before `b`. */
function compare(ra: number, a: Item, rb: number, b: Item): number {
  if (ra !== rb) return ra - rb;
  if (a.order !== b.order) return a.order - b.order;
  if (a.size !== b.size) return a.size > b.size ? -1 : 1;
  if (a.entry.title !== b.entry.title) return a.entry.title < b.entry.title ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** The best `limit` entries for a query, best first. One pass over the index; nothing for an empty query. */
export function search(index: SearchIndex, query: string, limit: number = SEARCH.maxResults): SearchEntry[] {
  const raw = cleanText(query, SEARCH.maxQuery) ?? '';
  if (raw === '' || limit <= 0) return [];
  const q = raw.toLowerCase();
  const short = [...raw].length < SEARCH.minChars;
  const mint = isSolanaAddress(raw);
  const best: Array<{ r: number; it: Item }> = [];
  for (const it of (index as Index).items) {
    const r = rank(it, q, raw, short, mint);
    if (r === NO_RANK) continue;
    if (best.length === limit && compare(r, it, best[limit - 1]!.r, best[limit - 1]!.it) >= 0) continue;
    let i = best.length;
    while (i > 0 && compare(r, it, best[i - 1]!.r, best[i - 1]!.it) < 0) i -= 1;
    best.splice(i, 0, { r, it });
    if (best.length > limit) best.pop();
  }
  return best.map((b) => b.it.entry);
}
