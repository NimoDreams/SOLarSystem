// Scans tracked text files and the staged diff for sensitive data.
// Exports findSensitive for tests; runs the scan when executed directly.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const ALLOW_FILE = 'scripts/check-sensitive.allow.json';

const PATTERNS = [
  { kind: 'email', re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g },
  { kind: 'user-path', re: /\/Users\/[A-Za-z0-9_][A-Za-z0-9._-]*/g },
  // Round numbers (ending 000) are amounts, not account ids.
  // Standalone 12-digit number; a trailing "." only exempts it when a digit follows (decimals).
  { kind: 'aws-account-id', re: /(?<![\d.$])\d{12}(?!\d)(?!\.\d)/g },
  {
    kind: 'ip-address',
    re: /(?<![\w.])(?<!v)(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\w.]*\d)(?!-)/g,
  },
  { kind: 'api-key', re: /\b(?:CG-[A-Za-z0-9]{12,}|AKIA[0-9A-Z]{16})\b/g },
];

/** Public CI logs: never print the match itself, only a short redacted hint. */
export function formatFinding(label, file, line, kind, match) {
  return `${label}${file}:${line} ${kind} (${match.slice(0, 2)}***, ${match.length} chars)`;
}

/** @returns {{kind: string, match: string}[]} */
export function findSensitive(text, allow = []) {
  const found = [];
  for (const { kind, re } of PATTERNS) {
    for (const m of text.matchAll(re)) {
      if (allow.some((a) => m[0] === a)) continue;
      found.push({ kind, match: m[0], index: m.index });
    }
  }
  found.sort((a, b) => a.index - b.index);
  return found.map(({ kind, match }) => ({ kind, match }));
}

function loadAllow() {
  const raw = JSON.parse(readFileSync(path.join(here, 'check-sensitive.allow.json'), 'utf8'));
  for (const e of raw.entries) {
    if (!e.reason || (!e.string && !e.path)) throw new Error('allow entry needs a reason and a string or path');
  }
  return raw.entries;
}

function allowFor(entries, file) {
  // The allow-list file necessarily contains the strings it allows.
  if (file === ALLOW_FILE) return entries.filter((e) => e.string).map((e) => e.string);
  const out = [];
  for (const e of entries) {
    if (e.path && e.path !== file) continue;
    if (e.string) out.push(e.string);
  }
  return out;
}

function git(args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

function isText(buf) {
  return !buf.subarray(0, 8000).includes(0);
}

function scan(file, text, entries, label, findings) {
  if (entries.some((e) => e.path === file && !e.string)) return;
  const allow = allowFor(entries, file);
  text.split('\n').forEach((line, i) => {
    for (const f of findSensitive(line, allow)) {
      findings.push(formatFinding(label, file, i + 1, f.kind, f.match));
    }
  });
}

function main() {
  const entries = loadAllow();
  const findings = [];
  const files = git(['ls-files', '-z']).split('\0').filter(Boolean);
  for (const file of files) {
    let buf;
    try {
      buf = readFileSync(path.join(root, file));
    } catch {
      continue; // deleted or staged-for-removal
    }
    if (!isText(buf)) continue;
    scan(file, buf.toString('utf8'), entries, '', findings);
  }
  // Staged diff: added lines only, so new files not yet tracked are covered.
  const diff = git(['diff', '--cached', '--no-color', '-U0']);
  let cur = null;
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ b/')) cur = line.slice(6);
    else if (line.startsWith('+') && !line.startsWith('+++') && cur) {
      scan(cur, line.slice(1), entries, '(staged) ', findings);
    }
  }
  const unique = [...new Set(findings)];
  for (const f of unique) console.error(f);
  console.log(`${unique.length} findings`);
  process.exit(unique.length ? 1 : 0);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
