import { describe, expect, it } from 'vitest';
import { FEATURES, hasWebGL, SCENE_BUILT, viewMode } from '../src/state/scene.js';

const NOTICE = 'Your browser cannot show the sky (WebGL is unavailable). The tables hold the same data.';

/** A document whose canvas answers getContext with `answer`. */
function fakeDocument(answer: () => unknown): Document {
  return { createElement: () => ({ getContext: answer }) } as unknown as Document;
}

describe('scene', () => {
  it('the sky is not built yet', () => {
    expect(SCENE_BUILT).toBe(false);
  });

  it('no sky feature is on yet: the sky, constellations and replay come later', () => {
    expect(FEATURES).toEqual({ sky: false, constellations: false, replay: false });
  });

  it('without a built scene the page is tables only, with no notice, whatever WebGL says', () => {
    expect(viewMode(false, true)).toEqual({ mode: 'tables-only', notice: null });
    expect(viewMode(false, false)).toEqual({ mode: 'tables-only', notice: null });
  });

  it('a built scene without WebGL is tables only, with a notice', () => {
    expect(viewMode(true, false)).toEqual({ mode: 'tables-only', notice: NOTICE });
  });

  it('a built scene with WebGL is the sky', () => {
    expect(viewMode(true, true)).toEqual({ mode: 'sky', notice: null });
  });

  it('hasWebGL is true when a canvas gives a WebGL context', () => {
    expect(hasWebGL(fakeDocument(() => ({})))).toBe(true);
  });

  it('hasWebGL is false when getContext returns null', () => {
    expect(hasWebGL(fakeDocument(() => null))).toBe(false);
  });

  it('hasWebGL is false when getContext throws', () => {
    expect(
      hasWebGL(
        fakeDocument(() => {
          throw new Error('no GPU');
        }),
      ),
    ).toBe(false);
  });
});
