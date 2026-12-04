export const AWS_CALL_TIMEOUT_MS = 30_000;

type Send<I> = (input: I, options: { abortSignal: AbortSignal }) => Promise<unknown>;

/**
 * Wraps an SDK client's send so that one call is abandoned after `timeoutMs`. The SDK's own default
 * is no timeout at all: a request that is accepted and never answered would block the publisher
 * forever. The signal bounds the whole call, and the race makes the wrapper reject even for a send
 * that ignores the signal.
 */
export function withTimeout<I>(send: Send<I>, timeoutMs: number = AWS_CALL_TIMEOUT_MS): (input: I) => Promise<unknown> {
  return (input) => {
    const signal = AbortSignal.timeout(timeoutMs);
    return new Promise((resolve, reject) => {
      const onAbort = (): void => reject(new Error(`no answer within ${Math.round(timeoutMs / 1000)} s`));
      if (signal.aborted) return onAbort();
      signal.addEventListener('abort', onAbort, { once: true });
      send(input, { abortSignal: signal }).then(resolve, reject);
    });
  };
}
