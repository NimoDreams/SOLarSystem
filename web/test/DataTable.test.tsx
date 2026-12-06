import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DataTable, visibleRange } from '../src/table/DataTable.js';
import type { Column } from '../src/table/columns.js';
import { SOURCE, sourceLine } from '../src/cards/Figure.js';
import { readChunk } from '../src/data/validate.js';
import { chunk, row } from './data-fixtures.js';

afterEach(cleanup);

interface Item {
  id: string;
  name: string;
  size: number | null;
}

const COLUMNS: Column<Item>[] = [
  { id: 'name', heading: 'Name', numeric: false, value: (r) => r.name },
  { id: 'size', heading: 'Size', numeric: true, value: (r) => r.size, defaultDesc: true },
];

const items = (n: number): Item[] => Array.from({ length: n }, (_, i) => ({ id: `r${i}`, name: `Row ${i}`, size: i }));

function table(o: { rows?: Item[]; sort?: { col: string; desc: boolean } | null; onSort?: () => void; onOpen?: (r: Item) => void; viewportHeight?: number } = {}) {
  return render(
    <DataTable
      label="Things"
      columns={COLUMNS}
      rows={o.rows ?? items(3)}
      total={(o.rows ?? items(3)).length}
      rowKey={(r) => r.id}
      sort={o.sort ?? { col: 'name', desc: false }}
      onSort={o.onSort ?? (() => {})}
      onOpen={o.onOpen ?? (() => {})}
      now={0}
      at={null}
      empty="Nothing matches these filters."
      viewportHeight={o.viewportHeight ?? 600}
    />,
  );
}

const bodyRows = (): HTMLElement[] => screen.getAllByRole('row').filter((r) => r.getAttribute('data-key') !== null);

describe('visibleRange', () => {
  it('covers the rows in view plus the overscan, clamped to the list', () => {
    expect(visibleRange(0, 600, 30, 20000, 20)).toEqual({ start: 0, end: 40 });
    expect(visibleRange(3000, 600, 30, 20000, 20)).toEqual({ start: 80, end: 140 });
    // At the end, the window holds the last screen and its overscan.
    expect(visibleRange(30 * 19990, 600, 30, 20000, 20)).toEqual({ start: 19960, end: 20000 });
  });

  it('a scroll offset past the end (the list shrank) still shows the last rows', () => {
    expect(visibleRange(1_000_000, 600, 30, 10, 20)).toEqual({ start: 0, end: 10 });
    expect(visibleRange(1_000_000, 600, 30, 100, 20)).toEqual({ start: 60, end: 100 });
    expect(visibleRange(0, 600, 30, 5, 20)).toEqual({ start: 0, end: 5 });
    expect(visibleRange(-50, 600, 30, 0, 20)).toEqual({ start: 0, end: 0 });
  });
});

