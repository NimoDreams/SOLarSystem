import { randomBytes } from 'node:crypto';
import { mkdir, rename, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, resolve, sep } from 'node:path';
import { gzipSync } from 'node:zlib';
import { DATA_PREFIX } from '@solarsystem/shared';

export interface Sink {
  put(key: string, body: Buffer, cacheSeconds: number): Promise<void>;
}

/** Writes <root>/<DATA_PREFIX><key> as plain JSON, through a temporary file and a rename. */
export function dirSink(root: string): Sink {
  const base = resolve(root, DATA_PREFIX);
  return {
    async put(key, body) {
      const target = resolve(base, key);
      if (!target.startsWith(base + sep)) throw new Error('refusing a key outside the publish folder');
      await mkdir(dirname(target), { recursive: true });
      // Same directory as the target, so the rename is atomic and a reader never sees half a file.
      const tmp = resolve(dirname(target), `.${basename(target)}.${randomBytes(6).toString('hex')}.tmp`);
      try {
        await writeFile(tmp, body);
        await rename(tmp, target);
      } catch (e) {
        await unlink(tmp).catch(() => {});
        throw e;
      }
    },
  };
}

export interface S3PutInput {
  Bucket: string;
  Key: string;
  Body: Buffer;
  ContentType: string;
  ContentEncoding: string;
  CacheControl: string;
}

/** Puts <DATA_PREFIX><key> gzipped, with ContentType application/json, ContentEncoding gzip and CacheControl "public, max-age=<n>". */
export function s3Sink(o: { bucket: string; send: (input: S3PutInput) => Promise<unknown> }): Sink {
  return {
    async put(key, body, cacheSeconds) {
      await o.send({
        Bucket: o.bucket,
        Key: `${DATA_PREFIX}${key}`,
        Body: gzipSync(body),
        ContentType: 'application/json',
        ContentEncoding: 'gzip',
        CacheControl: `public, max-age=${cacheSeconds}`,
      });
    },
  };
}
