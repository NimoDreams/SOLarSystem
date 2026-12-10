// npm run video:intro   frames + narrator + sounds (+ music)    -> .superpowers/video/out/intro.mp4
// npm run video:final   intro + takes/demo-*.mov + takes/voice-*.wav at takes/cues.json (+ music)
//                                                              -> .superpowers/video/out/solarsystem-demo.mp4
// Options: --dry-run prints the ffmpeg arguments and starts nothing; --takes <dir> and --out <file> (final only)
// point at another folder or file inside .superpowers/video/. No narrator line is ever cut or sped up: a take longer
// than its shot stops the join with the overrun in seconds. The final cut is never longer than 180 s.
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { FPS, MAX_FINAL_SEC, VIDEO_DIR, finalArgs, insideVideo, introArgs, introSounds, overruns, totalSec } from './ffmpeg-args.mjs';
import { capture, durationOf, fail, parseCues, readShots, realInside, rel, run, videoDurationOf } from './proc.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { 'dry-run': { type: 'boolean', default: false }, takes: { type: 'string' }, out: { type: 'string' } },
});
const what = positionals[0];
const dry = values['dry-run'];
const audio = path.join(VIDEO_DIR, 'audio');
const outDir = path.join(VIDEO_DIR, 'out');
const introFile = path.join(outDir, 'intro.mp4');

const nonEmpty = (f) => existsSync(f) && statSync(f).isFile() && statSync(f).size > 0;
/** The first audio/music.<ext>, by name, or null. */
function findMusic() {
  if (!existsSync(audio)) return null;
  const m = readdirSync(audio)
    .filter((n) => /^music\.(wav|mp3|m4a|aac|flac|aif|aiff|ogg)$/i.test(n))
    .sort();
  return m.length > 0 ? realInside(path.join(audio, m[0])) : null;
}
const quote = (a) => (/^[\w@%+=:,./-]+$/.test(a) ? a : `'${a.replace(/'/g, `'\\''`)}'`);

async function render(args, out) {
  mkdirSync(path.dirname(insideVideo(out)), { recursive: true });
  // By real path, after the mkdir: an out/ that is a symlink leading elsewhere is refused before ffmpeg writes.
  realInside(path.dirname(out));
  realInside(out);
  if (dry) {
    console.log(`Dry run, nothing started. ffmpeg would be given ${args.length} arguments:`);
    console.log(['ffmpeg', ...args].map(quote).join(' \\\n  '));
    return false;
  }
  await run('ffmpeg', args);
  return true;
}

async function intro() {
  const shots = readShots();
  const durationSec = shots.at(-1).end;
  const frames = Math.round(durationSec * FPS);
  const framesDir = path.join(VIDEO_DIR, 'frames');
  if (existsSync(framesDir)) realInside(framesDir);
  for (let n = 0; n < frames; n++) {
    const f = path.join(framesDir, `${String(n).padStart(5, '0')}.png`);
    if (!nonEmpty(f)) fail(`${rel(f)} is missing or empty (the intro needs ${frames} frames). Make them with npm run dev:web and the intro page at /intro/?record=1; see scripts/video/README.md.`);
    realInside(f);
  }

  let lines = [];
  const whole = path.join(audio, 'narrator.wav');
  if (nonEmpty(whole)) {
    realInside(whole);
    const d = await durationOf(whole);
    if (d > durationSec) fail(`${rel(whole)} is ${d} s, ${Math.round((d - durationSec) * 1000) / 1000} s longer than the ${durationSec} s intro. Re-fit web/intro/timing.json and record the frames again; nothing is cut.`);
    lines = [{ shot: 'whole intro', file: whole, start: 0, durationSec: d }];
    console.log(`Narrator: the owner's take ${rel(whole)} for the whole intro, ${d} s.`);
  } else {
    for (const s of shots) {
      const own = path.join(audio, `narrator-${s.id}.wav`);
      const standin = path.join(audio, `narrator-standin-${s.id}.wav`);
      const file = nonEmpty(own) ? own : nonEmpty(standin) ? standin : null;
      if (!file) {
        console.log(`Narrator: no take for ${s.id}, so that shot is silent (npm run video:narrator makes the stand-in).`);
        continue;
      }
      realInside(file);
      const d = await durationOf(file);
      lines.push({ shot: s.id, file, start: s.start, durationSec: d });
      console.log(`Narrator: ${s.id} from ${rel(file)}, ${d.toFixed(2)} s of ${s.end - s.start} s.`);
    }
    const over = overruns(lines, shots);
    if (over.length > 0) {
      fail(over.map((o) => `The ${o.shot} narrator take is ${o.bySec} s longer than its shot.`).join('\n') + '\nNo line is cut or sped up: re-fit web/intro/timing.json, record the frames again, then run video:intro.');
    }
  }

  const commercialSrc = readFileSync(new URL('../../web/intro/commercial.ts', import.meta.url), 'utf8');
  const sounds = introSounds({ shots, commercialSrc, audioDir: audio });
  for (const f of new Set(sounds.map((s) => s.file))) {
    if (!nonEmpty(f)) fail(`${rel(f)} is missing. Make the sounds with npm run video:sounds.`);
    realInside(f);
  }
  const music = findMusic();
  console.log(music ? `Music: ${rel(music)}.` : 'Music: no audio/music.* found, so the intro is made without music.');

  let args;
  try {
    args = introArgs({ framesDir, fps: FPS, durationSec, lines, sounds, music, out: introFile });
  } catch (e) {
    fail(e.message);
  }
  if (await render(args, introFile)) {
    console.log(`Wrote ${rel(introFile)}: ${(await durationOf(introFile)).toFixed(3)} s.`);
  }
}

