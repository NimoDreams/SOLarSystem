// The one figure a memecoin shows for its size: CoinGecko's market cap, else its fully diluted value.
export const CAP_NOTE = "CoinGecko's market cap for this token, as of its deepest pool's last reading.";
export const FDV_NOTE = 'Fully diluted value: the price in its deepest pool times its total supply. A thin pool can make this large.';

export interface CapFigure {
  label: 'Market cap' | 'FDV';
  value: number | null;
  note: string | null;
}

/** The market cap when the row has one, else its FDV, else a missing market cap. Neither shapes the sky. */
export function capFigure(row: { marketCapUsd: number | null; fdvUsd: number | null }): CapFigure {
  if (row.marketCapUsd !== null) return { label: 'Market cap', value: row.marketCapUsd, note: CAP_NOTE };
  if (row.fdvUsd !== null) return { label: 'FDV', value: row.fdvUsd, note: FDV_NOTE };
  return { label: 'Market cap', value: null, note: null };
}
