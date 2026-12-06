import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { SOURCE, sourceLine } from '../cards/Figure.js';
import { count, NA } from '../format.js';
import type { View } from '../state/url.js';
import { sortRows, type Column } from './columns.js';
import './table.css';

/** Every body row is this tall (table.css holds the same number), so the window is arithmetic. */
export const ROW_HEIGHT = 30;
/** Rows kept in the document above and below the ones in view. */
const OVERSCAN = 20;
/** The scroll area's height when it cannot be measured (no layout, as in tests). */
const FALLBACK_HEIGHT = 600;

/**
 * The rows to render: those in view plus `overscan` above and below, as [start, end). The offset is
 * clamped to the last full screen, so a list that shrank under a scrolled view never leaves an empty window.
 */
export function visibleRange(scrollTop: number, viewportHeight: number, rowHeight: number, count: number, overscan: number): { start: number; end: number } {
  const top = Math.min(Math.max(0, scrollTop), Math.max(0, count * rowHeight - viewportHeight));
  const end = Math.min(count, Math.ceil((top + viewportHeight) / rowHeight) + overscan);
  const start = Math.min(end, Math.max(0, Math.floor(top / rowHeight) - overscan));
  return { start, end };
}

/** The scroll area's height, followed as it resizes; `fixed` overrides it. */
function useViewportHeight(ref: RefObject<HTMLElement | null>, fixed: number | undefined): number {
  const [height, setHeight] = useState(FALLBACK_HEIGHT);
  useLayoutEffect(() => {
    const el = ref.current;
    if (fixed !== undefined || el === null) return;
    const read = (): void => {
      if (el.clientHeight > 0) setHeight(el.clientHeight);
    };
    read();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', read);
      return () => window.removeEventListener('resize', read);
    }
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, fixed]);
  return fixed ?? height;
}

export interface DataTableProps<T> {
  /** Names the table in its caption: "Asteroids: 1,912 of 7,104". */
  label: string;
  columns: Column<T>[];
  /** The rows after filtering, in any order. */
  rows: T[];
  /** How many rows the tab has before filtering. */
  total: number;
  rowKey: (r: T) => string;
  /** The sort shown; null or an unknown column sorts by the first column ascending. */
  sort: View['sort'];
  onSort: (s: NonNullable<View['sort']>) => void;
  onOpen: (r: T) => void;
  now: number;
  /**
   * The time of the file the figures come from, said with each column's source as a cell's title; a function when
   * it differs by row and column (a memecoin figure a body of system.json overwrote).
   */
  at: number | null | ((row: T, col: Column<T>) => number | null);
  /** Said when no row is left. */
  empty: string;
  /** The scroll area's height in pixels; measured when left out. */
  viewportHeight?: number;
}

/** A value shown as it is: a count with separators, text as text, a missing value as NA. */
const textOf = (v: string | number | null): string => (v === null ? NA : typeof v === 'number' ? count(v) : v);

const UP = '\u25B2';
const DOWN = '\u25BC';

