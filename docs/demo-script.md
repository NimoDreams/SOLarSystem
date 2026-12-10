# SOLarSystem demo script

The cue sheet for the demo video: at most three minutes, shaped by the table in section 7.1 of the finishing design (`docs/superpowers/specs/2026-12-09-finishing-design.md`). The video opens with the 27-second coded intro (design 7.2, already built) and continues with a recording of the live site, in six parts, over which the owner speaks.

For each part this sheet gives its seconds, the state to set up before the take, each click in order, what the live data must show and what to do if it does not, and a draft of the owner's words. The clicks are written so that the owner, or an assistant driving a browser, can follow them without judgement: each says what to press and what to wait for before the next.

Nothing here is staged. Every value on screen comes from the published files, and the recorded moments below are what the recorder saw. All times are UTC, as the site shows them. Control names are written exactly as the site shows them, in `code` where they are a label on screen.

## The parts

| Time | Part | Picture | Voice |
|---|---|---|---|
| 0:00–0:27 | Intro: the commercial. Its shots, captions and narration are in design 7.2 and are not rewritten here. | `out/intro.mp4` (`npm run video:intro`) | generated narrator |
| 0:27–0:47 | The landing view: what the picture means | `demo-1-landing` | owner, `voice-1` |
| 0:47–1:12 | Nvidia and Super Inu's moon card | `demo-2-super-inu` | owner, `voice-2` |
| 1:12–1:47 | Replay: the Berkshire Hathaway launch burst of 1 December | `demo-3-burst` | owner, `voice-3` |
| 1:47–2:12 | Replay: the Poopcoin promotion of 5 December, caught live | `demo-4-promotion` | owner, `voice-4` |
| 2:12–2:32 | Tables, a constellation, search | `demo-5-tables` | owner, `voice-5` |
| 2:32–2:52 | How it is built; the repository; "Data by CoinGecko"; the site's address | `demo-6-close` | owner, `voice-6` |

Eight seconds are left spare: the finished file is 2:52.

`demo-6-close` shows the site's address, so it is recorded only after the owner has said the domain is public. The other five takes can be recorded before.

## How to record

Three routes, tried in this order (design 4.3):

1. **The assistant drives the in-app browser while the Mac's screen recorder records it.** No install. A five-minute trial decides whether the result is usable: the pauses between the assistant's clicks are uneven (they can be trimmed) and no mouse pointer is drawn, so the steps below that say "move the pointer onto" show nothing in this route; the popover they open still shows.
2. **The owner clicks through this sheet while the Mac records.** No install; the fallback.
3. **Playwright, a scripted browser.** Only with the owner's yes, because it is a new development dependency that downloads a browser.

For every route:

- The browser is Chrome. The steps in parts 3 and 4 that press Tab to reach the playhead rely on Chrome giving a clicked button the focus.
- The page is 1600 × 900 pixels: a browser window whose page area is 1600 wide and 900 tall. Keep the address out of the recording: that means the browser's address bar (part 6 shows the address on purpose, in the README). Record the page area only, never the address bar or the tabs.
- "Reduce motion" is off (on a Mac: System Settings, Accessibility, Display), so launches fly and promotions move.
- Record with the Mac's own recorder (Shift-Command-5), choosing "Record Selected Portion" and drawing the portion over exactly the page area of the window: 1600 × 900, the same 16:9 shape as the video. A selection of another shape is not stretched: the join scales it to fit 1920 × 1080 and fills the rest with black bars. One recording per take.
- Save each take as its name above, with `.mov`, in `.superpowers/video/takes/`: `demo-1-landing.mov` to `demo-6-close.mov`. The join plays them in name order.
- Trim each take to exactly its part's length (20, 25, 35, 25, 20 and 20 seconds), keeping the stretch that starts at its step 1. QuickTime Player's Trim (Edit menu) does it. A take that runs long moves every later voice off its picture.
- Each step below gives a "take is usable if" line. When it fails, record the take again from its set-up.

The owner's voice is recorded afterwards, watching the joined picture, one take per part:

- Save the voice takes as `voice-1.wav` to `voice-6.wav` in the same folder. If the recorder saves another format, convert it with ffmpeg (for example `ffmpeg -i voice-1.m4a voice-1.wav`).
- `takes/cues.json` gives each voice take's start in seconds from the start of the whole video. Each starts half a second after its part begins:

