# Making the demo video

These scripts turn the intro's frames, a narrator, sounds and music into `intro.mp4`, then join it with the demo
recordings and the owner's voice into the finished video (design sections 7.1, 7.3 and 7.4). They use `say`, `ffmpeg`
and `ffprobe` on the Mac and Node's standard library; nothing else is installed.

## The folder

Everything that is not code lives in `.superpowers/video/`, which git ignores. Nothing from it is ever committed.

`.superpowers/` is a hidden folder: its name starts with a dot, so Finder does not show it. In a Finder window showing
the repository folder, press Shift-Command-Period to show hidden folders (press it again to hide them). Or, in
Finder, choose Go > Go to Folder and give the repository folder's path followed by `/.superpowers/video`.

The folders the owner fills do not exist until they are made. In Terminal, in the repository folder, type:

```
mkdir -p .superpowers/video/logos .superpowers/video/audio .superpowers/video/takes
```

`frames/` and `out/` are made by the scripts themselves.

```
.superpowers/video/
  logos/    pump-fun.png, stonkfun.png, meteora-dbc.png, raydium.png (.svg also accepted), downloaded by the owner;
            super-inu.png, the followed coin's image, drawn above its rocket early in the climb (PNG only)
  frames/   00000.png to 00809.png, 1920 x 1080, saved by the intro page
  audio/    narrator-standin-<shot>.wav   the stand-in narrator, one file per shot (video:narrator)
            narrator-<shot>.wav            the owner's take for one shot, used in place of the stand-in:
                                           narrator-pads|columns|climb|belt|reveal.wav
            narrator.wav                   or one owner's take for the whole intro, from 0 s
            launch.wav, rumble.wav, tone.wav   the sounds (video:sounds)
            music.<wav|mp3|m4a|aac|flac|aif|aiff|ogg>   the music, chosen by the owner
  takes/    demo-*.mov    the demo recordings, joined in name order (demo-1-landing.mov ... demo-6-close.mov)
            voice-*.wav   the owner's voice takes (voice-1.wav ... voice-6.wav)
            cues.json     where each voice take starts in the final cut, in seconds: { "voice-1.wav": 27.5 }
  out/      intro.mp4, solarsystem-demo.mp4
```

The shots are `pads`, `columns`, `climb`, `belt` and `reveal`, as named in `web/intro/timing.json`. The belt shows
the rocket's gold trace arcing into Nvidia's belt, with no words on screen.

The takes are named as `docs/demo-script.md` names them: `demo-1-landing.mov`, `demo-2-super-inu.mov`,
`demo-3-burst.mov`, `demo-4-promotion.mov`, `demo-5-tables.mov`, `demo-6-close.mov`, and `voice-1.wav` to
`voice-6.wav`. Each name in `cues.json` is a voice file's full name, `.wav` included, exactly as it is in `takes/`:
the join stops when `cues.json` names a file that is not there, or when a `voice-*.wav` there has no line in it.

## The commands, in order

0. Frames: in Terminal, in the repository folder, type `npm run dev:web`. It prints the page's local address,
   normally `http://localhost:5173/`; if it prints another port, use that one below. In the browser open
   `http://localhost:5173/intro/?record=1`. The page draws and saves all 810 frames to `frames/`, counting
   `Saved 1 of 810` up to `Saved 810 of 810`; leave it alone until then. (`http://localhost:5173/intro/` plays the
   intro in real time, for a look; `http://localhost:5173/intro/?frame=<n>` shows frame `<n>` alone, from 0 to 809.)
   Stop the server afterwards with Control-C in Terminal.

   **Empty `frames/` before recording again.** The server writes each frame once and never replaces it: a frame
   that is already saved is refused (the server answers 409, `empty frames/ to record again`) and the page stops.
   A recording interrupted part-way also leaves frames behind. Both times, before step 0, type in the repository
   folder:

   ```
   rm -r .superpowers/video/frames
   ```

   Record again after adding or changing logos, and after any change to the picture or to the timing.
1. `npm run video:narrator` speaks each line of `web/intro/timing.json` with `say`, lowers and shapes it with ffmpeg
   and writes `audio/narrator-standin-<shot>.wav`. It prints the voice it chose and each line's length against its
   shot. `-- --voice "Reed (English (US))"` tries another voice (`say -v '?'` lists them); `-- --only climb` redoes
   one line; `-- --rate 160` changes the speaking rate. The sound itself is tuned in `NARRATOR_CHAIN` in
   `ffmpeg-args.mjs`.
2. `npm run video:sounds` writes `audio/launch.wav`, `audio/rumble.wav` and `audio/tone.wav`, made with ffmpeg's own
   noise and tone generators.
3. `npm run video:intro` writes `out/intro.mp4`: 27 s, 1920 x 1080, 30 fps, H.264 and AAC stereo. Each narrator line
   starts at its shot's start; a launch sounds for each column's rocket at the times `web/intro/commercial.ts` fires
   them; the rumble runs through the climb; a soft tone sits under the belt and the reveal. Sounds and music duck
   under the voice, and the music fades out over the intro's last two seconds: it belongs to the intro alone. Without
   `audio/music.*` the intro is made without music, and the script says so.
4. `npm run video:final` writes `out/solarsystem-demo.mp4`: the intro, then every `takes/demo-*.mov` scaled to
   1920 x 1080 at 30 fps, and the voice takes at their cues. No music is added after the intro. The recordings' own
   sound is not used. It refuses a cut longer than 180 s.

`video:intro` and `video:final` take `-- --dry-run`, which prints the ffmpeg arguments and starts nothing.
`video:final` also takes `-- --takes <dir>` and `-- --out <file>`, both inside `.superpowers/video/`.

## The rules the scripts keep

- A narrator line is never cut or sped up to fit. A take longer than its shot stops the join with the overrun in
  seconds. A shot with no take is silent.
- Every file read or written lies inside `.superpowers/video/`, by its real path too: a folder or file that is a
  symlink leading outside is refused. Every process gets its arguments as an array, never a
  shell string.

## Dropping in the owner's files

- Narrator: put `audio/narrator-<shot>.wav` for one shot (`narrator-pads.wav`, `narrator-columns.wav`,
  `narrator-climb.wav`, `narrator-belt.wav` or `narrator-reveal.wav`), or `audio/narrator.wav` for the whole intro, then run
  `npm run video:intro`. A take named for any other shot is not read.
- Music: put `audio/music.mp3` (or another listed type), then run `npm run video:intro`, and `npm run video:final` once
  the takes are in. The music plays under the intro only.
- Logos: put them in `logos/` under the names above, then empty `frames/` and record the frames again (step 0).
  Without `super-inu.png` the climb is drawn without the coin's image.

## Re-fitting the timing

When a narrator take needs more or less room: edit the shot times in `web/intro/timing.json`, empty `frames/` and
record the frames again (step 0), and run `npm run video:intro`. Move time between the shots only: the intro must
still end at 27 seconds (the last shot's `end` stays `27`), because the voice starts in `cues.json` and
`docs/demo-script.md` assume it.
