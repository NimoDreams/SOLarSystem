// Argument lists for `say`, `ffmpeg` and the intro's mix (design 7.3, 7.4). Pure functions: no process is started
// here, nothing is read or written. Every path is its own array element and is checked to lie inside
// .superpowers/video/, which git ignores; the runners (narrator.mjs, sounds.mjs, join.mjs) start the processes.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The folder every input and output of the video lives in. */
export const VIDEO_DIR = path.resolve(fileURLToPath(new URL('../../.superpowers/video/', import.meta.url)));
export const FPS = 30;
export const WIDTH = 1920;
export const HEIGHT = 1080;
/** The finished video may never be longer than this (design 7.1). */
export const MAX_FINAL_SEC = 180;

/**
 * The stand-in narrator: the Mac's `say`, then one ffmpeg chain. Every knob of the sound is here, so the voice can be
 * tuned from the owner's ear without touching code elsewhere.
 */
export const NARRATOR_CHAIN = {
  /** Tried in order; the first one `say -v '?'` lists is used. Premium and Enhanced voices first. */
  voices: [
    'Evan (Premium)',
    'Evan (Enhanced)',
    'Daniel (Premium)',
    'Daniel (Enhanced)',
    'Alex',
    'Daniel',
    'Reed (English (US))',
    'Reed (English (UK))',
    'Rocko (English (US))',
    'Ralph',
  ],
  /** `say -r`, words a minute. Compact voices step their rate: 150 is the slowest step that stays crisp. */
  rate: 150,
  /** Silence, in ms, `say` puts after an ellipsis inside a line ("In a world... where"). */
  pauseMs: 650,
  /** Silence, in ms, `say` puts between two sentences of one line ("...heard from again. This one..."). */
  sentencePauseMs: 550,
  /** Pitch change, in semitones, with the speed kept (asetrate, then atempo undoes the speed change). */
  semitones: -3.5,
  /** Final speed against `say`'s own, below 1 for the slow trailer delivery. Never set per line, never to fit. */
  tempo: 0.88,
  /** Rumble and breath below this are cut. */
  highpassHz: 70,
  /** Chest: a low shelf. */
  lowShelf: { f: 140, g: 5 },
  /** Mud cut and presence lift, so the lowered voice stays clear. */
  mud: { f: 360, g: -3, q: 1.1 },
  presence: { f: 2800, g: 3, q: 1.2 },
  /** Air above this is rolled off: a darker, closer voice. */
  lowpassHz: 9000,
  compressor: 'threshold=-22dB:ratio=3.5:attack=4:release=140:makeup=2.5',
  /** A short, dark room: three early reflections; the lowpass after it darkens them too. */
  echo: 'in_gain=0.9:out_gain=0.9:delays=37|71|113:decays=0.2|0.13|0.08',
  /** Room left at the end of a line for the reflections to ring out. */
  tailSec: 0.3,
  /** Each line is levelled to this (EBU R128, two passes). */
  loudness: { I: -18, TP: -2, LRA: 7 },
};

/** Levels of the intro's mix, in dB, and how the bed ducks under the voice. */
export const MIX = {
  launchDb: -5,
  rumbleDb: -3,
  toneDb: -6,
  musicDb: -14,
  /** In the final cut, music under the owner's voice and the demo: lower again. */
  finalMusicDb: -22,
  /** The owner's voice takes are each levelled to this (one-pass loudnorm), near the intro's narrator after masterDb. */
  voiceLufs: -15,
  duck: 'threshold=0.03:ratio=6:attack=20:release=450:makeup=1',
  /** Gain on the whole mix before the limiter, toward about -16 LUFS for the web. */
  masterDb: 3,
  /** The master's ceiling, linear: -1 dBFS. */
  limit: 0.891,
};

const r3 = (x) => Math.round(x * 1000) / 1000;
const num = (x) => String(r3(x));

/** `p`, resolved, if it lies inside .superpowers/video/; otherwise throws. */
export function insideVideo(p) {
  if (typeof p !== 'string' || p === '') throw new Error('a video path is missing; it must lie inside .superpowers/video/');
  const r = path.resolve(p);
  if (!r.startsWith(VIDEO_DIR + path.sep)) throw new Error(`${p} is outside .superpowers/video/; the video scripts read and write only there`);
  return r;
}

/**
 * The text handed to `say` for one narration line. The words are the line's own; only delivery changes: the
 * ellipsis becomes "..." (ASCII), an ellipsis inside the line is followed by a pause, a full stop inside the line
 * (one sentence ending, another beginning) by a shorter one, and a leading ellipsis (the line carrying on from the one
 * before) is dropped, since `say` would read nothing from it.
 */
