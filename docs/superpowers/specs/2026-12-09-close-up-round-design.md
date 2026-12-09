# The close-up round: design

Date: 9 Dec 2026. Status: approved by the owner on 9 Dec 2026. Two releases: `recorder-v8` (the recorder and
publisher, for part 9 only) and `site-v12`.

## Intent

`site-v11` is live and the owner is happy with the sky as a whole. This round answers review and feedback, from the
owner and from people who tried the site, about one place: the close-up view of a selected planet, and the cards beside
it. Every point is about something a viewer tried to do there and could not, or about one body covering another that
should be on top.

The feedback, as the owner gave it, and what was found behind each point:

1. It is not clear that a selected planet's system can be dragged round. Today two small gold arrowheads on the
   outermost orbit say so, with no words. The owner had held off on-screen text and now thinks it the simplest cure.
2. A press on an asteroid at the outer edge of the belt, or on a moon on the outermost orbit, moved the whole sky
   instead of turning the system. The turn area is exactly the ellipse of the outermost orbit (`insideSystem` in
   `web/src/scene/pick.ts`), so the outer half of a body lying on that line is outside it.
3. After a small move away from a selected planet the view is still zoomed in, but the wheel no longer zooms. A sky
   drag lets go of the planet's focus (`focusOn` in `web/src/scene/controller.ts`), and `zoomBy` does nothing without
   it.
4. A moon covers asteroids where it crosses the belt. Moons are drawn on the flat overlay canvas, which lies above the
   whole 3D scene, and at the top and bottom of the squashed ellipse a moon's disc reaches into the belt.
5. A selected planet does not cover a moon behind it. The far half of the belt is already behind the globe; a selected
   planet's moons are not, because plan 9 chose to show them all ("selecting a planet shows all its moons").
6. The name of a constellation, and the ticker beside one of its stars, cannot be clicked. `pick` says so in a comment:
   the name label is not a target.
7. A moon's or an asteroid's card opens under the planet card in the same 300 px column, so the viewer scrolls down to
   read it.

8. A memecoin's card and the tables show no market cap. This was put off in the parent design because of what the data
   is (below); the owner is now ready to decide it, and asked for the simplest path: what the memecoin's pool with the
   most liquidity shows, as GeckoTerminal does.

A further point, that a selected planet sits a little left of the centre of the screen, was withdrawn by the owner on
learning it is deliberate (visual direction 6.1: about 13% of the width left of centre, leaving the right for the
panel).

## Goals

1. A selected planet that can be turned says so in words: "Drag to rotate".
2. A press on any moon or asteroid of the selected planet, and a little way past the outermost orbit, turns the system
   and never the sky.
3. The wheel, a pinch and the plus and minus keys zoom for as long as a planet stays selected on the wide sky, wherever
   the viewer has moved the view.
4. In a selected planet's system, asteroids are seen on top of a moon that overlaps them.
5. A selected planet covers what is behind it: the far half of its belt (as now) and a moon on the far half of its
   orbit.
6. Clicking a constellation's name selects the constellation; clicking the ticker beside a star of the selected
   constellation selects that star.
7. On the wide sky a moon's or an asteroid's card opens to the left of the planet card, smaller and quieter than it, so
   it reads as an extension of the planet card and nothing needs scrolling to reach it.
8. When that card opens, the view shifts left just enough that the system's right edge is not under it, where the
   window has the room.

9. A memecoin shows a market cap, or where CoinGecko has none a fully diluted value under that name, on its card and in
   the tables.

## Non-goals

- Where a selected planet sits when no memecoin card is open: unchanged, 13% left of centre.
- The small-screen strip (under 900 px) and the tables page: their cards stack as now (part 9's figure and column
  appear everywhere the card and tables do). Goal 6's constellation name is
  the one change that also applies on the strip.
- Unselected planets: how their moons, belts and orbits are drawn and hidden is unchanged.
- Planet labels and launchpad names as click targets: unchanged.
- What the cards say. The memecoin card holds exactly what it holds today.
- No change to `infra/`. In the recorder, the publisher, `shared/` and the published files, only what part 9 names.
- A market cap or fully diluted value never sets a size, a tier, a brightness, a heat or an order in the sky. The parent
  design's rule stands: "Neither may drive any tier or size."
