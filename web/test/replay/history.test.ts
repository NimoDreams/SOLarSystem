import { levelUsd, packState, RULES, type Body, type ReplayCoinEntry, type TableRow } from '@solarsystem/shared';
import { describe, expect, it } from 'vitest';
import { companyViews, type CoinView } from '../../src/data/merge.js';
import { REPLAY } from '../../src/replay/config.js';
import {
  bodiesAt,
  buildHistory,
  companiesAt,
  dayBars,
  isReconstructed,
  launchesBetween,
  moonRowsAt,
  tierChangesBetween,
  type History,
} from '../../src/replay/history.js';
import { SCENE } from '../../src/scene/legend.js';
import { addr, body, company, planetEntry, replayState, row, system, T0 } from '../data-fixtures.js';

const H = 3600;
const DAY = 86400;
/** The recorder's start in these tests. */
const R = T0;
const COMPANIES = ['apple', 'nvidia'];
const NV = 1;

const coin = (tag: string, o: Partial<TableRow> = {}): CoinView => ({ ...row({ mint: addr(tag), ...o }), live: false, nameFrom: 'tables', fromSystem: [] });
const entry = (tag: string, steps: number[], o: { company?: number; mark?: 0 | 1 } = {}): ReplayCoinEntry => [o.company ?? NV, addr(tag), o.mark ?? 0, steps];
const state = (coins: ReplayCoinEntry[], from: number | null = R) => replayState({ from, stepSec: H, companies: COMPANIES, coins });
const build = (coins: CoinView[], st: ReturnType<typeof state> | null): History => buildHistory({ coins, state: st, fadeAfterDays: 30 });
const money = (level: number): number | null => {
  const usd = levelUsd(level);
  return usd === null ? null : Math.round(usd);
};
/** The body a coin is at a step of the state file. */
const stepBody = (tag: string, launch: number, tier: 0 | 1 | 2, liq: number, vol: number): Body => [addr(tag), tier, launch, money(liq), money(vol)];
const nv = (h: History, t: number): Body[] => bodiesAt(h, 'nvidia', t);
const finiteOrNull = (x: unknown): boolean => x === null || (typeof x === 'number' && Number.isFinite(x));

