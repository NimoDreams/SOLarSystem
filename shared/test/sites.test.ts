import { describe, expect, it } from 'vitest';
import { FACTORIES } from '../src/factories.js';
import { ISSUER_SITES, LAUNCHPAD_SITES, lookup, siteOf } from '../src/sites.js';

describe('siteOf', () => {
  it('is null for names that live on every object, and for an unknown id', () => {
    for (const id of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'nobody']) {
      expect(siteOf('issuer', id)).toBeNull();
      expect(siteOf('launchpad', id)).toBeNull();
    }
  });
  it('every launchpad key is a dex in FACTORIES and every value passes lookup', () => {
    const dexes = FACTORIES.map((f) => f.dex);
    for (const [k, v] of Object.entries(LAUNCHPAD_SITES)) {
      expect(dexes).toContain(k);
      expect(lookup(LAUNCHPAD_SITES, k)).toBe(v);
    }
    for (const [k, v] of Object.entries(ISSUER_SITES)) expect(lookup(ISSUER_SITES, k)).toBe(v);
  });
});

describe('lookup', () => {
  const l = (v: unknown) => ({ a: v as string });
  it('passes a plain https address', () => expect(lookup(l('https://example.org/'), 'a')).toBe('https://example.org/'));
  it('rejects other schemes, credentials, ports, junk and non-strings', () => {
    for (const v of ['http://example.org/', 'javascript:alert(1)', `https://${'u'}${'@'}example.org/`, `https://${'u'}:${'p'}${'@'}example.org/`, 'https://example.org:8443/', 'not a url', '', 5, null, undefined]) {
      expect(lookup(l(v), 'a')).toBeNull();
    }
  });
  it('uses own entries only', () => {
    expect(lookup(Object.create({ a: 'https://example.org/' }), 'a')).toBeNull();
    expect(lookup({ ['__proto__']: 'x' }, 'toString')).toBeNull();
  });
});
