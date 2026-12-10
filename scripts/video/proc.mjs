// Starting say, ffmpeg and ffprobe for the video runners: argument arrays only, never a shell.
import { execFile, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { VIDEO_DIR } from './ffmpeg-args.mjs';

const execFileP = promisify(execFile);

/** Runs `cmd` with `args`, its progress on this terminal; rejects with a plain sentence when it fails. */
export function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'inherit', 'inherit'], shell: false });
    p.on('error', (e) => reject(new Error(`could not start ${cmd}: ${e.message}`)));
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} stopped with code ${code}`))));
  });
}

/** Runs `cmd` with `args` and returns { stdout, stderr }. */
export async function capture(cmd, args) {
  try {
    return await execFileP(cmd, args, { maxBuffer: 64 * 1024 * 1024, shell: false });
  } catch (e) {
    throw new Error(`${cmd} failed: ${(e.stderr || e.message || '').toString().trim().split('\n').slice(-3).join(' ')}`);
  }
}

/** A media file's length in seconds, by ffprobe. */
export async function durationOf(file) {
  const { stdout } = await capture('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]);
  const d = Number(stdout.trim());
  if (!Number.isFinite(d) || d <= 0) throw new Error(`ffprobe could not read a length from ${rel(file)}`);
  return Math.round(d * 1000) / 1000;
}

/** A path for messages: relative to .superpowers/video/. */
export const rel = (p) => (p.startsWith(VIDEO_DIR) ? `.superpowers/video${p.slice(VIDEO_DIR.length)}` : p);

/** The intro's shots, from web/intro/timing.json. */
export function readShots() {
  const t = JSON.parse(readFileSync(new URL('../../web/intro/timing.json', import.meta.url), 'utf8'));
  return t.shots;
}

/** Prints a plain sentence and leaves with code 1. */
export function fail(message) {
  console.error(message);
  process.exit(1);
}