describe('buildHistory and bodiesAt', () => {
  it('before its launch a coin is absent; from its launch it is a body', () => {
    const h = build([coin('a', { firstPoolCreatedAt: R - 10 * H, tier: 'asteroid', liquidityUsd: 3000, volume24hUsd: 500 })], null);
    expect(h.recordedFrom).toBeNull();
    expect(Array.from(h.launchTimes)).toEqual([R - 10 * H]);
    expect(nv(h, R - 10 * H - 1)).toEqual([]);
    expect(nv(h, R - 10 * H)).toEqual([[addr('a'), 1, R - 10 * H, 3000, 500]]);
    expect(bodiesAt(h, 'apple', R)).toEqual([]);
  });

  it('launches only (t < R): a dust coin is dust, a moon is a moon, at its present figures', () => {
    const coins = [
      coin('dust', { firstPoolCreatedAt: R - 9 * H, tier: 'dust', liquidityUsd: 12.4, volume24hUsd: 0 }),
      coin('moon', { firstPoolCreatedAt: R - 8 * H, tier: 'moon', liquidityUsd: 80000, volume24hUsd: 9000 }),
      coin('rec', { firstPoolCreatedAt: R - 7 * H, tier: 'dust' }),
    ];
    const h = build(coins, state([entry('rec', [0, packState(0, 40, 40)])]));
    expect(h.recordedFrom).toBe(R);
    expect(nv(h, R - H)).toEqual([
      [addr('dust'), 2, R - 9 * H, 12, 0],
      [addr('moon'), 0, R - 8 * H, 80000, 9000],
      [addr('rec'), 2, R - 7 * H, 3000, 500],
    ]);
    // A file with no recorded period (from: null) replays launches only, whatever coins it lists.
    const none = build(coins, state([entry('rec', [0, packState(0, 40, 40)])], null));
    expect(none.recordedFrom).toBeNull();
    expect(nv(none, R + 5 * H)[2]).toEqual([addr('rec'), 2, R - 7 * H, 3000, 500]);
    expect(isReconstructed(none, 'nvidia', addr('rec'))).toBe(false);
  });

  it('a coin faded today is dust until 30 days after its last activity, then gone; with no last activity it is never drawn', () => {
    const launch = R - 60 * DAY;
    const coins = [
      coin('fade', { firstPoolCreatedAt: launch, tier: 'faded', lastActiveAt: R - 40 * DAY, liquidityUsd: 40, volume24hUsd: 0 }),
      coin('mute', { firstPoolCreatedAt: launch, tier: 'faded', lastActiveAt: null }),
    ];
    for (const st of [null, state([])]) {
      const h = build(coins, st);
      expect(nv(h, launch)).toEqual([[addr('fade'), 2, launch, 40, 0]]);
      expect(nv(h, R - 10 * DAY - 1)).toEqual([[addr('fade'), 2, launch, 40, 0]]);
      expect(nv(h, R - 10 * DAY)).toEqual([]);
      expect(nv(h, R + DAY)).toEqual([]);
    }
  });

  it('recorded: the pair at or before t decides tier and figures, to within a level', () => {
    // steps [0, dust L10 V5, 5, asteroid L24 V20, 9, moon L30 V28]
    const launch = R - 2 * H;
    const steps = [0, packState(2, 10, 5), 5, packState(1, 24, 20), 9, packState(0, 30, 28)];
    const h = build([coin('a', { firstPoolCreatedAt: launch, tier: 'asteroid' })], state([entry('a', steps)]));
    expect(nv(h, R + 4 * H + 59 * 60)).toEqual([stepBody('a', launch, 2, 10, 5)]);
    expect(nv(h, R + 5 * H)).toEqual([stepBody('a', launch, 1, 24, 20)]);
    expect(nv(h, R + 5 * H)[0]![3]).toBe(Math.round(levelUsd(24)!));
    expect(nv(h, R + 9 * H)).toEqual([stepBody('a', launch, 0, 30, 28)]);
    expect(nv(h, R + 900 * H)).toEqual([stepBody('a', launch, 0, 30, 28)]);
    // Before the recorder's start, with no pair that early: its present state.
    expect(nv(h, R - H)).toEqual([[addr('a'), 1, launch, 3000, 500]]);
    // A level of 0 is a figure the data does not carry: null, never 0. A faded step is no body.
    const h2 = build(
      [coin('a', { firstPoolCreatedAt: launch })],
      state([entry('a', [0, packState(1, 0, 0), 3, packState(3, 12, 12)])]),
    );
    expect(nv(h2, R + H)).toEqual([[addr('a'), 1, launch, null, null]]);
    expect(nv(h2, R + 3 * H)).toEqual([]);
  });

  it("in the recorded period a coin uses its first pair until that pair's hour, whether it was launched before or after recording began", () => {
    const coins = [
      coin('early', { firstPoolCreatedAt: R - 5 * H, tier: 'dust' }),
      coin('new', { firstPoolCreatedAt: R + 2 * H, tier: 'dust' }),
    ];
    const h = build(coins, state([entry('early', [3, packState(1, 20, 20)]), entry('new', [4, packState(0, 30, 30)])]));
    expect(nv(h, R - H)).toEqual([[addr('early'), 2, R - 5 * H, 3000, 500]]);
    expect(nv(h, R)).toEqual([stepBody('early', R - 5 * H, 1, 20, 20)]);
    expect(nv(h, R + 2 * H - 1)).toEqual([stepBody('early', R - 5 * H, 1, 20, 20)]);
    expect(nv(h, R + 2 * H)).toEqual([stepBody('early', R - 5 * H, 1, 20, 20), stepBody('new', R + 2 * H, 0, 30, 30)]);
    expect(nv(h, R + 3 * H)[1]).toEqual(stepBody('new', R + 2 * H, 0, 30, 30));
  });

  it("a reconstructed coin follows its pairs before the recorder's start; its neighbours there are at today's state", () => {
    const launch = R - 11 * H;
    const coins = [
      coin('warren', { firstPoolCreatedAt: launch, tier: 'moon' }),
      coin('near', { firstPoolCreatedAt: launch, tier: 'asteroid' }),
    ];
    const h = build(coins, state([entry('warren', [-10, packState(2, 8, 8), -5, packState(0, 30, 30)], { mark: 1 })]));
    // Before its first pair and before the recorder's start: its present state.
    expect(nv(h, launch + 1800)).toEqual([
      [addr('near'), 1, launch, 3000, 500],
      [addr('warren'), 0, launch, 3000, 500],
    ]);
    expect(nv(h, R - 7 * H)).toEqual([[addr('near'), 1, launch, 3000, 500], stepBody('warren', launch, 2, 8, 8)]);
    expect(nv(h, R - 3 * H)).toEqual([[addr('near'), 1, launch, 3000, 500], stepBody('warren', launch, 0, 30, 30)]);
    expect(isReconstructed(h, 'nvidia', addr('warren'))).toBe(true);
    expect(isReconstructed(h, 'nvidia', addr('near'))).toBe(false);
    expect(isReconstructed(h, 'apple', addr('warren'))).toBe(false);
  });

  it('a coin in the state file with no table row, a row with no launch time, and a launch in the future are never drawn', () => {
    const coins = [
      coin('nostart', { firstPoolCreatedAt: null, tier: 'moon' }),
      coin('nanstart', { firstPoolCreatedAt: Number.NaN }),
      coin('future', { firstPoolCreatedAt: R + 100 * DAY }),
      // Relinked: the row says nvidia, the state file says apple.
      coin('moved', { firstPoolCreatedAt: R - H, tier: 'dust' }),
    ];
    const st = state([
      entry('ghost', [0, packState(0, 30, 30)]),
      entry('nostart', [0, packState(0, 30, 30)]),
      entry('moved', [0, packState(0, 30, 30)], { company: 0 }),
    ]);
    const h = build(coins, { ...st, companies: ['apple', 'nvidia', ''] });
    expect(Array.from(h.launchTimes)).toEqual([R - H, R + 100 * DAY]);
    for (const t of [R - DAY, R, R + 10 * H, R + 30 * DAY]) {
      expect(bodiesAt(h, 'apple', t)).toEqual([]);
      expect(nv(h, t).map((b) => b[0])).toEqual(t >= R - H ? [addr('moved')] : []);
    }
    // The relinked coin follows its own row (launches only), not the other company's entry.
    expect(nv(h, R + H)).toEqual([[addr('moved'), 2, R - H, 3000, 500]]);
    expect(moonRowsAt(h, R + H)).toEqual([]);
    expect(bodiesAt(h, '', R)).toEqual([]);
  });

  it('bodies come in launch order then mint, with finite or null figures only', () => {
    const L = R - 3 * H;
    const coins = [
      coin('bbb', { firstPoolCreatedAt: L, liquidityUsd: 1234.6, volume24hUsd: null }),
      coin('aaa', { firstPoolCreatedAt: L, liquidityUsd: Number.NaN, volume24hUsd: Number.POSITIVE_INFINITY }),
      coin('ccc', { firstPoolCreatedAt: L - 1 }),
    ];
    const h = build(coins, state([entry('ccc', [-1, packState(1, 0, 63)])]));
    for (const t of [L, R - H, R, R + H]) {
      const bodies = nv(h, t);
      expect(bodies.map((b) => b[0])).toEqual([addr('ccc'), addr('aaa'), addr('bbb')]);
      for (const b of bodies) expect(b.slice(1).every(finiteOrNull)).toBe(true);
    }
    expect(nv(h, R)[1]).toEqual([addr('aaa'), 1, L, null, null]);
    expect(nv(h, R)[2]).toEqual([addr('bbb'), 1, L, 1235, null]);
    expect(nv(h, R)[0]).toEqual([addr('ccc'), 1, L - 1, null, money(63)]);
  });
});

