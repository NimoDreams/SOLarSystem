import { describe, expect, it } from 'vitest';
import { age, changeMark, coinLabel, count, every, money, NA, percent, shortAddress, when } from '../src/format.js';

const MINT = 'Xs3oZwbHvqis4NYcf4YKWmEia2eC84wSiVrcYcTqpH8';

describe('format', () => {
  it('money', () => {
    expect(money(null)).toBe(NA);
    expect(money(0)).toBe('$0');
    expect(money(61200)).toBe('$61,200');
    expect(money(1234567)).toBe('$1.23M');
    expect(money(5374648968)).toBe('$5.37B');
    expect(money(4.2e12)).toBe('$4.20T');
    expect(money(0.0421)).toBe('$0.0421');
    expect(money(181.234)).toBe('$181.23');
    expect(money(0.00000123)).toBe('$0.00000123');
    expect(money(Number.NaN)).toBe(NA);
  });

  it('money rounds before it chooses a format', () => {
    expect(money(999.996)).toBe('$1,000');
    expect(money(999.994)).toBe('$999.99');
    expect(money(999_999.6)).toBe('$1.00M');
    expect(money(999_996_000)).toBe('$1.00B');
    expect(money(0.99996)).toBe('$1.00');
  });

  it('a tiny positive amount is never $0', () => {
    expect(money(0.0000000012)).toBe('$0.0000000012');
    expect(money(1e-12)).toBe('$0.000000000001');
    expect(money(4e-13)).toBe('under $0.000000000001');
  });

  it('percent', () => {
    expect(percent(1.63)).toBe('+1.63%');
    expect(percent(-0.66)).toBe('-0.66%');
    expect(percent(0)).toBe('0.00%');
    expect(percent(-0.001)).toBe('0.00%');
    expect(percent(0.004)).toBe('0.00%');
    expect(percent(-0.006)).toBe('-0.01%');
    expect(percent(null)).toBe(NA);
  });

  it('changeMark: an up triangle for a rise, a down triangle for a fall, nothing where the figure shows no change', () => {
    expect(changeMark(1.2)).toBe('\u25B2');
    expect(changeMark(-0.4)).toBe('\u25BC');
    expect(changeMark(0)).toBe('');
    expect(changeMark(null)).toBe('');
    expect(changeMark(Number.NaN)).toBe('');
    expect(changeMark(Number.POSITIVE_INFINITY)).toBe('');
    // A change that the figure writes as 0.00% carries no mark, so the two never disagree.
    expect(changeMark(-0.001)).toBe('');
    expect(changeMark(0.004)).toBe('');
    expect(changeMark(-0.006)).toBe('\u25BC');
  });

  it('age', () => {
    expect(age(1000, 1000 + 240)).toBe('4 min');
    expect(age(0, 3 * 3600)).toBe('3 h');
    expect(age(0, 12 * 86400)).toBe('12 d');
    expect(age(null, 5)).toBe(NA);
    expect(age(100, 130)).toBe('under 1 min');
    // A clock behind the data never shows a negative age.
    expect(age(200, 100)).toBe('under 1 min');
  });

  it('when, in UTC', () => {
    expect(when(Date.UTC(2026, 11, 2, 14, 0, 30) / 1000)).toBe('2 Dec 14:00 UTC');
    expect(when(Date.UTC(2026, 0, 9, 3, 7) / 1000)).toBe('9 Jan 03:07 UTC');
    expect(when(null)).toBe(NA);
  });

  it('count', () => {
    expect(count(7104)).toBe('7,104');
    expect(count(0)).toBe('0');
    expect(count(null)).toBe(NA);
  });

  it('every, from a schedule in seconds', () => {
    expect(every(60)).toBe('each minute');
    expect(every(1800)).toBe('every 30 minutes');
    expect(every(3600)).toBe('each hour');
    expect(every(21600)).toBe('every 6 hours');
  });

  it('shortAddress and coinLabel', () => {
    expect(shortAddress(MINT)).toBe('Xs3o\u2026qpH8');
    expect(coinLabel({ name: null, symbol: null, mint: MINT })).toBe(shortAddress(MINT));
    expect(coinLabel({ name: null, symbol: 'DOG', mint: MINT })).toBe('DOG');
    expect(coinLabel({ name: 'Doge', symbol: 'DOG', mint: MINT })).toBe('Doge');
  });
});
