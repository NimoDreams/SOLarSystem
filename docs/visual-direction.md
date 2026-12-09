# SOLarSystem visual direction

Agreed on 3 December 2026. This file covers look, layout, motion and interaction feel only. Product scope, data and architecture are decided elsewhere; where this file touches them it says so.

Items marked **(call)** were decided by the design session without an explicit yes from the owner. Everything else was seen in a mockup and approved.

All pixel sizes assume a 1600 × 900 reference frame and scale uniformly with the viewport (`scale = min(width / 1600, height / 900)`).

## 1. The idea in one paragraph

SOLarSystem is an engraved star atlas that you stand inside. The look is a celestial chart on night-blue paper: cream ink outlines, hatched shadows, ruled orbits, serif type, soft colours. On top of that sit a few luminous things: glowing stars, glowing asteroid belts and gold launch traces. The viewer is at the centre of a sky. The screen is a window onto part of it; dragging turns the viewer, and what was in view ends up behind them.

Ruled out: photorealism, anime, neon-on-black terminal styling, a painterly/dusty look (tested and rejected as the weakest).

What the owner valued, in their words: the atlas is "easy to look at for extended periods"; the glowing belt "does the best job of visually representing all data"; stars should be "small and glowing" rather than drawn shapes; launches should be traced as they enter.

## 2. The sky model

### 2.1 Geometry

- The viewer is at the origin looking outward. Every object has a direction: azimuth (left/right, full circle) and elevation (up/down).
- Azimuth 0° is "straight ahead" and is where the app opens.
- Projection is stereographic: a direction θ from the centre of the view is drawn `2 f tan(θ / 2)` from it, with focal length f = 953 px in the reference frame, so the horizontal field of view is about 91° at rest at 1600 px. The wide sky, the phone strip, the stars' shader and picking all use it.
- The viewer can turn the full 360° left and right. Tilt is limited to ±30°.
- No flying. The camera only turns and narrows its field of view (zoom).

*Note, 8 Dec 2026 (polish round two):* the projection was a simple perspective (gnomonic) camera, `f tan(θ)`, 80° across at rest. It stretched the edges of the view, so while the sky turned they moved about 1.7 times as fast as the centre, which was uncomfortable to watch. The stereographic projection keeps the centre's size and moves the edges about 1.2 times the centre.

### 2.2 Where things sit

| Thing | Azimuth | Elevation |
|---|---|---|
| Planets | By heat rank, see 2.3 | A band around eye level, within about ±9° |
| Constellations | Fixed, hand-placed | About +19° to +20° (above the band) |
| Launchpads (until 8 Dec 2026 called factories) | Fixed, evenly spaced 72° apart starting at +6° | −29° (below the band; −15° until plan 10) |
| Stars | Fixed per stock, spread over the whole circle | Spread between about −55° and +55° |

Everything selectable must sit inside the reachable tilt range.

