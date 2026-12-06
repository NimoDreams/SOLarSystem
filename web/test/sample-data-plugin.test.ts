import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { sampleFileFor } from '../scripts/sample-data-plugin.js';

const ROOT = path.resolve('/srv/sample/data/v1');

describe('sampleFileFor', () => {
  it('maps a published file to its gzipped sample', () => {
    expect(sampleFileFor('/data/v1/meta.json', ROOT)).toBe(path.join(ROOT, 'meta.json.gz'));
    expect(sampleFileFor('/data/v1/tables/1796430175/memecoins-0.json', ROOT)).toBe(
      path.join(ROOT, 'tables/1796430175/memecoins-0.json.gz'),
    );
    expect(sampleFileFor('/data/v1/replay/state.json', ROOT)).toBe(path.join(ROOT, 'replay/state.json.gz'));
  });

  it('ignores a query string', () => {
    expect(sampleFileFor('/data/v1/system.json?h=f9c17f00', ROOT)).toBe(path.join(ROOT, 'system.json.gz'));
  });

  it('answers null for anything that is not a json file under /data/v1/', () => {
    expect(sampleFileFor('/data/v1/meta.json.gz', ROOT)).toBeNull();
    expect(sampleFileFor('/data/v1/meta.txt', ROOT)).toBeNull();
    expect(sampleFileFor('/data/v1/', ROOT)).toBeNull();
    expect(sampleFileFor('/data/v2/meta.json', ROOT)).toBeNull();
    expect(sampleFileFor('/data/meta.json', ROOT)).toBeNull();
    expect(sampleFileFor('/index.html', ROOT)).toBeNull();
  });

  it('refuses path traversal, plain or encoded', () => {
    expect(sampleFileFor('/data/v1/../../../package.json', ROOT)).toBeNull();
    expect(sampleFileFor('/data/v1/tables/../../v1x/meta.json', ROOT)).toBeNull();
    expect(sampleFileFor('/data/v1/%2e%2e/%2e%2e/package.json', ROOT)).toBeNull();
    expect(sampleFileFor('/data/v1/%2E%2E%2F%2E%2E%2Fpackage.json', ROOT)).toBeNull();
    expect(sampleFileFor('/data/v1/..%5c..%5cpackage.json', ROOT)).toBeNull();
    expect(sampleFileFor('/data/v1/%2fetc%2fpasswd.json', ROOT)).toBeNull();
  });

  it('refuses a null byte and a malformed escape without throwing', () => {
    expect(sampleFileFor('/data/v1/meta%00.json', ROOT)).toBeNull();
    expect(sampleFileFor('/data/v1/%E0%A4%A.json', ROOT)).toBeNull();
  });
});
