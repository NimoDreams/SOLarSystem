// The four launchpads of the intro, the followed coin and every word the intro puts on screen (design 7.2, 7.4).
// Development only. No figure appears on screen but the launch date in CAPTION_A.

/** A launchpad: its id as the site knows it, its name, its colour and its logo's file stem under logos/. */
export interface Pad {
  dex: string;
  name: string;
  colour: string;
  logo: string;
}

// Pad colours. Proposal: the owner approves the four colours at the first review. They are chosen from general
// knowledge of each launchpad's look, not sampled from a page (the builder had no network); the owner corrects them.
export const PADS: ReadonlyArray<Pad> = [
  { dex: 'pump-fun', name: 'pump.fun', colour: '#53d88b', logo: 'pump-fun' }, // pump.fun's green
  { dex: 'stonkfun', name: 'StonkFun', colour: '#69aac1', logo: 'stonkfun' }, // the teal of StonkFun's own mark, read from its site by the owner
  { dex: 'meteora-dbc', name: 'Meteora', colour: '#f5772a', logo: 'meteora-dbc' }, // Meteora's warm orange
  { dex: 'raydium', name: 'Raydium', colour: '#8a6cf7', logo: 'raydium' }, // Raydium's violet (its cyan is the accent in commercial.ts)
];

/** The launch the intro follows: a labelled reconstruction from CoinGecko's pool creation time (design 7.2). */
export const FOLLOWED = {
  mint: 'DEW9dSN6QpWyNthphCpMmAbZP1Q4cEKR9xQXAri98WDP',
  planet: 'nvidia',
  pad: 'raydium',
  name: 'Super Inu',
  launched: '21 Sep 2026',
} as const;

/** The followed coin's image, <stem>.png under logos/, drawn above its rocket early in the climb when present. */
export const TOKEN_LOGO = 'super-inu';

/** Lower left through the climb. */
export const CAPTION_A = `${FOLLOWED.name} \u00b7 ${FOLLOWED.launched}`;
/** Small along the bottom through the climb. */
export const CAPTION_B = "Launch drawn from CoinGecko's pool creation time. Live recording began in December.";
/** Over the last shot. */
export const TITLE = 'SOLarSystem';
