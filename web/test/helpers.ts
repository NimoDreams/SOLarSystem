import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The web workspace directory. (The jsdom environment replaces the global URL, so no URL objects here.) */
export const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** The repository root. */
export const ROOT = path.resolve(WEB, '..');

export const read = (file: string): string => readFileSync(file, 'utf8');

/** Every file below `dir`, as absolute paths. */
export function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

/** Problems that would break the Content-Security-Policy, or reach another host, in one HTML file. */
export function htmlPolicyProblems(html: string): string[] {
  const problems: string[] = [];
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    if (!/\bsrc\s*=/i.test(m[1] ?? '')) problems.push('inline script');
    if ((m[2] ?? '').trim() !== '') problems.push('script with a body');
  }
  if (/<style\b/i.test(html)) problems.push('style element');
  if (/\sstyle\s*=/i.test(html)) problems.push('style attribute');
  if (/\son[a-z]+\s*=/i.test(html)) problems.push('event handler attribute');
  // A protocol-relative reference names a host whatever its form (//localhost, //host:8080, //host).
  if (/(?:https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}/i.test(html) || /\s(?:src|href|action)\s*=\s*["']?\/\//i.test(html)) problems.push('URL with a host');
  return problems;
}