```json
{
  "voice-1.wav": 27.5,
  "voice-2.wav": 47.5,
  "voice-3.wav": 72.5,
  "voice-4.wav": 107.5,
  "voice-5.wav": 132.5,
  "voice-6.wav": 152.5
}
```

- Each name in `cues.json` is a voice file's full name, `.wav` included, exactly as it is in the folder, and every `voice-*.wav` in the folder needs its line.
- Add the `voice-6.wav` line last, once `demo-6-close.mov` and `voice-6.wav` both exist (part 6 is recorded only after the domain is public). The join stops when `cues.json` names a voice file that is not in the folder, when a `voice-*.wav` in the folder has no line, and when a voice runs past the end of the cut, which without `demo-6-close.mov` ends at 2:32. Until then leave the `voice-6.wav` line out, keep `voice-6.wav` out of the folder, and take away the comma at the end of the `voice-5.wav` line (JSON allows no comma after the last line).
- Then `npm run video:final` joins the intro, the six takes in name order and the voices at their cues into `out/solarsystem-demo.mp4`, scaled to 1920 × 1080. It refuses a result longer than 180 seconds.

## Before recording

- **Confirm on the live site that Super Inu is a moon of Nvidia.** Press `/`, type `nvda`, check that the first row of the list ends `NVDA · Planet`, press Return, and look for `Super Inu` in the panel's table captioned `Moons of NVDA`. If it is not there, stop and tell the builder: the intro's caption and part 2 change to another current moon (design 7.2).
- The browser window is on the site's address, at 1600 × 900 as above. Keep the browser's address bar out of the recording.
- The page at landing: no panel open, `LIVE` at the right of the scrubber, "New arrivals" open at the top left (it starts folded only on a window under 800 pixels tall; `Show` opens it).
- Point at the scrubber once before the replay takes, so the launch record is loaded (the day bars appear above the ruler) and replay starts at once when it is needed.
- The 30-day ruler always ends now, so the 1 Dec burst stays on it until 31 Dec 2026.
- Nothing in this sheet uses "Replay this coin's life" (a memecoin card's button). Do not press it on Super Inu or on Poopcoin: before the recorder's start a coin is drawn as it is today, so their lives would show a moon from their launch.

## Part 1, 0:27 to 0:47: the landing view (`demo-1-landing`, 20 s)

**Point:** everything in one place, and it is live.

**Set up:** the landing state of "Before recording"; the pointer resting on empty sky near the middle of the window.

**Clicks:**

1. Start recording. Touch nothing for 5 seconds. On screen: the planets in four loose rows with their belts and moons (each planet a little above or below its row line, the gaps between them uneven, and no two systems touching; the lowest row sits dimly behind the compass strip), the stars, the lower bar of the Solana constellation just under the top edge, the compass strip with the scrubber, "New arrivals", and "Data by CoinGecko API" at the bottom right.
2. Press on empty sky and drag upward by about half the window's height, then let go. Wait until the sky stops moving: the launchpads are in view below the lowest row, each a small rocket on its pad, and the upper rows are out of view at the top.
3. Touch nothing and wait for a launch: a new row appears at the top of "New arrivals" and, when it comes from one of the five launchpads, a gold point flies from the launchpad to its planet's belt, a gold ring lands, and a ring spreads from that planet's dot on the compass strip.
4. Keep still. Stop recording at 0:22 of the take.

**Take is usable if** a gold point leaves a launchpad before 0:18 of the take. If not, record again. After three tries without one, use the fallback: in step 3, move the pointer onto the planet's ticker in the top row of "New arrivals" (the row reads `<coin> → <planet>` with its launchpad and age) and hold it there to 0:20.

**Data:** live launches (design 7.5: a launch arriving while the shot runs; arrivals are frequent; otherwise show the "New arrivals" list). A flight to a planet in the upper rows leaves the top of the view before it lands; that is fine.

**Words** (draft: say it your way):

> This is SOLarSystem. Each planet is a tokenized stock on Solana. Its memecoins circle it as a belt. The ones with real liquidity and trading become moons. New coins leave the launchpads below, and fly in gold to their planet.

## Part 2, 0:47 to 1:12: Nvidia and Super Inu's moon card (`demo-2-super-inu`, 25 s)

**Point:** useful numbers from CoinGecko, each with its source and time.

**Set up:** the landing state of "Before recording" (drag the sky back down if part 1 left it raised: press on empty sky and drag downward by about half the window's height).

**Clicks:**

1. Start recording. Press `/`; the search box at the top right takes the focus. Type `nvda`.
2. Check that the first row of the list ends `NVDA · Planet`, then press Return. Wait until the sky has turned to Nvidia and its panel is open, headed `NVDA`: Solana price, Solana 24h change, Solana liquidity, Solana 24h volume, `Market cap (all chains)`, the paired memecoins by tier, and the table captioned `Moons of NVDA`.
3. Move the pointer onto the value beside `Solana price` and hold it for 2 seconds: a popover says `Source: CoinGecko on-chain token data.` and the time of its file. Move the pointer off it.
4. In the table captioned `Moons of NVDA`, click `Super Inu`. Wait until its card is open to the left of the planet's panel, headed `Super Inu`, with `SI` under it and `Moon of NVDA` under that.
5. Move the pointer onto the value beside `Liquidity` in the card and hold it for 2 seconds: a popover says `Source: CoinGecko on-chain pools.` and the time of its file. Move the pointer off it.
6. Hold still to the end. Stop recording at 0:27 of the take.

**Take is usable if** the card is open by 0:15 of the take.

**Do not** press the `moon` badge on Super Inu's card. Its explanation gives the time the recorder first saw Super Inu as a moon, which is after recording began and is not when it became one; the video gives no time for that (design 7.2).

**Data:** live. The card shows price, liquidity, 24h volume, then `Market cap`, `FDV` or the missing mark, 24h change, age, current DEXes, then holders, top 10 holders' share, mint and freeze authority, locked liquidity, each with its time, and three small link icons: Solscan, DEX Screener and GeckoTerminal. Which of `Market cap` or `FDV` a moon's card shows is what CoinGecko gave for that token as of its deepest pool's last reading; a coin whose pool has not been read since the server update shows the missing mark. Super Inu's age counts from its first pool, which CoinGecko's pool creation time puts on 21 Sep 2026. Nvidia had moons on 6 Dec 2026. If Super Inu is no longer a moon of Nvidia, see "Before recording".

**Words** (draft: say it your way):

> Search for Nvidia. Its panel shows the stock token's price, liquidity and volume on Solana, and its moons. This is Super Inu. Its first pool dates from September. The card gives price, liquidity, age, holders and authorities, each with its source and time. Its liquidity is (read the figure shown).

## Part 3, 1:12 to 1:47: the Berkshire burst of 1 Dec (`demo-3-burst`, 35 s)

**Point:** the corner reacts to news.

**Set up:**

1. From the landing state, press `/` and type the ticker `brk.b`. Check that the first row of the list reads `Berkshire Hathaway BRK.B · Planet`, then press Return. (Type the ticker, not the name: memecoins named after the company, such as BerkshireCoin, come before the planet when you search by name.)
2. Press Esc once: the panel closes and the wide view stays turned toward Berkshire Hathaway.
3. The scrubber reads `LIVE` at its right and `30 days in 12 s` beside the play button.

**Clicks:**

1. Start recording. Click `30 days in 12 s` beside the play button: it now reads `1 hour a second`.
2. Press on the ruler and drag the playhead until the date at the right reads `1 Dec 2026` with any hour, then let go.
3. Press Tab once: the playhead's knob turns hollow (press Tab again until it does). Then press Right or Left, one hour each, until the date reads exactly `1 Dec 2026, 21:00 UTC`.
4. Click the play button. At `1 Dec 2026, 23:00 UTC` the burst begins: gold flights head for Berkshire one after another, its belt fills with gold rings and visibly thickens, and rings spread from its dot on the compass strip.
5. As soon as the date reads `2 Dec 2026, 01:00 UTC` or later, click the play button again to pause.
6. Hold still to the end. Stop recording at 0:37 of the take.

**Take is usable if** the pause in step 5 comes before 0:30 of the take.

**Data:** recorded launches (each pool's creation time): 188 Berkshire memecoins launched in the hour from 1 Dec 2026, 23:00 UTC, and 97 in the next hour. At most 12 fly at each step and 40 more land with a ring; the rest appear in the belt. The line under the ruler says that before 4 Dec 2026, 17:00 UTC only launches were recorded, so bodies appear at today's state. Design 7.5: the 30-day ruler reaches 1 December until 31 December.

**Words** (draft: say it your way):

> The scrubber replays the last thirty days. This is Berkshire Hathaway, at one hour a second, late on 1 December. From 23:00 UTC the launches come in: 188 Berkshire memecoins in that hour, and 97 in the next. The belt fills with gold. Before 4 December, 17:00 UTC, only launches were recorded, so bodies appear at today's state.

## Part 4, 1:47 to 2:12: Poopcoin becomes a moon (`demo-4-promotion`, 25 s)

**Point:** the life of a memecoin, caught by the recorder.

**Set up:**

1. Drag the playhead to the right end of the ruler and let go: the scrubber reads `LIVE`.
2. Press `/` and type `nvda`. Check that the first row ends `NVDA · Planet`, then press Return: the sky turns to Nvidia and its panel opens.
3. Drag the playhead until the date at the right reads `5 Dec 2026` with any hour, then let go.
4. Click the speed button beside the play button. If it now reads `30 days in 12 s`, click it once more, so that it reads `1 hour a second`.
5. Press Tab once: the playhead's knob turns hollow (press Tab again until it does). Then press Right or Left, one hour each, until the date reads exactly `5 Dec 2026, 15:00 UTC`.

**Clicks:**

1. Start recording. Touch nothing for 4 seconds: Nvidia with its belt and moons, `REPLAY` and `5 Dec 2026, 15:00 UTC` at the scrubber's right.
2. Click the play button. As the date reaches `5 Dec 2026, 16:00 UTC`, at the edge of Nvidia a gold point travels from the belt, a new moon's disc grows, its orbit line draws itself in, and a thin gold ring closes on it and fades, all within about a second and a half.
3. As soon as the date reads `5 Dec 2026, 17:00 UTC` or later, click the play button again to pause.
4. Hold still to the end. Stop recording at 0:27 of the take.

**Take is usable if** the new moon has grown by 0:12 of the take.

**Data:** a real recorded promotion (design 7.5: recorded; no risk seen). The Nvidia memecoin `Poop` (shown as Poopcoin), launched on 3 Dec 2026 at 23:42 UTC, was recorded moving from asteroid to moon on 5 Dec 2026 at 16:56:59 UTC. It shows at the 16:00 UTC step because recorded states are kept to the hour.

This is the one promotion in the video that the recorder saw. "Launch to moon in one life" has no recorded data: as of 6 Dec 2026, no memecoin launched since recording began (4 Dec 2026, 17:00 UTC on the scrubber) had become a moon, and Poopcoin launched before recording began.

The owner's 9 Dec decision settled it: the intro follows Super Inu as a labelled reconstruction ("Launch drawn from CoinGecko's pool creation time. Live recording began in December."), and this part shows the recorded promotion only.

If Poopcoin has since left the data, any recorded promotion will do: "New arrivals" lists recent ones as `<coin> became a moon of <planet>` with their time; set the playhead an hour before it with that coin's planet chosen, and play the same way.

**Words** (draft: say it your way):

> Now Nvidia, on 5 December. Here the recorder saw Poopcoin move from asteroid to moon. A gold point leaves the belt and a new moon grows. A moon needs at least 25,000 dollars of liquidity and 5,000 dollars of 24-hour volume.

## Part 5, 2:12 to 2:32: the tables, a constellation and search (`demo-5-tables`, 20 s)

**Point:** the same data, a second way in; every tokenized stock is here.

**Set up:** drag the playhead to the right end of the ruler and let go (the scrubber reads `LIVE`); click `1 hour a second` so that it reads `30 days in 12 s`; then press Esc until no panel or card is open.

**Clicks:**

1. Start recording. Click `Tables` at the top centre. Wait until the tables have risen over the lower part of the sky. The line above the table names the source of each column's figures and the time of the file.
2. Click the `Moons` tab.
3. Click the `24h volume` heading: the moons sort by volume, highest first, and the heading shows ▼. If it shows ▲ instead (the table was sorted by volume before), click it once more.
4. Click `Sky` at the top centre: the tables go down.
5. On the compass strip, click the small gold eight-point mark whose tooltip reads `Solana` (rest the pointer on a mark to see its tooltip; to an assistant it is the button named `Constellation Solana`). The sky turns and zooms to the constellation, a corner is labelled with its stock's ticker where the ticker has room (a corner with no free side is left unlabelled), and the panel lists its stars with issuer and price, under the line `Its stars are real tokenized stocks; which one sits where means nothing.`
6. Press `/` and type `tsla`. Check that the first row ends `TSLA · Planet`, then press Return: the sky turns to Tesla and its panel opens.
7. Hold still to the end. Stop recording at 0:22 of the take.

**Take is usable if** Tesla's panel is open by 0:19 of the take.

**Do not** point at or speak about the `Moon since` column for Super Inu: it is when the recorder first saw it as a moon, not when it became one.

**Data:** live. Solana's stocks are the twelve largest stars by all-chains market cap on 6 Dec 2026. The CoinGecko constellation (link `?constellation=coingecko`) takes the next eleven, and the Superteam constellation (link `?constellation=superteam`) the 21 after them.

**Words** (draft: say it your way):

> The same data is in tables. Each names its sources and the time of its file. Here, the moons by 24-hour volume. Constellations are drawn through real tokenized stocks. And search finds a company or a memecoin by its ticker.

## Part 6, 2:32 to 2:52: architecture, repository and address (`demo-6-close`, 20 s)

**Point:** the key is never in the browser; open source; attribution.

Recorded only after the owner has said the domain is public, and after the README carries the live link (design 5.1, second pull request).

**Set up:**

1. The site at landing, `LIVE`, no panel open.
2. In a second tab of the same window, the repository's README, scrolled so that its `Architecture` heading is at the top of the page.

**Clicks:**

1. Start recording. Move the pointer onto "Data by CoinGecko API" at the bottom right and hold it for 2 seconds.
2. Click `How it works` beside it. Wait until the page headed `How it works` is open: under its title, the line "Data by CoinGecko API" and the contents.
3. In the contents, click `Where the data comes from`. Hold for 3 seconds on the endpoints and how often each is read.
4. Click `Close` at the top right of the page.
5. Switch to the README's tab (Control-Tab; an assistant selects that tab). Hold for 4 seconds on the architecture diagram: the recorder on the server is the only caller of CoinGecko; the browser reads published files only.
6. Scroll up until the README's title is at the top of the page: the top of the README, with its live link showing the site's address. Hold still to the end. Stop recording at 0:22 of the take.

**Take is usable if** the README's top is on screen by 0:16 of the take.

**Data:** none needed. The README's last section carries the "not affiliated with or endorsed by" line, and the description of the X post carries "Data by CoinGecko" and the same line (design 7.4).

**Words** (draft: say it your way):

> Only the server calls CoinGecko; the key never reaches the browser. How it works lists every rule. The code is open. Data by CoinGecko. This project is not affiliated with or endorsed by the companies and launchpads shown.

## If something on the day differs

| Part | Needs | If it is not so |
|---|---|---|
| 1, landing view | A launch arriving while the shot runs | Record again; after three tries, the "New arrivals" fallback of part 1. |
| 2, Super Inu's card | Super Inu still a moon of Nvidia | Stop and tell the builder: another current moon is chosen and the intro's caption changes with it (design 7.2). |
| 3, Berkshire burst | The 30-day ruler still reaching 1 December | It does until 31 December. |
| 4, Poopcoin promotion | The step at 5 December, 16:00 UTC in replay | Recorded; no risk seen. If Poopcoin has left the data, the fallback of part 4. |

- **Replay shows launches only over the whole ruler** (the ruler hatched end to end): the server is not publishing the replay file; the Berkshire part still works, the promotion part does not. See runbook section 18.
- **On a window under 900 pixels wide** the sky is only a strip above the tables, with no compass strip, no scrubber and no "New arrivals" over it: widen the window to at least 900 pixels (1600 × 900 for the take).
- **Anything the owner dislikes on screen** during the trial (asteroids drawn on a moon, the 1100-pixel threshold for the card beside the panel, the hint's place, the view easing left for a memecoin card, how market cap and FDV read) is avoided in the recording or raised as its own small change; it is not fixed inside this work (design 7.5).
