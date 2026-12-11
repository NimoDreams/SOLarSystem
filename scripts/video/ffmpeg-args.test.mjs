import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FPS, MIX, NARRATOR_CHAIN, VIDEO_DIR, finalArgs, fireTimes, introArgs, introSounds, overruns, sayText, soundArgs, standinArgs, totalSec } from './ffmpeg-args.mjs';

const timing = JSON.parse(readFileSync(new URL('../../web/intro/timing.json', import.meta.url), 'utf8'));
const shots = timing.shots;
const v = (...p) => path.join(VIDEO_DIR, ...p);
const filterOf = (args) => args[args.indexOf('-filter_complex') + 1];
const inputs = (args) => args.flatMap((a, i) => (a === '-i' ? [args[i + 1]] : []));
const line = (shot, durationSec = 2) => {
  const s = shots.find((x) => x.id === shot);
  return { shot, file: v('audio', `narrator-standin-${shot}.wav`), start: s.start, durationSec };
};
const intro = (over = {}) =>
  introArgs({
    framesDir: v('frames'),
    fps: FPS,
    durationSec: 27,
    lines: shots.map((s) => line(s.id)),
    sounds: [{ file: v('audio', 'launch.wav'), start: 9.5, gainDb: -6, pan: -0.5 }],
    music: v('audio', 'music.mp3'),
    out: v('out', 'intro.mp4'),
    ...over,
  });
const finalOf = (over = {}) =>
  finalArgs({
    intro: { file: v('out', 'intro.mp4'), durationSec: 27 },
    takes: [{ file: v('takes', 'demo-01.mov'), durationSec: 20 }],
    voices: [{ file: v('takes', 'voice-01.wav'), start: 28, durationSec: 15 }],
    out: v('out', 'solarsystem-demo.mp4'),
    maxSec: 180,
    ...over,
  });

describe('overruns', () => {
  it('reports a narrator take that is longer than its shot, in seconds, and none that fits', () => {
    expect(
      overruns(
        [
          { shot: 'pads', durationSec: 9.4 },
          { shot: 'columns', durationSec: 3 },
        ],
        [
          { id: 'pads', start: 0, end: 9 },
          { id: 'columns', start: 9, end: 13 },
        ],
      ),
    ).toEqual([{ shot: 'pads', bySec: 0.4 }]);
  });
  it('counts a take exactly its shot long as fitting, and skips an absent take', () => {
    expect(overruns([{ shot: 'belt', durationSec: 4 }, { shot: 'reveal' }], shots)).toEqual([]);
    expect(overruns([{ shot: 'belt', durationSec: 4.25 }], shots)).toEqual([{ shot: 'belt', bySec: 0.25 }]);
  });
});

describe('introArgs', () => {
  it("places each narrator line at its shot's start and never trims one", () => {
    const args = intro();
    const f = filterOf(args);
    for (const s of shots) {
      const i = inputs(args).indexOf(v('audio', `narrator-standin-${s.id}.wav`));
      expect(i).toBeGreaterThan(0);
      const chain = new RegExp(`\\[${i}:a\\][^;]*adelay=${s.start * 1000}:all=1`);
      expect(f).toMatch(chain);
      const own = f.split(';').find((c) => c.startsWith(`[${i}:a]`));
      expect(own).not.toMatch(/atrim|atempo|asetrate|rubberband/);
    }
  });
  it('builds the intro at 30 fps, 1920x1080, H.264 yuv420p, AAC', () => {
    const args = intro();
    expect(args.slice(args.indexOf('-framerate'), args.indexOf('-framerate') + 2)).toEqual(['-framerate', '30']);
    expect(args).toContain(path.join(v('frames'), '%05d.png'));
    for (const [k, val] of [['-pix_fmt', 'yuv420p'], ['-c:v', 'libx264'], ['-c:a', 'aac'], ['-r', '30'], ['-ac', '2'], ['-t', '27']]) {
      expect(args[args.indexOf(k) + 1]).toBe(val);
    }
    expect(filterOf(args)).toContain('scale=1920:1080');
    expect(args.at(-1)).toBe(v('out', 'intro.mp4'));
  });
  it('runs without music, without sounds, and with a missing narrator line (that line is silent)', () => {
    const args = intro({ music: null, sounds: [], lines: shots.filter((s) => s.id !== 'climb').map((s) => line(s.id)) });
    expect(inputs(args)).toHaveLength(1 + (shots.length - 1));
    expect(inputs(args).some((x) => x.includes('climb'))).toBe(false);
    expect(filterOf(args)).not.toMatch(/sidechaincompress/);
    const none = intro({ music: null, sounds: [], lines: [] });
    expect(inputs(none)).toHaveLength(1);
    expect(filterOf(none)).toMatch(/anullsrc/);
  });
  it('ducks the sounds and music under the narrator', () => {
    expect(filterOf(intro())).toMatch(/\[bed\]\[narkey\]sidechaincompress/);
  });
  it('fades the music out over the last two seconds, so it ends with the intro', () => {
    expect(MIX.musicOutSec).toBe(2);
    expect(filterOf(intro())).toMatch(/volume=-14dB,afade=t=in:d=1\.5,afade=t=out:st=25:d=2\[m\]/);
    expect(filterOf(intro({ music: null }))).not.toMatch(/afade=t=out/);
  });
  it('refuses a narrator line that would run past the end of the intro', () => {
    expect(() => intro({ lines: [{ ...line('reveal'), durationSec: 4.5 }] })).toThrow(/0\.5 s/);
  });
});

