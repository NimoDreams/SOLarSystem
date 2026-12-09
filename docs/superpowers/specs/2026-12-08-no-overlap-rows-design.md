# Systems that never overlap, in four rows: design

Date: 8 Dec 2026. Status: approved by the owner on 8 Dec 2026. Site only; ends in tag `site-v10`.

## Intent

`site-v9` (the orbit cut and cap, `2026-12-08-orbit-cut-and-cap-design.md`) tidies the places where two planets'
systems overlap. The owner's words on seeing it: "a large improvement and a step in the right direction, but to be
frank I think I just want the planets to not have any overlap at all." The owner has also had feedback that a fourth
row at the bottom of the band would fill the view better, so the fourth row is wanted for its own sake.

This reverses a decision. Round one and the cut-and-cap design both rejected "making room in the layout". The owner
now asks for exactly that.

## Goals

1. **No overlap.** At rest (no glide under way), no planet's system touches another's. A system is everything the
   planet draws around itself: its globe, its issuer ring, its belt, its moon orbits and the moons on them.
2. **Four rows.** The band gains a fourth row below the present three.
3. **Launchpads below the band.** They move down so they stay below the lowest row.
4. **Room as needed (the owner's choice).** Each planet takes the room its system needs now. When a system grows or
   shrinks, its neighbours glide to make or take up the room.

## Non-goals

- Changing planet sizes, moon sizes, belts, the heat order, or which planet is hottest in front.
- Keeping labels, a surging planet's halo, a launch's flight or its landing ring out of a neighbour's system. Labels
  keep today's rule (a label that would run into a bigger planet shows on pointing).
- Anything in `recorder/`, `infra/`, `shared/` or the published file shapes.
- Removing the cut. It stays, as the safety net (below).

## Anti-goals

- A moon, line or count drawn that is not in the data this minute.
- A sky that visibly shuffles all the time. A system changing size moves only planets in its own row, and only
  sideways.
- The hottest planet leaving azimuth 0, or the hottest few no longer sitting together in front.
- A drop below 60 fps headless at 1600 x 900, 1280 x 720 and 375 x 812.
- A fourth script, or anything the live Content-Security-Policy would refuse.

## Approaches

1. **Row by row (chosen by the owner, 8 Dec 2026).** Planets are dealt to the rows as now. Along a row each planet
   claims the width of its system; rows sit far enough apart that neighbouring rows cannot touch. No overlap is true
   by construction and is simple to test; a growing system moves only its own row. Cost: the up-and-down nudge
   shrinks for big systems, so rows read a little more regular.
2. **Nudge apart.** Keep today's loose placement and push overlapping systems apart until none touch. Loosest look,
   but hard to prove it settles, and one growing system can ripple through several rows.
3. **Pack hottest first.** Place each planet in the free spot nearest the front. Guaranteed and dense, but one new
   moon can send a planet somewhere quite different and the rows stop reading as rows.

On what a growing system does to its neighbours the owner chose **room as needed** over **fixed room** (every planet
reserving the capped reach whether or not it has moons: nothing ever moves for a moon, but the sky is sparser).

On planets with a dozen or more moons the owner chose a **hard cap** (below) over rows that stretch apart for a
giant, and over fixed rows with the cut tidying a giant's overlap: with the hard cap the rows never move up or down
and the guarantee has no exception.

## The design

### A system's box

- A planet's **reach** is as `systemReach` in `web/src/scene/sky/reach.ts` has it: its outermost moon orbit, or its
  belt's outer edge when that is further out, in scene units (reference pixels at the landing zoom), independent of
  the camera.
- Its **extent** is what the layout keeps clear, measured from the planet's centre: the reach plus, when it has
  moons, the radius of the largest moon that planet could carry (a moon is drawn centred on its orbit, so it sticks
  out), or the issuer ring's outer edge, or the globe's radius, whichever is greatest. A planet with no belt pieces
  and no moons still has an extent. (My call: the largest possible moon, not the moon there now, so that a moon's
  volume changing minute by minute never moves a planet.)
- Sideways the box is the full extent each way. (My call: the true sideways size of the tilted, squashed ellipse is a
  little less, but the full extent is simpler and leaves a little air.)
- Up and down the box is the tilted, squashed ellipse's real height for that planet (its own tilt and squash, as
  `systemEdge` uses them), which is at most about 0.52 of the extent, and never less than the globe and ring.