export function sayText(line, pauseMs = NARRATOR_CHAIN.pauseMs, sentencePauseMs = NARRATOR_CHAIN.sentencePauseMs) {
  let s = line.replace(/\u2026/g, '...').replace(/\s+/g, ' ').trim();
  s = s.replace(/^\.\.\.\s*/, '');
  s = s.replace(/\.\.\.\s+(?=\S)/g, `... [[slnc ${pauseMs}]] `);
  s = s.replace(/(?<!\.)([.!?])\s+(?=[A-Z])/g, `$1 [[slnc ${sentencePauseMs}]] `);
  if (s.startsWith('-')) throw new Error(`a narration line may not start with "-": ${line}`);
  return s;
}

/** The ffmpeg filter that turns `say`'s voice into the stand-in narrator, before levelling. */
export function narratorFilter(c = NARRATOR_CHAIN) {
  const rate = Math.round(48000 * 2 ** (c.semitones / 12));
  const tempo = c.tempo / (rate / 48000);
  return [
    'aresample=48000',
    `highpass=f=${c.highpassHz}`,
    `asetrate=${rate}`,
    'aresample=48000',
    `atempo=${tempo.toFixed(4)}`,
    `lowshelf=f=${c.lowShelf.f}:g=${c.lowShelf.g}`,
    `equalizer=f=${c.mud.f}:t=q:w=${c.mud.q}:g=${c.mud.g}`,
    `equalizer=f=${c.presence.f}:t=q:w=${c.presence.q}:g=${c.presence.g}`,
    `acompressor=${c.compressor}`,
    `apad=pad_dur=${c.tailSec}`,
    `aecho=${c.echo}`,
    `lowpass=f=${c.lowpassHz}`,
  ].join(',');
}

/**
 * One stand-in line: `say` writes `aiff`; ffmpeg measures the shaped voice (`measure`, prints loudnorm JSON on
 * stderr), then writes `out` levelled with those measurements (`ffmpeg`, once `measured` is given).
 */
export function standinArgs({ text, voice, rate, aiff, out, measured, chain = NARRATOR_CHAIN }) {
  const a = insideVideo(aiff);
  const o = insideVideo(out);
  const say = ['-v', voice, '-r', String(rate ?? chain.rate), '-o', a, sayText(text, chain.pauseMs, chain.sentencePauseMs)];
  const L = chain.loudness;
  const base = `${narratorFilter(chain)},loudnorm=I=${L.I}:TP=${L.TP}:LRA=${L.LRA}`;
  const measure = ['-hide_banner', '-nostats', '-i', a, '-af', `${base}:print_format=json`, '-f', 'null', '-'];
  const level = measured
    ? `:measured_I=${measured.input_i}:measured_TP=${measured.input_tp}:measured_LRA=${measured.input_lra}` +
      `:measured_thresh=${measured.input_thresh}:offset=${measured.target_offset}:linear=true:print_format=none`
    : ':print_format=none';
  const ffmpeg = ['-hide_banner', '-v', 'error', '-y', '-i', a, '-af', `${base}${level},aresample=48000`, '-ar', '48000', '-ac', '1', '-c:a', 'pcm_s16le', o];
  return { say, measure, ffmpeg };
}

/** Narrator takes longer than their shot: [{ shot, bySec }]. A take exactly as long fits; an absent one is skipped. */
export function overruns(lines, shots) {
  const out = [];
  for (const l of lines) {
    if (typeof l.durationSec !== 'number') continue;
    const s = shots.find((x) => x.id === l.shot);
    if (!s) throw new Error(`no shot named ${l.shot} in web/intro/timing.json`);
    const by = r3(l.durationSec - (s.end - s.start));
    if (by > 0) out.push({ shot: l.shot, bySec: by });
  }
  return out;
}

/** Length of the final cut: the intro, then every take. */
export function totalSec(introSec, takeSecs) {
  return r3(takeSecs.reduce((a, b) => a + b, introSec));
}

/** When each column's rocket fires, read from commercial.ts's LOOK.columns (firstFireSec, fireGapSec). */
export function fireTimes(commercialSrc, columnsStart, count = 4) {
  const first = /firstFireSec:\s*([\d.]+)/.exec(commercialSrc);
  const gap = /fireGapSec:\s*([\d.]+)/.exec(commercialSrc);
  if (!first || !gap) throw new Error('web/intro/commercial.ts no longer names firstFireSec and fireGapSec; the launch sounds cannot be placed');
  return Array.from({ length: count }, (_, i) => r3(columnsStart + Number(first[1]) + i * Number(gap[1])));
}

