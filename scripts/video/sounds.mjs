// npm run video:sounds
// The intro's sounds, made with ffmpeg's own generators (noise and sine), no recorded audio:
//   .superpowers/video/audio/launch.wav  one rocket lifting off; the join fires it once per column
//   .superpowers/video/audio/rumble.wav  the climb
//   .superpowers/video/audio/tone.wav    a soft tone under the belt and the reveal
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { SOUND_KINDS, VIDEO_DIR, soundArgs } from './ffmpeg-args.mjs';
import { durationOf, fail, realInside, rel, run } from './proc.mjs';

const audio = path.join(VIDEO_DIR, 'audio');
try {
  mkdirSync(audio, { recursive: true });
  realInside(audio);
  for (const kind of SOUND_KINDS) {
    const out = realInside(path.join(audio, `${kind}.wav`));
    await run('ffmpeg', soundArgs({ kind, out }));
    console.log(`Wrote ${rel(out)}: ${(await durationOf(out)).toFixed(2)} s.`);
  }
} catch (e) {
  fail(e.message);
}