describe('DataTable', () => {
  it('renders a decoded name that looks like markup as text, creating no element', () => {
    const name = readChunk(chunk([row({ name: '&lt;img src=x onerror=alert(1)&gt;' })]))!.rows[0]!.name!;
    expect(name).toBe('<img src=x onerror=alert(1)>');
    const { container } = table({ rows: [{ id: 'a', name, size: 1 }] });
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText(name)).toBeTruthy();
  });

  it('a numeric cell carries its source and age as its title; a column with its own title keeps it', () => {
    const columns: Column<Item>[] = [
      { id: 'name', heading: 'Name', numeric: false, value: (r) => r.name, title: (r) => `Full ${r.name}` },
      { id: 'size', heading: 'Size', numeric: true, value: (r) => r.size, source: 'pools' },
      { id: 'plain', heading: 'Plain', numeric: false, value: (r) => r.name },
    ];
    const at = 1796529600;
    const now = at + 720;
    const draw = (when: number | null) =>
      render(
        <DataTable label="Things" columns={columns} rows={items(1)} total={1} rowKey={(r) => r.id} sort={null} onSort={() => {}} onOpen={() => {}} now={now} at={when} empty="x" viewportHeight={600} />,
      );
    draw(at);
    const [name, size, plain] = [...bodyRows()[0]!.querySelectorAll('td')];
    expect(name!.getAttribute('title')).toBe('Full Row 0');
    expect(size!.getAttribute('title')).toBe(sourceLine(SOURCE.pools, at, now));
    expect(size!.getAttribute('title')).toContain('12 min ago.');
    expect(plain!.hasAttribute('title')).toBe(false);
    cleanup();
    draw(null);
    expect(bodyRows()[0]!.querySelectorAll('td')[1]!.getAttribute('title')).toBe(`Source: ${SOURCE.pools}. Time not recorded.`);
  });

  it('a cell\'s time can depend on its row and column', () => {
    const columns: Column<Item>[] = [
      { id: 'name', heading: 'Name', numeric: false, value: (r) => r.name, source: 'recorded' },
      { id: 'size', heading: 'Size', numeric: true, value: (r) => r.size, source: 'pools' },
    ];
    const at = (r: Item, c: Column<Item>): number | null => (r.id === 'r1' && c.id === 'size' ? 600 : r.id === 'r2' ? null : 0);
    render(<DataTable label="Things" columns={columns} rows={items(3)} total={3} rowKey={(r) => r.id} sort={null} onSort={() => {}} onOpen={() => {}} now={900} at={at} empty="x" viewportHeight={600} />);
    const titles = bodyRows().map((r) => [...r.querySelectorAll('td')].map((td) => td.getAttribute('title')));
    expect(titles).toEqual([
      [sourceLine(SOURCE.recorded, 0, 900), sourceLine(SOURCE.pools, 0, 900)],
      [sourceLine(SOURCE.recorded, 0, 900), sourceLine(SOURCE.pools, 600, 900)],
      [sourceLine(SOURCE.recorded, null, 900), sourceLine(SOURCE.pools, null, 900)],
    ]);
  });

  it('renders at most a window of rows out of 20,000', () => {
    const { container } = table({ rows: items(20000) });
    const rendered = bodyRows();
    expect(rendered.length).toBeGreaterThan(0);
    expect(rendered.length).toBeLessThanOrEqual(Math.ceil(600 / 30) + 40);
    // Spacers keep the full height, so the scrollbar is the whole list's.
    const spacers = [...container.querySelectorAll('tr.spacer')] as HTMLElement[];
    const total = spacers.reduce((h, s) => h + parseFloat(s.style.height || '0'), 0);
    expect(total + rendered.length * 30).toBe(20000 * 30);
    expect(screen.getByRole('table').getAttribute('aria-rowcount')).toBe('20001');
  });

  it('scrolling moves the window', () => {
    const { container } = table({ rows: items(20000), sort: { col: 'size', desc: false } });
    const scroller = container.querySelector('.table-scroll') as HTMLElement;
    Object.defineProperty(scroller, 'scrollTop', { value: 30 * 1000, configurable: true });
    fireEvent.scroll(scroller);
    const keys = bodyRows().map((r) => r.getAttribute('data-key'));
    expect(keys).toContain('r1000');
    expect(keys).not.toContain('r0');
  });

  it('has a caption with the label and the counts', () => {
    render(
      <DataTable label="Asteroids" columns={COLUMNS} rows={items(1912)} total={7104} rowKey={(r) => r.id} sort={null} onSort={() => {}} onOpen={() => {}} now={0} at={null} empty="x" viewportHeight={300} />,
    );
    expect(screen.getByRole('table').querySelector('caption')!.textContent).toBe('Asteroids: 1,912 of 7,104');
  });

  it('clicking a heading sorts, clicking again reverses, and aria-sort follows', () => {
    const onSort = vi.fn();
    const { rerender } = table({ onSort, sort: { col: 'name', desc: false } });
    const name = screen.getByRole('columnheader', { name: /Name/ });
    const size = screen.getByRole('columnheader', { name: /Size/ });
    expect(name.getAttribute('aria-sort')).toBe('ascending');
    expect(size.hasAttribute('aria-sort')).toBe(false);
    fireEvent.click(within(name).getByRole('button'));
    expect(onSort).toHaveBeenLastCalledWith({ col: 'name', desc: true });
    // A new column starts in its own direction: numbers biggest first.
    fireEvent.click(within(size).getByRole('button'));
    expect(onSort).toHaveBeenLastCalledWith({ col: 'size', desc: true });
    rerender(
      <DataTable label="Things" columns={COLUMNS} rows={items(3)} total={3} rowKey={(r) => r.id} sort={{ col: 'size', desc: true }} onSort={onSort} onOpen={() => {}} now={0} at={null} empty="x" viewportHeight={600} />,
    );
    expect(screen.getByRole('columnheader', { name: /Size/ }).getAttribute('aria-sort')).toBe('descending');
    expect(bodyRows().map((r) => r.getAttribute('data-key'))).toEqual(['r2', 'r1', 'r0']);
    fireEvent.click(within(screen.getByRole('columnheader', { name: /Size/ })).getByRole('button'));
    expect(onSort).toHaveBeenLastCalledWith({ col: 'size', desc: false });
  });

  it('a null sort uses the first column ascending, and an unknown column too', () => {
    table({ sort: { col: 'gone', desc: true } });
    expect(screen.getByRole('columnheader', { name: /Name/ }).getAttribute('aria-sort')).toBe('ascending');
  });

  it('a row opens with a click, Enter or Space', () => {
    const onOpen = vi.fn();
    table({ onOpen });
    const [first, second, third] = bodyRows();
    expect(first!.tabIndex).toBe(0);
    fireEvent.click(first!);
    fireEvent.keyDown(second!, { key: 'Enter' });
    fireEvent.keyDown(third!, { key: ' ' });
    fireEvent.keyDown(third!, { key: 'a' });
    expect(onOpen.mock.calls.map(([r]) => (r as Item).id)).toEqual(['r0', 'r1', 'r2']);
  });

  it('says so when no row matches', () => {
    table({ rows: [] });
    expect(screen.getByText('Nothing matches these filters.')).toBeTruthy();
  });

  it('numbers are right-aligned cells and text is not', () => {
    table();
    const cells = bodyRows()[0]!.querySelectorAll('td');
    expect(cells[0]!.classList.contains('num')).toBe(false);
    expect(cells[1]!.classList.contains('num')).toBe(true);
  });

  it('a hostile name renders as text: no element is created from it', () => {
    const hostile = '<img src=x onerror=1>';
    const { container } = table({ rows: [{ id: 'h', name: hostile, size: 1 }] });
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText(hostile)).toBeTruthy();
  });
});