describe('companiesAt', () => {
  it("companiesAt replaces only planet.bodies: weight, heat rank, issuers and stars are today's", () => {
    const today = companyViews(
      system([
        company({ id: 'apple', kind: 'star', planet: undefined as never }),
        company({ id: 'nvidia', planet: planetEntry({ bodies: [body(addr('now'), 0, 90000, 9000)] }) }),
      ]),
      RULES,
    );
    const before = structuredClone(today);
    const h = build([coin('a', { firstPoolCreatedAt: R - 2 * H, tier: 'dust' }), coin('b', { firstPoolCreatedAt: R + H })], null);
    const past = companiesAt(today, h, R);
    expect(today).toEqual(before);
    expect(past).toHaveLength(2);
    expect(past[0]).toBe(today[0]);
    const nvPast = past[1]!;
    expect(nvPast.planet!.bodies).toEqual(nv(h, R));
    expect(nvPast.planet!.bodies).toHaveLength(1);
    expect({ ...nvPast, planet: { ...nvPast.planet!, bodies: today[1]!.planet!.bodies } }).toEqual(today[1]);
    expect(nvPast.weight).toBe(today[1]!.weight);
    expect(nvPast.heatRank).toBe(today[1]!.heatRank);
    expect(nvPast.issuers).toBe(today[1]!.issuers);
  });
});

