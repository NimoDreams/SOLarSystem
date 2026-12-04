import { describe, expect, it } from 'vitest';
import { AWS_CALL_TIMEOUT_MS, withTimeout } from '../src/publish/aws-call.js';

describe('withTimeout', () => {
  it('defaults to 30 seconds', () => {
    expect(AWS_CALL_TIMEOUT_MS).toBe(30_000);
  });
  it('rejects within the timeout when send never answers', async () => {
    const started = Date.now();
    const call = withTimeout<string>(() => new Promise(() => {}), 50);
    await expect(call('x')).rejects.toThrow(/no answer within/);
    expect(Date.now() - started).toBeLessThan(1000);
  });
  it('hands send the input and an abort signal that fires at the timeout', async () => {
    let seen: AbortSignal | undefined;
    const call = withTimeout<string>((input, o) => { seen = o.abortSignal; return new Promise(() => { void input; }); }, 30);
    await call('x').catch(() => {});
    expect(seen?.aborted).toBe(true);
  });
  it('passes through a result and an error', async () => {
    await expect(withTimeout<number>(async (n) => n + 1, 1000)(1)).resolves.toBe(2);
    await expect(withTimeout<number>(async () => { throw new Error('boom'); }, 1000)(1)).rejects.toThrow('boom');
  });
});