- No floor that hides the figure for a thin pool, and no figure worked out by this project: only what CoinGecko's
  answer holds.

## Anti-goals

- More words on the sky than the three of the hint. No sentence about hidden moons, keys or zoom.
- A moon that can be hidden with no way to bring it out. A moon behind the planet must come out when the system is
  turned, by drag or by the `[` and `]` keys, and the planet card still lists every moon.
- A card that covers the body the viewer just clicked, on a window that had room to avoid it.
- A drawn asteroid that is not a body in the data this minute. Whatever is shown on top of a moon is the belt piece
  itself, at the place the belt draws it.
- A fully diluted value shown under the words "Market cap". Each figure is named for what it is.
- A new CoinGecko call. The two fields are in answers the recorder already receives.
- A click that used to select something and now turns instead. Only a press that moves past `clickPx` turns; a press
  and release in place still selects what is under it.

## Approaches

The owner decided outcomes and left the build to the designer. Where there was a real choice:

**Asteroids over moons.**
- *Move the moons into the 3D scene*, between the belt's layers. True layering, but moons, their rings, their names,
  their hiding rules and their picking are all overlay code today: a rebuild of the most tested part of the scene,
  four days before the freeze.
- *Leave an opening in the moon* (chosen). When the overlay draws a moon of the selected planet it clears a small
  disc wherever an asteroid of the belt lies under the moon, so the real piece shows through from the 3D scene. Small,
  local to the overlay, and what shows is the belt's own piece.
- *Draw the asteroid again on the overlay.* It would have to copy the belt shader's size, colour, glow and timing
  exactly, in a second place.

**Names as click targets.**
- *Invisible buttons in the page over each name.* Names move every frame with the sky, so the page would be re-laid
  out every frame, and there would be two click paths.
- *The sky's own click test learns where names were drawn* (chosen). The overlay already works out each name's box to
  draw it; it keeps those boxes for the frame, and `pick` tests them.

**The second card.**
- *A separate floating popover placed by the clicked body.* It would chase a body that moves when the system is
  turned, and cover its neighbours.
- *A second column in the right-hand side column* (chosen), to the left of the planet card. One fixed place, and the
  camera moves the sky clear of it.

**The memecoin's market cap.** The pool listing the recorder reads carries two fields per pool: `market_cap_usd`,
which CoinGecko fills only when it has a verified circulating supply (empty on 98% of these pools when measured on 3
Dec 2026), and `fdv_usd`, the price in that pool times the total supply (nearly always there, and large for a coin
with a thin pool: 40 tokens showed over $1 million with under $10,000 of liquidity).
- *Always call it "Market cap"*, using the fully diluted value when the market cap is empty. Reads simply, and for most
  launchpad coins the two are equal, but where they differ the label is untrue.
- *Market cap where CoinGecko gives one, otherwise "FDV"* (chosen by the owner). What GeckoTerminal does, and the
  label is always true.

