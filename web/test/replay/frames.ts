// An animation frame queue for the replay tests, run by hand.

const FRAME_MS = 1000 / 60;

/** An animation frame queue the test runs by hand, at 60 frames a second. */
export function fakeFrames() {
  let queue = new Map<number, FrameRequestCallback>();
  let next = 1;
  let ms = 0;
  const raf = ((fn: FrameRequestCallback) => {
    const id = next++;
    queue.set(id, fn);
    return id;
  }) as typeof requestAnimationFrame;
  const caf = ((id: number) => void queue.delete(id)) as typeof cancelAnimationFrame;
  /** Runs `n` frames, each 1/60 s after the one before. */
  const frames = (n: number): void => {
    for (let i = 0; i < n; i++) {
      ms += FRAME_MS;
      const due = queue;
      queue = new Map();
      for (const fn of due.values()) fn(ms);
    }
  };
  return { raf, caf, frames, pending: () => queue.size };
}
