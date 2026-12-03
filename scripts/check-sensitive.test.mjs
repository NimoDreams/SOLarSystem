import { describe, it, expect } from 'vitest';
import { findSensitive } from './check-sensitive.mjs';

describe('findSensitive', () => {
  it('flags emails', () => {
    expect(findSensitive('mail someone@example.org', [])).toEqual([
      { kind: 'email', match: 'someone@example.org' },
    ]);
  });
  it('flags user paths', () => {
    expect(findSensitive('path /Users/alice/x', [])[0].kind).toBe('user-path');
  });
  it('flags aws account ids', () => {
    expect(findSensitive('acct 123456789012 here', [])[0].kind).toBe('aws-account-id');
  });
  it('flags ip addresses', () => {
    expect(findSensitive('host 203.0.113.9', [])[0].kind).toBe('ip-address');
  });
  it('flags api keys', () => {
    expect(findSensitive('x-cg-pro-api-key: CG-abc123def456ghi789', [])[0].kind).toBe('api-key');
  });
  it('honours the allow list', () => {
    expect(findSensitive('noreply@anthropic.com', ['noreply@anthropic.com'])).toEqual([]);
  });
  it('ignores large numbers, versions and the literal /Users/... placeholder', () => {
    expect(findSensitive('liquidity 250000000000 usd, v1.2.3.4-beta', [])).toEqual([]);
    expect(findSensitive('no /Users/... paths', [])).toEqual([]);
    expect(findSensitive('price $123456789012', [])).toEqual([]);
  });
});