- A new number, `SCENE.systemGap` (start at 6 reference px), is the clear space kept between two boxes. It is at
  least twice `SCENE.orbitClear`, so the cut never has anything to do at rest.

### Along a row

- Slots are dealt to rows in turn exactly as now (slot k to row k mod 4), and within a row the first planet sits at
  the row's start, the next to its right, the next to its left, and so on outward.
- Each planet's **claim** is the angle its box's width plus the gap takes up at its row's elevation (wider in
  azimuth the further the row is from eye level). The claim replaces today's `radius * arcPerRadius + arcBase`.
- A row's spare angle (360 degrees less the sum of its claims) is shared out. (My call: shared in proportion to
  today's claim, `radius * arcPerRadius + arcBase`, so the spread of big and small planets round the circle looks as
  it does now; those two numbers stay for that.)
- Each planet sits in the middle of its arc (claim plus its share of the spare) and is nudged sideways as now, but
  never by more than half its share of the spare, so its box stays inside its arc. The hottest keeps azimuth 0.
- The row starts are shifted as now (`rowStartShift`), so nothing stacks in columns.

### Hard cap

- No system reaches further than a planet with `SCENE.moonOrbitFull` (6) moons: 5.35 planet radii. Past 6 moons the
  outermost orbit stays there and the orbits are spaced evenly between the first and it, however many there are.
- `SCENE.moonOrbitStepMin` goes: `site-v9` never packed orbits closer than 0.24 radii and let the reach grow again
  past 11 moons. Now a planet with 12 moons has them 0.22 apart and one with 20 moons 0.13 apart. No moon is left
  out and no two share an orbit. The cost, accepted by the owner: a planet with very many moons shows its orbits as
  a dense band until it is selected and zoomed.
- So the tallest box there can ever be is that of the largest planet (`radiusMax`) with 6 or more moons, at the
  greatest tilt and squash: about 11 degrees tall, counting the moon on its outermost orbit.

### Between rows

- Rows are 11.5 degrees apart, not 10: `SCENE.rowElevationsDeg` becomes `[2.5, 14, -9, -20.5]` (middle, upper,
  lower, lowest). (Corrected while planning, 8 Dec 2026: the approved text said 11 degrees and `[3, 14, -8, -19]`,
  which left out the moon on the outermost orbit and so failed the rule in the next bullet.) Slot 3, the fourth hottest planet, starts the lowest row. (My call on its start: shifted to the right
  like the upper row, by a different share, so it does not sit straight under the lower row's start. The share is
  tuned in the look.)
- The rows never move. A test holds the numbers to the rule: two of the tallest possible boxes plus
  `SCENE.systemGap` fit in the distance between neighbouring rows.
- The up-and-down nudge of a planet (`rowElJitterDeg`, 3.3 degrees) is cut down for that planet so that its box,
  nudged, stays within its row's band. A row's band is the space between the midlines to the rows above and below,
  less half of `SCENE.systemGap` on each side. A big system is nudged little or not at all; a small planet as much
  as now.
- So two boxes in neighbouring rows are always at least the gap apart, wherever they sit along their rows.
- The upper row's tallest box tops out at about +19.5 degrees, just under the constellations' lowest point (19.7).

### When it does not fit

- If one row's claims add to more than 360 degrees, that row's claims are scaled down to fit and its systems may
  overlap. Then, and during glides and holds, the cut of `site-v9` does what it does now. With four rows there is
  room for over 60 systems of the largest size, so this is not expected on live data.

### Moving

- Today a new layout goes on screen only at the re-rank beat (`rerankEverySec`, 300 s) and glides over
  `rerankGlideSec` (3 s). That stays for changes of order.
- Only two things make room at once: a planet's number of moons changing, and its belt appearing or emptying. Then
  the planets are laid out again in the order and at the globe sizes now on screen, with the new systems, and glide
  there over the same 3 seconds. (My call: waiting for the beat would leave an overlap on screen for up to five
  minutes.) A planet's globe size and the order still change only at the beat, so the sky does not shuffle every
  minute; the layout is therefore fed the order and sizes on screen, not the newest.
- The present holds stay: no layout goes on screen while the pointer is down or a planet is selected (my call: the
  sky moving under the pointer or away from a selected planet is worse than a short overlap). A system that grows
  during a hold overlaps until the hold ends, and the cut covers it. Goal 1 is about the sky at rest and not held.
