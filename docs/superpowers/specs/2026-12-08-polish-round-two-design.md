# SOLarSystem polish, round two: design

Date: 8 Dec 2026. Status: approved by the owner on 8 Dec 2026; built (plan 8) on 8 Dec 2026, on `main`, to be
tagged `site-v8` with round one. Plan: `docs/superpowers/plans/2026-12-08-plan-8-polish-round-two.md`, approved the
same day. "As built" at the end says what differs.
Parent design: `2026-12-03-solarsystem-design.md`. Round one: `2026-12-07-polish-design.md` (built, on `main`,
untagged). This note adds to both. It changes one of the owner's rules, in one narrow way, in "Rules that change".

## Intent

The owner and a few friends tried the live site. Their findings are the list below. The largest by far: turning
the sky gave a queasy, motion-sick feeling, and the owner's words were that the site cannot give that feeling to
anyone at all. The rest make the sky easier to read (issuers, colour), more useful (links out, launchpads you can
open) and more pleasant to hold (a selected planet you can zoom and turn by hand).

Feature freeze is 13 Dec 2026 and the deadline is 15 Dec 2026 23:59 UTC. The work is ordered so that each part
leaves a site that could ship, and whatever is unfinished at the freeze is dropped.

## Goals, in build order

### 1. Turning the sky is comfortable

The cause, found by trial with the owner on a throwaway branch: the flat (gnomonic) projection stretches the edges
of the view, so while the sky turns the edges move about 1.7 times as fast as the centre. The owner tried two
cures together on their own machine and said the result "feels way better"; both are adopted.

- **A stereographic projection everywhere**, the wide sky and the phone strip. A point's scale factor is
  `2 / (1 + zc)` in place of `1 / zc`, where `zc` is its depth along the view axis. The centre keeps its size
  (`SCENE.focalRef` stays 953), the view widens from about 80 to about 91 degrees at 1600 px, and the edges move
  about 1.2 times the centre.
- **A soft dimming of the edges while the sky turns**, on the wide sky only: an elliptical veil in the paper
  colour over the overlay, clear inside 0.55 of the half-diagonal, full at 1.05, at most 0.75 opaque. It rises
  when the camera turns faster than 2 degrees a second (rate 14 a second) and falls away when it stops (rate 3 a
  second). It shows for any turn, by hand or by the site (a selection, a search).
- No dimming on the phone strip and none under reduced motion.
- The drift after releasing a drag stays as it is. The owner judged it not the problem.

The trial is on the local branch `trial/calm-edges` (two commits, never pushed) behind `?proj=1` and `?calm=1`.
The real build takes its maths and ships no such switches. It also puts right what the trial left wrong, each of
which still assumes the old projection: the camera that places a selected planet beside its panel
(`focusTarget` in `web/src/scene/sky/camera.ts`), the bracket width on the strip (`web/src/shell/Compass.tsx`),
and how far the paper's grid reaches (`web/src/scene/render/paper.ts`). Picking (`unproject`), the star shader
and planet scale all use the same factor. Once the real build is on `main` the trial branch is deleted.

### 2. Issuers and colour

The owner's judgement after living with it: who issued a planet's stock tokens matters less in the sky than first
thought, and the cards already say it.

- **One ring for issuers.** A planet with at least one issuer has a single ring in the sky's cream ink, in place
  of one coloured ring per issuer. Its width says how many: the present one-issuer width
  (`max(1.6, radius * 0.045)`) times `1 + 0.6 * (min(n, 4) - 1)`. No issuer colour is drawn in the sky.
- **A selected planet names its issuers** in one ink note ("Issued by xStocks and Ondo"), placed by the same
  rules as its other notes so it covers no text.
- **Strip dots are ink.** The dots on the phone strip stop taking the first issuer's colour.
- Kept as they are: the planet body colours the owner approved (decoration; they carry no meaning a reader
  needs), and the coloured issuer chips on cards and tables, which always sit beside the issuer's name.
- **24h change gets a mark as well as a colour:** an up or down triangle before the figure (written as `▲`
  and `▼`), in tables and cards. The green and red are close in lightness, so today the sign alone separates
  them for a red-green colour-blind reader.
- **Gold never stands alone.** Gold means an event (a launch, a surge, live, a constellation). The build checks
  every use and adds a shape or a word wherever gold is the only thing saying it. The findings go in the record.
- **A test for contrast:** every text colour in `web/src/theme/tokens.css` against the paper colour meets 4.5 to
  1; a colour that fails is raised to the owner, not silently changed.
- "How it works", the glossary and `docs/visual-direction.md` say all of the above as built.

