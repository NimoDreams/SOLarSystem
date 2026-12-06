// The line above a table that says where its figures come from and how old they are (design 6a). Every cell of a
// column has the same source and the same file time, so one line says it for the whole table.
import { asOf, momentAndAge, SOURCE } from '../cards/Figure.js';
import { useNow } from '../state/now.js';
import type { Column, Newer } from './columns.js';

/** "A", "A and B", "A, B and C". */
const listed = (words: readonly string[]): string => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);

/** What is newer than the file, said after its time; nothing when nothing is. */
function newerText(n: Newer | undefined, at: number | null, now: number): string[] {
  if (n === undefined || n.at === at || (n.headings.length === 0 && !n.unlisted)) return [];
  const time = n.at === null ? 'newer, of a time not recorded' : `as of ${momentAndAge(n.at, now)}`;
  if (n.headings.length === 0) return [`Every figure of a memecoin not yet in the full list is ${time}.`];
  const verb = n.headings.length === 1 ? 'is' : 'are';
  const also = n.unlisted ? ', and so is every figure of a memecoin not yet in the full list' : '';
  return [`For memecoins in the sky now, ${listed(n.headings)} ${verb} ${time}${also}.`];
}

/**
 * Each source with the headings it supplies, in column order, then the time of the file and its age; then, when a
 * body of system.json overwrote some figures with newer ones, which and when.
 */
export function tableSourceText(columns: ReadonlyArray<{ heading: string; source?: keyof typeof SOURCE }>, at: number | null, now: number, newer?: Newer | undefined): string {
  const bySource = new Map<keyof typeof SOURCE, string[]>();
  for (const c of columns) {
    if (c.source === undefined) continue;
    const headings = bySource.get(c.source) ?? [];
    headings.push(c.heading);
    bySource.set(c.source, headings);
  }
  const sources = [...bySource].map(([source, headings]) => `${listed(headings)}: ${SOURCE[source]}.`);
  return [...sources, asOf(at, now), ...newerText(newer, at, now)].join(' ');
}

export function TableSource(p: { columns: ReadonlyArray<Column<never>>; at: number | null; newer?: Newer | undefined }) {
  const now = useNow();
  return <p className="table-note table-source">{tableSourceText(p.columns, p.at, now, p.newer)}</p>;
}