/** A sortable table that keeps only a window of its rows in the document. */
export function DataTable<T>(p: DataTableProps<T>) {
  const scroller = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const height = useViewportHeight(scroller, p.viewportHeight);

  const named = p.sort === null ? undefined : p.columns.find((c) => c.id === p.sort!.col);
  const active = named ?? p.columns[0]!;
  const desc = named !== undefined && p.sort !== null ? p.sort.desc : false;

  const { rows, rowKey, now } = p;
  const sorted = useMemo(() => sortRows(rows, active, desc, now, rowKey), [rows, active, desc, now, rowKey]);

  // The table is one tab stop (a roving tabindex): the row last focused, while it is in the list and in the
  // window; otherwise the first row in view. The arrow, Home, End and page keys move between rows.
  const [focusKey, setFocusKey] = useState<string | null>(null);
  // A row the keys moved to, focused once it is rendered.
  const pendingFocus = useRef<string | null>(null);

  // A new order starts at the top, and so does the tab stop.
  useEffect(() => {
    if (scroller.current !== null) scroller.current.scrollTop = 0;
    setScrollTop(0);
    setFocusKey(null);
  }, [active, desc]);

  // A cell's title: the column's own, else its source and the age of the file its figure came from.
  const { at } = p;
  const titleOf = (c: Column<T>, r: T): string | undefined => {
    const own = c.title?.(r);
    if (own !== undefined || c.source === undefined) return own;
    return sourceLine(SOURCE[c.source], typeof at === 'function' ? at(r, c) : at, now);
  };

  const { start, end } = visibleRange(scrollTop, height, ROW_HEIGHT, sorted.length, OVERSCAN);
  const span = p.columns.length;

  const focusIndex = useMemo(() => (focusKey === null ? -1 : sorted.findIndex((r) => rowKey(r) === focusKey)), [sorted, rowKey, focusKey]);
  const firstInView = Math.min(end - 1, Math.max(start, Math.floor(scrollTop / ROW_HEIGHT)));
  const tabStop = focusIndex >= start && focusIndex < end ? focusIndex : firstInView;

  useLayoutEffect(() => {
    const k = pendingFocus.current;
    const el = scroller.current;
    if (k === null || el === null) return;
    const row = [...el.querySelectorAll<HTMLElement>('tr[data-key]')].find((r) => r.getAttribute('data-key') === k);
    if (row === undefined) return;
    pendingFocus.current = null;
    // The arithmetic above put the row in the window; this puts it exactly in view, clear of the sticky headings.
    const box = el.getBoundingClientRect();
    const at = row.getBoundingClientRect();
    const head = el.querySelector('thead')?.getBoundingClientRect().height ?? 0;
    if (at.top < box.top + head) el.scrollTop -= box.top + head - at.top;
    else if (at.bottom > box.bottom) el.scrollTop += at.bottom - box.bottom;
    row.focus({ preventScroll: true });
  });

  /** Moves the focus to row `i` of the sorted list, scrolling the window to it first when it is not rendered. */
  const moveTo = (i: number): void => {
    const target = sorted[i];
    if (target === undefined) return;
    const top = i * ROW_HEIGHT;
    let next = scroller.current?.scrollTop ?? scrollTop;
    if (top < next) next = top;
    else if (top + ROW_HEIGHT > next + height) next = top + ROW_HEIGHT - height;
    if (next !== scrollTop) {
      if (scroller.current !== null) scroller.current.scrollTop = next;
      setScrollTop(next);
    }
    const k = rowKey(target);
    pendingFocus.current = k;
    setFocusKey(k);
  };

  const sortBy = (c: Column<T>): void => p.onSort({ col: c.id, desc: c === active ? !desc : (c.defaultDesc ?? false) });

  const onKeyDown = (e: KeyboardEvent, r: T, i: number): void => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      p.onOpen(r);
      return;
    }
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const page = Math.max(1, Math.floor(height / ROW_HEIGHT));
    const last = sorted.length - 1;
    const to: Record<string, number> = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: last, PageDown: i + page, PageUp: i - page };
    if (!Object.hasOwn(to, e.key)) return;
    e.preventDefault();
    moveTo(Math.min(last, Math.max(0, to[e.key]!)));
  };

  return (
    <div className="table-scroll" ref={scroller} onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}>
      <table className="data-table" aria-rowcount={sorted.length + 1}>
        <caption>
          {p.label}: {count(sorted.length)} of {count(p.total)}
        </caption>
        <colgroup>
          {p.columns.map((c) => (
            <col key={c.id} className={`col-${c.id}`} />
          ))}
        </colgroup>
        <thead>
          <tr aria-rowindex={1}>
            {p.columns.map((c) => (
              <th key={c.id} scope="col" className={c.numeric ? 'num' : undefined} aria-sort={c === active ? (desc ? 'descending' : 'ascending') : undefined}>
                <button type="button" onClick={() => sortBy(c)}>
                  {c.heading}
                  <span className="sort-mark" aria-hidden="true">
                    {c === active ? (desc ? DOWN : UP) : ''}
                  </span>
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {start > 0 && (
            <tr className="spacer" aria-hidden="true" style={{ height: start * ROW_HEIGHT }}>
              <td colSpan={span} />
            </tr>
          )}
          {sorted.slice(start, end).map((r, i) => {
            const k = rowKey(r);
            const index = start + i;
            return (
              <tr
                key={k}
                data-key={k}
                className="row"
                tabIndex={index === tabStop ? 0 : -1}
                aria-rowindex={index + 2}
                onClick={() => p.onOpen(r)}
                onFocus={() => setFocusKey(k)}
                onKeyDown={(e) => onKeyDown(e, r, index)}
              >
                {p.columns.map((c) => (
                  <td key={c.id} className={c.numeric ? 'num' : undefined} title={titleOf(c, r)}>
                    {c.cell !== undefined ? c.cell(r, now) : textOf(c.value(r, now))}
                  </td>
                ))}
              </tr>
            );
          })}
          {end < sorted.length && (
            <tr className="spacer" aria-hidden="true" style={{ height: (sorted.length - end) * ROW_HEIGHT }}>
              <td colSpan={span} />
            </tr>
          )}
          {sorted.length === 0 && (
            <tr className="empty">
              <td colSpan={span}>{p.empty}</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
