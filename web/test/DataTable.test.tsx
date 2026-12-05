import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DataTable, visibleRange } from '../src/table/DataTable.js';
import type { Column } from '../src/table/columns.js';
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
      <DataTable label="Asteroids" columns={COLUMNS} rows={items(1912)} total={7104} rowKey={(r) => r.id} sort={null} onSort={() => {}} onOpen={() => {}} now={0} empty="x" viewportHeight={300} />,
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
      <DataTable label="Things" columns={COLUMNS} rows={items(3)} total={3} rowKey={(r) => r.id} sort={{ col: 'size', desc: true }} onSort={onSort} onOpen={() => {}} now={0} empty="x" viewportHeight={600} />,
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
