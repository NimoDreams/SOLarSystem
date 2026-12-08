import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CSP } from '../vite.config.js';
import { htmlPolicyProblems, read, ROOT, WEB, walk } from './helpers.js';

/**
 * The three link icons, the only marks of another organisation in the repository (round-two design, "Rules that
 * change"): each site's own file, byte for byte as handed over. A change to any of them fails here.
 */
const LINK_ICONS: Readonly<Record<string, string>> = {
  'dexscreener.png': '8d195d70627f7823483348ba93f3ee7b3fb6f0b9c1d5bbd5b3bb48baf34bec67',
  'geckoterminal.svg': '996dbd67d0066ea16e52b7396fdf5f668c69918eca76e3f8e0af6c6a2821dec4',
  'solscan.svg': '0625bc3856f36fc1cd4ea919bdce4547b3539afee11361647c7d5cf53b26931b',
};

/** The policy the CloudFront stack sends, parsed from the stack's source text. */
function stackPolicy(): string {
  const source = read(path.join(ROOT, 'infra/lib/solarsystem-stack.ts'));
  const list = /const CONTENT_SECURITY_POLICY = \[([\s\S]*?)\]\.join\('; '\);/.exec(source)?.[1];
  if (list === undefined) throw new Error('CONTENT_SECURITY_POLICY array not found in the stack');
  const directives = [...list.matchAll(/"([^"]*)"|'([^']*)'/g)].map((m) => m[1] ?? m[2] ?? '');
  if (directives.length === 0) throw new Error('CONTENT_SECURITY_POLICY array is empty');
  return directives.join('; ');
}

const SINKS: readonly RegExp[] = [
  /dangerouslySetInnerHTML/,
  /innerHTML/,
  /outerHTML/,
  /insertAdjacentHTML/,
  /document\.write/,
  /\beval\s*\(/, // not an identifier that merely ends in "eval", such as retrieval(
  /\bnew\s+Function\b/,
];

/** The HTML sinks a source text uses. */
function sinksIn(text: string): string[] {
  return SINKS.filter((sink) => sink.test(text)).map((sink) => sink.source);
}

describe('policy', () => {
  it('the preview policy is the one the stack sends', () => {
    expect(stackPolicy()).toContain("default-src 'none'");
    expect(CSP).toBe(stackPolicy());
  });

  it('no source file uses an HTML sink', () => {
    const files = walk(path.join(WEB, 'src'));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      expect(sinksIn(read(file)), file).toEqual([]);
    }
  });

  it('only web/src/data/fetch.ts calls fetch', () => {
    const callers = walk(path.join(WEB, 'src')).filter((file) => /\bfetch\s*\(/.test(read(file)));
    expect(callers.map((file) => path.relative(WEB, file).split(path.sep).join('/'))).toEqual(['src/data/fetch.ts']);
  });

  it('the sink check finds eval( and new Function, but not a name ending in eval', () => {
    expect(sinksIn('eval(x)')).toHaveLength(1);
    expect(sinksIn('window.eval (x)')).toHaveLength(1);
    expect(sinksIn('new Function("x")')).toHaveLength(1);
    expect(sinksIn('el.innerHTML = x')).toHaveLength(1);
    expect(sinksIn('const r = retrieval(x); doEval(y);')).toEqual([]);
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
    expect(htmlPolicyProblems('<script src="//localhost/x.js"></script>')).toContain('URL with a host');
    expect(htmlPolicyProblems("<img src='//host:8080/x'>")).toContain('URL with a host');
    expect(htmlPolicyProblems('<a href=//cdn>')).toContain('URL with a host');
    expect(htmlPolicyProblems('<script type="module" src="/src/main.tsx"></script>')).toEqual([]);
  });

  it('the link icons are the three files handed over, unaltered, and the only image files in the web source', () => {
    const icons = path.join(WEB, 'src/cards/icons');
    for (const [name, sha256] of Object.entries(LINK_ICONS)) {
      expect(createHash('sha256').update(readFileSync(path.join(icons, name))).digest('hex'), name).toBe(sha256);
    }
    const images = walk(path.join(WEB, 'src')).filter((f) => /\.(?:svg|png|jpe?g|gif|webp|avif|ico|bmp)$/i.test(f));
    expect(images.map((f) => path.relative(icons, f)).sort()).toEqual(Object.keys(LINK_ICONS).sort());
  });

  it('the link icons are imported only by Links.tsx', () => {
    const importers = walk(path.join(WEB, 'src')).filter((f) => /\.tsx?$/.test(f) && /icons\/[a-z]+\.(?:svg|png)'/.test(read(f)));
    expect(importers.map((f) => path.relative(WEB, f).split(path.sep).join('/'))).toEqual(['src/cards/Links.tsx']);
  });
});
