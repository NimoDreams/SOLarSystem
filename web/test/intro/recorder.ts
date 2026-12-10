// A 2D context that records what is drawn on it, in the pattern of the overlay's recorder in
// web/test/scene/overlay.test.ts (a Proxy over a plain state object, kept across save and restore). That one is local
// to its test file, so the intro's tests carry this small copy. It also returns gradient stubs, which the commercial
// draws with and the overlay never does.
// Not a test file itself: vitest picks up only *.test.ts.

export interface Text { text: string; x: number; y: number; font: string; alpha: number; colour: string }
export interface Image { image: unknown; args: number[]; alpha: number }

/** A recording context, its texts and images, and `log`: every call and property set, in order, as one string each. */
export function recorder() {
  const texts: Text[] = [];
  const images: Image[] = [];
  const log: string[] = [];
  const state: Record<string, unknown> = {
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    strokeStyle: '#000000',
    fillStyle: '#000000',
    font: '10px sans-serif',
    lineWidth: 1,
    textAlign: 'start',
    textBaseline: 'alphabetic',
    shadowBlur: 0,
    shadowColor: '',
  };
  const saved: Array<Record<string, unknown>> = [];
  const show = (v: unknown): string => (typeof v === 'object' && v !== null ? ((v as { id?: string }).id ?? 'object') : String(v));
  let gradients = 0;
  const gradient = (kind: string, args: number[]) => {
    const id = `${kind}#${gradients++}(${args.join(',')})`;
    return { id, addColorStop: (at: number, colour: string) => log.push(`${id}.stop(${at},${colour})`) };
  };
  const ctx = new Proxy(state, {
    get(target, key) {
      if (typeof key !== 'string') return undefined;
      if (key === 'canvas') return { width: 1600, height: 900 };
      return (
        {
          save: () => {
            log.push('save');
            saved.push({ ...state });
          },
          restore: () => {
            log.push('restore');
            Object.assign(state, saved.pop());
          },
          createLinearGradient: (...a: number[]) => gradient('linear', a),
          createRadialGradient: (...a: number[]) => gradient('radial', a),
          fillText: (text: string, x: number, y: number) => {
            log.push(`fillText(${text},${x},${y})`);
            texts.push({ text, x, y, font: String(state.font), alpha: Number(state.globalAlpha), colour: show(state.fillStyle) });
          },
          strokeText: (text: string, x: number, y: number) => {
            log.push(`strokeText(${text},${x},${y})`);
            texts.push({ text, x, y, font: String(state.font), alpha: Number(state.globalAlpha), colour: show(state.strokeStyle) });
          },
          drawImage: (image: unknown, ...args: number[]) => {
            log.push(`drawImage(${args.join(',')})`);
            images.push({ image, args, alpha: Number(state.globalAlpha) });
          },
          measureText: (text: string) => {
            const px = Number(/([\d.]+)px/.exec(String(state.font))?.[1] ?? 10);
            return { width: 0.55 * px * text.length };
          },
        } as Record<string, unknown>
      )[key] ?? (key in target ? target[key] : (...a: unknown[]) => void log.push(`${key}(${a.map(show).join(',')})`));
    },
    set(target, key, value) {
      if (typeof key !== 'string') return false;
      log.push(`${key}=${show(value)}`);
      target[key] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, texts, images, log };
}
