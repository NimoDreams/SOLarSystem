import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** recorder/src or recorder/dist -> repository root. */
export function repoRoot(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
}

/** SOLARSYSTEM_DB (relative to the working directory) or data/solarsystem.db in the repository root. */
export function resolveDbPath(env: Record<string, string | undefined> = process.env): string {
  const configured = env['SOLARSYSTEM_DB'];
  return configured ? resolve(configured) : resolve(repoRoot(), 'data', 'solarsystem.db');
}

/** The path as shown in logs: relative to the repository root, never an absolute home path. */
export function displayPath(path: string): string {
  return relative(repoRoot(), path) || '.';
}