describe('DataTable from the keyboard', () => {
  const element = (rows: Item[], sort: { col: string; desc: boolean } = { col: 'size', desc: false }, onOpen: (r: Item) => void = () => {}) => (
    <DataTable
      label="Things"
      columns={COLUMNS}
      rows={rows}
      total={rows.length}
      rowKey={(r) => r.id}
      sort={sort}
      onSort={() => {}}
      onOpen={onOpen}
      now={0}
      at={null}
      empty="Nothing matches these filters."
      viewportHeight={600}
    />
  );
  const tabStops = (): string[] => bodyRows().filter((r) => r.tabIndex === 0).map((r) => r.getAttribute('data-key')!);
  const focused = (): string | null => document.activeElement?.getAttribute('data-key') ?? null;
  const press = (key: string): void => {
    fireEvent.keyDown(document.activeElement!, { key });
  };

  it('is a single tab stop: one row is tabbable, the rest are not', () => {
    render(element(items(100)));
    expect(tabStops()).toEqual(['r0']);
    expect(bodyRows().filter((r) => r.tabIndex === -1)).toHaveLength(bodyRows().length - 1);
  });

  it('arrows, Home, End and the page keys move the focus between rows, bringing far rows into the window', () => {
    render(element(items(20000)));
    bodyRows()[0]!.focus();
    press('ArrowDown');
    expect(focused()).toBe('r1');
    expect(tabStops()).toEqual(['r1']);
    press('ArrowUp');
    press('ArrowUp');
    expect(focused()).toBe('r0');
    // A viewport of 600 px holds 20 rows.
    press('PageDown');
    expect(focused()).toBe('r20');
    press('PageUp');
    expect(focused()).toBe('r0');
    press('End');
    expect(focused()).toBe('r19999');
    expect(tabStops()).toEqual(['r19999']);
    press('ArrowDown');
    expect(focused()).toBe('r19999');
    press('PageUp');
    expect(focused()).toBe('r19979');
    press('Home');
    expect(focused()).toBe('r0');
    expect(tabStops()).toEqual(['r0']);
  });

  it('Enter and Space open the focused row', () => {
    const onOpen = vi.fn();
    render(element(items(10), undefined, onOpen));
    bodyRows()[0]!.focus();
    press('ArrowDown');
    press('Enter');
    press('ArrowDown');
    press(' ');
    expect(onOpen.mock.calls.map((c) => (c[0] as Item).id)).toEqual(['r1', 'r2']);
  });

  it('keeps the tab stop on its row through a refresh, and puts it on the first row when the row goes or the order changes', () => {
    const { rerender } = render(element(items(100)));
    bodyRows()[0]!.focus();
    press('ArrowDown');
    press('ArrowDown');
    expect(tabStops()).toEqual(['r2']);
    // The same rows again (a poll): the tab stop stays.
    rerender(element(items(100)));
    expect(tabStops()).toEqual(['r2']);
    // The row is gone: the first row.
    rerender(element(items(100).filter((r) => r.id !== 'r2')));
    expect(tabStops()).toEqual(['r0']);
    act(() => bodyRows()[3]!.focus());
    expect(tabStops()).toEqual(['r4']);
    // A new order starts at the top, and so does the tab stop.
    rerender(element(items(100), { col: 'size', desc: true }));
    expect(tabStops()).toEqual(['r99']);
  });
});
