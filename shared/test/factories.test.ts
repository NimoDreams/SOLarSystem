import { describe, expect, it } from 'vitest';
import { FACTORIES } from '../src/factories.js';

describe('FACTORIES', () => {
  it('lists the five launchpads in order', () => {
    expect(FACTORIES).toEqual([
      { dex: 'pump-fun', name: 'pump.fun' },
      { dex: 'stonkfun', name: 'StonkFun' },
      { dex: 'letsbonk-fun', name: 'LetsBonk' },
      { dex: 'raydium-launchlab', name: 'Raydium LaunchLab' },
      { dex: 'meteora-dbc', name: 'Meteora' },
    ]);
  });
});