describe('moonRowsAt', () => {
  it('moonRowsAt names the moons of the moment and dates them from the step that made them moons', () => {
    const coins = [
      coin('pp', { companyId: 'nvidia', firstPoolCreatedAt: R - 2 * H, tier: 'asteroid' }),
      coin('qq', { companyId: 'nvidia', firstPoolCreatedAt: R - 20 * H, tier: 'moon', tierSince: R - 10 * H }),
      coin('ss', { companyId: 'apple', firstPoolCreatedAt: R - 30 * H, tier: 'moon', tierSince: R - 25 * H }),
      coin('dd', { companyId: 'nvidia', firstPoolCreatedAt: R - 2 * H, tier: 'dust' }),
    ];
    const st = state([
      entry('ss', [0, packState(0, 30, 30)], { company: 0 }),
      entry('pp', [0, packState(2, 10, 10), 5, packState(0, 30, 30), 6, packState(0, 31, 30), 9, packState(1, 24, 20)]),
    ]);
    const h = build(coins, st);
    const at = (t: number) => moonRowsAt(h, t).map((r) => [r.companyId, r.mint, r.tier, r.tierSince]);
    // In the launches-only period: today's moons, undated.
    expect(at(R - H)).toEqual([
      ['apple', addr('ss'), 'moon', null],
      ['nvidia', addr('qq'), 'moon', null],
    ]);
    // pp became a moon at hour 5; ss was a moon when recording began (no step made it one); qq never changed while
    // recorded, so its row's date stands.
    expect(at(R + 7 * H)).toEqual([
      ['apple', addr('ss'), 'moon', null],
      ['nvidia', addr('pp'), 'moon', R + 5 * H],
      ['nvidia', addr('qq'), 'moon', R - 10 * H],
    ]);
    expect(at(R + 9 * H).map((r) => r[1])).toEqual([addr('ss'), addr('qq')]);
    // The rest of a row is today's.
    const pp = moonRowsAt(h, R + 7 * H)[1]!;
    expect({ ...pp, tier: coins[0]!.tier, tierSince: coins[0]!.tierSince }).toEqual(coins[0]);
  });
});

