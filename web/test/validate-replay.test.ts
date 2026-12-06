import { REPLAY_MAX_STEPS } from '@solarsystem/shared';
import { describe, expect, it } from 'vitest';
import { readReplayState } from '../src/data/validate.js';
import { addr, json, replayCoin, replayState } from './data-fixtures.js';

describe('readReplayState', () => {
  it('reads a well-formed file as it is', () => {
    const file = replayState();
    expect(readReplayState(json(file))).toEqual(file);
    // No recorded observation yet: the frame is still good.
    expect(readReplayState(json(replayState({ from: null })))).toEqual(replayState({ from: null }));
  });

  it('refuses a wrong frame: version 2, stepSec 0, from -1, coins not an array', () => {
    expect(readReplayState(json({ ...replayState(), version: 2 }))).toBeNull();
    expect(readReplayState(json(replayState({ stepSec: 0 })))).toBeNull();
    expect(readReplayState(json(replayState({ from: -1 })))).toBeNull();
    expect(readReplayState(json({ ...replayState(), coins: { 0: replayCoin(0, addr('aapp')) } }))).toBeNull();
    // And the rest of the frame rules.
    for (const x of [null, 'state', [], 42]) expect(readReplayState(x)).toBeNull();
    expect(readReplayState(json(replayState({ stepSec: 59 })))).toBeNull();
    expect(readReplayState(json(replayState({ stepSec: 86401 })))).toBeNull();
    expect(readReplayState(json(replayState({ stepSec: 3600.5 })))).toBeNull();
    expect(readReplayState(json(replayState({ from: 1.5 })))).toBeNull();
    expect(readReplayState(json({ ...replayState(), from: '1' }))).toBeNull();
    expect(readReplayState(json({ ...replayState(), companies: 'nvidia' }))).toBeNull();
    expect(readReplayState(json({ ...replayState(), companies: Array.from({ length: 5001 }, (_, i) => `c${i}`) }))).toBeNull();
    expect(readReplayState(json({ ...replayState(), builtAt: 'soon' }))).toBeNull();
    expect(readReplayState(json(replayState({ stepSec: 60 })))?.stepSec).toBe(60);
    expect(readReplayState(json(replayState({ stepSec: 86400 })))?.stepSec).toBe(86400);
  });

  it('drops a coin with hours out of order, a code of 16384, an index past the companies, a mint with a bidi mark (\u202E), odd-length steps', () => {
    // five bad coins and one good one in; exactly the good one out
    const good = replayCoin(1, addr('good'), [-3, 1, 0, 2, 4, 16383]);
    const file = replayState({
      coins: [
        replayCoin(0, addr('order'), [0, 1, 2, 1, 2, 3]),
        replayCoin(0, addr('code'), [0, 1, 1, 16384]),
        replayCoin(2, addr('index'), [0, 1]),
        replayCoin(1, `${addr('bidi').slice(0, 39)}\u202E`, [0, 1]),
        good,
        replayCoin(1, addr('odd'), [0, 1, 2]),
      ],
    });
    expect(readReplayState(json(file))?.coins).toEqual([good]);
    // The other coin rules: a bad mark, an index that is not an integer, a code or hour that is not an integer,
    // a negative code, no steps, steps that are not a list, and a coin that is not a list.
    const more = replayState({
      coins: [
        [0, addr('mark'), 2 as 0, [0, 1]],
        replayCoin(0.5, addr('frac')),
        replayCoin(-1, addr('neg')),
        replayCoin(0, addr('fcode'), [0, 1.5]),
        replayCoin(0, addr('fhour'), [0.5, 1]),
        replayCoin(0, addr('ncode'), [0, -1]),
        replayCoin(0, addr('empty'), []),
        [0, addr('steps'), 0, 'steps' as unknown as number[]],
        'coin' as unknown as ReturnType<typeof replayCoin>,
        replayCoin(0, 'not base58'),
        good,
      ],
    });
    expect(readReplayState(json(more))?.coins).toEqual([good]);
  });

  it('drops a coin of a company whose id is not clean text, keeping the indexes of the others', () => {
    const file = replayState({ companies: ['apple', 'x'.repeat(201), 'nvidia'], coins: [replayCoin(1, addr('wide')), replayCoin(2, addr('kept'))] });
    const read = readReplayState(json(file))!;
    expect(read.coins).toEqual([replayCoin(2, addr('kept'))]);
    expect(read.companies[2]).toBe('nvidia');
  });

  it('refuses 100,001 coins and keeps a coin of exactly REPLAY_MAX_STEPS pairs', () => {
    const many = Array.from({ length: 100_001 }, () => replayCoin(0, addr('many'), [0, 1]));
    expect(readReplayState(json(replayState({ coins: many })))).toBeNull();
    const steps = Array.from({ length: REPLAY_MAX_STEPS }, (_, i) => [i, 1]).flat();
    const full = replayCoin(0, addr('top'), steps);
    const over = replayCoin(0, addr('over'), [...steps, REPLAY_MAX_STEPS, 1]);
    expect(readReplayState(json(replayState({ coins: [full, over] })))?.coins).toEqual([full]);
  });
});