- With reduced motion, places change without a glide, as now.
- During any glide planets may pass close to or through each other, as now (visual direction, "still open: the
  re-rank glide"); the cut covers it. Goal 1 is about the sky at rest.
- A selected planet is followed as it glides, as now.

### Launchpads

- `SCENE.factoryElevationDeg` goes from -15 to -29 (my call: 8.5 degrees below the lowest row, as now 8 below the
  lower, and clear of its tallest box, which ends at about -26). The tilt limit of 30 degrees still reaches them. Their azimuths do not change. The tilt limit stays 30 degrees.
- At 1600 x 900 the landing view reaches to about 25 degrees below eye level and the compass strip covers the
  bottom of it, so at landing the launchpads are out of view and come in with a small drag upward, a launchpad's
  name on a card, or Page Down past the last planet. The lowest row is in view. Left for the owner's eye: whether
  the landing view should start tilted a few degrees down so launchpads show at once.
- A launch's flight starts from its launchpad's new place; nothing else about flights changes.

### The cut and the cap

- The cap becomes hard, as above.
- The cut's code and tests are unchanged. At rest and not held it has nothing to cut.

### Words

- "How it works": "three loose rows" becomes "four" by itself (the sentence counts `rowElevationsDeg`). One sentence
  is added where it describes the rows: planets are spaced so that no planet's belt or moons reach into another's,
  and when a planet gains or loses a moon its neighbours in the row move a little to keep it so.
- The sentence about the cap now says a planet with more than 6 moons reaches no further than one with 6, however
  many it has.
- The two sentences about the cut are reworded to say when it can still be seen: while planets are moving to new
  places.
- `docs/visual-direction.md`: the table row for launchpads, the note on rows and the "as built" paragraph on the
  layout. `docs/demo-script.md` and the runbook's "three loose rows" and where the launchpad is found at landing.

## Constraints

Every hard rule of plans 1 to 9 stands: public repository with nothing personal or secret; no CoinGecko call; no
`aws` or `cdk`; no logo artwork; published text rendered as text only; exactly three scripts; Node 24; no raw
control, bidi or zero-width characters; every number that shapes the scene in `SCENE`; nothing drawn or counted that
is not in the data this minute. Feature freeze is 13 Dec 2026.

## Checking

- Tests of the layout as a pure function: for generated skies (many seeds, 1 to 80 planets, mixed sizes, 0 to 20
  moons, with and without belts) no two boxes are closer than the gap whenever every row fits; the hottest is at
  azimuth 0; slots go to rows in turn; a planet's nudge never takes its box out of its arc or band; a row that does
  not fit is scaled and nothing is thrown.
- The spacing rule at 6, 7, 12, 20 and 40 moons: the outermost orbit is at 5.35 radii from 6 moons on.
- A test that a size-only change of layout is applied at once and glides, and that a change of order still waits for
  the beat.
- The development-only crowded scene of plan 9 (`?moons=N`) is the look: with 9 and 14 moons a planet, no two
  systems touch at rest, at the three sizes.
- The small-screen strip: all four rows can be reached (a selection turns the strip to it); the look checks whether
  the lowest row is in the strip at rest.
- Frame rate headless at the three sizes.
- Runbook gains a short section 22 (build and upload `site-v10`, what to look for, going back to `site-v9`); the
  PDF is rebuilt and sent.

## Left to the builder

- How the layout learns each planet's extent (the layout runs before moons and belts are built today).
- How the controller tells a size-only change from a change of order.
- The values of `SCENE.systemGap` and the lowest row's start shift, within the look and the rule described here.
- A system-less planet's extent may use the widest ring a planet of its size could have, not the ring it has now.
- Whether `arcPerRadius` and `arcBase` are renamed now that they only share out spare room.

## Left for the owner's eye

- Whether rows read too regular now that big systems are nudged less.
- How a planet with a dozen or more moons reads with its orbits packed close.
- The upper row's largest systems coming close under the constellations.
- Launchpads out of view at landing on a wide screen.
- Whether the lowest row sits too close to the compass strip, and what the strip shows on a small screen.
- How often planets move on live data, now that a moon arriving or leaving moves its row.

## As built (8 Dec 2026)

Plan 10 built this in pull requests #124 to #127 on `main`: the design and plan (#124, documents only), the hard cap
(#125, task 1), four rows spaced by reach (#126, task 2) and room made at once (#127, task 3), then the documents
pull request that carries this note. One site-only tag, `site-v10`, carries it; runbook section 22 is its upload.
There is no recorder change, no server update, no `cdk deploy` and no change to the published files; the plan made
no CoinGecko API call. The parent design records it under "Changes since approval: systems that never overlap, in
four rows (plan 10)". What differs from the text above, or was left to the builder:

- **Values** (all in `SCENE`, `web/src/scene/legend.ts`): `rowElevationsDeg` `[2.5, 14, -9, -20.5]` (middle, upper,
  lower, lowest), `factoryElevationDeg` -29, `systemGap` 6 reference px, `rowStartShiftLowest` 1/6 (the lowest row's
  start shifted to the right by a sixth of its average arc; not tuned further than confirming that nothing stacks in
  columns in the sample). `rowStartShift`, `rowAzJitter`, `rowElJitterDeg`, `arcPerRadius` and `arcBase` are
  unchanged and not renamed (the last two now only share out a row's spare angle, as the design said they would).
  `moonOrbitStepMin` is removed. The tallest possible box is about 5.5 degrees half height (the largest planet, six
  or more moons, the greatest tilt and squash), so 11.3 degrees for two plus the gap, against rows 11.5 apart.
- **The cap:** `moonOrbitStep` has no floor, and `outermostMoonOrbit` gives the outermost orbit (5.35 radii from six
  moons on), both in `web/src/scene/sky/moons.ts`.
- **The layout:** `web/src/scene/sky/layout.ts` has `systemBox`, one placing core that `layoutPlanets` and
  `relayout` share. `buildSky` (`web/src/scene/sky/model.ts`) feeds the layout each planet's moon count and whether
  its belt has pieces, and `systemsOf` gives those for a model.
- **Making room:** in `web/src/scene/controller.ts`, a room layout (same order and globe sizes, new systems) goes on
  screen at once with the usual 3 s glide when a moon count changes or a belt appears or empties. Holds are as before
  (nothing while the pointer is down or a planet is selected), and `appliedMs` is untouched, so the beat still counts
  from the last change of order.

Rulings made while building, each with its cost:

1. **The up-and-down nudge of a planet is bounded using the tallest box it could ever have** (its own radius, tilt
   and squash, six moons, a belt), not its box now. Why: the anti-goal that a system changing size moves planets only
   sideways, which the plan's own test demands; a nudge bounded by today's box would move a planet when a moon
   arrived. Cost: mid-size and large planets with few moons sit a little nearer their row's line, so the rows read
   slightly more regular (the design's own listed cost, a little larger).
2. **The issuer ring's outer edge in a system's box is the ring's radius plus its full width**, as the renderer draws
   it, not the plan's "radius plus half its width". Cost: none known; a planet with no moons and no belt claims the
   true ring.
3. **During a replay no room is made: a replayed moment's systems move nothing between beats.** Places stay
   today's, and when the replay ends room is made for the live systems. If the five-minute beat falls while a replay
   is playing, the sky is laid out for the replayed moment's systems until the replay ends, when room is made for the
   live ones. Why: plan 5's promise that places stay today's during a replay, and the anti-goal of a sky that
   shuffles (a replay runs 30 days in 12 seconds). Cost: during a replay two systems
   can overlap; the cut of `site-v9` covers it. Goal 1 holds for the live sky.
4. **The controller remembers which systems its layout on screen was made for** and works out a room layout only
   when the newest systems differ from those. Cost: none known.
5. **One existing replay test's last assertion was widened** to read the newest thing the renderer was given (a
   glide's model or the last plain model). Cost: it no longer pins which call carried the data.
6. **No separate git worktree;** a branch per task in the main checkout. Plan 9's workspace was read for its tooling
   only. Cost: none.
7. **Clear in angle, and so on screen at a level or gently tilted view; not a guarantee at the tilt limit.** The
   layout keeps systems' boxes apart in angle. That keeps systems clear on screen at a level view and up to 10
   degrees of tilt in every sky tried, and at every tilt in the sample sky. A tilted view turns each row 12 to 15
   degrees on screen towards the sides while systems stay square to the screen. So in the development-only crowded
   scene (9 or 14 moons a planet), with the view tilted up 20 to 30 degrees (looking above the rows, which then sit
   low in the window), the boxes of a few pairs of big systems in neighbouring rows overlap by up to about 20 px
   towards the sides of the screen (10 of 144 camera positions tried at those two tilts), while their true edges never
   meet; tilted down, no pair in it met. In a constructed sky of 64 of the largest systems (six moons and a belt each,
   every row full), looking down: the orbit-and-belt edges of 3 pairs meet at the tilt limit (30 degrees down), and
   counting the moons on them (the system as drawn) pairs meet at 20 and 30 degrees down (4 and 24 pairs). Meeting
   Review Focus 3 at every tilt would need, by a rough estimate, rows far further apart than the band between
   launchpads and constellations allows (nearer 19 degrees than 11.5), or systems drawn turned with the sky. A test pins
   what holds (`layout.test.ts`: the largest systems packed, same-row neighbours clear at tilts -30, 0 and 30,
   different rows clear at -10, 0 and 10). Cost: Goal 1 holds on screen at a level or gently tilted view, and in
   practice in the sample at any tilt; not as a guarantee for every sky at the tilt limit, where the cut covers it.

Checked:

- **Tests:** 1,922 pass (120 files) after task 3. Generated skies (200 seeds, 1 to 80 planets, 0 to 20 moons): no two
  boxes closer than the gap, in angle, whenever every row fits. On screen, one generated sky of 40 planets (0 to 12
  moons) is clear at 1600 x 900 for camera azimuths every 15 degrees and tilts -30, 0 and 30 (its systems are
  smaller than the largest; for the largest systems, packed, the screen holds only at a level or gently tilted view:
  ruling 7). A row over 360 degrees is scaled, nothing thrown, and the other rows stay clear;
  one, two and three planets; `relayout`; the controller's holds, the beat, a growth in the middle of a glide, an
  arrival together with a growth, reduced motion and replay.
- **Looked at, headless (Brave),** on the built preview and, for the crowded scene only, on the development server
  with `?moons=9` and `?moons=14`, at 1600 x 900, 1280 x 720 and 375 x 812, turned left and right, at normal size
  and enlarged, with brightened crops: four rows, no two systems touching, no ghost lines.
- **Frame rate, headless:** 60 fps, worst frame 17 ms, at the three sizes, through a replay, dragging, and with
  reduced motion.
- **Not seen in a browser:** a system growing live and its row gliding aside. The sample data never changes a moon
  count while live and the crowded scene is fixed at load, so this is covered by tests only.

Left for the owner's eye, in addition to the list above:

- **The lowest row is not in view at landing.** On a wide screen (1600 x 900) the whole lowest row, a quarter of the
  planets and the fourth hottest among them, stands behind the compass strip at landing: dim, and it cannot be
  pointed at or clicked until the sky is dragged upward about a quarter of the window's height. On a small screen
  none of it is in the strip until one of its planets is chosen (in the Planets table or by search, which turns and
  tilts the strip to it); the strip cannot be tilted by hand. The design expected the lowest row to be in view. One
  cure the design itself floats (under "Launchpads") is a landing view that starts tilted a few degrees down.
- The launchpads are below the strip. On a wide screen they come into view with a drag upward of about half the
  window's height, or, with nothing selected, one press of Page Up, which steps to the last launchpad, turns the view
  to it and rings it (Enter opens it). A launchpad's name on a card or in "New arrivals" opens its card but does not
  move the view on a wide screen; only on a small screen (under 900 px wide) does the strip turn to it.
- "How it works" says two systems can overlap while planets are moving; they also can while a planet is selected or
  the pointer is held, and during a replay, and it does not say so.
- A system growing while a glide is under way restarts the glide's easing from rest (the position is continuous).
- The lowest row's start shift (1/6) was not tuned by eye beyond confirming nothing stacks in columns in the sample.
- "How it works" does not say that places hold still during a replay.
- Whether the limit of ruling 7 is acceptable: at tilts of 20 to 30 degrees, two large systems in neighbouring rows
  can come very close, or just touch, near the sides of the window (the cut covers it); level, they stand clear.

Note, 9 Dec 2026 (plan 11, `site-v11`): the up-and-down nudge (`rowElJitterDeg`, 3.3 degrees, cut down to what the
tallest possible box leaves free: ruling 1) and the rule that a system changing size moves only planets of its own
row, and only sideways, were replaced by `looser-rows-design.md`. In `site-v11` a planet drifts up or down into empty
sky, judged against the planets of every other row, so a system that grows or shrinks may also move planets in the
rows above and below, up or down by at most `rowDriftDeg`. The constellations' lowest point, which the text above
gives as 19.7 degrees, is 21.7. This design's text and rulings stand as the record of `site-v10`.