Of three treatments of that card shown to the owner as mockups (a smaller card of the same family; a drawer flush
against the planet card; a boxless note beside the moon's row), the owner chose the first.

## The design

Parts 1 to 8 are the wide sky (900 px and wider) unless they say otherwise; part 9 is everywhere.

### 1. The hint

While the selected planet shows its turn hint (it has moons or belt pieces, and has not been turned since it was
selected), the words "Drag to rotate" are drawn with the arrowheads: gold, in the italic text face at the sub-label
size, below the arrowhead at the right-hand end of the outermost orbit, fading with the arrowheads on the same pulse
and steady under reduced motion. They go when the arrowheads go, at the first turn by drag or by key.

The words give way to everything already there: they are placed after the planet's label, the moon names and the two
leader-line notes ("new arrivals" and "oldest") with their leader lines, and are not drawn over any of them. When the
right-hand end has no room they go below the left-hand arrowhead; with no room at either, the words are left out and
the arrowheads stay. Nothing that is drawn today moves or is dropped for them.

The right-hand end comes first because the two notes are anchored at the belt's left end, so for any planet with a
belt the left end is usually taken. This is the designer's call: the mockup the owner saw had the words at the left.

The text is fixed, in the code, and never comes from a published file.

### 2. The turn area

A press starts a turn of the selected planet's system, not of the sky, when either holds:

- it is inside the outermost orbit's ellipse grown outward, along both axes, by a margin: the radius of the largest
  moon on the outermost orbit plus `pickMoonPx` when the outermost orbit is a moon's, or `pickPiecePx` when it is the
  belt's edge;
- `pick` at that point gives a moon or a belt piece of the selected planet.

Nothing else about a turn changes: only the sideways movement counts, over the outermost orbit's long radius; a press
that does not move past `clickPx` is a click and selects what is under it.

### 3. Zoom wherever the view is

While a planet is selected, a zoom (wheel, pinch, plus, minus) always applies:

- With the camera on the planet's focus, as today: about the planet, between its selection view and `selectZoomMax`
  times it.
- With the view moved off the focus (a sky drag, an arrow key): the camera zooms where it is, keeping its direction,
  over the same range of zoom, the selection view's zoom to `selectZoomMax` times it. It does not turn back to the
  planet.

So a sky drag or an arrow key no longer resets how far in the view is. The ruled zoom mark at the bottom left stays
while a planet is selected. Everything that ends the selection (Esc, Close, selecting something else) returns to the
usual view as today, and selecting the planet again returns to its focus.

### 4. Asteroids on top of a moon

For the selected planet only: after a moon is drawn, for each belt piece of that planet that is an asteroid (kinds 1
and 2, not dust) and whose centre lies inside the moon's disc, the overlay clears a small round opening at the piece's
place, a little larger than the piece is drawn, so the piece shows through with a thin dark edge round it. The piece's
place is the one the belt draws it at (`piecePosition`, at the planet's own time and turn).

This holds on both halves of the orbit: asteroids win over a moon wherever the two overlap. A piece on the far half
that the globe covers is not drawn by the belt, and gets no opening.

Dust stays under the moon. Dust is drawn at about a third of full strength and there is a great deal of it; an opening
for each would turn a moon into a sieve.

The moon's hover ring, its selection ring and its name are drawn after the openings and are not cut.

A lesson from plan 9 applies: a `destination-out` clearing must set its own opaque fill, or a translucent fill left
over from earlier drawing leaves ghosts that a normal-size look misses.

### 5. The planet on top

The selected planet's moons follow the rule its belt follows: the near half passes in front of the globe, the far half
behind it. A moon on the far half of its orbit is covered by the globe where the two overlap, part of the moon when
part overlaps (it slides behind the edge and does not vanish whole).

A moon whose centre is behind the globe has no name drawn, no hover or selection ring, and cannot be picked there; a
moon partly covered is picked on the part that shows. If the memecoin whose card is open is such a moon, the card stays
open and its row in the planet card stays marked.

Nothing is said about this on the sky (see the anti-goals): the hint invites a turn, a turn brings the moon out, and
the planet card lists every moon as a button.

The issuer ring and the planet's label are unchanged. An unselected planet's moons are hidden as they are today.

### 6. Names as targets

- A constellation's name, in the box it is drawn in, is a target for that constellation: hovering it brightens the
  constellation as hovering a line does, and a click selects it. On the small-screen strip too.
- With a constellation selected, each ticker drawn beside one of its stars is a target for that star: a click selects
  the star with its constellation kept lit, exactly as a click on the star does.

In `pick`'s order these come after planets, launchpads and stars, and before constellation lines. The pointer shows a
hand over them as it does over any target.

The keyboard already reaches both: constellations are buttons on the compass, and a selected constellation's stars are
listed in its panel.

### 7. The memecoin card beside the planet card

When a planet and one of its memecoins are both selected on the wide sky, and the window is at least 1100 px wide, the
memecoin card stands to the left of the planet card, its top level with the planet card's top, 14 px away:

- 244 px wide (the planet card stays 300), with 13 px of padding above and below and 15 px at the sides (the planet
  card has 16 and 18).
- The same panel fill, a 1 px border of ink at 35% (the planet card's is 70%), and no inset rule.
- Its title at 19 px where the planet card's is 26; its figures' values at 15.5 px where the planet card's are 19.
  Labels, notes and links at the sizes they have now.
- A 1 px hairline of ink at 35% across the 14 px gap, at the height of its title, joining it to the planet card.
- It holds everything the memecoin card holds today, in the same order, and scrolls by itself when it is taller than
  the column.
- It slides in as cards do now, and the focus moves to its title as now. In the page it still comes after the planet
  card, so reading order and tab order are unchanged.

Under 1100 px, on the strip and on the tables page the memecoin card stays under the planet card as it is today.

The approved look is treatment A of the mockup the owner saw on 9 Dec 2026.

### 8. The view makes room

The planet's focus keeps its meaning: the camera turns so the planet sits left of the centre of the window. How far
left is now worked out:

- With no memecoin card beside the planet card: 13% of the width, as today.
- With one: the larger of 13% and what puts the right-hand end of the outermost orbit 16 px clear of the memecoin
  card's left edge, at the zoom in force.
- Never so far that the left-hand end of the outermost orbit would be less than 16 px from the window's left edge.
  When both cannot hold (the system is wider than the sky left free), the system is centred in the free sky.

The camera eases there when the card opens and eases back when it closes, as any camera move does, and at once under
reduced motion. It applies only while the camera is on the planet's focus: a view the viewer has moved is left where
they put it.

### 9. A memecoin's market cap

**The recorder.** Wherever a pool reading is parsed and the memecoin is the pool's base token (the megafilter sweeps and
the wider collection), `market_cap_usd` and `fdv_usd` are read with it: a finite number above zero, else nothing. They
are stored on the pool and carried to the memecoin from its deepest pool, the same road the 24 hour change took when it
was added (`price_change_24h_pct`): new nullable columns added on start-up when missing, each written as read, an empty
reading included, since like the 24 hour change they have no age of their own. No new call, no change to how often anything is read, nothing in the tiers.

**The published files.** Every memecoin row (`MemecoinRow` in `shared/src/published.ts`: the planet files, the moons
file and the tables) gains two fields, `marketCapUsd` and `fdvUsd`, each a number or null. Nothing else in any file
changes. They are as old as the deepest pool's last reading, like the 24 hour change.

**The page.** One figure, on the memecoin card after "24h volume" and as one sortable column in the moons and
asteroids tables:

- with a market cap: the label "Market cap", the value, and the note "CoinGecko's market cap for this token, as of its
  deepest pool's last reading.";
- with none but a fully diluted value: the label "FDV", the value, and the note "Fully diluted value: the price in its
  deepest pool times its total supply. A thin pool can make this large.";
- with neither: the label "Market cap" and the value shown as every missing figure is.

In the tables the column is headed "Market cap", sorts by the value shown, and a cell holding a fully diluted value
says "FDV" beside it in the small-caps label style, in words and not by colour.

The page must read files from before the change: a row without the two fields is a row with both null. So the two
releases can be installed in either order, and a memecoin whose pool has not been read since the server update shows
no value until a sweep comes round to it.

During a replay the card shows no market cap or FDV for a past moment: the history holds none, and today's figure is
not shown as a past one.

"How it works" gains a short entry saying what the two figures are, where they come from, why most memecoins show
FDV, and that neither shapes the sky.

### Words

"How it works" changes to match, in the build's own words: the hint's words beside the arrowheads; a drag on a moon or
asteroid or just outside the outermost orbit turns the system; zoom works wherever the view has been moved; asteroids
show on top of a moon; a selected planet's moons pass behind it and a turn brings them out (replacing "selecting a
planet shows all its moons"); a constellation's name and a star's ticker can be clicked; a memecoin's card opens beside
the planet's card on a wide window.

Visual direction, the demo script, the parent design's "Changes since approval" and the runbook (a new section for
`recorder-v8` and `site-v12`: the server update by one `solarsystem-update`, the site upload, the checks for each, and
going back; the rebuilt PDF sent to the owner, not committed) are brought up to date.

## Constraints

As for plan 11, all still binding: the repository is public (nothing personal or secret by any route, `npm run
check:sensitive` before every commit); no new CoinGecko call and no call made by the build itself; read-only data and nothing fabricated; everything from the
published files is untrusted text, drawn as text only; the browser reads only the published files; the built site
passes the live Content-Security-Policy unchanged with exactly three scripts; no logo artwork added or changed; Node
24; no raw control, bidi or zero-width characters in files. Feature freeze is 13 Dec 2026: no task starts on or after
that day.

For part 9: the agents never run `aws` or `cdk deploy` and hold no AWS credentials; the server update is the owner's.
The server's exact build command is run locally under `env -i` before `recorder-v8` is tagged, and `npm run rehearse`
before either tag. The database change is additive only: a rollback to `recorder-v7` must run against a database that
has the new columns.

Frame rate: 60 frames a second at 1600 x 900, 1280 x 720 and 375 x 812, at rest and dragging, with a planet selected
and a moon over the belt.

## Checking

Tests, for each goal:

1. The hint's words are drawn exactly while the arrowheads are, and not after a turn; left out when neither end has
   room.
2. A press on the outer half of a moon on the outermost orbit, and on an asteroid at the belt's outer edge of a planet
   with no moons, starts a turn; a press and release there still selects the body; a press well outside turns the sky.
3. After a sky drag with a planet selected, a zoom changes the camera's zoom and not its direction, within the range;
   the zoom mark is still reported.
4. For a moon placed over asteroids, an opening is made for each asteroid under it and none for dust, none for an
   unselected planet, none for a piece the globe covers.
5. A selected planet's far-half moon behind the globe is not picked, named or ringed; the same moon turned to the near
   half is; an open card survives its moon going behind.
6. `pick` on a constellation's name gives the constellation; on a selected constellation's ticker, the star; a planet,
   launchpad or star under the same point still wins.
7. At 1100 px and wider the memecoin card is beside the planet card; under it, and on the strip and tables page, under
   it.
8. The focus offset is 13% with no memecoin card; grows to clear the card; is bounded on the left; centres a system too
   wide for the free sky.

9. The parsers read both fields and refuse zero, negatives and non-numbers; the deepest pool's values reach the
   memecoin and the published row; an old database gains the columns; a published row without the fields validates as
   null; the card and the column show "Market cap", "FDV" or the missing mark for the three cases; no figure during a
   replay.

By eye, in a real browser, headless pictures at normal size and enlarged: each of the eight at 1600 x 900 and 1280 x
720; the opening over a moon enlarged and brightened; a turn bringing a hidden moon out; the two cards with a tall
memecoin card; the strip unchanged.

## Left to the builder

- The exact size of the opening round an asteroid, and whether a glow needs a wider one. If openings cannot be made to
  look right, drawing the piece again on the overlay is the fallback: rule on it and record it.
- How the overlay hands name boxes to `pick`, and how a partly covered moon is drawn (clipping, or drawing far-half
  moons before the globe's disc is cleared).
- Where exactly the hint's words sit relative to the arrowhead, within the rule above.
- How the side column becomes two columns in CSS without the scrolling and transform faults the present comments warn
  of.
- How the edge veil treats a zoom made off the focus.
- The task order and the split into pull requests.

- Whether the life replay's card hides the figure or shows it as missing, as the card's other figures without history
  do.

## Left for the owner's eye

- Whether the openings read as asteroids on top of the moon, and whether dust should have them too.
- 1100 px as the width under which the memecoin card goes back under the planet card.
- The hint's place (right-hand end first, the designer's call) and size on the live sky.
- The view easing left when a memecoin card opens and back when it closes: whether that movement is welcome each time.
- How many memecoins show a market cap, an FDV or nothing a day after the server update, and whether the largest FDV
  figures beside small liquidity read acceptably on the live tables.

## As built (9 Dec 2026)

Plan 12 built this in pull requests #137 to #142 on `main` (after the design and plan, #136, documents only): the
recorder and published fields for market cap and FDV (#137, task 1), the card and the tables (#138, task 2), the turn
area and zoom wherever the view is (#139, task 3), asteroids on top of a moon and the planet on top (#140, task 4), the
hint's words and the clickable names (#141, task 5) and the memecoin card beside the planet card with the view making
room (#142, task 6), then the documents pull request that carries this note. Each of tasks 1 to 6 was merged after CI
and an independent review. Two tags carry it, `recorder-v8` and `site-v12`; runbook section 24 is their install. The
database gains four nullable columns (`market_cap_usd` and `fdv_usd` on `pools` and on `memecoins`, added on start-up
when missing) and its schema version is unchanged; nothing in `infra/` changed, there is no `cdk deploy`, and the plan
made no CoinGecko API call that the recorder did not already make. What differs from the text above, or was left to the
builder:

- **Values** (all in `SCENE`, `web/src/scene/legend.ts`, apart from the hint's words, which are `HINT_TEXT`, "Drag to
  rotate"): `sideWidth` 300 (the planet card's width), `coinCardWidth` 244, `sideGap` 14, `sideEdge` 36 (the side
  column's distance from the window's right edge), `sideBySideMinWidth` 1100, `focusClearPx` 16, `pieceOpeningEdge` 0.5
  (css px, scaled as pieces are) and `focusOffsetX` 0.13, unchanged. The memecoin card beside the planet card has
  padding 13 px 15 px, a 1 px `--ink-35` border, no inset rule, its title at 19 px and its figures' values at 15.5 px
  (`cards.css`). The "Market cap" column of the tables is 160 px wide (`.col-cap`, `web/src/table/table.css`).
- **The data.** `MemecoinRow` gained `marketCapUsd` and `fdvUsd`, each a number or null, and nothing else in `shared/`
  or the published files changed. A row without them is read as both null, so `recorder-v7` files and `recorder-v8`
  files both work with `site-v12`. The recorder reads both from a pool's answer where the memecoin is the base token, a
  finite number above zero or nothing, and carries them from the deepest pool as it does the 24 hour change.
- **The page's words.** The figure is "Market cap" with CoinGecko's note, "FDV" with the fully diluted note, or "Market
  cap" with the missing mark, as designed; the card and the tables hold their notes as given above. "How it works" has
  the entry on market cap and FDV under "Where the data comes from" in the web code (`web/src/how/HowItWorks.tsx`),
  not in a glossary in `shared/` (ruling 1).

Rulings made while building, each with its cost:

1. **The "How it works" entry on market cap and FDV lives in the web code,** under "Where the data comes from"; `shared/`
   changed only by the two fields on `MemecoinRow`, with no glossary entry. Cost: none.
2. **The tables' "Market cap" column has a width,** 160 px (`.col-cap`), and a test holds that every table column has
   one. Why: found in a browser, the column had none and collapsed on a narrow window. Cost: none.
3. **During either kind of replay the card's figure is labelled "Market cap" and shows the missing mark with no note.**
   The design left hide-or-missing to the builder. Cost: a replayed card shows the row as with its other figures that
   have no history.
4. **Part 2, wider than written.** Besides the grown ellipse, a press on any moon or belt piece of the selected planet
   starts a turn (`systemRadius`, in `web/src/scene/pick.ts`, gives the long radius there). Cost: none.
5. **Part 3, three rulings.** A wheel during a sky drag is ignored (the zoom mark and the camera would fall out of
   step). The edge veil got no new rule: a zoom off the focus is treated as one on the focus. Clicking the
   still-selected planet after moving away returns to its focus at the zoom the viewer had set; the zoom resets when
   the planet changes or the selection ends. Cost: none seen.
6. **Part 4, the opening's radius** follows each asteroid's own drawn square: half its diagonal plus
   `SCENE.pieceOpeningEdge` (0.5 css px, scaled as pieces are); a glow is not allowed for. It was first built with one
   fixed radius, which read as a crater in a browser. Openings and the covering are the wide sky only; the strip draws
   as before. Cost: a piece's glow near a moon's disc is cut at the opening's edge.
7. **Part 5, what "the globe" is.** The planet's whole drawn disc at its own radius, the same disc that hides the far
   half of the belt. A far-half moon is drawn before that disc is cleared, so it slides behind the edge. A moon whose
   centre is behind has no name or ring and is not picked, even where a sliver of it shows past the edge. With today's
   values no moon's centre is ever behind: the innermost orbit is `moonOrbitStart` 2.95 planet radii and the least squash
   `beltSquashMin` 0.34, so a far-half moon's centre comes no nearer than 2.95 x 0.34 = 1.003 radii; a far-half moon is
   covered only where it overlaps the disc, at most just under half of it, and is never wholly hidden. The rule stays in
   the code (`moonBehindGlobe`) as a guard. A far-half moon partly covered keeps its hover or selection ring whole.
   Cost: none.
8. **Part 1, one more thing the words give way to:** a drawn moon of the selected planet (its disc with rim and halo),
   which the design's list did not name. So on a planet whose outermost moon sits at the orbit's end the words go left or
   are left out; seen in the recorded sample on Amazon, where only the arrowheads show. The words sit below the
   arrowhead, centred on it. Cost: some planets show no words, only the arrowheads.
9. **Part 6, overlapping name boxes:** where two overlap, the one drawn first wins (a selected constellation's tickers
   before its own name). The pointer is the grab hand over every target as over empty sky, as before; a name shows no
   separate hand. Cost: none.
10. **Part 8, an addition and two limits.** The system's reach is never taken as less than the planet's own radius, so a
    planet with no moons is not covered by the card. The reach is worked out as for a planet on the middle row, a few px
    off for a high planet. On a window where the system is wider than the free sky (seen at 1100 x 700 with a
    six-moon planet) it is centred between the window's left edge and the card, which can put it under the open "New
    arrivals" panel. Cost: that overlap, on a narrow wide-sky window.
11. **Parts 7 and 8, the hint and the hairline.** The hint's words keep out from under the memecoin card at both places,
    not only the right-hand one. The hairline joining the two cards is at a fixed height (26 px from the card's top,
    the title's first line) and does not move when the card scrolls. Cost: none.
12. **Found from before this plan, fixed in the final fix wave (9 Dec 2026):** the issuer note's leader line was drawn
    about 3 px wide (`lineWidth` left at the halo's width in `drawNotes`, `web/src/scene/render/overlay.ts`).

Checked:

- **Tests:** 2,059 pass (122 files), including tests that hold the parsers (both fields read, zero, negatives and
  non-numbers refused), the deepest pool's values on the memecoin and the published row, an old database gaining the
  columns, a row without the fields reading as null, the three cases of the figure, the turn area, zoom off the focus,
  the openings (asteroids only, selected planet only), the covering and picking of far-half moons, `pick` on names and
  tickers, the two cards beside each other from 1100 px and the focus offset's four rules.
- **Looked at, headless, by the plan's controller** on the recorded sample, at 1600 x 900 and 1280 x 720, at normal size
  and enlarged, after each of tasks 3 to 6: the changed behaviour of the task, and the strip at 375 x 812 unchanged. The
  opening over a moon enlarged and brightened, a turn bringing a partly covered moon out, a tall memecoin card, and the view
  before and after the card opens. The crowded-moons scene (`?moons=N`, development server only) was used to put a
  moon over the belt and behind the planet, which the sample does not have placed so.
- **Frame rate, headless, on the built site:** 60 fps at 1600 x 900, 1280 x 720 and 375 x 812, at rest, turning the
  system and dragging the sky, with a planet selected and with a memecoin card open.
- **Not seen with real figures:** the recorded sample has no market cap or FDV, so the three cases of the figure are
  proved in tests only. What it looks like on the live data is the owner's to see after the server update.

Left for the owner's eye, the design's five above with what the build adds:

- Whether the openings read as asteroids on top of the moon, and whether dust should have them too. (In the enlarged
  pictures the asteroid sat on the planet's ring edge, so the opening also showed ring and sky beside it.)
- 1100 px as the width under which the memecoin card goes back under the planet card, and, at that width, the system
  centred under the open "New arrivals" panel (ruling 10).
- The hint's place and size on the live sky, and that it is left out where a moon sits at the orbit's end (ruling 8).
- The view easing left when a memecoin card opens and back when it closes.
- How many memecoins show a market cap, an FDV or nothing a day after the server update, and whether the largest FDV
  figures beside small liquidity read acceptably on the live tables.
