import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { SOURCE } from '../src/cards/Figure.js';
import { age, when } from '../src/format.js';
import { NowProvider } from '../src/state/now.js';
import { MOON_COLUMNS } from '../src/table/columns.js';
import { TableSource, tableSourceText } from '../src/table/TableSource.js';

afterEach(cleanup);

describe('the source line above a table', () => {
  it('groups headings by source and ends with the file time and its age', () => {
    expect(
      tableSourceText(
        [{ heading: 'Name' }, { heading: 'Liquidity', source: 'pools' }, { heading: '24h volume', source: 'pools' }, { heading: 'Moon since', source: 'recorded' }],
        1796529600,
        1796530320,
      ),
    ).toBe(`Liquidity and 24h volume: ${SOURCE.pools}. Moon since: ${SOURCE.recorded}. As of ${when(1796529600)}, ${age(1796529600, 1796530320)} ago.`);
  });

  it('lists three or more headings of one source with commas and a last "and"', () => {
    expect(tableSourceText([{ heading: 'A', source: 'recorded' }, { heading: 'B', source: 'markets' }, { heading: 'C', source: 'recorded' }, { heading: 'D', source: 'recorded' }], 0, 60)).toBe(
      `A, C and D: ${SOURCE.recorded}. B: ${SOURCE.markets}. As of ${when(0)}, ${age(0, 60)} ago.`,
    );
  });

  it('says the time is not recorded when there is none', () => {
    expect(tableSourceText([{ heading: 'Liquidity', source: 'pools' }], null, 0)).toMatch(/Time not recorded\.$/);
  });

  it('renders the sentence as one line of text, aged by the clock', () => {
    const { container } = render(
      <NowProvider value={1796530320}>
        <TableSource columns={MOON_COLUMNS} at={1796529600} />
      </NowProvider>,
    );
    const line = screen.getByText(new RegExp(`^Liquidity, 24h volume, 24h change, Age and Origin: ${SOURCE.pools}\\.`));
    expect(line.tagName).toBe('P');
    expect(line.textContent).toBe(tableSourceText(MOON_COLUMNS, 1796529600, 1796530320));
    expect(line.textContent).toContain('12 min ago.');
    expect(container.querySelector('[style]')).toBeNull();
  });
});
