# Looser rows, constellations higher: design

Date: 8 Dec 2026. Status: approved by the owner on 8 Dec 2026. Site only; ends in tag `site-v11`.

## Intent

`site-v10` (`2026-12-08-no-overlap-rows-design.md`) put the planets in four rows in which no two systems overlap. The
owner's words on seeing its pictures: "the planets seem slightly too aligned in their rows and I don't think it gives a
good visual. While the planets do exist in their defined rows, I want a slightly more random and erratic look to their
organization. We can also likely move the constellations up in the sky by a little bit." The owner does not want the
landing view tilted.

Live data will not look looser than the pictures did. The pictures were of a recording of the live sky, and how far a
planet sits off its row line in `site-v10` depends only on its id and its size: rows are 11.5 degrees apart, two of the
tallest systems and the gap need 11.3, and each planet's up-and-down nudge is cut to what the tallest system it could
ever have leaves free. The hottest planets, which are the ones in front at landing, are the largest and get almost
none.

## Goals

1. **A loose look.** Planets still belong to four rows, but the rows no longer read as lines: planets sit visibly
   above or below their row line, and the gaps between neighbours in a row vary.
2. **Still no overlap.** At rest and with the view level, no planet's system touches another's, exactly as in
   `site-v10`.
3. **Constellations a little higher:** 2 degrees.
4. **A tilted view no worse than `site-v10`'s,** and better where it can be had for nothing (it can: see Checking).

## Non-goals

- Changing planet sizes, moon sizes, belts, the reach cap, the heat order, which row a planet is dealt to (slot k is
  in row k mod 4), or the hottest planet's azimuth (0).
- Tilting the landing view, or moving the rows' own heights or the launchpads.
- Keeping a label out of a neighbour's system in every case. One case is new here (below); otherwise labels keep
  today's rule (a label that would run into another shows on pointing).
- Anything in `recorder/`, `infra/`, `shared/` or the published file shapes. No new data, no new script, no logo.

## Anti-goals

- **Rows that are lost.** A visitor should still find the hottest planets in front and four bands of planets; this
  is a scatter round the rows, not a free field.
- **A planet that jumps sides.** A planet drifts to one side of its row line, fixed by its id. When neighbours change
  it may come nearer its row line or go further, never cross to the other side.
- **Places that differ between visitors or reloads.** The same data gives the same picture, whatever order it
  arrives in.

## Approaches

Four were tried on the real scene with the recorded sample, as a throwaway trial; the pictures are in
`.superpowers/plan-11-design/shots/` on the owner's machine (git-ignored).

1. **More sideways nudge only** (`rowAzJitter` 0.22 to 0.45). No visible change: a planet can only move inside its
   own slice of its row.
2. **Bound the up-and-down nudge by the system a planet has now**, not the tallest it could have. Moonless and small
   planets scatter more; the large ones in front still cannot move, because their systems fill the height of a row.
3. **Gentle: uneven gaps along a row, plus 2.** Visible, but the front still reads as rows.
4. **Loose: uneven gaps, plus each planet drifts up or down into sky that is actually empty,** judged against the
   neighbours it really has in the rows above and below. The owner chose this one on 8 Dec 2026 from the pictures.

Spreading the rows further apart was dropped: it pushes the lowest row further behind the compass strip and the
launchpads further down, for less scatter than 4 gives.

What 4 costs, as told to the owner: when a system grows or shrinks, planets in neighbouring rows may glide a little
too, not only its own row; the hottest planet stays straight ahead but may sit above or below its row line.

## The design

All of it is in the placing rule (`web/src/scene/sky/layout.ts`, the private core that `layoutPlanets` and `relayout`
share), three numbers in `SCENE`, and the three constellation centres. The rule stays pure and the same for both
entry points.

### Along a row: uneven gaps

