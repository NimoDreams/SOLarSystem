// The line above a table that says where its figures come from and how old they are (design 6a). Every cell of a
// column has the same source and the same file time, so one line says it for the whole table.
import { asOf, SOURCE } from '../cards/Figure.js';
import { useNow } from '../state/now.js';
import type { Column } from './columns.js';

/** "A", "A and B", "A, B and C". */
const listed = (words: readonly string[]): string => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);

/** Each source with the headings it supplies, in column order, then the time of the file and its age. */
export function tableSourceText(columns: ReadonlyArray<{ heading: string; source?: keyof typeof SOURCE }>, at: number | null, now: number): string {
  const bySource = new Map<keyof typeof SOURCE, string[]>();
  for (const c of columns) {
    if (c.source === undefined) continue;
    const headings = bySource.get(c.source) ?? [];
    headings.push(c.heading);
    bySource.set(c.source, headings);
  }
  const sources = [...bySource].map(([source, headings]) => `${listed(headings)}: ${SOURCE[source]}.`);
  return [...sources, asOf(at, now)].join(' ');
}

export function TableSource(p: { columns: ReadonlyArray<Column<never>>; at: number | null }) {
  const now = useNow();
  return <p className="table-note table-source">{tableSourceText(p.columns, p.at, now)}</p>;
}
