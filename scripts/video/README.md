# Making the demo video

These scripts turn the intro's frames, a narrator, sounds and music into `intro.mp4`, then join it with the demo
recordings and the owner's voice into the finished video (design sections 7.1, 7.3 and 7.4). They use `say`, `ffmpeg`
and `ffprobe` on the Mac and Node's standard library; nothing else is installed.

## The folder

Everything that is not code lives in `.superpowers/video/`, which git ignores. Nothing from it is ever committed.

```
.superpowers/video/
  logos/    pump-fun.png, stonkfun.png, meteora-dbc.png, raydium.png (.svg also accepted), downloaded by the owner
  frames/   00000.png to 00809.png, 1920 x 1080, saved by the intro page
  audio/    narrator-standin-<shot>.wav   the stand-in narrator, one file per shot (video:narrator)
            narrator-<shot>.wav            the owner's take for one shot, used in place of the stand-in
            narrator.wav                   or one owner's take for the whole intro, from 0 s
            launch.wav, rumble.wav, tone.wav   the sounds (video:sounds)
            music.<wav|mp3|m4a|aac|flac|aif|aiff|ogg>   the music, chosen by the owner
  takes/    demo-*.mov    the demo recordings, joined in name order (demo-01.mov, demo-02.mov, ...)
            voice-*.wav   the owner's voice takes
            cues.json     where each voice take starts in the final cut, in seconds: { "voice-01.wav": 27.5 }
  out/      intro.mp4, solarsystem-demo.mp4
```

The shots are `pads`, `columns`, `climb`, `belt` and `reveal`, as named in `web/intro/timing.json`.

## The commands, in order

0. Frames: `npm run dev:web`, then open the intro page at `/intro/?record=1`; it saves all 810 frames to `frames/`.
1. `npm run video:narrator` speaks each line of `web/intro/timing.json` with `say`, lowers and shapes it with ffmpeg
   and writes `audio/narrator-standin-<shot>.wav`. It prints the voice it chose and each line's length against its
   shot. `-- --voice "Reed (English (US))"` tries another voice (`say -v '?'` lists them); `-- --only belt` redoes
   one line; `-- --rate 160` changes the speaking rate. The sound itself is tuned in `NARRATOR_CHAIN` in
   `ffmpeg-args.mjs`.
2. `npm run video:sounds` writes `audio/launch.wav`, `audio/rumble.wav` and `audio/tone.wav`, made with ffmpeg's own
   noise and tone generators.
3. `npm run video:intro` writes `out/intro.mp4`: 27 s, 1920 x 1080, 30 fps, H.264 and AAC stereo. Each narrator line
   starts at its shot's start; a launch sounds for each column's rocket at the times `web/intro/commercial.ts` fires
   them; the rumble runs through the climb; a soft tone sits under the belt and the reveal. Sounds and music duck
   under the voice. Without `audio/music.*` the intro is made without music, and the script says so.
4. `npm run video:final` writes `out/solarsystem-demo.mp4`: the intro, then every `takes/demo-*.mov` scaled to
   1920 x 1080 at 30 fps, the voice takes at their cues, and the music continued from the intro's end at a lower
   level, ducked under the voice. The recordings' own sound is not used. It refuses a cut longer than 180 s.

`video:intro` and `video:final` take `-- --dry-run`, which prints the ffmpeg arguments and starts nothing.
`video:final` also takes `-- --takes <dir>` and `-- --out <file>`, both inside `.superpowers/video/`.

## The rules the scripts keep

- A narrator line is never cut or sped up to fit. A take longer than its shot stops the join with the overrun in
  seconds. A shot with no take is silent.
- Every file read or written lies inside `.superpowers/video/`, by its real path too: a folder or file that is a
  symlink leading outside is refused. Every process gets its arguments as an array, never a
  shell string.

## Dropping in the owner's files

- Narrator: put `audio/narrator-<shot>.wav` for one shot, or `audio/narrator.wav` for the whole intro, then run
  `npm run video:intro`.
- Music: put `audio/music.mp3` (or another listed type), then run `npm run video:intro` and `npm run video:final`.
- Logos: put them in `logos/` under the names above, then record the frames again (step 0).

## Re-fitting the timing

When a narrator take needs more or less room: edit the shot times in `web/intro/timing.json`, record the frames
again (step 0), and run `npm run video:intro`.