/** The intro's sounds: a launch per column, panned left to right; a rumble through the climb; a soft tone under the reveal. */
export function introSounds({ shots, commercialSrc, audioDir }) {
  const at = (id) => {
    const s = shots.find((x) => x.id === id);
    if (!s) throw new Error(`no shot named ${id} in web/intro/timing.json`);
    return s;
  };
  const fires = fireTimes(commercialSrc, at('columns').start);
  const pans = fires.map((_, i) => (fires.length === 1 ? 0 : -0.75 + (1.5 * i) / (fires.length - 1)));
  return [
    ...fires.map((start, i) => ({ file: path.join(audioDir, 'launch.wav'), start, gainDb: MIX.launchDb, pan: pans[i] })),
    { file: path.join(audioDir, 'rumble.wav'), start: at('climb').start, gainDb: MIX.rumbleDb, pan: 0 },
    { file: path.join(audioDir, 'tone.wav'), start: at('reveal').start, gainDb: MIX.toneDb, pan: 0 },
  ];
}

const stereo = 'aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo';
const delay = (sec) => `adelay=${Math.round(sec * 1000)}:all=1`;
const limiter = (gainDb) => `volume=${gainDb}dB,alimiter=limit=${MIX.limit}:attack=5:release=80:level=false`;
/** Constant-power pan, unity in the centre: p from -1 (left) to 1 (right). */
function panFilter(p) {
  const a = ((Math.max(-1, Math.min(1, p)) + 1) * Math.PI) / 4;
  return `pan=stereo|c0=${(Math.cos(a) * Math.SQRT2).toFixed(4)}*c0|c1=${(Math.sin(a) * Math.SQRT2).toFixed(4)}*c1`;
}
/** Labels joined by amix (no level change), or passed through when there is one. */
function mixOf(labels, out, extra = '') {
  if (labels.length === 1) return `${labels[0]}anull${extra}[${out}]`;
  return `${labels.join('')}amix=inputs=${labels.length}:normalize=0:duration=longest${extra}[${out}]`;
}
const encode = (crf) => ['-c:v', 'libx264', '-preset', 'slow', '-crf', String(crf), '-pix_fmt', 'yuv420p', '-r', String(FPS), '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2'];

/**
 * The intro: frames NNNNN.png at `fps`, each narrator line delayed to its start (never trimmed, never re-timed), the
 * sounds and the music as a bed that ducks under the voice, limited to -1 dBFS, `durationSec` long.
 * lines: [{ shot, file, start, durationSec }]; a shot with no line is silent. sounds: [{ file, start, gainDb, pan }].
 */
export function introArgs({ framesDir, fps = FPS, durationSec, lines, sounds = [], music = null, out }) {
  const o = insideVideo(out);
  const frames = insideVideo(framesDir);
  if (frames.includes('%')) throw new Error(`the frames folder ${framesDir} has % in its path, which would break the frame pattern NNNNN.png; move it to a path without %`);
  if (!(durationSec > 0)) throw new Error('the intro needs its length in seconds');
  for (const l of lines) {
    const past = r3(l.start + l.durationSec - durationSec);
    if (past > 0) throw new Error(`the narrator line for ${l.shot} runs ${past} s past the end of the intro`);
  }
  const args = ['-hide_banner', '-v', 'error', '-stats', '-y', '-framerate', String(fps), '-start_number', '0', '-i', path.join(frames, '%05d.png')];
  const f = [`[0:v]scale=${WIDTH}:${HEIGHT}:flags=lanczos,setsar=1,format=yuv420p[vout]`];
  let n = 1;
  const nar = lines.map((l, k) => {
    args.push('-i', insideVideo(l.file));
    f.push(`[${n++}:a]${stereo},${delay(l.start)}[n${k}]`);
    return `[n${k}]`;
  });
  if (nar.length === 0) f.push('anullsrc=r=48000:cl=stereo[nar]');
  else f.push(mixOf(nar, 'nar', ',apad'));
  const bed = sounds.map((s, k) => {
    args.push('-i', insideVideo(s.file));
    f.push(`[${n++}:a]${stereo},${panFilter(s.pan ?? 0)},volume=${s.gainDb ?? 0}dB,${delay(s.start)}[s${k}]`);
    return `[s${k}]`;
  });
  if (music) {
    args.push('-i', insideVideo(music));
    f.push(`[${n++}:a]${stereo},volume=${MIX.musicDb}dB,afade=t=in:d=1.5[m]`);
    bed.push('[m]');
  }
  const end = `${limiter(MIX.masterDb)},atrim=0:${num(durationSec)},asetpts=PTS-STARTPTS[aout]`;
  if (bed.length === 0) {
    f.push(`[nar]${end}`);
  } else {
    f.push(mixOf(bed, 'bed', ',apad'));
    f.push('[nar]asplit=2[narmix][narkey]');
    f.push(`[bed][narkey]sidechaincompress=${MIX.duck}[bedd]`);
    f.push(`[narmix][bedd]amix=inputs=2:normalize=0:duration=longest,${end}`);
  }
  args.push('-filter_complex', f.join(';'), '-map', '[vout]', '-map', '[aout]', ...encode(16), '-t', num(durationSec), '-movflags', '+faststart', o);
  return args;
}