### 3. Links out

- **Three small icons on a memecoin's card**, beside what is there today and in place of the "Solscan" and
  "GeckoTerminal" text links: Solscan, DEX Screener and GeckoTerminal. Each is a link that opens in a new tab with
  no referrer, with the site's name as its accessible name and tooltip. The same three, smaller, sit on a coin's
  row wherever a card lists coins (the launchpad card below). The "Open on Pump.fun" style DEX links stay as text.
- **A stock token gets the Solscan icon** in place of its "Solscan" text link.
- **Where each goes.** All are built only in `shared/src/links.ts`, from an address that passes
  `isSolanaAddress`, in a fixed pattern:
  - Solscan: `https://solscan.io/token/<mint>` (exists).
  - GeckoTerminal: `https://www.geckoterminal.com/solana/pools/<topPool>` (exists) when the row has its deepest
    pool; else `https://www.geckoterminal.com/solana/tokens/<mint>`.
  - DEX Screener: `https://dexscreener.com/solana/<topPool>` when the row has its deepest pool; else
    `https://dexscreener.com/solana/<mint>`.
  Each new pattern is opened in a browser and seen to load the right token before it ships, as the file's own
  rule already requires; a pattern that does not load is left out and the owner is told.
- **The icons are the sites' own marks, unaltered** (owner's decision; see "Rules that change"). They are files
  in the repo served from the site itself, since the Content-Security-Policy allows images only from the site and
  CoinGecko's two image hosts and must not change. All three sit on the same small rounded tile so they read as a
  set. If they look bad at that size the owner will say so and we revisit.
- **Issuers and launchpads link to their own sites** from a hand-kept list in `shared/src/` (issuer or launchpad
  id, to a full `https://` address written in the source, never built from published text). The link shows on the
  issuer's chip popover and on the launchpad card. The list is drafted during the build, every address opened and
  seen to be the real site, and shown to the owner for a yes before it ships; an entry with no confirmed address
  has no link.

### 4. Launchpads

