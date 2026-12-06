/** What of the sky this build shows: the sky itself, the constellations and replay, each switched on by its plan. */
export const FEATURES = { sky: true, constellations: true, replay: true } as const;

/** A set of the sky's features, on or off; `FEATURES` is this build's. */
export type Features = { readonly [K in keyof typeof FEATURES]: boolean };

/** Why the page has no sky: this browser cannot draw WebGL. */
export const NO_WEBGL_NOTICE = 'Your browser cannot show the sky (WebGL is unavailable). The tables hold the same data.';
/** Why the page has no sky: it failed after it was asked for, until a reload. */
export const SKY_FAILED_NOTICE = 'The sky could not be shown this time. Reloading the page will try again; the tables hold the same data.';

/** Whether this browser can create a WebGL context. Any failure counts as no. The context made to ask is let go at once. */
export function hasWebGL(doc: Document = document): boolean {
  try {
    const canvas = doc.createElement('canvas');
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    if (gl === null) return false;
    // Browsers keep only a few contexts alive: the renderer will make its own.
    (gl as WebGLRenderingContext).getExtension?.('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

/**
 * What the page shows. The tables alone, exactly the page from before the sky: when the build has no sky, when the
 * browser cannot draw WebGL, and after the sky failed (its script could not be loaded, or the browser took its WebGL
 * context away), until a reload. The last two say why, each in its own words, at any width. Otherwise, under 900 px
 * wide, the tables page with the sky as a strip above it (call 10); at 900 px and wider, the sky, with the tables in a
 * drawer over it.
 */
export function pageMode(
  features: Features,
  webgl: boolean,
  narrow: boolean,
  /** The sky failed after it was asked for: its script did not load, or its WebGL context was lost. */
  contextLost: boolean,
): { mode: 'tables-only' | 'sky' | 'strip'; notice: string | null } {
  if (!features.sky) return { mode: 'tables-only', notice: null };
  if (!webgl) return { mode: 'tables-only', notice: NO_WEBGL_NOTICE };
  if (contextLost) return { mode: 'tables-only', notice: SKY_FAILED_NOTICE };
  return { mode: narrow ? 'strip' : 'sky', notice: null };
}