describe('launchesBetween', () => {
  const burst = Array.from({ length: 300 }, (_, i) => coin(`b${[...i.toString(9).padStart(3, '0')].map((d) => Number(d) + 1).join('')}`, { firstPoolCreatedAt: R + 1 + i }));

  it('launchesBetween: 300 launches in the span give 12 flights, 40 rings and no more; none when flights are off fly', () => {
    const h = build(burst, null);
    const flying = launchesBetween(h, R, R + 300, { flights: true });
    expect(flying).toHaveLength(SCENE.maxFlights + REPLAY.maxRings);
    expect(flying.filter((e) => e.kind === 'launch' && e.flight)).toHaveLength(12);
    expect(flying.filter((e) => e.kind === 'launch' && !e.flight)).toHaveLength(40);
    // Oldest first.
    expect(flying.map((e) => (e.kind === 'launch' ? e.mint : ''))).toEqual(burst.slice(0, 52).map((c) => c.mint));
    const still = launchesBetween(h, R, R + 300, { flights: false });
    expect(still).toHaveLength(REPLAY.maxRings);
    expect(still.every((e) => e.kind === 'launch' && !e.flight)).toBe(true);
    // t0 < launch <= t1.
    expect(launchesBetween(h, R + 10, R + 20, { flights: true }).map((e) => (e.kind === 'launch' ? e.mint : ''))).toEqual(
      burst.slice(10, 20).map((c) => c.mint),
    );
    expect(launchesBetween(h, R + 300, R + 400, { flights: true })).toEqual([]);
    expect(launchesBetween(h, R + 20, R + 10, { flights: true })).toEqual([]);
    expect(launchesBetween(h, Number.NaN, R + 10, { flights: true })).toEqual([]);
  });

  it('launchesBetween gives a factory only for a launchpad in FACTORIES', () => {
    const h = build(
      [
        coin('pump', { firstPoolCreatedAt: R + 1, originDex: 'pump-fun' }),
        coin('ray', { firstPoolCreatedAt: R + 2, originDex: 'raydium' }),
        coin('none', { firstPoolCreatedAt: R + 3, originDex: null }),
        coin('bonk', { firstPoolCreatedAt: R + 4, originDex: 'letsbonk-fun', companyId: 'apple' }),
      ],
      null,
    );
    expect(launchesBetween(h, R, R + 4, { flights: true })).toEqual([
      { kind: 'launch', companyId: 'nvidia', mint: addr('pump'), factory: 'pump-fun', flight: true },
      { kind: 'launch', companyId: 'nvidia', mint: addr('ray'), factory: null, flight: false },
      { kind: 'launch', companyId: 'nvidia', mint: addr('none'), factory: null, flight: false },
      { kind: 'launch', companyId: 'apple', mint: addr('bonk'), factory: 'letsbonk-fun', flight: true },
    ]);
  });
});

describe('tierChangesBetween', () => {
  it('tierChangesBetween reports a promotion and a demotion once each, at their hours', () => {
    const coins = [
      coin('pp', { firstPoolCreatedAt: R - 2 * H }),
      coin('aa', { firstPoolCreatedAt: R - 2 * H }),
      coin('mm', { firstPoolCreatedAt: R - 2 * H, tier: 'moon' }),
    ];
    const st = state([
      entry('aa', [0, packState(1, 10, 10), 3, packState(2, 5, 5)]),
      entry('mm', [0, packState(0, 30, 30), 4, packState(0, 32, 32)]),
      entry('pp', [0, packState(2, 10, 10), 5, packState(0, 30, 30), 6, packState(0, 31, 30), 9, packState(1, 24, 20)]),
    ]);
    const h = build(coins, st);
    const pp = { companyId: 'nvidia', mint: addr('pp') };
    expect(tierChangesBetween(h, R - DAY, R + DAY)).toEqual([
      { kind: 'promoted', ...pp },
      { kind: 'demoted', ...pp },
    ]);
    expect(tierChangesBetween(h, R + 4 * H, R + 5 * H)).toEqual([{ kind: 'promoted', ...pp }]);
    expect(tierChangesBetween(h, R + 5 * H, R + 9 * H - 1)).toEqual([]);
    expect(tierChangesBetween(h, R + 5 * H, R + 9 * H)).toEqual([{ kind: 'demoted', ...pp }]);
    expect(tierChangesBetween(build(coins, null), R - DAY, R + DAY)).toEqual([]);
  });
});

describe('dayBars', () => {
  it('dayBars counts launches per day and ignores those outside the ruler', () => {
    const times = [R - 3 * DAY - 1, R - 3 * DAY, R - 2.5 * DAY, R - 1, R];
    const h = build(times.map((t, i) => coin(`d${i + 1}`, { firstPoolCreatedAt: t })), null);
    expect(dayBars(h, R, 3)).toEqual([2, 0, 1]);
    expect(dayBars(h, R + 1, 1)).toEqual([2]);
    expect(dayBars(h, R, 0)).toEqual([]);
  });
});
