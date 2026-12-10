// Starting say, ffmpeg and ffprobe for the video runners: argument arrays only, never a shell. Also the checks that
// touch the filesystem: a path is inside .superpowers/video/ by its real path, symlinks followed.
import { execFile, spawn } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { VIDEO_DIR } from './ffmpeg-args.mjs';

const execFileP = promisify(execFile);

/** A plain sentence for a process that could not be started: a tool that is not installed is named. */
export function startError(cmd, e) {
  if (e && e.code === 'ENOENT') return new Error(`${cmd} was not found; it must be installed and on the PATH for the video scripts.`);
  return new Error(`could not start ${cmd}: ${e && e.message ? e.message : e}`);
}

/** Runs `cmd` with `args`, its progress on this terminal; rejects with a plain sentence when it fails. */
export function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'inherit', 'inherit'], shell: false });
    p.on('error', (e) => reject(startError(cmd, e)));
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} stopped with code ${code}.`))));
  });
}

/** Runs `cmd` with `args` and returns { stdout, stderr }. */
export async function capture(cmd, args) {
  try {
    return await execFileP(cmd, args, { maxBuffer: 64 * 1024 * 1024, shell: false });
  } catch (e) {
    if (e && e.code === 'ENOENT') throw startError(cmd, e);
    throw new Error(`${cmd} failed: ${(e.stderr || e.message || '').toString().trim().split('\n').slice(-3).join(' ')}`);
  }
}

const seconds = (s) => {
  const d = Number(String(s).trim());
  return Number.isFinite(d) && d > 0 ? Math.round(d * 1000) / 1000 : null;
};

/** A media file's length in seconds, by ffprobe (the container's). */
export async function durationOf(file) {
  const { stdout } = await capture('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]);
  const d = seconds(stdout);
  if (d === null) throw new Error(`ffprobe could not read a length from ${rel(file)}.`);
  return d;
}

/** The length of a file's first video stream, which is what the join's concat uses; the container's when the stream gives none. */
export async function videoDurationOf(file) {
  const { stdout } = await capture('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=duration', '-of', 'csv=p=0', file]);
  return seconds(stdout.split('\n')[0] ?? '') ?? durationOf(file);
}

/** A path for messages: relative to .superpowers/video/. */
export const rel = (p) => (p.startsWith(VIDEO_DIR) ? `.superpowers/video${p.slice(VIDEO_DIR.length)}` : p);

/**
 * `p` if its real path, symlinks followed, lies inside the real path of `root`; otherwise throws a plain sentence.
 * A path not yet written is judged by its nearest existing folder. Call it after any mkdir, before ffmpeg runs.
 */
export function realInside(p, root = VIDEO_DIR) {
  const realRoot = realpathSync(root);
  let probe = path.resolve(p);
  const rest = [];
  while (!existsSync(probe)) {
    const up = path.dirname(probe);
    if (up === probe) break;
    rest.unshift(path.basename(probe));
    probe = up;
  }
  const real = path.join(realpathSync(probe), ...rest);
  if (real !== realRoot && !real.startsWith(realRoot + path.sep)) {
    throw new Error(`${rel(p)} leads to ${real}, outside .superpowers/video/ (a symlink?); the video scripts read and write only there.`);
  }
  return p;
}

/** cues.json's text as { "voice-01.wav": seconds }; anything else is refused with a sentence naming `name`. */
export function parseCues(text, name) {
  let c;
  try {
    c = JSON.parse(text);
  } catch {
    throw new Error(`${name} is not valid JSON; it should look like { "voice-01.wav": 27.5 }.`);
  }
  if (c === null || typeof c !== 'object' || Array.isArray(c)) throw new Error(`${name} must be an object of voice file names to start seconds, like { "voice-01.wav": 27.5 }.`);
  return c;
}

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