Unchanged from `site-v10`: each planet claims the azimuth its system's box and the gap take; what is left of the
circle is the row's spare. New: the spare is shared out by `(radius * arcPerRadius + arcBase) * u`, where
`u = rowShareMin + rowShareRange * hash01(id, 'row-share')` with `rowShareMin` 0.2 and `rowShareRange` 1.6. So one
planet gets a fifth of its usual share of the spare and another nearly twice it. Claims are untouched, so no two
systems in a row come closer than the gap. The sideways nudge (`rowAzJitter` 0.22, never more than half the planet's
share) and the rows' start shifts stay as they are. The hottest planet keeps azimuth 0 exactly.

A claim is worked out, as now, at the furthest from eye level a planet of the row can sit, which becomes the row's
height plus or minus `rowDriftDeg` (below), not `rowElJitterDeg`.

### Up and down: drift into empty sky

This replaces `site-v10`'s up-and-down nudge and `rowElJitterDeg` (3.3), which goes.

Every planet has a **home** (its place in azimuth as above, at its row's height) and a **wish**: its home moved up or
down by `(2 * hash01(id, 'row-el') - 1) * rowDriftDeg`, with `rowDriftDeg` 5.5. Planets are placed one at a time in
slot order (hottest first). A planet tries its wish, then nine tenths of it, and so on down in tenths to its home, and
takes the first place that is **clear**. Its home is always allowed, without a test.

A place is clear when:

- the planet's box there (the system it has now, `systemBox` with its present moons and belt) stays below
  `rowDriftTopDeg` (21.7, the constellations' lowest point once raised) and above `factoryElevationDeg + 2`;
- against every planet of every other row (all three, not only the neighbouring ones), it is clear of that planet's
  box both at that planet's home and, if that planet is already placed, where it was placed. (Planets of its own row
  need no test: their claims keep them apart sideways at any height the drift allows.)

Two boxes are clear of each other when, taking the offset between the two centres on the sky (sideways as the
difference in azimuth, the shortest way round, times the cosine of whichever elevation is further from eye level, up
and down as the difference in elevation; both in degrees, the cosine applied before the turning), and turning that offset by each of -15, -7.5, 0, 7.5 and 15 degrees (`rowDriftTurnDeg` 15), the turned
offset is in every case at least the two half widths plus the gap sideways, or at least the two half heights plus the
gap up and down. Half widths, half heights and the gap are angles at the landing zoom, as in `site-v10`
(`angle(...)` of scene units; the gap is `angle(SCENE.systemGap)`). The turning is what a tilted view does to the picture: towards the sides it turns each row 12 to 15
degrees on screen while systems stay square to it. Testing a drift against it keeps a drifted planet from meeting a
neighbour when the view tilts.

**Why nothing overlaps.** A planet only ever leaves home for a place tested against every other-row planet's home and
every placed one's place. So every planet's home stays clear of everyone already placed, and falling back to home is
always safe; two planets both at home are clear because the rows are as far apart as in `site-v10` and a box now is
never taller than the tallest possible one.

**The label under a drifting planet.** Whenever a place that is not a home is in the test (the place being tried, or
a neighbour's placed place that is not its home), the upper of the two planets counts as reaching down to the bottom
of its label, if that is lower than its box's bottom. Only the bottom moves: the box's top and its width stay. Two
planets both at home are never tested, with or without labels, as in `site-v10`. So a planet does not drift until its
own label lands in the system below, and nothing drifts up into a label; a label wider than its planet's box keeps
today's rule sideways.

The label's bottom is a worst case the layout can work out from what it already has (id, radius, whether the belt
has pieces), not the label as drawn: it starts under the lower of the belt's lowest point (whether or not the belt has
pieces, because that is where the overlay puts a label) and the widest issuer ring a planet of that size can wear, plus the overlay's label gap, and is two lines tall (the
ticker line at the size the overlay uses for that radius, and the "N bodies" line), each line 1.3 times its type
size as the overlay has it. An open launchpad's count line is not counted. It is in reference px at scale 1 and
turned into an angle like everything else here. The overlay and the layout take the gap, the line height and the type
sizes from one place, not two copies; the overlay's own drawing does not change.

### Constellations

