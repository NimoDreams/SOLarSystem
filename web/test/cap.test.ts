import { describe, expect, it } from 'vitest';
import { capFigure, CAP_NOTE, FDV_NOTE } from '../src/cards/cap.js';

describe('capFigure', () => {
  it('shows the market cap when there is one, whatever the FDV', () => {
    expect(capFigure({ marketCapUsd: 5000, fdvUsd: 9000 })).toEqual({ label: 'Market cap', value: 5000, note: CAP_NOTE });
    expect(capFigure({ marketCapUsd: 5000, fdvUsd: null })).toEqual({ label: 'Market cap', value: 5000, note: CAP_NOTE });
  });
  it('shows the FDV when there is no market cap', () => {
    expect(capFigure({ marketCapUsd: null, fdvUsd: 9000 })).toEqual({ label: 'FDV', value: 9000, note: FDV_NOTE });
  });
  it('shows a missing market cap when there is neither', () => {
    expect(capFigure({ marketCapUsd: null, fdvUsd: null })).toEqual({ label: 'Market cap', value: null, note: null });
  });
  it('says the notes exactly', () => {
    expect(CAP_NOTE).toBe("CoinGecko's market cap for this token, as of its deepest pool's last reading.");
    expect(FDV_NOTE).toBe('Fully diluted value: the price in its deepest pool times its total supply. A thin pool can make this large.');
  });
});
