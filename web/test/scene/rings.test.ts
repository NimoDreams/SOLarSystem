import { describe, expect, it } from 'vitest';
import { issuerNote, issuerRing, outerRingRadius, reseatIssuerRing } from '../../src/scene/sky/rings.js';

describe('issuerRing (round-two design, 2)', () => {
  it('gives no ring for no issuers', () => {
    expect(issuerRing(20, 0)).toBeNull();
    expect(issuerRing(20, -1)).toBeNull();
    expect(issuerRing(20, Number.NaN)).toBeNull();
  });
  it('one ring, its inner edge 5 px out, as wide as the one-issuer ring was', () => {
    expect(issuerRing(20, 1)).toEqual({ radius: 25, width: 1.6 });
    expect(issuerRing(40, 1)!.width).toBeCloseTo(1.8, 9);
  });
  it('widens by 0.6 of that width for each issuer more, up to four', () => {
    expect(issuerRing(20, 3)!.width).toBeCloseTo(3.52, 9);
    expect(issuerRing(20, 4)!.width).toBeCloseTo(4.48, 9);
    // Six issuers: a ring no wider than four issuers'.
    expect(issuerRing(20, 6)!.width).toBe(issuerRing(20, 4)!.width);
    for (const n of [2, 3, 4, 6]) expect(issuerRing(20, n)!.radius).toBe(25);
  });
  it('round another planet, the same count of issuers gives the ring issuerRing gives there', () => {
    for (const n of [1, 2, 3, 4, 6]) {
      const at20 = issuerRing(20, n)!;
      expect(reseatIssuerRing(at20, 20, 44)).toEqual(issuerRing(44, n));
      expect(reseatIssuerRing(reseatIssuerRing(at20, 20, 44), 44, 20)).toEqual(at20);
    }
  });
  it('reaches from the centre to the ring’s outer edge, or to the body with no ring', () => {
    const place = { radius: 20 } as Parameters<typeof outerRingRadius>[0]['place'];
    expect(outerRingRadius({ place, rings: [] })).toBe(20);
    expect(outerRingRadius({ place, rings: [{ colour: '', issuer: '', ...issuerRing(20, 6)! }] })).toBeCloseTo(25 + 4.48, 9);
  });
});

describe('issuerNote', () => {
  it('names none, one, two and three issuers in full', () => {
    expect(issuerNote([])).toBe('');
    expect(issuerNote(['xStocks'])).toBe('Issued by xStocks');
    expect(issuerNote(['xStocks', 'Ondo'])).toBe('Issued by xStocks and Ondo');
    expect(issuerNote(['xStocks', 'Ondo', 'Backpack'])).toBe('Issued by xStocks, Ondo and Backpack');
  });
  it('four or more: the first three and how many more', () => {
    expect(issuerNote(['A', 'B', 'C', 'D'])).toBe('Issued by A, B, C and 1 more');
    expect(issuerNote(['A', 'B', 'C', 'D', 'E', 'F'])).toBe('Issued by A, B, C and 3 more');
  });
  it('drops empty names: only empties give no note', () => {
    expect(issuerNote(['', 'Ondo', ''])).toBe('Issued by Ondo');
    expect(issuerNote(['', ''])).toBe('');
  });
});
