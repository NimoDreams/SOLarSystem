import { describe, expect, it } from 'vitest';
import { detailsCadence, ROLLING_WINDOW, SCHEDULE } from '../src/schedule.js';

const DAY = 86400;
const infoPerDay = Math.floor(DAY / SCHEDULE.tokenDetailsRunSec) * SCHEDULE.tokenDetailsPerRun;

describe('ROLLING_WINDOW', () => {
  it('names the rolling window of the daily figures', () => {
    expect(ROLLING_WINDOW).toBe('the last 24 hours');
  });
});

describe('detailsCadence', () => {
  it("works out the sample's counts from SCHEDULE alone", () => {
    const c = detailsCadence({ moon: 27, asteroid: 1418 });
    expect(c.moonEverySec).toBe(SCHEDULE.moonDetailsSec);
    expect(c.infoCallsPerDay).toBe(infoPerDay);
    expect(c.moonCallsPerDay).toBe(27 * (DAY / SCHEDULE.moonDetailsSec));
    expect(c.asteroidCallsPerDay).toBe(infoPerDay - c.moonCallsPerDay);
    expect(c.asteroidDaysAtBest).toBeCloseTo(1418 / c.asteroidCallsPerDay, 10);
    // With today's schedule: 864 reads a day, 108 for moons, so a round of 1,418 asteroids takes about 1.9 days.
    expect([c.infoCallsPerDay, c.moonCallsPerDay, c.asteroidCallsPerDay]).toEqual([864, 108, 756]);
    expect(Math.ceil(c.asteroidDaysAtBest!)).toBe(2);
  });

  it('never puts a round of the asteroids under the wait before an asteroid is due again', () => {
    const c = detailsCadence({ moon: 0, asteroid: 10 });
    expect(10 / c.asteroidCallsPerDay).toBeLessThan(SCHEDULE.asteroidDetailsSec / DAY);
    expect(c.asteroidDaysAtBest).toBe(SCHEDULE.asteroidDetailsSec / DAY);
  });

  it('has no round of asteroids when there are none', () => {
    const c = detailsCadence({ moon: 0, asteroid: 0 });
    expect(c.moonCallsPerDay).toBe(0);
    expect(c.asteroidCallsPerDay).toBe(infoPerDay);
    expect(c.asteroidDaysAtBest).toBeNull();
  });

  it('caps the moons at every read and then has none left for asteroids', () => {
    const c = detailsCadence({ moon: 100000, asteroid: 5 });
    expect(c.moonCallsPerDay).toBe(infoPerDay);
    expect(c.asteroidCallsPerDay).toBe(0);
    expect(c.asteroidDaysAtBest).toBeNull();
  });

  it('treats a count that is not a whole, non-negative number as none', () => {
    const c = detailsCadence({ moon: Number.NaN, asteroid: -3 });
    expect(c.moonCallsPerDay).toBe(0);
    expect(c.asteroidDaysAtBest).toBeNull();
  });
});

describe('SCHEDULE', () => {
  it('rebuilds the replay file every half hour', () => {
    expect(SCHEDULE.replaySec).toBe(1800);
  });
});