Each centre goes up 2 degrees in `web/src/content/constellations.json`: Solana 25 to 27, CoinGecko 29 to 31, Superteam
28 to 30. Their lowest point becomes 21.7 (Solana's lower bar). Nothing else about them changes. At landing on a wide
screen, Solana then shows only its lower bar under the top edge until the visitor drags down; the owner saw this in
the pictures.

### Moving

No change to how planets move: a new placing is glided to as in `site-v10`, at once when a system grows or shrinks
(`relayout`), and held during replay. What changes is who moves: a system that grows may now change its own drift and
that of planets near it in the rows above and below, and in turn theirs. Each such move is up or down along the
planet's own side of its row, by at most `rowDriftDeg`.

### Words

"How it works" (`planet-direction` in `web/src/scene/legend.ts`) says the rows are loose and why a planet sits where
it does. It gains one plain sentence: a planet sits a little above or below its row, as far as the planets around it
leave room. Numbers quoted there come from `SCENE`, as always.

## Constraints

As for plan 10, all still binding: the repository is public (nothing personal or secret by any route, `npm run
check:sensitive` before every commit); no CoinGecko call; nothing fabricated; untrusted text drawn as text only; the
built site passes the live Content-Security-Policy unchanged with exactly three scripts; Node 24; no raw control, bidi
or zero-width characters in files. Feature freeze is 13 Dec 2026.

## Checking

Measured in the trial, on six generated skies of 107 planets with up to six moons each (heavier than the recorded
sky), counting pairs of boxes that meet on a 1600 x 900 screen at every 15 degrees of azimuth:

| | level | tilt 10 | tilt 20 | tilt 30 | mean distance from the row line |
|---|---|---|---|---|---|
| `site-v10` | 0 | 2 | 11 | 27 | 1.5 degrees |
| loose, drift not tested against turning | 0 | 23 | 82 | 140 | 2.6 |
| loose, as designed | 0 | 0 | 0 | 21 | 2.5 |

(Tilts up and down added together.) So the design is clear at a level view, clearer than `site-v10` when tilted, and
gives up almost none of the scatter. The 16 hottest planets go from 1.6 to 2.5 degrees off their row lines on
average; in `site-v10` on the recorded sky the largest of them had under 0.1.

The builder proves, by test:

- no two boxes closer than the gap, for generated skies (the present test, kept);
- clear on screen at tilts -30, 0 and 30 for the sky the present test uses, and the all-largest sky's present test
  (the trial did not run these two; they are expected to hold, and if one does not the builder reports it for a
  ruling and does not loosen it alone);
- the recorded sample's four rows each still fit the circle (claims are a little wider now, most in the lowest row,
  about 2 per cent); the generated-skies test may retune how many skies it expects to fit, with the count stated;
- over the six skies above (seeds and sizes written into the test), no pair meets at tilts up to 20 degrees either
  way, and no more meet at 30 than the numbers above;
- every planet is on its wish's side of its row line, no further than its wish, inside the top and bottom bounds;
- the same picture whatever order the data comes in, and `relayout` gives `layoutPlanets`' places;
- a row that cannot fit still scales and throws nothing; none, one, two and three planets still work;
- the lowest constellation point is not below `rowDriftTopDeg`, which is a constant in `SCENE` (the present test's
  literal 19.7 becomes it).

Tests that pin what this design removes (`rowElJitterDeg`, "a system growing moves only its own row, sideways", the
nudge that is "less for a planet that could grow tall") are rewritten to the rules above, not deleted without a
replacement.

And looks, by the plan's controller, in a real browser on the recorded sample, headless for the sky: landing at
1600 x 900 and at 375 wide, a turn to each side, tilted up and down to the limit, the crowded-moons development scene,
each at normal size and enlarged; frame rate still 60.

## Left to the builder

- Where the three numbers and the shared label function live, and their names if better ones fit the code.
- How the boxes are computed once per layout, not once per test (a sky of 107 planets is some thousands of tests; it
  must stay well under a frame).
