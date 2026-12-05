// Runs `npm run <script>` in each workspace that exists, skipping the rest.
// Plain `npm run --workspaces` errors when no workspace directory exists yet.
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const script = process.argv[2];
const present = ['shared', 'recorder', 'infra', 'web'].filter((w) => existsSync(`${w}/package.json`));
if (!script) {
  console.error('usage: run-workspaces.mjs <script>');
  process.exit(2);
}
if (present.length === 0) {
  console.log(`no workspaces yet; skipping ${script}`);
  process.exit(0);
}
const args = ['run', script, '--if-present', ...present.flatMap((w) => ['-w', w])];
process.exit(spawnSync('npm', args, { stdio: 'inherit' }).status ?? 1);
