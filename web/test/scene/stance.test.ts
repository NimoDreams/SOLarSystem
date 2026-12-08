import { describe, expect, it } from 'vitest';
import { AT_REST, createStances } from '../../src/scene/sky/stance.js';

describe('createStances (round-two design, 5)', () => {
  it('a held planet stands still: its own time stays where the hold began', () => {
    const s = createStances();
    s.hold('a', 10);
    s.tick(13);
    expect(13 - s.of('a').lag).toBe(10);
    s.tick(19.5);
    expect(19.5 - s.of('a').lag).toBe(10);
    expect(s.held()).toBe('a');
  });

  it('let go, it runs on from where it stood, with no jump', () => {
    const s = createStances();
    s.hold('a', 10);
    s.tick(13);
    s.hold(null, 20);
    expect(s.held()).toBeNull();
    s.tick(25);
    expect(25 - s.of('a').lag).toBe(15);
  });

  it('held again, it is held from where it stands; the planet held before keeps its stance', () => {
    const s = createStances();
    s.hold('a', 10);
    s.hold('b', 14);
    s.tick(30);
    expect(30 - s.of('a').lag).toBe(26);
    expect(30 - s.of('b').lag).toBe(14);
    s.hold('a', 30);
    s.tick(40);
    expect(40 - s.of('a').lag).toBe(26);
  });

  it('turnBy adds to the held planet’s turn, and does nothing once it is let go', () => {
    const s = createStances();
    s.turnBy(1);
    s.hold('a', 0);
    s.turnBy(0.5);
    s.turnBy(0.25);
    expect(s.of('a').turn).toBe(0.75);
    s.hold(null, 1);
    s.turnBy(0.5);
    expect(s.of('a').turn).toBe(0.75);
  });

  it('a planet never held is AT_REST', () => {
    const s = createStances();
    expect(s.of('never')).toBe(AT_REST);
    expect(AT_REST).toEqual({ lag: 0, turn: 0 });
  });
});