- The exact sentence in "How it works", and bringing the comment over the rows' numbers in `SCENE` up to date.
- The trial's patch (`.superpowers/plan-11-design/spike.patch`, git-ignored) may be read for the shape of the rule. It
  is not to be applied: it has no label rule, works claims out at the old nudge, and was written to be thrown away.

## Left for the owner's eye

- Whether loose is loose enough, on the live sky, or wants `rowDriftDeg` larger (7 was measured: 2.9 degrees mean,
  a few more meetings at full tilt).
- The hottest planet sitting above or below its row line.
- Solana's shape at landing: only its lower bar in view.
- The sentence in "How it works".

## As built (9 Dec 2026)

Plan 11 built this in pull requests #130 to #133 on `main`: the design and plan (#130, documents only), uneven gaps
along a row and the constellations 2 degrees higher (#131, task 1), the drift into empty sky (#132, task 2) and the
drifting planet's label (#133, task 3), then the documents pull request that carries this note. Each of tasks 1 to 3
was merged after CI and an independent review. One site-only tag, `site-v11`, carries it; runbook section 23 is its
upload. There is no recorder change, no server update, no `cdk deploy` and no change to the published files; the plan
made no CoinGecko API call. What differs from the text above, or was left to the builder:

- **Values** (all in `SCENE`, `web/src/scene/legend.ts`): `rowShareMin` 0.2, `rowShareRange` 1.6, `rowDriftDeg` 5.5,
  `rowDriftTurnDeg` 15, `rowDriftTopDeg` 21.7. `rowElJitterDeg` is removed. The bottom bound is
  `factoryElevationDeg + 2`, and a drifted planet's label as well as its box stays above it (ruling 8). The
  constellations' centres (elevation) are Solana 27, CoinGecko 31 and Superteam 30, and their lowest point is 21.7
  (Solana's lower bar). `rowAzJitter`, the rows' start shifts, `systemGap`,
  `arcPerRadius`, `arcBase` and `rowElevationsDeg` are unchanged.
- **The layout** (`web/src/scene/sky/layout.ts`): `place()` finds each planet's home along its row as in `site-v10`,
  except that the row's spare is shared by weight times `rowShareMin + rowShareRange * hash01(id, 'row-share')`, and
  claims use the cosine at the row's height plus `rowDriftDeg`. The drift then runs in slot order: the wish is
  `(2 * hash01(id, 'row-el') - 1) * rowDriftDeg`; the planet tries the wish times k/10 for k = 10 down to 1, takes the
  first clear place, else its home. A place is clear when the box's top is at or below `rowDriftTopDeg`, the lower of
  its box's bottom and its label's bottom (the place's `drop`) at or above `factoryElevationDeg + 2` (ruling 8; the
  design above says the box), and it is clear of every planet of every other row, at that planet's home
  and, if placed, where it was placed; `clearOf` turns the offset by -15, -7.5, 0, 7.5 and 15 degrees. An exact
  pruning of far planets keeps the layout fast; it cannot change a result, and it was checked bit-identical against
  the unpruned rule over 9,042 planets in a scratch run.
- **The label** (`web/src/scene/sky/labelMetrics.ts`): `LABEL_GAP` 7, `LABEL_LINE` 1.3, `labelTypePx` and
  `labelDrop(id, radius)` (only id and radius, so places do not change with names). The upper planet of a pair
  reaches down to the larger of its box's bottom and its label's worst-case bottom. The overlay takes the same
  numbers from that module and draws as before. So "worst case" is nearly but not strictly true: `labelDrop` leaves
  out the overlay's 2 px margin round the globe, so where the issuer ring rules, a label box as drawn can end 1 to 2 px
  below `labelDrop` and sit 4 to 5 px from the system below instead of 6 (ruling 10).
- **"How it works"** (`planet-direction`) gained: "A planet sits a little above or below its row, as far as the
  planets around it leave room." The sentence before it now ends "its neighbours move a little to keep it so" ("its
  neighbours in the row" before; ruling 9).
- **Not changed:** `controller.ts`, `model.ts`, `glide.ts` and `reach.ts`.

Rulings made while building, each with its cost:

1. **No separate git worktree;** a branch per task in the main checkout. Cost: none seen.
2. **Plan 10's workspace was read for tooling only.** Cost: none.
3. **Two of plan 10's on-screen guard tests were restated:** the sky of seed 4242 at tilts of 30, and the all-largest
   sky's different rows at tilts of 10, failed with uneven gaps alone. The level view stays a hard assertion; the
   tilted different-row part was pinned at the measured count, to be tightened only. Why: plan 10 had already found
   that a tilted view is not guaranteed clear; these held by the luck of `site-v10`'s azimuths. Outcome: after tasks
   2 and 3 both pins are back to none, so nothing was lost; the tests' wording says "at most measured" where it once
   said "clear".
4. **The uneven-share test uses ids whose number comes first,** not the plan's `equal(40)`: `hash01` (FNV-1a over
   `salt:id`) barely separates ids that differ only in their last one or two characters. Cost: none to the page;
   real ids differ throughout. `hash01` was not changed.
5. **Three small-screen strip tests expect the camera's tilt clamped at `tiltLimitDeg` (30):** Solana's top bar is
   now at 30.6 degrees. Cost: on the small-screen strip a chosen star on Solana's top bar sits 0.6 degrees above the
   strip's centre line instead of on it (CoinGecko's and Superteam's top stars were already above the limit in
   `site-v10`).