/**
 * The final cut: the intro, then each take scaled to 1920x1080 at 30 fps, joined end to end; the intro's own sound;
 * the owner's voice takes at their cues; the music continued from the intro's end, lower, ducked under the voice.
 * intro: { file, durationSec }; takes: [{ file, durationSec }]; voices: [{ file, start, durationSec }].
 */
export function finalArgs({ intro, takes, voices = [], music = null, out, maxSec = MAX_FINAL_SEC }) {
  const o = insideVideo(out);
  const total = totalSec(intro.durationSec, takes.map((t) => t.durationSec));
  if (total > maxSec) throw new Error(`the final cut would be ${total} s, longer than the ${maxSec} s limit, by ${r3(total - maxSec)} s`);
  for (const v of voices) {
    if (v.start < intro.durationSec) throw new Error(`${path.basename(v.file)} starts at ${v.start} s, inside the intro (which ends at ${intro.durationSec} s)`);
    const past = r3(v.start + v.durationSec - total);
    if (past > 0) throw new Error(`${path.basename(v.file)} runs ${past} s past the end of the final cut (${total} s)`);
  }
  const args = ['-hide_banner', '-v', 'error', '-stats', '-y', '-i', insideVideo(intro.file)];
  for (const t of takes) args.push('-i', insideVideo(t.file));
  const fit = `scale=${WIDTH}:${HEIGHT}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${WIDTH}:${HEIGHT}:(ow-iw)/2:(oh-ih)/2:color=black,fps=${FPS},setsar=1,format=yuv420p,setpts=PTS-STARTPTS`;
  const f = [];
  const vids = [intro, ...takes].map((_, k) => {
    f.push(`[${k}:v]${fit}[v${k}]`);
    return `[v${k}]`;
  });
  f.push(`${vids.join('')}concat=n=${vids.length}:v=1:a=0[vout]`);
  f.push(`[0:a]${stereo},apad[introa]`);
  let n = 1 + takes.length;
  const vox = voices.map((v, k) => {
    args.push('-i', insideVideo(v.file));
    f.push(`[${n++}:a]${stereo},loudnorm=I=${MIX.voiceLufs}:TP=-2:LRA=11,${stereo},${delay(v.start)}[o${k}]`);
    return `[o${k}]`;
  });
  const parts = ['[introa]'];
  if (vox.length > 0) {
    f.push(mixOf(vox, 'vox', ',apad'));
    f.push('[vox]asplit=2[voxmix][voxkey]');
    parts.push('[voxmix]');
  }
  if (music) {
    args.push('-ss', num(intro.durationSec), '-i', insideVideo(music));
    // From the level the music had at the end of the intro (its own level plus the intro's master gain) down to the
    // final level over two seconds, so the music carries on across the cut without a step.
    const from = MIX.musicDb + MIX.masterDb;
    const to = MIX.finalMusicDb;
    const ramp = `volume='pow(10,(if(lt(t,2),${from}+(${to - from})*t/2,${to}))/20)':eval=frame`;
    f.push(`[${n++}:a]${stereo},${ramp},afade=t=out:st=${num(Math.max(0, total - intro.durationSec - 3))}:d=3,${delay(intro.durationSec)}[mus]`);
    if (vox.length > 0) {
      f.push(`[mus][voxkey]sidechaincompress=${MIX.duck}[musd]`);
      parts.push('[musd]');
    } else parts.push('[mus]');
  }
  const end = `${limiter(0)},atrim=0:${num(total)},asetpts=PTS-STARTPTS[aout]`;
  f.push(parts.length === 1 ? `[introa]${end}` : `${parts.join('')}amix=inputs=${parts.length}:normalize=0:duration=longest,${end}`);
  args.push('-filter_complex', f.join(';'), '-map', '[vout]', '-map', '[aout]', ...encode(18), '-t', num(total), '-movflags', '+faststart', o);
  return args;
}

