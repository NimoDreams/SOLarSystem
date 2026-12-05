import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CSP } from '../vite.config.js';
import { htmlPolicyProblems, read, ROOT, WEB, walk } from './helpers.js';

/** The policy the CloudFront stack sends, parsed from the stack's source text. */
function stackPolicy(): string {
  const source = read(path.join(ROOT, 'infra/lib/solarsystem-stack.ts'));
  const list = /const CONTENT_SECURITY_POLICY = \[([\s\S]*?)\]\.join\('; '\);/.exec(source)?.[1];
  if (list === undefined) throw new Error('CONTENT_SECURITY_POLICY array not found in the stack');
  const directives = [...list.matchAll(/"([^"]*)"|'([^']*)'/g)].map((m) => m[1] ?? m[2] ?? '');
  if (directives.length === 0) throw new Error('CONTENT_SECURITY_POLICY array is empty');
  return directives.join('; ');
}

const SINKS = [
  'dangerouslySetInnerHTML',
  'innerHTML',
  'outerHTML',
  'insertAdjacentHTML',
  'document.write',
  'eval(',
  'new Function',
];

describe('policy', () => {
  it('the preview policy is the one the stack sends', () => {
    expect(stackPolicy()).toContain("default-src 'none'");
    expect(CSP).toBe(stackPolicy());
  });

  it('no source file uses an HTML sink', () => {
    const files = walk(path.join(WEB, 'src'));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const text = read(file);
      for (const sink of SINKS) expect(text.includes(sink), `${sink} in ${file}`).toBe(false);
    }
  });

  it('index.html and 404.html have no inline script, no style element, no style attribute and no URL with a host', () => {
    for (const file of ['index.html', 'public/404.html']) {
      expect(htmlPolicyProblems(read(path.join(WEB, file))), file).toEqual([]);
    }
  });

  it('the policy check catches each kind of problem', () => {
    expect(htmlPolicyProblems('<script>alert(1)</script>')).toContain('inline script');
    expect(htmlPolicyProblems('<style>p{}</style>')).toContain('style element');
    expect(htmlPolicyProblems('<p style="color:red">')).toContain('style attribute');
    expect(htmlPolicyProblems('<a href="https://example.com/">')).toContain('URL with a host');
    expect(htmlPolicyProblems('<link href="//example.com/x.css">')).toContain('URL with a host');
    expect(htmlPolicyProblems('<script type="module" src="/src/main.tsx"></script>')).toEqual([]);
  });
});