describe('finalArgs and totalSec', () => {
  it('adds the intro and the takes', () => {
    expect(totalSec(27, [20, 30.5])).toBe(77.5);
  });
  it('refuses a final cut longer than 180 seconds', () => {
    expect(() => finalOf({ takes: [{ file: v('takes', 'demo-01.mov'), durationSec: 160 }], maxSec: 180 })).toThrow(/180/);
    expect(() => finalOf({ takes: [{ file: v('takes', 'demo-01.mov'), durationSec: 153 }], voices: [] })).not.toThrow();
  });
  it('joins intro and takes in the order given, at 1920x1080 30 fps, and caps the length', () => {
    const takes = ['demo-01.mov', 'demo-02.mov'].map((n) => ({ file: v('takes', n), durationSec: 10 }));
    const args = finalOf({ takes });
    expect(inputs(args).slice(0, 3)).toEqual([v('out', 'intro.mp4'), ...takes.map((t) => t.file)]);
    expect(filterOf(args)).toMatch(/concat=n=3:v=1:a=0/);
    expect(args[args.indexOf('-t') + 1]).toBe('47');
    expect(args[args.indexOf('-c:v') + 1]).toBe('libx264');
  });
  it('lays each voice at its cue, and has no music after the intro', () => {
    const args = finalOf();
    const f = filterOf(args);
    expect(f).toMatch(/adelay=28000:all=1/);
    expect(inputs(args)).toEqual([v('out', 'intro.mp4'), v('takes', 'demo-01.mov'), v('takes', 'voice-01.wav')]);
    expect(args).not.toContain('-ss');
    expect(f).not.toMatch(/sidechaincompress|\[mus\]/);
    expect(inputs(finalArgs({ intro: { file: v('out', 'intro.mp4'), durationSec: 27 }, takes: [{ file: v('takes', 'demo-01.mov'), durationSec: 20 }], music: v('audio', 'music.mp3'), out: v('out', 'solarsystem-demo.mp4') })).some((x) => x.includes('music'))).toBe(false);
  });
  it('refuses a voice that starts inside the intro or runs past the end', () => {
    expect(() => finalOf({ voices: [{ file: v('takes', 'voice-01.wav'), start: 20, durationSec: 5 }] })).toThrow(/intro/);
    expect(() => finalOf({ voices: [{ file: v('takes', 'voice-01.wav'), start: 40, durationSec: 10 }] })).toThrow(/past the end/);
  });
  it('runs with no voices', () => {
    const f = filterOf(finalOf({ voices: [] }));
    expect(f).toMatch(/\[introa\]volume=0dB,alimiter/);
  });
  it("mixes the voices over the intro's own sound, limited", () => {
    expect(filterOf(finalOf())).toMatch(/\[introa\]\[vox\]amix=inputs=2:normalize=0:duration=longest,volume=0dB,alimiter/);
  });
});

describe('paths and processes', () => {
  it('passes every path as its own argument, never through a shell string', () => {
    const odd = v('audio', `it's a "take" ; rm -rf x.wav`);
    const args = intro({ lines: [{ ...line('pads'), file: odd }] });
    expect(args).toContain(odd);
    const s = standinArgs({ text: 'This one is still up there.', voice: 'Reed (English (US))', aiff: v('audio', 'a b.aiff'), out: v('audio', `x'y.wav`) });
    expect(s.say).toContain('Reed (English (US))');
    expect(s.say).toContain(v('audio', 'a b.aiff'));
    expect(s.ffmpeg).toContain(v('audio', `x'y.wav`));
    for (const a of [...args, ...s.say, ...s.ffmpeg]) expect(typeof a).toBe('string');
  });
  it('refuses a frames folder whose path holds %, which would break the frame pattern', () => {
    expect(() => intro({ framesDir: v('frames 100%') })).toThrow(/%/);
  });
  it('writes only under the video folder', () => {
    expect(() => intro({ out: path.join(VIDEO_DIR, '..', 'intro.mp4') })).toThrow(/\.superpowers\/video/);
    expect(() => intro({ out: '/tmp/intro.mp4' })).toThrow(/\.superpowers\/video/);
    expect(() => finalOf({ out: path.join(VIDEO_DIR, 'out', '..', '..', 'x.mp4') })).toThrow(/\.superpowers\/video/);
    expect(() => standinArgs({ text: 'x', voice: 'Daniel', aiff: v('audio', 'a.aiff'), out: 'narrator.wav' })).toThrow(/\.superpowers\/video/);
    expect(() => soundArgs({ kind: 'launch', out: path.join(VIDEO_DIR + '-evil', 'launch.wav') })).toThrow(/\.superpowers\/video/);
  });
});

