// How numbers, times and names are written on the page. Every function writes NA for a value the data does not have.

export const NA = 'not available';

const has = (n: number | null): n is number => n !== null && Number.isFinite(n);

const fixed2 = (n: number): string => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** US dollars: $0.0421, $181.23, $61,200, $1.23M, $5.37B, $4.20T. */
export function money(n: number | null): string {
  if (!has(n)) return NA;
  const sign = n < 0 ? '-' : '';
  const a = Math.abs(n);
  let body: string;
  if (a === 0) body = '0';
  else if (a >= 1e12) body = `${fixed2(a / 1e12)}T`;
  else if (a >= 1e9) body = `${fixed2(a / 1e9)}B`;
  else if (a >= 1e6) body = `${fixed2(a / 1e6)}M`;
  else if (a >= 1000) body = Math.round(a).toLocaleString('en-US');
  else if (a >= 1) body = fixed2(a);
  // Below a dollar: three significant figures, trailing zeros dropped, never an exponent.
  else body = a.toFixed(Math.min(20, 2 - Math.floor(Math.log10(a)))).replace(/0+$/, '').replace(/\.$/, '');
  return `${sign}$${body}`;
}

/** A change in percent with its sign: +1.63%, -0.66%. */
export function percent(n: number | null): string {
  if (!has(n)) return NA;
  if (n === 0) return '0.00%';
  return `${n > 0 ? '+' : '-'}${fixed2(Math.abs(n))}%`;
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

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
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