*Note, 5 Dec 2026 (owner's first look):* planets now sit in three loose rows, from about −10° to +16°, not in one band within ±9° (2.3). Factories (now launchpads, 5.8) stay at −15°, below the lower row. *From 8 Dec 2026 (plan 10, `site-v10`) there are four rows, at +2.5°, +14°, −9° and −20.5°, spaced by each system's reach (as built, below), and the launchpads are at −29°, below the lowest row.* When constellations are built, their place at about +19° to +20° must be checked against the upper row.

### 2.3 Planet placement: two separate signals

The original rule "active planets are bigger and nearer the centre" is split in two.

- **Size = overall weight.** Many paired coins, deep liquidity and sustained volume make a planet big wherever it sits. Base radius runs from 7 px (smallest) to 46 px (largest) in the landing view.
- **Direction = heat right now.** Heat rank 1 sits at azimuth 0°. Rank 2 goes to its right, rank 3 to its left, and so on alternating outward, so the quietest planets meet directly behind the viewer.

A small planet with a recent spike must be able to reach the first screen (the owner's example: Berkshire tokens with a few hot days). The exact heat formula belongs to the product session; the visual requirement is that it measures recent activity in a way that lets a small spiking planet outrank a large steady one, for example activity relative to the planet's own normal level.

Spacing: each planet claims an arc proportional to `radius × 3.4 + 34`, and all arcs are normalised to fill the full circle. Big planets therefore get more room and belts rarely collide. Elevation alternates in pairs (two up, two down): ±1.5° for planets with radius over 28 px, a random ±3° to ±9° for smaller ones.

A planet's on-screen scale is `zoom × (0.55 + 0.45 × 2 / (1 + z))` where `z` is its depth along the view axis (1 at screen centre). This damps the edge stretch of the projection. (Under the gnomonic projection, before 8 Dec 2026, it was `zoom × (0.55 + 0.45 / z)`.)

Draw planets smallest first so large ones overlap small ones.

*Superseded on 5 Dec 2026 by the owner's first look:* the radius range of 7 px to 46 px and the single band with its spacing and elevation rule above. With about 100 planets the band was too crowded to use. The owner asked for smaller planets, at least one more row above and one below, not the whole sphere, and planets that do not look lined up. The text above stays as the history of what was approved on 3 Dec.

*As built, 5 Dec 2026 (three loose rows):* planets are taken in heat order (unlisted stand-ins last), and the planet at order k goes to row k mod 3: the middle row at +3°, the upper at +13°, the lower at −7°. So the three hottest sit together in front. Within each row the first planet sits at the row's start, the next to its right, the next to its left, alternating outward; each claims an arc of `radius × 3.4 + 34`, and each row's arcs are normalised to fill its own 360°. The upper row's start is shifted a third of the row's average arc to the right, the lower row's a third to the left, so nothing stacks in columns. Every planet is then nudged by fixed amounts from its id: up to 22% of its arc sideways (except the hottest, which stays at 0°) and up to 3.3° up or down. Base radius runs from 6 px to 30 px. A planet over 22 px (not 28 px) gets the 16 px label (4) and the wider belt, to 2.7 r (5.4). All of these numbers are in `SCENE` in `web/src/scene/legend.ts`. The owner's note for the long term: sizes may need to follow the size of the screen.

*As built, 8 Dec 2026 (plan 10, four rows spaced by reach):* the dealing is as above with four rows: the planet at order k goes to row k mod 4, the middle row at +2.5°, the upper at +14°, the lower at −9° and a new lowest row at −20.5° (`SCENE.rowElevationsDeg`), so the four hottest sit together in front, one in each row; the launchpads are at −29° (`SCENE.factoryElevationDeg`). The rows are 11.5° apart so that two of the tallest systems that can exist (about 5.5° half height: the largest planet, six or more moons, the greatest tilt and squash) plus `SCENE.systemGap` (6 px) fit between neighbouring rows. Within a row the order is as before (first at the row's start, then right, then left, alternating outward), but a planet no longer claims `radius × 3.4 + 34`: it claims the angle its system's box, plus the gap, takes up at the row's elevation (wider in azimuth the further the row is from eye level). A row's spare angle is shared out in proportion to the old claim, which is why `arcPerRadius` and `arcBase` stay. A planet sits in the middle of its arc and is nudged sideways by up to 22% of its arc but never more than half its share of the spare, and up or down by up to 3.3° cut down to what the tallest box it could ever have leaves free in its row's band (so a large planet is nudged little or not at all). Row starts are shifted by a third of the row's average arc (the upper to the right, the lower to the left) and by a sixth for the lowest row (to the right, `SCENE.rowStartShiftLowest`, not tuned beyond confirming nothing stacks in columns). A row whose claims add to more than 360° is scaled to fit and its systems may overlap. A planet's reach never passes that of six moons, 5.35 planet radii (5.3). Moves: when a planet's moon count changes, or its belt appears or empties, the planets are laid out again in the order and globe sizes on screen and glide there over 3 s; the order and sizes change only on the slow beat, as in 2.4. During a replay places stay today's, and nothing makes room for a past moment's systems. Detail and rulings: `docs/superpowers/specs/2026-12-08-no-overlap-rows-design.md`, "As built".

*As built, 9 Dec 2026 (plan 11, looser rows):* the dealing, the row heights and the claims of plan 10 stand, but two things in the note above are replaced. Along a row the spare angle is no longer shared by the old weight alone: each planet's share is multiplied by `SCENE.rowShareMin + SCENE.rowShareRange * hash01(id, 'row-share')` (0.2 to 1.8), so the gaps between neighbours vary. And the up-and-down nudge of up to 3.3° is gone (`rowElJitterDeg` is removed): each planet wishes to sit up to `SCENE.rowDriftDeg` (5.5°) above or below its row's height, fixed by its id, and tries the wish, then nine tenths of it and so on down to its row's height, taking the first place that is clear of every planet of the other rows (judged with the offset turned by up to `SCENE.rowDriftTurnDeg`, 15°, as a tilted view turns it), whose box stays under `SCENE.rowDriftTopDeg` (21.7°, the constellations' lowest point), whose box and label stay above the launchpads' height plus 2°, and whose label stays out of the system below. So the hottest planets, which had almost no nudge, now sit visibly off their row lines (mean distance from a row line over the sixteen hottest: 2.1° in the six generated test skies, 1.6° before; on the recorded sample 1.49°, 0.69° before, with the eight hottest at 0.97° (0.41°), all planets at 2.26° (1.34°), and two of the sixteen hottest exactly on their line), and a system that grows or shrinks may also move planets of the rows above and below. A planet never crosses to the other side of its row line. Detail and rulings: `docs/superpowers/specs/2026-12-08-looser-rows-design.md`, "As built".

### 2.4 Re-ranking **(call)**

Heat ranks are recomputed on a slow beat (every few minutes, not on every trade). When ranks change, planets glide along the band to their new places over about 3 seconds with ease-in-out. A planet never jumps. Do not re-rank while the pointer is down or a planet is selected; apply the change when the user steps back.

## 3. Colour

### 3.1 Base palette

| Role | Value |
|---|---|
| Paper (background) | `#0f1a2b` |
| Paper mottling, light / dark blotches | `#1c2c46` / `#0a1220` at up to 35% |
| Panel fill | `rgba(20, 33, 54, 0.94)` |
| Ink (lines, text) | `#e9dfc6` |
| Gold (events only: launches, surges, live, constellations) | `#d0a95c` |
| Gold glow | `#e8b860` |
| Fresh-arrival particle | `#f3cf86` |
| Asteroid particle | `#dfe6f2` |
| Dust particle | `rgba(150, 165, 190, 0.32)` |
| Asteroid glow | `#cfdcf2` |
| Shadow hatching | `rgba(6, 11, 22, 0.85)` |
| Up / down numbers | `#9fcaa0` / `#dc8c80`, always after a `▲` or `▼` |
| Selection and focus rings | `#ffffff` |

Background treatment: flat paper colour, about 70 large soft blotches, a fine noise grain blended as overlay at 22%, and a vignette darkening the corners to 60%. Render this once to an image, not per frame.

Gold means "something is happening". Do not use it for decoration or for an issuer.

*Note, 8 Dec 2026 (polish round two):* colour never says a thing alone. A 24h change has `▲` or `▼` before the figure, in the tables and on the cards, so the green and red, close in lightness, are not the only sign. Every use of gold was checked: each already has a word or a shape beside it, so nothing was added. Every text colour in `web/src/theme/tokens.css` reaches 4.5 to 1 against the paper; a test holds it.

### 3.2 Issuer colours

One colour per issuer, used for its star glow and its panel and table chips. Planet rings and compass strip dots are ink (5.2, 7.5). Whether the star glow should turn to ink too is open, for the owner (5.6).

*Note, 8 Dec 2026 (polish round two):* planet rings and the compass strip's dots were drawn in issuer colours until round two. The owner judged that who issued a planet's tokens matters less in the sky than first thought, and the cards already say it, so the sky's rings and the strip's dots no longer carry an issuer colour.

| Issuer | Colour |
|---|---|
| xStocks | `#7fc0ae` (teal) |
| Ondo Finance | `#8fa8e6` (periwinkle) **(call)** |
| Backpack Securities | `#d9736a` (coral) |
| Further issuers, in order | `#b892d6` (lilac), `#9bbf6c` (moss), `#d98fb0` (rose) |
| Unknown / other | `#9aa0a8` (grey) |

The mockups showed Ondo in amber (`#dba84f`). That is too close to the event gold, so it moves to periwinkle. Issuer colours do not need to be unique against planet body colours.

### 3.3 Planet body colours

Each planet's body takes a muted version of its company's brand hue (NVIDIA green, Tesla red, Coinbase blue). Rule: keep the brand hue, set saturation to roughly 35–45% and lightness to 45–55%, and derive a dark companion at the same hue and about 25% lightness for the band lines. Approved examples (body / dark): `#7f9a52` / `#3d5230`, `#b4553f` / `#6a2a26`, `#4f78a8` / `#27405f`, `#c9843a` / `#70401e`, `#7a6a86` / `#3c3346`, `#5f9a8a` / `#2c5248`. Companies without a clear brand colour use `#9aa0a8` / `#4a4f58`.

## 4. Typography

- **Display** (wordmark, planet labels, panel titles, table tab names): a high-contrast Didone. Mockups used Didot. Ship a licensed web equivalent, for example Bodoni Moda **(call)**. Always upper case for labels, letter-spacing 3–5 px.
- **Text** (everything else): a transitional book serif. Mockups used Baskerville. Ship a web equivalent, for example Libre Baskerville **(call)**. Italic is the voice for secondary information: counts, annotations, issuer names, footnotes.
- **Numbers**: lining, tabular figures (`font-variant-numeric: tabular-nums lining-nums`). Check that the chosen web font actually has tabular figures; if not, pick one that does before building tables.
- **Small caps labels** (column headings, field names): text face, 10.5 px, upper case, letter-spacing 2–2.5 px, ink at 55%.
- No monospace and no sans-serif anywhere.

Sizes: planet label 16 px (radius over 28) or 12 px; sub-label 11.5 px italic; panel title 26 px; panel values 19 px (19 px and 15.5 px on the memecoin card beside the planet card, 7.3); table body 13.5 px; feed row 13.5 px with an 11.5 px italic second line.

Scene text shrinks more slowly than geometry grows when zooming: divide the font size by `scale^0.75`, and line widths by `scale^0.6`, so type and hairlines stay delicate in the focused view.

## 5. Scene elements

### 5.1 Graticule and frame

- Elevation lines every 15° from −60° to +60°, ink at 7%; the 0° line at 20%.
- Meridians every 15°, ink at 5.5%.
- Tick marks along the 0° line every 1° (longer every 5°), ink at 22%.
- A double ruled frame fixed to the screen: 1.2 px line inset 14 px and 0.6 px line inset 20 px, ink at 35%.
- All lines about 0.7 px.

### 5.2 Planets

Drawn as an engraved globe, back to front:

1. **Issuer atmosphere.** A planet with at least one issuer has a flat ink disc at 10% (18% on hover or selection) and a single solid ring in ink, its inner edge at `r + 5`. Its width says how many issuers there are: `max(1.6, r × 0.045) × (1 + 0.6 × (min(n, 4) − 1))` for `n` issuers, so the ring of four issuers or more is 2.8 times the one-issuer width. A planet with no issuer has neither. No issuer colour is drawn on a planet.

   *Note, 8 Dec 2026 (polish round two):* until round two every issuer had a ring of its own in its colour (two issuers as two bands; three or more thinned to share the band from `r + 5` to `r + 8 + r × 0.115`, innermost first in the order of 3.2). The owner replaced them with the one ink ring.
2. **Body.** Disc in the body colour at 82% over paper.
3. **Latitude lines.** Lower-half elliptical arcs, ink at 34%, 0.7 px, spaced 0.14 r (0.07 r in the focused view), tilted by 70% of the planet's ring tilt.
4. **Band lines.** Three heavier arcs in the dark companion colour at 70%, width `max(1, r × 0.05)`, at −0.35 r, +0.15 r and +0.5 r.
5. **Shadow.** The crescent left after subtracting a circle of radius 1.04 r offset by (−0.4 r, −0.4 r): a 38% dark wash plus diagonal hatching at 45°, spacing `max(1.6, r × 0.07)`. Light always comes from the upper left.
6. **Outline.** Ink, 1.3 px.

A surging planet (heat well above its own norm) adds a soft gold halo about 3.4 r wide pulsing slowly, a gold "surging" prefix on its sub-label, and its belt's outer edge fills with fresh gold arrivals.

Label: ticker in display face centred below the belt, then an italic line "N bodies".

### 5.3 Moons

- A small ink disc with a dark half (`#172640`, half-disc rotated about −35°) and an ink outline, on a 2 px paper-coloured halo so it reads over belt and orbit lines.
- Radius from 3 px up to about a quarter of the planet's radius, driven by volume.
- Each moon has its own ruled orbit outside the belt: ink at 28%, 0.8 px, with 36 small outward ticks (omit ticks on planets under 20 px unless focused). Orbits start at 2.95 r and step out 0.48 r per moon, up to 6 moons; past 6 the step shrinks so the outermost orbit stays at 5.35 r, where the sixth was, however many moons there are: a planet's reach never passes that of six moons. (The 0.24 r floor of plan 9 is gone as of plan 10.)
- Orbits share the belt's tilt and squash. Moons move slowly (0.05–0.12 rad/s, outer ones slower).
- Moons are named in italic only in the focused view.

*Note, 7 Dec 2026 (polish round one):* orbit lines pass behind every planet's globe and issuer rings, with a clear margin of 3 reference px round them, scaled with the planet (`SCENE.orbitClear`), so no planet's orbits are drawn across a neighbour. A selected planet's orbits are drawn whole, over its veiled neighbours; only its own globe hides them. A moon whose centre is behind a neighbour's globe is not drawn, unless its own planet is selected.

*Note, 8 Dec 2026 (orbit cut and cap):* a planet's system reaches out to its outermost moon orbit, or its belt's outer edge when that is further out or it has no moons. Where two systems overlap, the one that reaches less far is kept whole (equal reaches: the higher-ranked) and the wider one's orbit lines stop at its edge: the kept system's outermost orbit, with its tilt and squash, plus the same margin (`SCENE.orbitClear`), so it has a thin clear border all round. A moon of the wider planet is not drawn while its centre is inside the kept system. A selected planet's orbits and moons are drawn whole; its neighbours' lines are cut inside its system, and their moons are not drawn there. Belts are not cut.

### 5.4 Asteroid belt

Glowing particles, drawn additively, on a tilted ellipse around the planet. This was the one element taken from the rejected "terminal" sample because it showed the data best.

- Extent: 1.55 r to about 2.45 r (2.7 r for planets over 30 px). Squash 0.34–0.42, tilt within ±0.35 rad, both fixed per planet.
- Radial structure: about 70% of pieces cluster into four ringlets at 12%, 38%, 60% and 86% of the belt's width (spread about 5%), the rest are uniform. This is what makes a dense belt read as one continuous ringed structure from afar.
- **Asteroids** (trading): squares 0.6–2.5 px in `#dfe6f2`, opacity 30–100% by activity. The brightest fifth also get a soft glow about 3.3× their size. *Note, 5 Dec 2026: built as 1.2–2.5 px, by the liquidity of the deepest pool, so that the weakest asteroid is still larger than dust.*
- **Dust** (no recent trading): 0.9 px, `rgba(150, 165, 190, 0.32)`, no glow. Fades to nothing over its final days before the 30-day cut-off. *Note, 5 Dec 2026: the fade is not built; the published data has no last-active time per body. Dust is drawn at one brightness until it is faded, then not at all.*
- **Fresh arrivals**: gold `#f3cf86` with a gold glow, concentrated in the outer 14% of the belt. New tokens arrive at the outer edge and drift inward with age.
- Motion: slow orbital drift, 0.045 rad/s at the inner edge falling off with radius to the power −1.5.
- Draw the far half before the planet and the near half after it.
- A burst of launches visibly thickens the outer edge in gold.
- No guide lines around the belt.

### 5.5 Promotion and demotion **(call, not mocked)**

When an asteroid crosses the moon bar it brightens, leaves the belt outward along a short spiral over about 2.5 seconds, and its new ruled orbit draws itself in behind it. It then swaps to the moon glyph. Demotion is the reverse: the orbit line fades and the body spirals back into the outer belt as an asteroid.

*Note, 5 Dec 2026:* not built; the owner cut it from plan 4. A promotion, a demotion and a star becoming a planet (5.6) are redrawn in their new form at the next update, without animation.

*Note, 6 Dec 2026 (plan 5, `site-v4`):* promotion and demotion are built, on the live sky and in a replay, over 1.6 s, not 2.5 s. On a promotion a gold point travels from the coin's belt piece to its moon along a short spiral, easing out, while the moon's disc grows from nothing, its ruled orbit draws itself in behind the point, and from 60% of the move a thin gold ring closes on the moon and fades. A demotion is the reverse in ink: the disc shrinks, an ink point travels back to the belt, the orbit fades, and there is no ring. With reduced motion, for a planet out of view or behind the viewer, when the coin's earlier place is not known, or with six moves already running, only the redraw is shown. A star becoming a planet is still redrawn without animation.

### 5.6 Stars

Every star is a real tokenized stock. There are no decorative stars. Expect roughly a hundred in view at once.

- **With market data:** a warm white core (`#fff8e8`, radius 0.75–2 px) with a soft glow in the issuer colour (radius 3–12 px, about 50%). Gentle twinkle of ±12%. *Note, 8 Dec 2026:* round two took the issuer colours off the planets' rings and the strip's dots, not off the stars; the glow is still the first issuer's colour, and whether it turns to ink is open, for the owner.
- **Without market data:** a small grey point (`#7d8798`, 40%), no glow.
- **Hover:** a thin ink ring of radius 9 px and a tooltip: ticker, issuer in its colour, price or "no market data".
- **Click:** a white ring, an italic ticker label beside it, and the star card in the panel. The camera does not move.
- **Star becomes planet (call, not mocked):** the star swells, an ink outline and issuer ring draw on, and it glides to its heat-ranked place in the band.

### 5.7 Constellations

Three hand-authored tribute shapes for CoinGecko, Superteam and Solana, evoking the logos without reproducing the artwork. Each fits in about 12° × 9°. Mockup positions: Solana at azimuth +10°, CoinGecko at −72°, Superteam at +104°.

- Each vertex is a real star from the stock list. Whoever authors the final shapes must also choose which stocks sit at which vertex. The Solana shape is given below; the CoinGecko and Superteam shapes in the mockup were placeholders and still need authoring.
- Vertices look like stars, slightly emphasised: white core 1.2 px with a warm gold glow.
- **At rest:** lines barely visible (gold at about 16–25%, slowly breathing), name in italic display face at 45%.
- **Hover:** lines rise to about 75% with a gold blur glow, name to full gold, over about 0.3 s.
- **Selected:** the camera turns to it and zooms to 1.7×, lines stay lit, every vertex is labelled with its ticker, and the panel lists the member stars with issuer and price. Clicking a member star opens its card and keeps the constellation lit.

#### Solana constellation coordinates

Three stacked slanted bars, the middle one slanting the opposite way. 12 stars, 12 lines. The shape is 12° wide and 8.9° tall.

Centre: azimuth +10°, elevation +20°. Each vertex is an offset from the centre in degrees, added directly to the centre's azimuth and elevation (no correction for elevation). Positive azimuth is to the right, positive elevation is up.

| Vertex | Bar | Offset (az, el) | Absolute (az, el) |
|---|---|---|---|
| 0 | Top | (−4.6, +3.6) | (5.4°, 23.6°) |
| 1 | Top | (+6.0, +3.6) | (16.0°, 23.6°) |
| 2 | Top | (+4.6, +1.9) | (14.6°, 21.9°) |
| 3 | Top | (−6.0, +1.9) | (4.0°, 21.9°) |
| 4 | Middle | (−6.0, 0.0) | (4.0°, 20.0°) |
| 5 | Middle | (+4.6, 0.0) | (14.6°, 20.0°) |
| 6 | Middle | (+6.0, −1.7) | (16.0°, 18.3°) |
| 7 | Middle | (−4.6, −1.7) | (5.4°, 18.3°) |
| 8 | Bottom | (−4.6, −3.6) | (5.4°, 16.4°) |
| 9 | Bottom | (+6.0, −3.6) | (16.0°, 16.4°) |
| 10 | Bottom | (+4.6, −5.3) | (14.6°, 14.7°) |
| 11 | Bottom | (−6.0, −5.3) | (4.0°, 14.7°) |

Lines: each bar is a closed four-sided outline. Top: 0–1, 1–2, 2–3, 3–0. Middle: 4–5, 5–6, 6–7, 7–4. Bottom: 8–9, 9–10, 10–11, 11–8. The bars are not joined to each other.

The name label sits to the right of the shape, vertically level with the centre.

*As built on 6 and 7 Dec 2026 (plan 6, `site-v5`, then `site-v6`, then `site-v7`):*

- **Solana, CoinGecko and Superteam.** Solana is the approved shape above. Candidates for CoinGecko and Superteam (three each) were shown to the owner on 6 Dec 2026: the owner approved the CoinGecko candidate with eleven points, whose coordinates follow this list, and rejected the three for Superteam. Superteam took twelve candidates in five sheets. A second sheet of three more was rejected too. A third sheet of two candidates was drawn from a picture of the mark the owner supplied as reference (the picture is not in the repository); on 7 Dec 2026 the owner chose the one with 19 points as the base. From a fourth sheet (two variants with a smaller gap between the two blocks of the S) the owner chose the one with the gap halved, and from a fifth (two variants with two more corners cut) the one with corners cut the same size as the existing ones, and said to build it, on 7 Dec 2026. Its coordinates follow CoinGecko's. Its 21 points are over the plan's limit of 14 per shape, and it is nearer to the mark than the earlier candidates; the owner was told both before choosing and approved it. `site-v5` (tagged, never uploaded) has Solana and CoinGecko; `site-v6` (tagged, never uploaded) and `site-v7` have all three. No image, path data or logo artwork is in the repository, and no unapproved candidate's coordinates are.
- **The centre is at elevation +25°, not +20°.** The three planet rows (until plan 10) sat at +3°, +13° and −7° and reach about +16° before belts and moons, so at +20° the lower bar would sit among the upper row. (From plan 10 the rows are +2.5°, +14°, −9° and −20.5°; the upper row's tallest system tops out at about +19.5°, under the constellations' lowest point at 19.7°.) Plan 6 first put every constellation's centre at +23° (`site-v5` and `site-v6`). On 7 Dec 2026 the owner asked for more space above the planets and for the constellations not to sit at one height, and chose +25° for Solana, +29° for CoinGecko and +28° for Superteam (`site-v7`). The offsets in the table above are unchanged; every absolute elevation is 5° higher, so the shape spans 19.7° to 28.6° (azimuth 4° to 16° as before). Solana was raised least because it is the only constellation in view at landing. At 1600 × 900 the top of the landing view is at about +25°, so at landing only the lower part of the shape (about its lower two bars) is in view; the rest comes in with a tilt, by its compass button or by its link. Selected, it is centred, so it looks as before.
- **Two degrees higher (8 Dec 2026, plan 11).** To give the planets' rows more room above them, the centres are now +27° for Solana, +31° for CoinGecko and +30° for Superteam (+25°, +29° and +28° before). The offsets are unchanged, so Solana's lower bar is now at +21.7° (it was +19.7°) and that is the constellations' lowest point (`SCENE.rowDriftTopDeg`); the shapes now span +21.7° to +30.6° (Solana), +26.8° to +34.8° (CoinGecko) and +26° to +34° (Superteam). The table of 2.3 above, in absolute degrees, is the first design's and is not rewritten.
- **The stocks at the vertices** are chosen by a rule: the twelve largest stars with market data by all-chains market cap on 6 Dec 2026, in order, at Solana's vertices 0 to 11, with the next six as reserves; the next eleven at CoinGecko's vertices 0 to 10, with the six after them as its reserves; the next 21 (ranks 36 to 56) at Superteam's vertices 0 to 20, with ranks 57 to 62 as its reserves. Every constellation's own vertex stocks are seated before any reserve is handed out. Which stock sits where means nothing. A vertex star is drawn at its vertex, not at its own place in the field, with the white core (1.2 px) and gold glow whether or not it has market data. A vertex whose stock is no longer a star takes the next unused reserve; with none left it has no star, and the lines still meet there.
- **The name** sits to the right of the shape, level with the centre, and past every vertex ticker, so it never runs into one when the constellation is selected. From 9 Dec 2026 the name, in the box it is drawn in, is a click target for its constellation (hovering it lights the constellation as hovering a line does), on the strip as well, and with the constellation selected each ticker drawn beside one of its stars is a target for that star, with the constellation kept lit. Where two name boxes overlap, the one drawn first takes the press: a selected constellation's tickers before its own name. The pointer is the grab hand over them as over empty sky; a name shows no separate hand.
- **Motion as specified:** at rest the lines breathe between 16% and 25% over 6 seconds and the name is at 45%; hover lifts the lines to 75% over 0.3 s; selected zooms 1.7×. With reduced motion the lines do not breathe, hover does not ease, and the camera cuts.
- **On the compass strip** each constellation's gold eight-point mark (7.5) is a button: pressing it selects the constellation, so the keyboard reaches it.
- **In the strip under 900 px** (section 10) a constellation is drawn when it is in view and can be tapped there; selected, it shows its lines and name without vertex tickers, and the panel lists its stocks.
- **Superteam in the browser.** On the wide sky the shape reads. Its 21 points sit close together, so when it was selected in `site-v6` and `site-v7` (before plan 7, as seen on 7 Dec 2026) two tickers along the top sat side by side and one ticker lay on a line of the T; plan 7 moves or hides such tickers (next item). In the strip it is lines and name only, as for the others.
- **Tickers keep clear (7 Dec 2026, plan 7).** A selected constellation's vertex ticker sits right of its star, else left, above or below: on the first side where it overlaps no ticker already placed, covers no other star of the shape and no line of the shape crosses it. When no side is free the ticker is hidden; its star still draws and the panel still lists it. A line with an end behind the viewer blocks nothing. The selected star's own label stays right of its star, and no other ticker is placed over it. The name sits past the right-most ticker drawn and that label.

#### CoinGecko constellation coordinates (approved 6 Dec 2026)

11 stars, 9 lines. The shape is 10° wide and 8° tall: it spans azimuth −76.8° to −66.8° and elevation 24.8° to 32.8°.

Centre: azimuth −72°, elevation +29° (+23° in `site-v5` and `site-v6`; +31° from plan 11, 8 Dec 2026). Offsets work as for Solana above.

| Vertex | Offset (az, el) | Absolute (az, el) |
|---|---|---|
| 0 | (−4.5, −4.0) | (−76.5°, 25.0°) |
| 1 | (−4.8, −1.0) | (−76.8°, 28.0°) |
| 2 | (−3.5, +1.8) | (−75.5°, 30.8°) |
| 3 | (−1.0, +3.6) | (−73.0°, 32.6°) |
| 4 | (+2.0, +3.8) | (−70.0°, 32.8°) |
| 5 | (+5.2, +2.6) | (−66.8°, 31.6°) |
| 6 | (+3.5, +0.6) | (−68.5°, 29.6°) |
| 7 | (+0.8, −0.6) | (−71.2°, 28.4°) |
| 8 | (−0.4, −2.8) | (−72.4°, 26.2°) |
| 9 | (−1.6, −4.2) | (−73.6°, 24.8°) |
| 10 | (+0.4, +2.2) | (−71.6°, 31.2°) |

Lines: one open chain, 0–1, 1–2, 2–3, 3–4, 4–5, 5–6, 6–7, 7–8, 8–9. Vertex 10 has no line; it is drawn as a vertex star like the others.

The name label sits to the right of the shape, level with the centre and past every vertex ticker, as for Solana.

#### Superteam constellation coordinates (approved 7 Dec 2026)

Two blocks, one above the other, that read as an S, and a T to their right: three closed outlines of straight lines, with some corners cut. 21 stars, 21 lines. The shape is 10.7° wide and 8° tall: it spans azimuth 98.5° to 109.2° and elevation 24° to 32°, inside the 12° × 9° box.

Centre: azimuth +104°, elevation +28° (+23° in `site-v6`; +30° from plan 11, 8 Dec 2026). Offsets work as for Solana above.

| Vertex | Outline | Offset (az, el) | Absolute (az, el) |
|---|---|---|---|
| 0 | Upper block | (−4.2, +4.0) | (99.8°, 32.0°) |
| 1 | Upper block | (−1.6, +4.0) | (102.4°, 32.0°) |
| 2 | Upper block | (−1.6, +0.25) | (102.4°, 28.25°) |
| 3 | Upper block | (−4.2, +0.25) | (99.8°, 28.25°) |
| 4 | Upper block | (−5.5, +1.55) | (98.5°, 29.55°) |
| 5 | Upper block | (−5.5, +2.7) | (98.5°, 30.7°) |
| 6 | Lower block | (−5.5, −0.25) | (98.5°, 27.75°) |
| 7 | Lower block | (−2.9, −0.25) | (101.1°, 27.75°) |
| 8 | Lower block | (−1.6, −1.55) | (102.4°, 26.45°) |
| 9 | Lower block | (−1.6, −2.7) | (102.4°, 25.3°) |
| 10 | Lower block | (−2.9, −4.0) | (101.1°, 24.0°) |
| 11 | Lower block | (−5.5, −4.0) | (98.5°, 24.0°) |
| 12 | T | (−0.3, +4.0) | (103.7°, 32.0°) |
| 13 | T | (+2.3, +4.0) | (106.3°, 32.0°) |
| 14 | T | (+2.3, +2.8) | (106.3°, 30.8°) |
| 15 | T | (+5.2, +2.8) | (109.2°, 30.8°) |
| 16 | T | (+4.6, +0.6) | (108.6°, 28.6°) |
| 17 | T | (+2.3, +0.6) | (106.3°, 28.6°) |
| 18 | T | (+2.3, −4.0) | (106.3°, 24.0°) |
| 19 | T | (+1.0, −4.0) | (105.0°, 24.0°) |
| 20 | T | (−0.3, −2.4) | (103.7°, 25.6°) |

Lines: each outline is closed. Upper block: 0–1, 1–2, 2–3, 3–4, 4–5, 5–0. Lower block: 6–7, 7–8, 8–9, 9–10, 10–11, 11–6. T: 12–13, 13–14, 14–15, 15–16, 16–17, 17–18, 18–19, 19–20, 20–12. The outlines are not joined to each other.

The name label sits to the right of the shape, level with the centre and past every vertex ticker, as for Solana.

### 5.8 Launchpads

One per launchpad: pump.fun, StonkFun, LetsBonk, Raydium LaunchLab, Meteora.

- A small line drawing of a rocket on its pad, in a square box 34 px wide, in ink lines with round caps and joins and no fill: a slender finned rocket on the left with a round window, a pointed nose and a nozzle; a lattice tower on the right (two uprights, thin rungs and a thin zigzag brace, a mast with a crossbar) with two arms to the rocket; a platform on three short legs over a ground line. The box is centred on the launchpad's place, and a launch's flight starts there, beside the rocket's flank between the two arms. Name in italic below. The geometry is in the appendix of `docs/superpowers/specs/2026-12-08-polish-round-two-design.md` and in `web/src/scene/sky/launchpadIcon.ts`.
- *Note, 8 Dec 2026 (polish round two):* until round two each launchpad was drawn as a small factory (saw-tooth roof, one chimney, vertical wall hatching, ink outline on paper fill, 34 px wide) and the site called them "factories" or "asteroid factories". The owner approved the rocket pad drawing on 8 Dec 2026, and the site now calls them launchpads ("rocket launchpad" where the glossary introduces them). Names inside the code still say factory.
- **Launch trace (approved):** each new token leaves its launchpad as a bright gold point with a soft glow and flies an arc to the outer edge of its planet's belt in about 2.5 seconds, easing out. A dashed gold line (3 on, 4 off) draws behind it. On arrival a thin gold ring expands from the landing point while the trace fades over about 1.8 seconds.
- If the target planet is off screen, still draw the part of the trace that is in view.
- **Opening one (8 Dec 2026, polish round two).** A launchpad is hovered, clicked and reached by keyboard (Page Down past the last planet; or Page Up once, with nothing selected, which reaches the last launchpad directly) like a planet. Clicking it, or its name where a card, the feed or a table names it, opens its card in the side panel (7.2). It is drawn in lines only, so stars show through it, and while its card is open, once the figures are in, it is drawn in gold. Not during a replay: then its name is plain text and the pad cannot be clicked.
- **The highlight, with nothing moving.** While a launchpad's card is open and its figures are in, every planet with none of its coins, and every moon and belt body that is not one of its coins, is drawn at 30% of its brightness (`SCENE.highlightDim`), never by hue. Each planet with its coins stays bright and carries an ink line under its label, "N from this launchpad now", placed by the label rules. A launchpad with no coins in the sky dims every planet. Stars, constellations and the other launchpads are drawn as usual. On the wide sky the compass dots dim the same way; on the phone strip the planets dim. Closing the card, Esc or selecting anything else ends it.

## 6. Camera and interaction

| Action | Result |
|---|---|
| Drag | Turn. Movement follows the pointer exactly; release has a short ease-out. |
| Arrow keys | Turn left/right, tilt up/down, slower when zoomed in. |
| Click a planet | Select it (6.1). |
| Click a moon of the selected planet | Open its token card (beside the planet card on a window 1100 px wide or more; 6.1). |
| Click a star | Open its star card. |
| Click a constellation, or its name | Select it (5.7). |
| Click a ticker beside a star of the selected constellation | Select that star, the constellation kept lit (5.7). |
| Click the compass strip | Turn to that direction and level the tilt. |
| Click empty sky, or Esc | Step back to the landing zoom, keeping the current direction. |

Pick priority on click: moon of the selected planet, then planet, then star, then constellation. From 9 Dec 2026, in `pick`'s order, a constellation's name and a selected constellation's tickers come after planets, launchpads and stars and before constellation lines.

*Settled while building, 5 Dec 2026:*

- **Drag:** sideways movement turns the sky (azimuth only) and vertical movement tilts it (tilt only), each at the rate that is exact at the screen centre, so a sideways drag never slides the tilt to its limit. Near the screen edges the grabbed point slips a little under the pointer.
- **Esc** steps back one level at a time: an open token card first, then the selected planet. Clicking empty sky still steps straight back to the landing zoom.

All camera moves ease exponentially at a rate of about 4.2 per second (most of the move done in half a second). Turning always takes the shorter way round.

*Note, 8 Dec 2026 (polish round two):* on the wide sky, while the camera turns faster than 2 degrees a second, by hand or by the site (a selection, a search), a soft veil in the paper colour dims the edges of the view: an ellipse clear inside 0.55 of the half-width and half-height, full at 1.05, at most 75% opaque. It rises at a rate of 14 a second and falls away at 3 a second once the turn stops (`SCENE.calm`). None on the phone strip and none under reduced motion. With the stereographic projection (2.1) it is the cure for the queasy feeling the edges gave while turning.

### 6.1 Focused planet view

- The camera turns so the planet sits about 13% of the screen width left of centre (`SCENE.focusOffsetX`), leaving the right for the panel, and zooms by `min(3.4, 150 / radius)`. While a memecoin's card stands beside the planet's (the note of 9 Dec 2026 below) it sits further left where the system would otherwise be under that card.
- Every other planet is dimmed by a paper-coloured veil at 72%. Stars stay visible.
- Detail added: latitude lines double in density; every moon is named (except, from 9 Dec 2026, one whose centre is behind the planet's globe, which today's sizes never bring about); italic leader-line annotations appear: "new arrivals" at the belt's outer edge (gold), "oldest" at its inner edge, and one ink note above the planet that names its issuers ("Issued by xStocks and Ondo"; with four or more, the first three "and N more"), its leader rising from the ring. An issuer with no name is not named; with none named there is no note.
- The planet panel opens (7.2).

*Note, 8 Dec 2026 (polish round two): a planet you can hold.*

- **Still.** While a planet is selected its moons and belt stand where they are; the rest of the sky keeps moving and the data keeps updating. Closing it sets them moving again from where they were, with no jump.
- **Turn by hand (wide sky only).** A drag that starts inside its outermost orbit (the belt's outer edge or the outermost moon orbit, whichever is further out), on one of its moons or belt pieces, or just past that orbit (9 Dec 2026, below) turns its moons and belt together, following the pointer sideways; there is no tilt, and on release it stays where it was put. A drag that starts anywhere else turns the sky. A press that does not move past the click distance is still a click. `]` turns it the way a drag to the right does and `[` the other way, 15 degrees a press (`SCENE.turnKeyDeg`). A planet with no moons and no belt does not turn.
- **The hint.** Two small gold arrowheads on the outermost orbit, at its left and right ends, pointing the way it turns, fading between 35% and full over 2 seconds (`SCENE.hintAlphaMin`, `SCENE.hintPulseSec`); steady under reduced motion. They go the moment a turn begins and do not come back while the planet stays selected. The pointer is the grab hand, and the grabbing hand while dragging; it looks the same inside and outside the orbits, since the sky already used it. From 9 Dec 2026 the words "Drag to rotate" go with them (below).
- **Zoom (wide sky only).** The wheel, a trackpad pinch and the `+` (or `=`) and `-` keys zoom in about the planet from the selection's view up to twice it (`SCENE.selectZoomMax`), never further out; each key press is 1.25 times (`SCENE.keyZoomStep`). A small ruled line at the bottom left of the sky, above the compass box, shown only while a planet is selected, has a tick at each end and a marker where the view is between them. Esc, Close, selecting something else or any new aim of the camera returns the zoom to 1. From 9 Dec 2026 a drag of the sky away from the planet does not (below).
- Under reduced motion a turn or a zoom still applies, at once, with no easing. The phone strip has the stillness only.

*Note, 7 Dec 2026 (polish round one):* a moon's name sits right of its moon, else left, and is not drawn while it would cover a note ("new arrivals", "oldest", an issuer's name), the planet's label or another moon's name; the notes and the label never move. The selected planet's ticker and "N bodies" line carry the paper halo, so they read when a moon passes behind them.

*Note, 9 Dec 2026 (the close-up round): the selected planet, its hint and its cards.* The wide sky only, except where it says so.

- **The words.** "Drag to rotate" (`HINT_TEXT`) is written in gold, in the italic text face at the sub-label size, below the arrowhead at the right-hand end of the outermost orbit, centred on it, fading with the arrowheads on the same pulse (steady under reduced motion) and going when they go. It is placed after everything else the planet draws and is never drawn over any of it: the planet's label, a moon's name, a drawn moon (its disc, rim and halo), the two notes and their leader lines, nor under the memecoin card when one is open. Where the right-hand end has no room the words go below the left-hand arrowhead; with no room at either they are left out and the arrowheads stay. Nothing else moves or is dropped for them. On a planet whose outermost moon sits at the orbit's end the words are therefore left out or go left (the recorded sample's Amazon shows only the arrowheads). The text is a constant in the code, never from a published file.
- **The turn area.** A press on any moon or belt piece of the selected planet, or inside its outermost orbit's ellipse grown outward by the largest outer moon's radius plus `SCENE.pickMoonPx`, or by `SCENE.pickPiecePx` past the belt's edge, turns the system. A press that does not move past `SCENE.clickPx` is still a click on what is under it.
- **Zoom wherever the view is.** While a planet stays selected the wheel, a pinch and the plus and minus keys always zoom, from the selection's view up to `SCENE.selectZoomMax` times it. With the camera moved off the planet by a sky drag or an arrow key it zooms where it is and does not turn back; the zoom mark stays. A wheel turn made during a sky drag is ignored, so the mark and the camera do not fall out of step. Clicking the selected planet again after moving away returns to its focus at the zoom the viewer had set. The zoom returns to 1 when another planet is selected or the selection ends.
- **Asteroids on top of a moon.** Where a moon of the selected planet is drawn over an asteroid (not dust) of its belt, the moon is cleared in a small opening round the piece, wider than the piece by `SCENE.pieceOpeningEdge` css px at the piece's own scale (half its drawn diagonal, no allowance for its glow), so the piece itself shows through with a thin dark edge. Dust stays under the moon. A piece the planet's globe covers gets no opening. The moon's hover ring, selection ring and name are drawn after, uncut.
- **The planet on top.** The near half of a selected planet's moons passes in front of the globe and the far half behind it: a far-half moon slides behind the planet's whole drawn disc, the disc that already hides the far half of the belt, and is covered where it overlaps that disc, part of the moon at most: with today's values (innermost orbit `SCENE.moonOrbitStart` 2.95 planet radii, least squash `SCENE.beltSquashMin` 0.34) a far-half moon's centre comes no nearer than 1.003 radii, so none is wholly hidden. A turn (by drag or `[` and `]`) brings it out. A moon whose centre were behind would have no name and no ring and could not be picked; the code keeps that rule as a guard. Nothing on the sky marks a covered part; the planet card lists every moon. An open card for a moon that goes behind stays open.
- **The memecoin card stands beside the planet card** (7.3) from a window 1100 px wide (`SCENE.sideBySideMinWidth`), and the camera eases the system left to keep it clear: the planet moves left as far as puts its outermost orbit's right-hand end `SCENE.focusClearPx` clear of that card, never nearer than that to the window's left edge, and never less than the usual 13% of the width. The system's reach is never taken as less than the planet's own radius. Where the system is wider than the free sky it is centred between the window's left edge and the card, which can put it under the open "New arrivals" panel. The camera eases there and back as any camera move does, at once under reduced motion. Once the view is moved by hand, a moon clicked in the sky leaves it where it was put, while a moon chosen from the planet card's list, or the memecoin's card closed with Close or Esc, turns it back to the planet.
- **Constellation names and tickers can be clicked** (5.7), on the strip as well.

### 6.2 Asteroid picking **(call)**

Individual asteroids can be hovered and clicked only on the selected planet, where they are large enough to hit. Clicking one opens the same token card as a moon. In the landing view the belt is not interactive.

## 7. Interface around the scene

Every panel, table, feed and tooltip is an ordinary page element layered over the scene, never text drawn in WebGL. Only planet labels, moon names and scene annotations are drawn in the scene.

Shared panel style: panel fill, a 1 px ink border at 70% and a second 1 px rule inset 5 px at 35% (the atlas double rule), square corners, no shadows. Rows are separated by hairlines of ink at 18%.

### 7.1 Layout

```
┌──────────────────────────────────────────────────────────────┐
│ SOLarSystem            [ SKY | TABLES ]                      │
│ ┌ New arrivals ┐                              ┌ Panel ─────┐ │
│ │ feed rows    │                              │ selection  │ │
│ └──────────────┘          the sky             └────────────┘ │
│                                               ┌ Token card ┐ │
│                                               └────────────┘ │
│        ┌ compass strip ───────────────────────────┐          │
│        │ replay scrubber                          │  Data by │
│        └──────────────────────────────────────────┘ CoinGecko│
└──────────────────────────────────────────────────────────────┘
```

- **Wordmark:** top left, display face 20 px, letter-spacing 4 px, "SOL" in gold.
- **View switch:** top centre, two segments "Sky" and "Tables"; the active one is ink-filled with paper-coloured text.
- **Attribution:** "Data by CoinGecko API", italic 12 px, ink at 60%, bottom right inside the frame. Always visible.

### 7.2 Selection panel (right, 300 px wide)

Slides in from the right over 0.45 s. Contents by selection:

- **Planet:** ticker title; italic line "Heat rank N of 44" plus a gold "surging" when relevant; issuer chips (a hollow circle with a 2 px issuer-colour border, then the italic name); a two-column grid of stock price, 24h change, paired coins, moons, belt volume 24h, launched 24h; then a table of its moons (name, liquidity, 24h). Clicking a moon row opens its token card.
- **Star:** ticker title, "Tokenized stock · a star", issuer chip, stock price and paired coins (0), and a note that it becomes a planet when its first memecoin launches. Dim stars say there is no CoinGecko market data yet.
- **Constellation:** name, "Constellation · a tribute to …", and a table of member stars (ticker, issuer, price).
- **Launchpad** (8 Dec 2026): its name as the title, "Launchpad · in the sky now", a sentence saying it counts only coins that reference a stock and are in the sky now, not everything it ever launched; moons and belt asteroids, their combined 24h volume and liquidity; up to five planets with the most of its coins, each a link that selects the planet; up to five of its biggest coins by 24h volume, each with the three link icons (7.3) in a smaller size; the source and age line; and a link to its own site when the hand-kept list has one. Until the figures load it says so; if they cannot be loaded it says that.

### 7.3 Token card

A second card directly under the selection panel, in the same style. Coin name as title, "Moon of X · launched on Y", a grid of liquidity, 24h change, 24h volume, market cap or FDV (below) and age, then the shortened address with "Copy address" and a GeckoTerminal link. The moon gets a white ring in the scene while its card is open.

*Note, 8 Dec 2026 (polish round two):* the text links "Solscan" and "GeckoTerminal" are now three small icons, Solscan, DEX Screener and GeckoTerminal, each the site's own mark, unaltered, on one shared black tile with rounded corners (`--link-tile`), so they read as a set. Each opens in a new tab with no referrer, and its accessible name and tooltip are the site's name. The "Open on …" links to a DEX stay as text. A stock token's card has the Solscan icon in place of its "Solscan" link. The launchpad in "launched on" opens that launchpad's card when it is one of the five.

*Note, 9 Dec 2026 (the close-up round): market cap or FDV, and the card beside the planet card.*

- **One figure after "24h volume".** With a market cap from CoinGecko: the label "Market cap", the value and the note "CoinGecko's market cap for this token, as of its deepest pool's last reading." With none but a fully diluted value: the label "FDV" and the note "Fully diluted value: the price in its deepest pool times its total supply. A thin pool can make this large." With neither, the label "Market cap" and the value shown as every missing figure is. Each figure is named for what it is: a fully diluted value is never shown under the words "Market cap". During a replay the label is "Market cap" and the missing mark, with no note, for either kind of replay: the history holds none and today's figure is not shown as a past one. Neither figure sets a size, a tier, a brightness, a heat or an order in the sky.
- **Beside the planet card (wide sky, window 1100 px or wider).** The memecoin card stands to the left of the planet card, its top level with the planet card's top, `SCENE.sideGap` (14 px) away: `SCENE.coinCardWidth` (244 px) wide where the planet card stays `SCENE.sideWidth` (300 px), the side column standing `SCENE.sideEdge` (36 px) from the window's right edge. Padding 13 px above and below and 15 px at the sides (the planet card has 16 and 18); the same panel fill, a 1 px border in ink at 35% (the planet card's is 70%) and no inset rule; its title 19 px where the planet card's is 26, its figures' values 15.5 px where the planet card's are 19; labels, notes and links at the sizes they have. A 1 px hairline in ink at 35% crosses the gap at the height of the title's first line (26 px from the top; it does not move when the card scrolls), joining the two cards. The card holds all it held, in the same order, and scrolls by itself when it is taller than the column. It slides in as cards do, focus moves to its title, and in the page it still follows the planet card, so reading and tab order are unchanged. Under 1100 px, on the phone strip and on the tables page it stays under the planet card as before.

### 7.4 New arrivals feed (top left, 232 px wide)

Header "New arrivals" in small caps with a glowing gold dot. Six rows, newest on top. Each row: coin name, a gold arrow and the planet ticker, then an italic line with launchpad and age (from 8 Dec 2026 the launchpad, when it is one of the five, opens its card). A new row flashes gold and fades over about 2 seconds. Clicking a row turns to and selects that planet. While replaying, the feed dims to 40%.

### 7.5 Compass strip

A ruled strip 1,200 px wide, centred near the bottom, showing the whole circle flattened: the centre is azimuth 0° ("HOTTEST NOW" in gold small caps) and both ends are directly behind the viewer ("QUIET").

- A baseline with ticks every 5°, longer at 15° and 45°.
- Each planet is an ink dot, radius `1.3 + planetRadius × 0.13` (until 8 Dec 2026 the dot took its first issuer's colour). Surging planets get a gold glow; the selected planet a white ring. While a launchpad's card is open, the dots of planets with none of its coins dim (5.8).
- Each constellation is a small gold eight-point mark above the dots.
- The current view is a pair of white brackets with a faint ink fill between them, wrapping around the ends.
- A launch landing on a planet sends an expanding gold ring from its dot, so activity behind the viewer is noticeable.

### 7.6 Replay scrubber

Inside the same engraved box as the compass strip, separated by a hairline.

- A circular play/pause button at the left.
- A 30-day ruler with daily ticks (longer every 5 days). Above it, one bar per day showing launches that day: gold up to the playhead, ink at 20% after it.
- A white playhead line with a small knob.
- At the right: a gold glowing "LIVE" when at the present, otherwise "REPLAY" over the date.
- Dragging snaps to live within the last 1.5% of the ruler. Play runs from the chosen day to live in about 12 seconds; pressing play while live restarts from 30 days ago.
- **(call)** Replay changes belts, launches and moons only. Planets keep today's positions and sizes, because re-ranking heat for every past moment needs far more stored history.

*As built on 6 Dec 2026 (plan 5, `site-v4`):*

- **A second speed.** At about 12 seconds for the ruler, the Berkshire burst of 1 Dec (188 launches in one hour and 97 in the next) passes in a thirtieth of a second. So a small text button beside the play button switches between "30 days in 12 s" and "1 hour a second", one hour of data a second, for watching a burst. In a coin's life the fast speed reads "This life in 12 s". With reduced motion, play moves one day a second in whole-day cuts, and launches show their ring without the flight.
- **The launches-only band.** States were recorded only from the recorder's start (4 Dec 2026, 17:00 UTC on the scrubber). The ruler up to that moment is hatched with fine diagonal ink lines (ink at 35%) and labelled `launches only` in small italics; while the playhead is in it, the line under the ruler adds "Before 4 Dec 2026, 17:00 UTC only launches were recorded: bodies appear at today's state." When the server publishes no state file, the whole ruler is hatched and the line says so.
- **What is today's.** Belts, launches and moons follow the replay time; planets keep today's size, place and rings, and the panels, cards, tables and feed show today's figures. A line under the ruler says so while replaying ("Belts, launches and moons as they were. Planets, panels and tables are today's."), and the feed dims to 40% as 7.4 asks.
- Also as built: the compass box is 114 px tall (was 104) to hold the scrubber; the day bars stay empty and play is disabled until the visitor first points at or focuses the scrubber, which fetches the launch record; the date at the right is to the hour, in UTC; the arrow keys step one hour (with Shift one day), Home and End go to the start and to live, Space plays and pauses; a coin's life puts its own lifetime on the ruler, with its launch day and "now" at the ends, no day bars, and "The life of <symbol>" with "Back to 30 days" under it, and the coin keeps a white ring; a recorded promotion or demotion that is played shows its move as on the live sky (5.5).

### 7.7 Tables

The "Tables" switch raises a drawer from the bottom over 0.5 s, covering the lower two-thirds and leaving the sky visible above. It has the double rule on three sides.

- Tabs in display face: Planets, Moons, Asteroids, Stars. The active tab is underlined in gold. (The mockup built Planets, Moons and Stars; Asteroids follows the same pattern.)
- Small-caps headings, sticky while scrolling. Click a heading to sort, click again to reverse; the sorted heading shows ▲ or ▼.
- Text columns left-aligned, numbers right-aligned in tabular figures, gains and losses in the up/down colours after a `▲` or `▼`, issuers as chips. The Origin column's launchpad, when it is one of the five, opens its card (from 8 Dec 2026).
- The Moons and Asteroids tables have a "Market cap" column (from 9 Dec 2026; 160 px wide, numeric), sorted by the value shown. A cell that holds a fully diluted value instead says "FDV" beside it in the small-caps label style, in words and not by colour; a cell with neither shows the missing mark.
- Row hover: ink wash at 7%.
- Clicking a row closes the drawer, turns the sky to that object and selects it.

## 8. Motion summary

| Motion | Duration and feel |
|---|---|
| Camera turn and zoom | Exponential ease, about 0.5 s to mostly done |
| Panel in/out | 0.45 s ease, slides 16 px |
| Tables drawer | 0.5 s, `cubic-bezier(.2, .7, .2, 1)` |
| Constellation glow | About 0.3 s up, slow breathing at rest |
| Launch flight / trace fade | 2.5 s ease-out / 1.8 s |
| Feed row flash | 2.2 s |
| Planet re-rank glide | About 3 s ease-in-out |
| Promotion to moon | About 2.5 s (as built in plan 5: 1.6 s, and the reverse for a demotion; 5.5) |
| Belt drift, moon orbits, star twinkle | Continuous and slow; nothing in the scene moves fast except a launch |
| Edge veil while turning (from 8 Dec 2026) | Rises at 14 a second, falls at 3 a second; wide sky only (6) |
| Turn hint on a selected planet (from 8 Dec 2026) | Fades between 35% and full over 2 s, its words "Drag to rotate" with it from 9 Dec 2026; steady under reduced motion (6.1) |
| The view making room for a memecoin card (from 9 Dec 2026) | The camera's usual ease, when the card opens and back when it closes; at once under reduced motion (6.1) |
| Turning a selected planet (from 8 Dec 2026) | Follows the hand or the key at once; no drift on release (6.1) |
| Zooming a selected planet (from 8 Dec 2026) | The camera's usual ease, no overshoot; at once under reduced motion (6.1) |

With `prefers-reduced-motion`, camera moves and panels cut instead of easing, and belt drift, twinkle and breathing stop. Launch traces still appear but without the flight.

## 9. Build cost and performance

The whole look was prototyped in plain 2D canvas with about 5,000 belt pieces and 1,070 stars, so nothing here depends on heavy 3D effects, post-processing or lighting.

- **Belts and stars:** draw as instanced points or sprites with additive blending. Skip planets that are behind the viewer or off screen; only a quarter of the circle is ever in view.
- **Planet surfaces:** draw each engraved globe once into a texture and reuse it. Make a second, finer one when a planet is focused. Do not re-draw hatching every frame.
- **Background:** one pre-rendered image.
- **Glows:** one shared soft radial sprite per colour. No blur filters per frame, no bloom pass.
- **Thin lines** (graticule, orbits, traces, annotations): fine to draw on a 2D canvas layered over the WebGL scene if that is quicker than line geometry.
- **Asteroid picking:** selected planet only (6.2).
- **Replay:** no re-ranking (7.6).
- **Re-ranking:** slow beat with a glide (2.4).

## 10. Left open

- Final CoinGecko and Superteam constellation shapes (Solana's is in 5.7), and which stocks sit at each vertex of all three.
- The exact heat formula and the size formula (product session).
- Final web fonts, subject to licence and tabular figures.
- Behaviour on narrow and touch screens. Suggested **(call)**: below about 900 px wide, open on the tables with the sky as a draggable strip on top; pinch is not needed because there is no free zoom.
- Brand hue per company for the 44 planets.

*Where these stand on 5 Dec 2026, after plan 4:*

- **Settled: web fonts.** Bodoni Moda for display and Source Serif 4 for text, self-hosted, Latin subsets only. Libre Baskerville was not used: its digits have no tabular figures.
- **Settled: brand hues.** A hand-made file, `web/src/content/planet-colours.json`. In the 5 Dec sample 51 of the 99 planets are coloured and the rest are grey, as are companies whose brand colour is gold, since gold is for events. Each colour keeps its brand hue at saturation 30–50% and lightness 42–58%. The owner approved the colours on 5 Dec 2026; more corrections are possible later, and a company that becomes a planet later is grey until the file is edited.
- **Settled: the heat and size formulas** are in the design document (section 5).
- **Still open: constellations,** their final shapes and the stocks at each vertex (not built in plan 4).
- **Still open: narrow and touch screens.** As built, under 900 px wide the page shows only the tables, with no sky strip.
- **Still open: sizes following the screen size.** Everything scales with `min(width / 1600, height / 900)`; the owner noted on 5 Dec that planet sizes may need to follow the size of the screen in the long term.
- **Still open: the re-rank glide when many ranks move at once.** Under four rows (three until plan 10), one planet moving up a rank moves every planet after it to another slot, row and side, so during the 3-second glide planets pass through each other. It is left for the owner to judge; from `site-v10` the cut of 5.3 covers it, since it tidies any overlap while planets are moving.

*Where these stand on 7 Dec 2026, after plan 6 (`site-v7`):*

- **Settled: the Solana constellation.** Its shape and coordinates are in 5.7, with the centre at azimuth +10° and elevation +25° (not +20°); its twelve vertex stocks and six reserves are chosen by a rule (5.7). The placement and the stocks were shown to the owner on 6 Dec 2026, with the centre at +23°; on 7 Dec 2026 the owner raised it to +25°. Either can be changed by a data edit.
- **Settled: the CoinGecko constellation.** The owner approved its shape on 6 Dec 2026; its coordinates are in 5.7, centred at azimuth −72° and elevation +29°, and its eleven vertex stocks and six reserves follow Solana's eighteen in the same order.
- **Settled: the Superteam constellation.** The owner approved its shape on 7 Dec 2026, after twelve candidates in five sheets; its coordinates are in 5.7, centred at azimuth +104° and elevation +28°: 21 points and 21 lines, over the plan's 14 points, as the owner was told before approving. Its 21 vertex stocks and six reserves follow CoinGecko's in the same order. It is in `site-v6` and `site-v7`; `site-v5`, tagged and never uploaded, does not have it.
- **Settled: narrow and touch screens.** As suggested above: under 900 px wide, with WebGL, the page opens on the tables with the sky as a strip above them, between 200 and 340 px tall, in the atlas double rule. It lands level at a zoom of 2.6 (`SCENE.stripZoom`) and turns by dragging sideways; a tap selects a planet or star and opens its panel. It has no feed over it, no compass and no scrubber, and the visitor cannot tilt it, but a selection (a tap, a table row, search, a link, Page Down) turns it to the selection's azimuth and elevation, and stepping back levels it; a vertical swipe scrolls the page. Text in the strip is never smaller than 10 px; a planet's label is its ticker alone (no body count), a selected planet has no callouts, and a selected constellation shows its lines and name without vertex tickers. Without WebGL the page is the tables, with a notice saying why. Not yet verified: a vertical swipe on a real touch screen.
- **Settled: the arrivals feed over the sky at 1280 × 720.** It can be folded by a button in its title row, and starts folded when the window is under 800 px tall, so it no longer covers the leftmost planets at landing.
- **Still open, unchanged:** sizes following the screen size, and the re-rank glide. Also left for the owner's word: at 1280 × 720 the `pump.fun` label is hidden above the compass box, and the line under the ruler is tight.

*Where these stand on 8 Dec 2026, after plan 8 (round two):*

- **Settled: the projection** is stereographic (2.1), with the edges dimmed while the sky turns (6).
- **Settled: issuers in the sky** are one ink ring (5.2) and an ink note on a selected planet (6.1); the compass dots are ink (7.5).
- **Open: the star glow.** Lit stars still glow in their first issuer's colour (5.6). Whether it turns to ink is for the owner.
- **Open: the sites of issuers and launchpads.** The hand-kept list (`shared/src/sites.ts`) is built; which entries ship is for the owner, each address opened and checked first.
- **Still open, unchanged:** sizes following the screen size, the re-rank glide, and the `pump.fun` label and the line under the ruler at 1280 × 720.
