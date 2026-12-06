import { describe, expect, it } from 'vitest';
import { FEATURES, hasWebGL, NO_WEBGL_NOTICE, pageMode, SKY_FAILED_NOTICE } from '../src/state/scene.js';

const NOTICE = 'Your browser cannot show the sky (WebGL is unavailable). The tables hold the same data.';
const FAILED = 'The sky could not be shown this time. Reloading the page will try again; the tables hold the same data.';

/** A document whose canvas answers getContext with `answer`. */
function fakeDocument(answer: () => unknown): Document {
  return { createElement: () => ({ getContext: answer }) } as unknown as Document;
}

describe('scene', () => {
  it('the sky, its constellations and replay are on in this build', () => {
    expect(FEATURES).toEqual({ sky: true, constellations: true, replay: true });
  });

  const ON = { ...FEATURES, sky: true };

  it.each([
    [true, true, false, 'strip', null],
    [false, true, false, 'tables-only', NO_WEBGL_NOTICE],
    [true, true, true, 'tables-only', SKY_FAILED_NOTICE],
    [true, false, false, 'sky', null],
  ] as const)('webgl %s, narrow %s, lost %s gives %s', (webgl, narrow, lost, mode, notice) => {
    expect(pageMode({ sky: true, constellations: true, replay: true }, webgl, narrow, lost)).toEqual({ mode, notice });
  });

  it('the exported notices are the words the page says', () => {
    expect(NO_WEBGL_NOTICE).toBe(NOTICE);
    expect(SKY_FAILED_NOTICE).toBe(FAILED);
  });

  it('without WebGL the page is the tables alone, with the notice', () => {
    expect(pageMode(ON, false, false, false)).toEqual({ mode: 'tables-only', notice: NOTICE });
  });

  it('after the sky failed (its script did not load, or its context was lost) the page is the tables alone, and the notice says a reload will try again', () => {
    expect(pageMode(ON, true, false, true)).toEqual({ mode: 'tables-only', notice: FAILED });
  });

  it('the three notices are each true of their case: no WebGL, the sky failed, and none on the sky', () => {
    expect(pageMode(ON, false, false, false).notice).toBe(NOTICE);
    expect(pageMode(ON, true, false, true).notice).toBe(FAILED);
    expect(pageMode(ON, true, false, false).notice).toBeNull();
    expect(FAILED).not.toMatch(/chunk|context/i);
  });

  it('otherwise the page is the sky', () => {
    expect(pageMode(ON, true, false, false)).toEqual({ mode: 'sky', notice: null });
  });

  it('a build without the sky is the tables alone, with no notice', () => {
    expect(pageMode({ ...FEATURES, sky: false }, true, false, false)).toEqual({ mode: 'tables-only', notice: null });
    expect(pageMode({ ...FEATURES, sky: false }, false, false, true)).toEqual({ mode: 'tables-only', notice: null });
    expect(pageMode({ ...FEATURES, sky: false }, true, true, false)).toEqual({ mode: 'tables-only', notice: null });
  });

  it('hasWebGL is true when a canvas gives a WebGL context, and lets that context go', () => {
    expect(hasWebGL(fakeDocument(() => ({})))).toBe(true);
    let released = 0;
    const gl = { getExtension: (name: string) => (name === 'WEBGL_lose_context' ? { loseContext: () => void (released += 1) } : null) };
    expect(hasWebGL(fakeDocument(() => gl))).toBe(true);
    expect(released).toBe(1);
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
