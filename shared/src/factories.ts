/** The launchpads that mint memecoins on Solana: the CoinGecko dex id and the name shown for each. */
export const FACTORIES: ReadonlyArray<{ dex: string; name: string }> = [
  { dex: 'pump-fun', name: 'pump.fun' },
  { dex: 'stonkfun', name: 'StonkFun' },
  { dex: 'letsbonk-fun', name: 'LetsBonk' },
  { dex: 'raydium-launchlab', name: 'Raydium LaunchLab' },
  { dex: 'meteora-dbc', name: 'Meteora' },
];

/** The launchpad whose dex id is exactly `dex`, one of the five; null for anything else, whatever its type. */
export function launchpadNamed(dex: unknown): { dex: string; name: string } | null {
  if (typeof dex !== 'string') return null;
  return FACTORIES.find((f) => f.dex === dex) ?? null;
}
