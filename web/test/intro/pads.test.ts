import { describe, expect, it } from 'vitest';
import { CAPTION_A, CAPTION_B, FOLLOWED, PADS, SKIP_WORDS, TITLE } from '../../intro/pads.js';

describe('the intro pads and words', () => {
  it('the four pads, Raydium last, each a known colour and a safe file stem', () => {
    expect(PADS.map((p) => p.dex)).toEqual(['pump-fun', 'stonkfun', 'meteora-dbc', 'raydium']);
    expect(PADS.map((p) => p.name)).toEqual(['pump.fun', 'StonkFun', 'Meteora', 'Raydium']);
    for (const p of PADS) {
      expect(p.colour).toMatch(/^#[0-9a-f]{6}$/);
      expect(p.logo).toMatch(/^[a-z0-9-]+$/);
      expect(p.logo).toBe(p.dex);
    }
    expect(new Set(PADS.map((p) => p.colour)).size).toBe(4);
  });

  it('follows Super Inu from Raydium to Nvidia', () => {
    expect(FOLLOWED).toEqual({ mint: 'DEW9dSN6QpWyNthphCpMmAbZP1Q4cEKR9xQXAri98WDP', planet: 'nvidia', pad: 'raydium', name: 'Super Inu', launched: '21 Sep 2026' });
    expect(PADS.at(-1)?.dex).toBe(FOLLOWED.pad);
  });

  it('the words on screen are the approved ones and carry no figure but the launch date', () => {
    expect(CAPTION_A).toBe('Super Inu \u00b7 21 Sep 2026');
    expect(CAPTION_B).toBe("Launch drawn from CoinGecko's pool creation time. Live recording began in December.");
    expect(SKIP_WORDS).toBe('September \u2192 December');
    expect(TITLE).toBe('SOLarSystem');
    for (const words of [CAPTION_B, SKIP_WORDS, TITLE, ...PADS.map((p) => p.name)]) expect(words).not.toMatch(/\d/);
  });
});
