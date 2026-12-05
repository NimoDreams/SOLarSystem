import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { findSensitive } from './check-sensitive.mjs';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../web/sample/data');

function gzFiles(d) {
  return readdirSync(d, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(d, e.name);
    return e.isDirectory() ? gzFiles(p) : e.name.endsWith('.gz') ? [p] : [];
  });
}

// The scanner skips binary files, so the committed sample is re-scanned here, decompressed.
it.skipIf(!existsSync(dir))('the committed sample holds nothing sensitive (12-digit figures excepted)', () => {
  for (const file of gzFiles(dir)) {
    const hits = findSensitive(gunzipSync(readFileSync(file)).toString('utf8')).filter((h) => h.kind !== 'aws-account-id');
    expect(hits.map((h) => `${path.relative(dir, file)}: ${h.kind}`)).toEqual([]);
  }
});
