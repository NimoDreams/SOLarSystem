import { describe, expect, it } from 'vitest';
import { freshness } from '../src/data/freshness.js';
import { meta, T0 } from './data-fixtures.js';

// T0 is 2026-12-05 00:20:00 UTC.
const ok = { sample: false, fetchFailing: false };
const DETAIL = 'Data as of 5 Dec 2026, 00:20:00 UTC';

describe('the freshness label', () => {
  it('says Loading before the first meta', () => {
    expect(freshness(null, T0, ok)).toEqual({ label: 'Loading', tone: 'plain', detail: 'Waiting for the first data' });
    expect(freshness(null, T0, { sample: true, fetchFailing: true }).label).toBe('Loading');
  });

  it('says LIVE when the data is live and fresh', () => {
    expect(freshness(meta(), T0 + 10, ok)).toEqual({ label: 'LIVE', tone: 'live', detail: DETAIL });
  });

  it('300 s is LIVE and 301 s is delayed', () => {
    expect(freshness(meta(), T0 + 300, ok).label).toBe('LIVE');
    expect(freshness(meta(), T0 + 301, ok)).toEqual({ label: 'Delayed: data is 5 minutes old', tone: 'plain', detail: DETAIL });
    expect(freshness(meta(), T0 + 3 * 3600, ok).label).toBe('Delayed: data is 180 minutes old');
  });

  it('says delayed when fetches are failing, however fresh the data held', () => {
    expect(freshness(meta(), T0 + 90, { sample: false, fetchFailing: true }).label).toBe('Delayed: data is 1 minute old');
    expect(freshness(meta(), T0 + 5, { sample: false, fetchFailing: true }).label).toBe('Delayed: data is 1 minute old');
  });

  it('says Paused when the recorder is paused', () => {
    expect(freshness(meta({ state: 'paused' }), T0 + 10, ok)).toEqual({ label: 'Paused', tone: 'plain', detail: DETAIL });
  });

  it('says when the recording ended', () => {
    const m = meta({ state: 'ended', recordingEndedAt: T0 - 86400 });
    expect(freshness(m, T0 + 10, ok)).toEqual({ label: 'Recording ended on 4 Dec 2026 UTC', tone: 'plain', detail: DETAIL });
  });

  it('says it is sample data, with the date of the snapshot', () => {
    expect(freshness(meta(), T0 + 86400 * 30, { sample: true, fetchFailing: false })).toEqual({
      label: 'Sample data from 5 Dec 2026 UTC',
      tone: 'plain',
      detail: DETAIL,
    });
  });

  it('treats a negative age (a client clock behind) as fresh, and still shows the data time', () => {
    expect(freshness(meta(), T0 - 600, ok)).toEqual({ label: 'LIVE', tone: 'live', detail: DETAIL });
    expect(freshness(meta(), T0 - 600, { sample: false, fetchFailing: true }).label).toBe('Delayed: data is 1 minute old');
  });
});