describe('the stand-in narrator', () => {
  it('keeps the words of every line exactly, adding only pauses and punctuation', () => {
    const words = (s) => s.replace(/\[\[[^\]]*\]\]/g, ' ').replace(/[^A-Za-z' ]+/g, ' ').trim().split(/\s+/);
    for (const s of shots) {
      const t = sayText(s.line);
      expect(words(t)).toEqual(words(s.line));
      expect(t).not.toMatch(/^-/);
      expect(t).toMatch(/^[\x20-\x7e]+$/);
    }
    expect(sayText(shots[0].line)).toMatch(/world\.\.\. \[\[slnc \d+\]\] where/);
  });
  it('pauses between two sentences of one line, and not after the last', () => {
    expect(sayText('Almost none are heard from again. This one is still up there.')).toBe(`Almost none are heard from again. [[slnc ${NARRATOR_CHAIN.sentencePauseMs}]] This one is still up there.`);
    for (const s of shots.filter((x) => !x.line.includes('\u2026'))) expect(sayText(s.line)).toBe(s.line);
    expect(NARRATOR_CHAIN.sentencePauseMs).toBeGreaterThanOrEqual(300);
    expect(NARRATOR_CHAIN.sentencePauseMs).toBeLessThanOrEqual(900);
    expect(sayText('This is the story of where they went.')).toBe('This is the story of where they went.');
    expect(sayText('One. Two.', 650, 400)).toBe('One. [[slnc 400]] Two.');
  });
  it('lowers the pitch while keeping the speed, then shapes and levels the voice', () => {
    const s = standinArgs({ text: 'x', voice: 'Daniel', aiff: v('audio', 'a.aiff'), out: v('audio', 'b.wav') });
    const af = s.ffmpeg[s.ffmpeg.indexOf('-af') + 1];
    expect(af).toMatch(/asetrate=[\d.]+,aresample=48000,atempo=[\d.]+/);
    expect(af).toMatch(/lowshelf/);
    expect(af).toMatch(/acompressor/);
    expect(af).toMatch(/aecho/);
    expect(s.measure.join(' ')).toMatch(/loudnorm=.*print_format=json/);
    const m = { input_i: '-25.1', input_tp: '-6.2', input_lra: '3.1', input_thresh: '-35.4', target_offset: '0.2' };
    const two = standinArgs({ text: 'x', voice: 'Daniel', aiff: v('audio', 'a.aiff'), out: v('audio', 'b.wav'), measured: m });
    expect(two.ffmpeg[two.ffmpeg.indexOf('-af') + 1]).toMatch(/measured_I=-25\.1.*linear=true/);
  });
});

describe('sounds', () => {
  it("fires a launch for each column at the intro's own times, panned left to right", () => {
    const src = readFileSync(new URL('../../web/intro/commercial.ts', import.meta.url), 'utf8');
    expect(fireTimes(src, 9)).toEqual([9.5, 9.75, 10, 10.25]);
    const s = introSounds({ shots, commercialSrc: src, audioDir: v('audio') });
    expect(s.filter((x) => x.file.endsWith('launch.wav')).map((x) => x.pan)).toEqual([-0.75, -0.25, 0.25, 0.75]);
    expect(s.find((x) => x.file.endsWith('rumble.wav')).start).toBe(13);
    expect(s.find((x) => x.file.endsWith('tone.wav')).start).toBe(19);
    expect(() => fireTimes('const LOOK = {}', 9)).toThrow(/firstFireSec/);
  });
  it('makes each sound from ffmpeg generators alone, stereo at 48 kHz', () => {
    for (const kind of ['launch', 'rumble', 'tone']) {
      const args = soundArgs({ kind, out: v('audio', `${kind}.wav`) });
      expect(inputs(args).length).toBeGreaterThan(0);
      for (let i = 0; i < args.length; i++) if (args[i] === '-i') expect(args[i - 2]).toBe('-f');
      expect(args[args.indexOf('-ar') + 1]).toBe('48000');
      expect(args[args.indexOf('-ac') + 1]).toBe('2');
    }
    expect(() => soundArgs({ kind: 'boom', out: v('audio', 'boom.wav') })).toThrow(/boom/);
  });
});

describe('the video README', () => {
  const readme = readFileSync(new URL('./README.md', import.meta.url), 'utf8');
  it("names the intro's shots exactly as web/intro/timing.json does, and each owner take by its shot", () => {
    expect(readme).toContain(`The shots are ${shots.map((s) => `\`${s.id}\``).slice(0, -1).join(', ')} and \`${shots.at(-1).id}\``);
    expect(readme).toContain(`narrator-${shots.map((s) => s.id).join('|')}.wav`);
  });
  it('knows no time-skip words', () => {
    expect(readme).not.toMatch(/September|\u2192/);
  });
});