- **The word.** What the site calls a "factory" or "asteroid factory" becomes a "launchpad" (a "rocket
  launchpad" where it is introduced) everywhere a reader sees it: glossary, "How it works", cards, notes, the
  arrivals feed. Names inside the code and the published files need not change; no published file changes.
- **The icon.** Each launchpad in the sky is drawn as a rocket on its pad: a slender finned rocket on the left,
  a lattice tower with two arms on the right, on a platform. The owner approved this drawing on 8 Dec 2026; its
  geometry is in the appendix. It replaces the saw-tooth factory in `drawFactories`
  (`web/src/scene/render/overlay.ts`) at the same places and width (34 reference px), in ink, with the name below
  as now. It is an original drawing. Coins still fly from it to a belt on launch, exactly as today.
- **Opening one.** A launchpad in the sky can be hovered, clicked and reached by keyboard like a planet. Clicking
  it opens a launchpad card in the side panel and turns on the highlight. Wherever a coin's launchpad is named on
  a card, in the arrivals feed or in a table's Origin column, and it is one of the five, the name opens the same
  card; this is how the phone reaches it. The launchpad is in the address (`?launchpad=<dex id>`, accepted only
  if it is one of the five), so the view can be shared. A launchpad, a planet, a star and a constellation are
  exclusive: selecting one closes the others.
- **The card**, all "in the sky now", summed in the browser from each memecoin row's `originDex`:
  1. Coins from this launchpad, split into moons and belt asteroids.
  2. Their 24h volume and liquidity, summed.
  3. Top planets: up to five companies with the most coins from it, each a link that selects the planet.
  4. Its biggest coins: up to five by 24h volume, each with the three link icons.
  5. A link to the launchpad's own site, when the hand-kept list has one.
  The card says plainly that these count coins that reference a stock and are in the sky now, not everything the
  launchpad ever launched, and it carries the same source and age line as other cards.
- **The highlight, with nothing moving.** While a launchpad is open, planets with at least one of its coins stay
  bright and carry that count as a small ink figure; every other planet dims, by brightness and never by hue. In
  the belts its coins stay bright and the others dim. Stars, constellations and the other launchpads are drawn as
  usual. On the phone strip the dots dim the same way. Closing the card, Esc, or selecting anything else ends it.
- **Where the figures come from.** `originDex` is on memecoin rows (the table files, each planet's file,
  `moons.json`), not in `system.json`. The store already loads the table files for the tables page; opening a
  launchpad asks for them the same way, the card shows that it is loading until they arrive, and says so plainly
  if they fail. No new file, no new request shape.

### 5. A selected planet you can hold

- **Still by default.** When a planet is selected its moons and belt hold where they are; there is no pause
  button. The rest of the sky keeps living, the data keeps updating (a held moon's figures stay current, a new
  moon appears, a launch still lands with its ring), and closing the planet sets it orbiting again from where it
  was left, with no jump.
- **Drag to turn.** While a planet is selected, a drag that starts inside its outermost orbit turns its system
  and not the sky: the moons and the belt go round their rings together, following the pointer sideways. Only
  sideways movement counts; there is no tilt. A drag that starts outside the orbits turns the sky as today. On
  release it stays exactly where it was put, with no drift. Hovering, clicking and naming a moon use the held
  positions. From the keyboard, `[` and `]` turn it 15 degrees a press.
- **The hint.** Two small gold arrowheads on the outermost orbit, at its left and right ends, pointing the way it
  turns, fading slowly in and out (about two seconds a cycle, never fully gone). They vanish the moment a turn
  begins and do not return while that planet stays selected. Inside the orbits the pointer is a grab hand, and a
  grabbing hand while dragging. No words. Under reduced motion the arrowheads are steady.
- **Zoom.** While a planet is selected, the wheel, a trackpad pinch and the `+` and `-` keys zoom in from the
  selection's own view to at most twice it, about the planet. The selection's view is the furthest out: there is
  no zooming out to the neighbours while the panel is open. A small ruled indicator at the bottom left of the
  sky, shown only while a planet is selected, marks the two ends and where the view is between them. Esc, Close
  or selecting something else returns to the usual view. With no planet selected the wheel does what it does
  today.
- **Wide sky only** for turning and zoom. The phone strip gets the stillness and nothing else.

## Settled details

Calls made by the writer after an independent reader's questions; the owner may overrule any of them.

- **Replay.** A selected planet is held still, turns and zooms in replay exactly as live; these only change the
  view. A launchpad cannot be opened during replay: its figures are "in the sky now" and would contradict the
  replayed moment. In replay the launchpads are drawn and fire as today, are not clickable, and a launchpad's name
  on a card is plain text. A `?launchpad=` address opened together with replay drops the launchpad.
- **Reduced motion.** Dragging and `[` `]` still turn a selected planet: it is the reader's own movement, applied
  at once with no easing. Zoom steps at once too. "How it works" says so where it says moons stand still.
- **What counts as a turn.** The outermost orbit is the belt's outer edge when the planet has a belt, else its
  outermost moon orbit; a planet with neither does not turn and shows no hint or hand. A press anywhere inside
  it, on the globe or a moon included, becomes a turn once it moves past the same small distance that today
  separates a click from a drag of the sky; under that it is still a click and selects what it always did.
- **Zoom's baseline** is today's selection view (`focusTarget` with `focusZoomMax` and `focusZoomRadius`
  unchanged). Under the new projection `focusTarget` gives the same apparent planet size and the same place
  beside the panel as today, so its existing tests keep their expectations.
- **Highlight and loading.** The sky dims only once the launchpad's figures have arrived; until then, and if they
  fail, the sky is drawn as usual and only the card says what is happening. Esc keeps today's order: it closes
  what is open on top first, and closing a selection also ends its zoom and turn.
- **One list of launchpads.** `FACTORIES` in `shared/src/factories.ts` stays the single list of the five. The
  address check, the names that open a card, the drawing and the site links all read from it.
- **The contrast test** covers the text colours in `tokens.css`. Text drawn on the canvas uses the same ink; the
  dimmed state never dims a label that still has to be read (the count on a bright planet is at full ink).
- **Icon files come first.** The two official files are fetched and looked at, with the owner's image, before the
  icon task is handed to an implementer, so the tile is sized to the real files.

## Non-goals

- Reorganising the sky by launchpad (planets regrouping when a launchpad is chosen). The owner likes it a lot
  and wants it kept as a possible later plan; it is recorded under "Later".
- Tilting a selected planet's system, a pause button, or zooming out past the selection's view.
- Extra pages or text links for tokens beyond the three icons.
- An owner-kept list of established tokens that are not memecoins (needs a recorder release); tighter orbits for
  planets with many moons. Both stay on the follow-up list.
- Rebuilding the asteroid-to-moon history. The owner is holding that decision.

## Anti-goals

- Any motion that brings the queasy feeling back: a new drift, a bounce, a zoom that overshoots, a pulse that
  flashes.
- A meaning carried by hue alone, anywhere this round touches.
- A star, a count or a figure shown for something that is not in the data this minute; a "launched" total that
  reads as lifetime.
- A drop in frame rate: 60 fps headless at 1600 x 900, 1280 x 720 and 375 x 812, including during a drag.
- A fourth script, a changed Content-Security-Policy, a request to any host the browser does not call today, or
  an image loaded from another site.
- A link built from published text.

## Rules that change

One, by the owner on 8 Dec 2026. The rule "No logo artwork enters the repository" was written for the CoinGecko,
Superteam and Solana marks and stands for them. It is lifted for exactly three marks, used only as small link
icons to those sites: Solscan's, GeckoTerminal's and DEX Screener's. The owner has accepted the sites' terms.

- Solscan: the logo file from its own branding page. Its terms: unaltered, not combined with other images, no
  implied partnership.
- GeckoTerminal: the GeckoTerminal mark from CoinGecko's brand kit. Only that file enters the repo; the kit's
  CoinGecko logos do not. Its terms: the official file, and the logo links to GeckoTerminal.
- DEX Screener: publishes no kit and no logo terms. The owner supplied the image (270 x 270 px, white on black),
  kept locally at `.superpowers/round-two/dexscreener-from-owner.png` (git-ignored) until the build adds it.

The session that runs the build fetches the two official files and hands them to the implementer; an implementer
does not go looking for artwork. Every other rule in the parent design holds as written, among them: nothing in
`infra/`, `recorder/` or the published file shapes changes; the browser reads only the published files;
everything from them is untrusted text; exactly three scripts; no CoinGecko API call.

## Approaches

**Motion.** Three were weighed. (a) Slow the drag and shorten the drift: cheap, but the owner found the drift was
not the cause. (b) Dim the edges while turning, keeping the projection: hides the worst of it and does nothing
when the eye rests on the edge of a still sky. (c) Change the projection so the edges stop racing: treats the
cause, at the price of touching every place that projects. The owner tried (b), then (b) with (c), and chose
both together.

**Issuers.** (a) Keep a ring per issuer in softer colours. (b) One ring whose colour is the first issuer's. (c)
One ink ring, thicker for more issuers. The owner chose (c): it is the calmest and it is the only one that does
not lean on hue.

**Launchpad filter.** (a) Highlight with nothing moving. (b) The sky regroups by launchpad. The owner chose (a)
for this round; (b) is new layout work and new motion days before the freeze.

**Token link icons.** (a) Our own ink marks. (b) The sites' real marks. The owner chose (b) and changed the rule
to allow it.

**Turn hint.** (a) A ring glyph by the zoom indicator. (b) Arrowheads on the orbit. (c) A grab hand and a line
of words. The owner chose (b) pulsing gently, with the hand from (c) and no words.

## Left to the builder

- The exact dim levels for the highlight and the pulse's curve, within "by brightness" and "never fully gone".
- Where the issuer note and the launchpad count sit, by the label rules already in `labels.ts`.
- The size of the icon tile, and whether the icon files are imported by the bundler or served from
  `web/public/`.
- How a turn and a hold are kept (a per-planet time offset is the obvious way), so long as picking and drawing
  agree and release leaves no jump.
- New numbers go in `SCENE` (`web/src/scene/legend.ts`) and "How it works" reads them from there.

## Release

One site-only tag, `site-v8`, after the last part that makes the freeze. The runbook gains an upload section for
it and `docs/runbook.pdf` is rebuilt and sent to the owner. The upload is the owner's. Before tagging: the full
gate on `main`.

## Later

- The sky reorganising by launchpad (owner: "I do like that idea a lot").
- The owner-kept list of tokens that are not memecoins, in `EXCLUDED_TOKENS`, with a recorder release.
- Tighter orbits for planets with many moons.

## Appendix: the launchpad drawing

In a 100 x 100 box, round caps and joins, y downward. Lines marked thin are about two thirds the weight of the
rest. This is the approved drawing already mirrored (rocket left, tower right).

- Ground: a line from (6, 94) to (94, 94). Platform: a rectangle from (14, 84) to (86, 90), with three short
  legs down to the ground at x = 22, 50 and 78.
- Tower: uprights at x = 64 and x = 76 from y = 84 to y = 20, joined across the top; thin rungs across at
  y = 36, 48, 60 and 72; a thin zigzag brace from (76, 84) to (64, 72), (76, 60), (64, 48), (76, 36), (64, 24).
  A mast from (70, 20) to (70, 9) with a short crossbar from (67, 13) to (73, 13).
- Arms: two lines from the tower's left upright to the rocket, from (64, 40) to (48, 40) and from (64, 62) to
  (48, 62).
- Rocket: a body from x = 36 to x = 48 and y = 34 to y = 76, with a nose curving up from both shoulders to a
  point at (42, 12); a thin band across at y = 34; a round window of radius 2.6 at (42, 48); two fins, each a
  line from the body at y = 60 out to 8 beyond its side at y = 80 and back to the body's base corner; a nozzle
  from (39, 76) and (45, 76) down to (38, 82) and (46, 82), closed along the bottom.

## As built (8 Dec 2026)

Plan 8 built all five goals in pull requests #102 to #112, on `main`. Nothing was dropped at the freeze. Round one
(plan 7) was never tagged, so one site-only tag, `site-v8`, carries both rounds; runbook section 20 is its upload.
There is no recorder change, no server update, no `cdk deploy` and no change to the published files. The full record
is in the parent design, "Changes since approval: polish round two (plan 8)". What differs from the text above, or
was left to the builder:

- **The veil's shape** is the trial's ellipse: clear inside 0.55 and full at 1.05 of the half-width and half-height
  (`SCENE.calm`), not of the half-diagonal.
- **Contrast:** every text colour in `tokens.css` reaches 4.5 to 1 against the paper; the test's list of known
  failures is empty, so nothing was raised to the owner.
- **Gold:** every use was checked; nowhere is gold the only thing saying what it says, so no word or shape was added.
- **Change marks:** a 24h change carries `▲` or `▼` before the figure in the tables and on the token card and the
  planet panel, and on the two cards it now takes the up and down colours too (before, it was plain ink there).
- **Link icons:** all three link patterns were opened and load the right token; none was left out. Solscan's icon
  is its colour square mark. The three sit on one black tile with rounded corners (`--link-tile`), in the order
  Solscan, DEX Screener, GeckoTerminal. The files are unaltered and pinned by hash in a test.
- **The site list** (`shared/src/sites.ts`) is built; on this branch both its lists are empty, and which entries
  ship is open. An entry is added only with the owner's yes, each address opened and checked first. An issuer or
  launchpad with no entry has no link: no "Site" beside the issuer, no "Its own site" on the launchpad card.
- **Lit stars still glow in their first issuer's colour.** "No issuer colour is drawn in the sky" was applied to the
  planet rings and the strip's dots only. Whether the star glow should turn to ink is open, for the owner.
- **Launchpad names:** in lists (a card, the feed, the tables' Origin column) a launchpad shows as its id, such as
  `pump-fun`, as before; the launchpad card's heading shows its name, `pump.fun`.
- **The rocket pad** is drawn in lines only, so stars show through it. An open launchpad is drawn in gold once its
  figures are in.
- **The highlight's count** under a planet reads "N from this launchpad now" (the design said "a small ink figure").
  The dimmed planets are drawn at 30% (`SCENE.highlightDim`). A launchpad with no coins in the sky dims every
  planet and shows no count. On the wide sky the compass dots dim too; on the phone strip the planets dim.
- **The turn area** is bounded by whichever is further out, the belt's outer edge or the outermost moon orbit: moons
  sit outside the belt, and the design also says a press on a moon is included. The hint pulses over 2 seconds
  (`SCENE.hintPulseSec`) and never falls below 35% (`SCENE.hintAlphaMin`); "How it works" says it fades slowly in
  and out, every `SCENE.hintPulseSec` seconds.
- **Keys:** `]` turns the same way as a drag to the right, `[` the other way, 15 degrees a press
  (`SCENE.turnKeyDeg`). `+` and `=` zoom in and `-` zooms out, 1.25 times a press (`SCENE.keyZoomStep`), while the
  sky has the keyboard, like the other sky keys. "How it works" says "the plus and minus keys".
- **The cursor:** the grab hand looks the same inside and outside the orbits, because the sky already used it.
- **Zoom:** at most twice the selection's view (`SCENE.selectZoomMax`); the wheel and a trackpad pinch zoom by
  `SCENE.wheelZoomRate`. Dragging the sky away, or any new aim of the camera, returns the zoom to 1.
  After the sky is dragged or turned away (an arrow key, say), zoom is off and the ruled line hidden until the planet
  is selected again, though it stays selected. Opening a launchpad from a selected planet lets its focus go as
  stepping back does: the current direction at the landing zoom, so nothing moves by itself afterwards.
- **No veil for a zoom:** the edge veil does not rise while the camera eases to a zoom on a selected planet (the
  wheel, a pinch, plus or minus), though keeping the planet beside the panel moves the view a little sideways; a turn
  to a selection or a search, and a drag of the sky, keep their veil.
- **Beyond the plan's interfaces:** one internal renderer method, `setTurnHint`, and a second, optional argument to
  `setCamera` saying the camera is easing to a zoom (the controller's `zooming`).