6. **The test "a planet with nowhere to go stays at its row's height" was restated to the two inner rows:** in the
   fullest all-largest sky the upper row has free sky up to the constellations and the lowest down to the
   launchpads, and the rule rightly uses it. Cost: none to the page; the fallback is proved for two rows, not four.
7. **The 4 ms bound on the layout is taken as met** (warm median: about 0.33 ms for the 107 planets of the recorded
   sky, 3.4 ms for 400); a first cold call for 400 took 6 to 9 ms once. Cost: at most one dropped frame at a
   re-layout in a sky four times the recorded one.
8. **The bottom bound counts the label** (whole-plan review): a tried place keeps the lower of its box's bottom and its
   label's bottom above `factoryElevationDeg + 2`, not only its box. Why: the design's own label rule exists so a
   drifted planet's label does not land on what is below it, and the demo opens by dragging the launchpads into view;
   before this, a small lowest-row planet's label could reach a launchpad's drawing (the review found it in 3 of the
   six generated skies; 40 drifted planets' labels in them ended below the bound). Cost: lowest-row planets drift
   down a little less (mean distance from the row line in the six generated skies 2.06 and 2.11 degrees, were 2.12
   and 2.17; on the recorded sample all planets 2.26, were 2.32, the sixteen hottest unchanged); a departure from the
   design's letter ("the planet's box").
9. **"How it works" widened** (whole-plan review): "its neighbours in the row move a little to keep it so" became "its
   neighbours move a little to keep it so". Why: published text should be true, and when a system grows about five
   planets of other rows move too (up to 3.6 degrees, in the review's 60 cases); the plan's "one sentence only" was
   written before that was measured. Cost: one changed sentence the owner did not see beforehand.
10. **What stays** (whole-plan review): `labelDrop` without the overlay's 2 px globe margin, and the belt-tilt and
    ring-edge formulas kept in four places (`layout.ts`, `labelMetrics.ts`, the overlay and a test helper), as
    reviewed. Cost: where the ring rules, a label box may sit 4 to 5 px from the system below instead of 6; four
    copies of two one-line formulas.

Checked:

- **Tests:** 1,939 pass (121 files). Six generated skies of 107 planets, up to six moons, at 1600 x 900 and every 15
  degrees of azimuth: no pair of boxes meets at tilts -20, -10, 0, 10 and 20; at tilts of 30 up and down together, 1
  pair (the design's trial measured 21, `site-v10` 27; after task 2 alone it was 19, and the label rule brought it to
  1; still 1 after ruling 8). That one pair (at azimuth 165, tilt -30) lies wholly off the window. Counting only boxes
  that reach into the window, at every degree of azimuth and tilts of -30 to 30 in steps of 5, no pair meets in the six
  skies or in the recorded sample, at 1600 x 900, 1280 x 720 and 3440 x 1440 (`site-v10` had 1 to 7 at tilts of 20 and
  30, by the whole-plan review's count). Mean distance from the row line, for the six generated test skies: 2.06
  degrees over the 16 hottest slots and 2.11 over all planets (2.12 and 2.17 after task 3, 2.46 and 2.48 after task 2
  alone, so the label rules cost about 0.4 degrees of scatter there; `site-v10` 1.6 and 1.5). On the recorded sample
  (107 planets) the scatter is smaller in front: the sixteen hottest average 1.49 degrees off their row line (0.69 in
  `site-v10`, by the review's measurement), the eight hottest 0.97 (0.41), all planets 2.26 (1.34); two of the
  sixteen hottest sit exactly on their line. The recorded sample's four rows each fit the circle, by test: claims of
  185.1, 177.8, 174.8 and 185.5 degrees of 360. No drifted planet's label in the six generated skies ends below
  `factoryElevationDeg + 2`, by test. All 200 generated skies of the "no two boxes closer than the gap" test fit and
  are clear. The older on-screen tests: the seed 4242 sky is clear at tilts -30, 0 and 30, and the all-largest sky's
  different rows are clear to 10 degrees of tilt, both as in `site-v10`.
- **Looked at, headless, by the plan's controller** on the recorded sample (pictures git-ignored): landing at 1600 x
  900, 1280 x 720 and 375 x 812; a turn each way; tilted up and down to the limit at three azimuths each; a planet
  chosen; a constellation chosen (it turns and zooms to itself, tickers clear); a replay playing (places held); and
  the crowded-moons development scene (`?moons=9`, development server only, with its note on the page and absent from
  the built site). No two systems touch; planets sit off their row lines and the gaps along the rows vary; Solana
  shows only its lower bar under the top edge at landing on a wide screen. After task 3 no drifted planet's label
  lies on a neighbour (before it, one did after a turn to the right).
- **Frame rate, headless:** 60 fps at the three sizes, at rest and dragging (two single slow frames seen while other
  work ran on the machine did not recur on re-measure).
- **Not seen in a browser:** a system growing live and its neighbours gliding (the sample never changes a moon count
  while live): covered by tests only.

Left for the owner's eye, in addition to the design's four above (whether loose is loose enough, the hottest planet
above or below its row line, Solana's lower bar alone at landing, the sentence in "How it works"):

- In the recorded sample the hottest planet, SPCX, sits a little below centre.
- Whether `rowDriftDeg` wants to be larger: 7 was measured in the trial (2.9 degrees mean, a few more meetings at full
  tilt).
- The label rules take back about 0.4 degrees of the scatter in the generated skies (ruling 8, and the figures
  under "Checked").
- Whether that is loose enough on the live sky: on the recorded sample the sixteen hottest sit on average 1.49
  degrees off their row line (0.69 in `site-v10`), the eight hottest 0.97 (0.41) and all planets 2.26 (1.34); two of
  the sixteen hottest sit exactly on their line.
- On the small-screen strip a chosen star on Solana's top bar sits 0.6 degrees above centre (ruling 5).
- "How it works": the sentence about neighbours moving was widened by the whole-plan review to "its neighbours move a
  little to keep it so", since planets of the rows above and below may glide a little too (ruling 9).
- Plan 10's open items stand, among them the lowest row behind the compass strip at landing on a wide screen.

Whole-plan review (9 Dec 2026): done after pull request #134, independently and over the whole diff of the plan. It
found no Critical issue and judged rulings 1 to 7 right; level views were clear at every window size and sky it
tried, also after a re-layout, and the seam at 180 degrees was proved by a mutation run. Its fixes are rulings 8 and
9, the parent design's entry, the recorded sample's figures above, the test that the recorded sample's rows fit, and
truer titles for the two guard tests that now assert none (ruling 3 above describes them as they were); they are in
the pull request that follows #134.
