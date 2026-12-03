import { describe, it, expect } from 'vitest';
import { findSensitive, formatFinding } from './check-sensitive.mjs';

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
    expect(findSensitive('price 3.123456789012 and $123456789012, v1.2.3.4-beta', [])).toEqual([]);
    expect(findSensitive('no /Users/... paths', [])).toEqual([]);
  });
  it('flags account ids before a period, in hostnames, and round numbers', () => {
    expect(findSensitive('account 123456789012.', [])[0].kind).toBe('aws-account-id');
    expect(findSensitive('123456789012.dkr.ecr.us-east-1.amazonaws.com', [])[0].kind).toBe('aws-account-id');
    expect(findSensitive('liquidity 250000000000 usd', [])[0].kind).toBe('aws-account-id');
  });
  it('never prints the full match', () => {
    const out = formatFinding('', 'a.txt', 3, 'email', 'someone@example.org');
    expect(out).toContain('a.txt:3 email');
    expect(out).not.toContain('someone@example.org');
  });
});
