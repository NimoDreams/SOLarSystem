import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { dirSink, s3Sink } from '../src/publish/sink.js';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'sink-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('dirSink', () => {
  it('writes plain JSON under data/v1/ and leaves no temporary file', async () => {
    const sink = dirSink(dir);
    await sink.put('planets/a.json', Buffer.from('{"a":1}'), 30);
    await sink.put('planets/a.json', Buffer.from('{"a":2}'), 30);
    expect(readFileSync(join(dir, 'data/v1/planets/a.json'), 'utf8')).toBe('{"a":2}');
    expect(readdirSync(join(dir, 'data/v1/planets'))).toEqual(['a.json']);
  });

  it('refuses a key that escapes the root and writes nothing', async () => {
    const sink = dirSink(join(dir, 'root'));
    await expect(sink.put('../x.json', Buffer.from('{}'), 1)).rejects.toThrow();
    await expect(sink.put('../../x.json', Buffer.from('{}'), 1)).rejects.toThrow();
    expect(existsSync(join(dir, 'root', 'data', 'x.json'))).toBe(false);
    expect(existsSync(join(dir, 'root', 'x.json'))).toBe(false);
    expect(existsSync(join(dir, 'x.json'))).toBe(false);
  });
});

describe('s3Sink', () => {
  it('gzips and sets the three headers', async () => {
    let sent: Parameters<Parameters<typeof s3Sink>[0]['send']>[0] | undefined;
    const send = async (input: NonNullable<typeof sent>): Promise<unknown> => {
      sent = input;
      return {};
    };
    await s3Sink({ bucket: 'b', send }).put('meta.json', Buffer.from('{"a":1}'), 15);
    expect(sent).toMatchObject({
      Bucket: 'b', Key: 'data/v1/meta.json', ContentType: 'application/json', ContentEncoding: 'gzip',
      CacheControl: 'public, max-age=15',
    });
    expect(gunzipSync(sent!.Body).toString()).toBe('{"a":1}');
  });

  it('lets a failed send reject', async () => {
    const sink = s3Sink({ bucket: 'b', send: async () => { throw new Error('boom'); } });
    await expect(sink.put('meta.json', Buffer.from('{}'), 15)).rejects.toThrow('boom');
  });
});
