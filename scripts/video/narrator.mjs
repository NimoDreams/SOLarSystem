// npm run video:narrator [-- --voice <name>] [--only <shot>] [--rate <words a minute>]
// The stand-in narrator: each line of web/intro/timing.json spoken by the Mac's `say`, lowered and shaped by ffmpeg
// (NARRATOR_CHAIN in ffmpeg-args.mjs), levelled in two passes, one file per shot:
//   .superpowers/video/audio/narrator-standin-<shot>.wav
// An owner's take, audio/narrator-<shot>.wav or audio/narrator.wav, is used by the join in its place.
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { NARRATOR_CHAIN, VIDEO_DIR, overruns, standinArgs } from './ffmpeg-args.mjs';
import { capture, durationOf, fail, readShots, realInside, rel, run } from './proc.mjs';

const { values } = parseArgs({ options: { voice: { type: 'string' }, only: { type: 'string' }, rate: { type: 'string' } } });
const audio = path.join(VIDEO_DIR, 'audio');
const shots = readShots();
const chosen = values.only ? shots.filter((s) => s.id === values.only) : shots;
if (chosen.length === 0) fail(`No shot named ${values.only}; the shots are ${shots.map((s) => s.id).join(', ')}.`);
const rate = values.rate === undefined ? NARRATOR_CHAIN.rate : Number(values.rate);
if (!(rate >= 80 && rate <= 300)) fail(`--rate must be words a minute between 80 and 300, not ${values.rate}.`);

/** Voice names `say -v '?'` lists, e.g. "Daniel" or "Reed (English (US))", with their language. */
async function installedVoices() {
  const { stdout } = await capture('say', ['-v', '?']);
  return stdout
    .split('\n')
    .map((l) => /^(.+?)\s+([a-z]{2,3}_[A-Za-z0-9]+)\s+#/.exec(l))
    .filter(Boolean)
    .map((m) => ({ name: m[1].trim(), lang: m[2] }));
}

async function main() {
  const voices = await installedVoices();
  let voice = values.voice;
  if (voice !== undefined) {
    if (!voices.some((v) => v.name === voice)) {
      const en = voices.filter((v) => v.lang.startsWith('en_')).map((v) => v.name);
      throw new Error(`say has no voice named "${voice}". English voices here: ${en.join(', ')}.`);
    }
  } else {
    voice = NARRATOR_CHAIN.voices.find((n) => voices.some((v) => v.name === n));
    if (!voice) throw new Error(`None of the preferred voices is installed (${NARRATOR_CHAIN.voices.join(', ')}). Pass one with --voice <name>; say -v '?' lists them.`);
  }
  console.log(`Voice: ${voice}, rate ${rate}, ${NARRATOR_CHAIN.semitones} semitones, tempo ${NARRATOR_CHAIN.tempo}.`);

  mkdirSync(audio, { recursive: true });
  realInside(audio);
  const lines = [];
  for (const s of chosen) {
    const aiff = realInside(path.join(audio, `standin-${s.id}.aiff`));
    const out = realInside(path.join(audio, `narrator-standin-${s.id}.wav`));
    try {
      const first = standinArgs({ text: s.line, voice, rate, aiff, out });
      await run('say', first.say);
      const { stderr } = await capture('ffmpeg', first.measure);
      let measured;
      try {
        measured = JSON.parse(stderr.slice(stderr.lastIndexOf('{'), stderr.lastIndexOf('}') + 1));
      } catch {
        throw new Error(`ffmpeg did not report the loudness of the ${s.id} line.`);
      }
      await run('ffmpeg', standinArgs({ text: s.line, voice, rate, aiff, out, measured }).ffmpeg);
    } finally {
      rmSync(aiff, { force: true });
    }
    const durationSec = await durationOf(out);
    lines.push({ shot: s.id, durationSec });
    const own = path.join(audio, `narrator-${s.id}.wav`);
    const note = existsSync(own) ? ` (the owner's take ${rel(own)} exists and is used in its place)` : '';
    console.log(`Wrote ${rel(out)}: ${durationSec.toFixed(2)} s for a ${s.end - s.start} s shot${note}.`);
  }

  const over = overruns(lines, shots);
  if (over.length > 0) {
    throw new Error(over.map((o) => `The ${o.shot} line is ${o.bySec} s longer than its shot.`).join('\n') + '\nRe-fit web/intro/timing.json or choose a slower or faster setting; no line is cut or sped up to fit.');
  }
}

try {
  await main();
} catch (e) {
  fail(e.message);
}
