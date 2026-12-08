// How numbers, times and names are written on the page. Every function writes NA for a value the data does not have.

export const NA = 'not available';

const has = (n: number | null): n is number => n !== null && Number.isFinite(n);

const fixed2 = (n: number): string => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const SCALES: ReadonlyArray<readonly [number, string]> = [
  [1e6, 'M'],
  [1e9, 'B'],
  [1e12, 'T'],
];
const TINY = 1e-12;
const TINY_TEXT = '0.000000000001';

/** US dollars: $0.0421, $181.23, $61,200, $1.23M, $5.37B, $4.20T. */
export function money(n: number | null): string {
  if (!has(n)) return NA;
  const sign = n < 0 ? '-' : '';
  let a = Math.abs(n);
  if (a === 0) return '$0';
  // Too small for any figure we print: said as a bound, never as $0.
  if (a < TINY) return n > 0 ? `under $${TINY_TEXT}` : '$0';
  if (a < 1) {
    // Below a dollar: three significant figures, trailing zeros dropped, never an exponent.
    const rounded = Number(a.toPrecision(3));
    if (rounded < 1) return `${sign}$${rounded.toFixed(2 - Math.floor(Math.log10(rounded))).replace(/0+$/, '').replace(/\.$/, '')}`;
    a = rounded;
  }
  // Each format is chosen by the value after rounding to it, so $999.996 is $1,000, not $1,000.00.
  const cents = Math.round(a * 100) / 100;
  if (cents < 1000) return `${sign}$${fixed2(cents)}`;
  const dollars = Math.round(a);
  if (dollars < 1e6) return `${sign}$${dollars.toLocaleString('en-US')}`;
  for (const [scale, unit] of SCALES) {
    const r = Math.round((a / scale) * 100) / 100;
    if (r < 1000 || unit === 'T') return `${sign}$${fixed2(r)}${unit}`;
  }
  return NA;
}

/** A percent rounded as it is written, so a tiny loss is 0, never -0. */
const hundredths = (n: number): number => Math.round(n * 100) / 100;

/** A change in percent with its sign: +1.63%, -0.66%. */
export function percent(n: number | null): string {
  if (!has(n)) return NA;
  const r = hundredths(n);
  if (r === 0) return '0.00%';
  return `${r > 0 ? '+' : '-'}${fixed2(Math.abs(r))}%`;
}

/**
 * The mark before a change, so a rise and a fall differ by more than colour: an up triangle, a down triangle, or
 * nothing where `percent` writes no change (0.00%) or no figure.
 */
export function changeMark(n: number | null): '' | '\u25B2' | '\u25BC' {
  if (!has(n)) return '';
  const r = hundredths(n);
  return r > 0 ? '\u25B2' : r < 0 ? '\u25BC' : '';
}

/** How long ago `from` was, in the largest whole unit: 4 min, 3 h, 12 d. Both in Unix seconds. */
export function age(from: number | null, now: number): string {
  if (!has(from)) return NA;
  const s = Math.max(0, now - from);
  if (s < 60) return 'under 1 min';
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86400) return `${Math.floor(s / 3600)} h`;
  return `${Math.floor(s / 86400)} d`;
}

/** The months as dates on screen name them. */
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n: number): string => String(n).padStart(2, '0');

/** A moment in UTC: 2 Dec 14:00 UTC. */
export function when(t: number | null): string {
  if (!has(t)) return NA;
  const d = new Date(t * 1000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}

export function count(n: number | null): string {
  return has(n) ? n.toLocaleString('en-US') : NA;
}

/** An interval from a schedule in seconds, as a phrase: each minute, every 30 minutes, every 6 hours. */
export function every(sec: number): string {
  const [n, unit] = sec % 3600 === 0 ? [sec / 3600, 'hour'] : [Math.round(sec / 60), 'minute'];
  return n === 1 ? `each ${unit}` : `every ${n} ${unit}s`;
}

/** The first 4 characters, an ellipsis and the last 4. */
export function shortAddress(a: string): string {
  return a.length <= 9 ? a : `${a.slice(0, 4)}\u2026${a.slice(-4)}`;
}

/** What a memecoin is called: its name, else its symbol, else its shortened mint. */
export function coinLabel(row: { name: string | null; symbol: string | null; mint: string }): string {
  return row.name ?? row.symbol ?? shortAddress(row.mint);
}