/** The generator inputs and filter of each sound; built from ffmpeg's own sources, no recorded audio. */
const SOUNDS = {
  // A rocket lifting off: a sharp ignition thump, a roar of brown noise (two seeds, so left and right differ),
  // and crackle on top; all fading over four seconds.
  launch: {
    inputs: ['anoisesrc=d=4:c=brown:a=0.9:r=48000:s=7', 'anoisesrc=d=4:c=brown:a=0.9:r=48000:s=8', 'anoisesrc=d=4:c=white:a=0.5:r=48000:s=9', 'sine=f=46:d=1.2:r=48000'],
    graph: [
      '[0:a]highpass=f=28,lowpass=f=520,afade=t=in:d=0.06,afade=t=out:st=0.5:d=3.5:curve=exp[l]',
      '[1:a]highpass=f=28,lowpass=f=520,afade=t=in:d=0.06,afade=t=out:st=0.5:d=3.5:curve=exp[r]',
      '[l][r]join=inputs=2:channel_layout=stereo[roar]',
      '[2:a]highpass=f=1800,lowpass=f=7000,tremolo=f=23:d=0.8,volume=-16dB,afade=t=in:d=0.03,afade=t=out:st=0.2:d=2.2:curve=exp,aformat=channel_layouts=stereo[crackle]',
      '[3:a]volume=-4dB,afade=t=in:d=0.01,afade=t=out:d=1.2:curve=exp,aformat=channel_layouts=stereo[thump]',
      '[roar][crackle][thump]amix=inputs=3:normalize=0,alimiter=limit=0.7:level=false[out]',
    ],
  },
  // The climb: a low, slowly throbbing roar that swells in and fades as the rocket goes up and away; seven seconds.
  rumble: {
    inputs: ['anoisesrc=d=7:c=brown:a=0.9:r=48000:s=21', 'anoisesrc=d=7:c=brown:a=0.9:r=48000:s=22', 'sine=f=34:d=7:r=48000'],
    graph: [
      '[0:a]highpass=f=25,lowpass=f=170[l]',
      '[1:a]highpass=f=25,lowpass=f=170[r]',
      '[l][r]join=inputs=2:channel_layout=stereo[roar]',
      '[2:a]volume=-12dB,aformat=channel_layouts=stereo[sub]',
      '[roar][sub]amix=inputs=2:normalize=0,tremolo=f=6:d=0.2,afade=t=in:d=1.2:curve=qsin,afade=t=out:st=2.5:d=4.5:curve=qsin,alimiter=limit=0.7:level=false[out]',
    ],
  },
  // The reveal: near silence with a soft open fifth, slowly breathing; seven seconds, the reveal's length.
  tone: {
    inputs: ['sine=f=110:d=7:r=48000', 'sine=f=164.8:d=7:r=48000', 'sine=f=220.6:d=7:r=48000'],
    graph: [
      '[0:a]volume=-4dB[a]',
      '[1:a]volume=-9dB[b]',
      '[2:a]volume=-16dB[c]',
      '[a][b][c]amix=inputs=3:normalize=0,tremolo=f=0.25:d=0.25,lowpass=f=900,aecho=0.8:0.7:180|310:0.25|0.15,afade=t=in:d=2:curve=qsin,afade=t=out:st=4:d=3:curve=qsin,atrim=0:7,aformat=channel_layouts=stereo,alimiter=limit=0.5:level=false[out]',
    ],
  },
};
export const SOUND_KINDS = Object.keys(SOUNDS);

/** One sound, `launch`, `rumble` or `tone`, written as 48 kHz stereo WAV to `out`. */
export function soundArgs({ kind, out }) {
  const s = SOUNDS[kind];
  if (!s) throw new Error(`no sound named ${kind}; the sounds are ${SOUND_KINDS.join(', ')}`);
  const o = insideVideo(out);
  const args = ['-hide_banner', '-v', 'error', '-y'];
  for (const i of s.inputs) args.push('-f', 'lavfi', '-i', i);
  args.push('-filter_complex', s.graph.join(';'), '-map', '[out]', '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le', o);
  return args;
}
