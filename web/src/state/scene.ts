/** Whether the sky scene exists in this build. Plan 4 sets this to true. */
export const SCENE_BUILT = false;

/** What of the sky this build shows: the sky itself, the constellations and replay, each switched on by its plan. */
export const FEATURES = { sky: false, constellations: false, replay: false } as const;

/** A set of the sky's features, on or off; `FEATURES` is this build's. */
export type Features = { readonly [K in keyof typeof FEATURES]: boolean };

const NO_WEBGL_NOTICE = 'Your browser cannot show the sky (WebGL is unavailable). The tables hold the same data.';

/** Whether this browser can create a WebGL context. Any failure counts as no. */
export function hasWebGL(doc: Document = document): boolean {
  try {
    const canvas = doc.createElement('canvas');
    return (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) !== null;
  } catch {
    return false;
  }
}

/** What the page shows: the tables alone until the sky is built, and when the browser cannot draw it. */
export function viewMode(
  sceneBuilt: boolean,
  webgl: boolean,
): { mode: 'tables-only' | 'sky'; notice: string | null } {
  if (!sceneBuilt) return { mode: 'tables-only', notice: null };
  if (!webgl) return { mode: 'tables-only', notice: NO_WEBGL_NOTICE };
  return { mode: 'sky', notice: null };
}
