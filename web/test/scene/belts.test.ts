import { Texture, type BufferAttribute } from 'three';
import { describe, expect, it } from 'vitest';
import { SCENE } from '../../src/scene/legend.js';
import { createBelts } from '../../src/scene/render/belts.js';
import { pieces, planet } from './sky-fixtures.js';

describe('a belt under an open launchpad’s highlight (round-two design, 4)', () => {
  const p = planet('lit', { az: 0, el: 0 }, 20, {
    pieces: pieces([
      { mint: 'mine', t: 0.2, phase: 0 },
      { mint: 'theirs', t: 0.5, phase: 1 },
      { mint: 'dust', t: 0.9, phase: 2 },
    ]),
  });
  const lit = (b: ReturnType<ReturnType<typeof createBelts>['make']>): BufferAttribute => b!.objects[0].geometry.getAttribute('aLit') as BufferAttribute;

  it('lights every piece at first, dims each piece whose mint is not the launchpad’s, and lights them all again at none', () => {
    const b = createBelts(new Texture()).make(p, 10);
    expect([...lit(b).array]).toEqual([1, 1, 1]);
    b!.light(new Set(['mine']));
    expect([...lit(b).array].map((v) => Number(v.toFixed(6)))).toEqual([1, SCENE.highlightDim, SCENE.highlightDim].map((v) => Number(Math.fround(v).toFixed(6))));
    b!.light(null);
    expect([...lit(b).array]).toEqual([1, 1, 1]);
  });

  it('uploads only when a piece changes: the same answer again sends nothing', () => {
    const b = createBelts(new Texture()).make(p, 10);
    const a = lit(b);
    const v0 = a.version;
    b!.light(null);
    expect(a.version).toBe(v0);
    b!.light(new Set(['mine', 'theirs', 'dust']));
    expect(a.version).toBe(v0);
    b!.light(new Set(['theirs']));
    const v1 = a.version;
    expect(v1).toBeGreaterThan(v0);
    b!.light(new Set(['theirs']));
    expect(a.version).toBe(v1);
  });

  it('every pass of the belt reads the same pieces: one attribute shared by its four draws', () => {
    const b = createBelts(new Texture()).make(p, 10)!;
    for (const o of b.objects) expect(o.geometry.getAttribute('aLit')).toBe(lit(b));
  });
});
