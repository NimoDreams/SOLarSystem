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

  it('says which figures are newer, and when, only when some are and their time differs', () => {
    const cols = [{ heading: 'Liquidity', source: 'pools' as const }, { heading: '24h volume', source: 'pools' as const }];
    const plain = tableSourceText(cols, 0, 600);
    expect(tableSourceText(cols, 0, 600, undefined)).toBe(plain);
    expect(tableSourceText(cols, 0, 600, { headings: ['Liquidity'], unlisted: false, at: 0 })).toBe(plain);
    expect(tableSourceText(cols, 0, 600, { headings: [], unlisted: false, at: 300 })).toBe(plain);
    expect(tableSourceText(cols, 0, 600, { headings: ['Liquidity', '24h volume'], unlisted: false, at: 300 })).toBe(
      `${plain} For memecoins in the sky now, Liquidity and 24h volume are as of ${when(300)}, ${age(300, 600)} ago.`,
    );
    expect(tableSourceText(cols, 0, 600, { headings: [], unlisted: true, at: 300 })).toBe(`${plain} Every figure of a memecoin not yet in the full list is as of ${when(300)}, ${age(300, 600)} ago.`);
    expect(tableSourceText(cols, 0, 600, { headings: ['Liquidity'], unlisted: true, at: null })).toBe(
      `${plain} For memecoins in the sky now, Liquidity is newer, of a time not recorded, and so is every figure of a memecoin not yet in the full list.`,
    );
  });

  it('renders the sentence as one line of text, aged by the clock', () => {
    const { container } = render(
      <NowProvider value={1796530320}>
        <TableSource columns={MOON_COLUMNS} at={1796529600} />
      </NowProvider>,
    );
    const line = screen.getByText(new RegExp(`^Liquidity, 24h volume, Market cap, 24h change, Age and Origin: ${SOURCE.pools}\\.`));
    expect(line.tagName).toBe('P');
    expect(line.textContent).toBe(tableSourceText(MOON_COLUMNS, 1796529600, 1796530320));
    expect(line.textContent).toContain('12 min ago.');
    expect(container.querySelector('[style]')).toBeNull();
  });
});
