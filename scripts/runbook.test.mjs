import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const lines = readFileSync(new URL('../docs/runbook.md', import.meta.url), 'utf8').split('\n');
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');

describe('deploy commands and the site domain', () => {
  // A command line: starts (after indentation) with `npx cdk diff` or `npx cdk deploy` and carries context values.
  const commands = lines.map((text, i) => ({ text, i })).filter((l) => /^\s*npx cdk (diff|deploy) -c /.test(l.text));

  it('finds the commands it is meant to guard', () => {
    expect(commands.length).toBeGreaterThanOrEqual(7);
  });

  it('every preview or deploy command carries the two domain values, or has the reminder within six lines', () => {
    for (const c of commands) {
      const near = lines.slice(c.i, c.i + 7).join('\n');
      const ok = /-c siteDomain=\S+ -c siteCertId=\S+/.test(near);
      expect(ok, `runbook line ${c.i + 1}: ${c.text.trim()}`).toBe(true);
    }
  });

  it('the rule is stated where the runbook explains how to read commands', () => {
    const head = lines.slice(0, 20).join('\n');
    expect(head).toContain('every `cdk diff` and `cdk deploy` in this runbook needs two more values');
  });

  it('the README says a later deploy must carry them', () => {
    expect(readme).toMatch(/`siteDomain` and `siteCertId`[^\n]*\n?[^\n]*every later `cdk deploy` must carry them/);
  });

  it('names no real domain', () => {
    for (const c of commands) expect(c.text).not.toMatch(/siteDomain=(?!solarsystem\.<domain>)/);
  });
});