async function final() {
  const takesDir = insideVideo(values.takes ? path.resolve(values.takes) : path.join(VIDEO_DIR, 'takes'));
  const out = insideVideo(values.out ? path.resolve(values.out) : path.join(outDir, 'solarsystem-demo.mp4'));
  if (!nonEmpty(introFile)) fail(`${rel(introFile)} is missing. Make it with npm run video:intro.`);
  if (!existsSync(takesDir)) fail(`${rel(takesDir)} does not exist. Put the demo recordings there as demo-*.mov.`);
  realInside(takesDir);
  realInside(introFile);
  const names = readdirSync(takesDir).sort();
  const takeNames = names.filter((n) => /^demo-.*\.mov$/i.test(n));
  if (takeNames.length === 0) fail(`No demo-*.mov in ${rel(takesDir)}. Put the demo recordings there, named in the order they play.`);
  const voiceNames = names.filter((n) => /^voice-.*\.wav$/i.test(n));
  let cues = {};
  const cuesFile = path.join(takesDir, 'cues.json');
  if (voiceNames.length > 0) {
    if (!nonEmpty(cuesFile)) fail(`${rel(cuesFile)} is missing. It gives each voice take's start in the final cut, in seconds: { "voice-01.wav": 27.5 }.`);
    cues = parseCues(readFileSync(realInside(cuesFile), 'utf8'), rel(cuesFile));
  }
  for (const k of Object.keys(cues)) if (!voiceNames.includes(k)) fail(`${rel(cuesFile)} names ${k}, which is not a voice-*.wav in ${rel(takesDir)}.`);
  for (const n of voiceNames) if (typeof cues[n] !== 'number' || !(cues[n] >= 0)) fail(`${rel(cuesFile)} gives no start, in seconds, for ${n}.`);

  // The concat joins video streams, so the intro and each take count for their video's length, not the container's.
  const intro = { file: introFile, durationSec: await videoDurationOf(introFile) };
  const takes = [];
  for (const n of takeNames) takes.push({ file: realInside(path.join(takesDir, n)), durationSec: await videoDurationOf(path.join(takesDir, n)) });
  const voices = [];
  for (const n of voiceNames) voices.push({ file: realInside(path.join(takesDir, n)), start: cues[n], durationSec: await durationOf(path.join(takesDir, n)) });
  const music = findMusic();
  console.log(`Intro ${intro.durationSec} s; takes: ${takes.map((t) => `${path.basename(t.file)} ${t.durationSec} s`).join(', ')}; total ${totalSec(intro.durationSec, takes.map((t) => t.durationSec))} s of at most ${MAX_FINAL_SEC} s.`);
  console.log(voices.length > 0 ? `Voices: ${voices.map((v) => `${path.basename(v.file)} at ${v.start} s`).join(', ')}.` : 'Voices: none.');
  console.log(music ? `Music: ${rel(music)}.` : 'Music: no audio/music.* found, so the final cut has no music.');

  let args;
  try {
    args = finalArgs({ intro, takes, voices, music, out, maxSec: MAX_FINAL_SEC });
  } catch (e) {
    fail(e.message);
  }
  if (await render(args, out)) {
    const d = await durationOf(out);
    if (d > MAX_FINAL_SEC + 0.1) fail(`${rel(out)} came out ${d} s, longer than ${MAX_FINAL_SEC} s.`);
    const { stdout } = await capture('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,width,height', '-of', 'csv=p=0', out]);
    console.log(`Wrote ${rel(out)}: ${d.toFixed(3)} s (${stdout.trim().split('\n').join('; ')}).`);
  }
}

try {
  if (what === 'intro') await intro();
  else if (what === 'final') await final();
  else fail('Say what to join: node scripts/video/join.mjs intro | final [--dry-run] [--takes <dir>] [--out <file>].');
} catch (e) {
  fail(e.message);
}
