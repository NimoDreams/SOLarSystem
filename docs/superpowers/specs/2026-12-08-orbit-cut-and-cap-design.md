# Orbits that stay out of a neighbour's system: short design

Date: 8 Dec 2026. Status: approved by the owner on 8 Dec 2026. Site only; ends in tag `site-v9`.

## Intent

After `site-v8` went live the owner asked for one more thing: the moon orbits of one planet still run across a
neighbouring planet (seen live: SPCX's orbit lines through NVDA's belt and across NVDA's own orbits). Round one
(`2026-12-07-polish-design.md`) cut those lines only under a neighbour's globe and issuer ring and named this as its
cost. This design removes the cost.

## Goals

1. **Cut.** No orbit line of one planet is drawn inside another planet's system, where a system is everything out to
   the planet's outermost moon orbit, or its belt's outer edge when that is further out or it has no moons.
2. **Cap.** A planet with many moons packs its orbits closer, so its outermost orbit stops growing with every new
   moon and overlaps become rare.
3. A selected planet still shows its own orbits whole, as now.

## Non-goals

- Moving planets, changing rows or planet sizes.
- Cutting belts: a belt that reaches into a neighbour's system is drawn as now.
- Anything in `recorder/`, `infra/`, `shared/` or the published file shapes.

## Anti-goals

- A moon, line or count drawn that is not in the data this minute.
- A moon that reads as belonging to the wrong planet.
- A drop below 60 fps headless at 1600 x 900, 1280 x 720 and 375 x 812.
- A fourth script, or anything the live Content-Security-Policy would refuse.

## Approaches

1. **Cut only.** A neighbour clears its whole system. Nothing moves, but a planet with many moons loses large bites.
2. **Cap only.** Overlaps become rarer but a close neighbour's belt is still crossed.
3. **Cut and cap (chosen by the owner, 8 Dec 2026).** The cap makes overlaps rare; the cut tidies those left.

Making room in the layout stays rejected, as in round one.

## The design

### Cut

- Each planet's system has a **reach**: the further of its outermost moon orbit and its belt's outer edge, as the
  planet is sized in the scene (not as the camera happens to show it, so the order never flips while the sky turns).
  This is the same edge the turn area already uses (`outermostOrbit` in `web/src/scene/sky/stance.ts`).
- When two systems overlap, **the one with the smaller reach is kept whole and the wider one gives way**: the wider
  planet's orbit lines are not drawn inside the smaller one's system. Equal reaches: the planet ranked higher is kept
  whole. (Builder's call recorded here: without an order, SPCX's wide system would erase most of NVDA's own orbits.)
- The cut edge follows the kept system's own shape (its tilted, squashed outermost orbit) plus the existing margin
  `SCENE.orbitClear`, so the kept system has a thin clear border all round.
- **Moons (my call, for the owner to correct):** a moon of the wider planet whose centre is inside the kept system is
  not drawn until it comes out, the same rule as today's "a moon passing behind another planet". A moon left floating
  among a neighbour's orbits with no line of its own would read as the neighbour's moon. Picking follows drawing: a
  moon not drawn cannot be clicked or hovered.
- **Selected planet:** its orbits are drawn whole over its neighbours and all its moons are shown, as now. Its
  neighbours' lines are still cut inside its system.
- The globe and issuer-ring clearing of round one stays underneath all of this.

### Cap

- Up to `SCENE.moonOrbitFull` moons (start at 6) a planet's orbits are spaced as today: first at
  `moonOrbitStart` 2.95 planet radii, then `moonOrbitStep` 0.48 apart. Six moons reach 5.35 radii.
- With more moons the outermost orbit stays at that reach and the orbits are spaced evenly between the first and it.
- The spacing never goes below `SCENE.moonOrbitStepMin` (start at 0.24). Past that (more than 11 moons with these
  numbers) the reach grows again, one small step a moon. Orbits never merge and no moon is ever left out.
- Seniority order is unchanged: the longest-standing moon is innermost. What changes is that on a planet over the
  cap, a moon arriving or leaving shifts the other orbits a little.
- Everything that reads an orbit follows without its own rule: the turn area and its hint, picking, the zoom's
  framing, the moon names.
- The three numbers live in `SCENE` and are tuned in the browser look; "How it works" quotes them from there.

### Words

"How it works" gains one sentence for each: orbits pack closer past the cap; a planet's orbit lines and moons are not
drawn inside a smaller neighbour's system, and selecting the planet shows them whole.

## Constraints

Every hard rule of plans 1 to 8 stands: public repository with nothing personal or secret; no CoinGecko call; no
`aws` or `cdk`; no logo artwork; published text rendered as text only; exactly three scripts; Node 24; no raw
control, bidi or zero-width characters; every number that shapes the scene in `SCENE`.

## Checking

- Tests: the spacing rule at 1, 6, 7, 11 and 12 moons; which of two overlapping systems is cut; a hidden moon is not
  picked; a selected planet draws whole.
- The sample data has no two systems that overlap, so the build adds a test scene that does (a many-moon planet
  beside a small one), and the real case is looked at in a browser with live-shaped data.
- Frame rate headless at the three sizes.
- Runbook gains a short section 21 (build and upload `site-v9`, what to look for, going back to `site-v8`); the PDF
  is rebuilt and sent.

## Left to the builder

- How the cut is drawn (clearing the canvas under the kept system, or clipping the wider planet's lines).
- Whether orbits glide or step when a moon arrives on a planet over the cap, using whatever the scene already does
  for a moon's arrival.
- The final values of the three numbers, within the look described here.

## As built (8 Dec 2026)

Plan 9 built the cut and the cap in pull requests #116 to #120, on `main`. Nothing was dropped at the freeze. One
site-only tag, `site-v9`, carries it; runbook section 21 is its upload. There is no recorder change, no server update,
no `cdk deploy` and no change to the published files. The parent design records it under "Changes since approval:
orbit cut and cap (plan 9)". What differs from the text above, or was left to the builder:

- **The three numbers stay as the design started them:** `SCENE.moonOrbitFull` 6, `SCENE.moonOrbitStepMin` 0.24,
  and the margin `SCENE.orbitClear` 3 (scaled with the planet, as the globe clearing is). None was tuned: the look
  showed a thin clear border, distinct orbits at 9 and 14 moons, and no overlap the cut does not tidy. The reach is
  5.35 planet radii from 6 to 11 moons, 5.59 at 12 and 6.07 at 14.
- **The cap** is one function, `moonOrbitStep(count)` in `web/src/scene/sky/moons.ts`, which `buildMoons` uses.
- **Orbits step, they do not glide.** Nothing animates a moon's orbit between one minute's data and the next: when a
  moon arrives on a planet over the cap, or leaves it, the other orbits move to their new spacing at that update. The
  arriving moon itself comes in as before, by the promotion move from the belt to its orbit (visual direction 5.5),
  which ends on the new orbit.
- **How the cut is drawn:** by clearing the canvas under the kept system, the first of the two ways left to the
  builder. The overlay draws orbit lines widest system first and, before drawing each system's lines, clears each
  system kept whole against it out to its edge: its outermost orbit's tilted, squashed ellipse plus the margin. The
  geometry is `web/src/scene/sky/reach.ts` (`systemReach`, `cutOrder`, `systemEdge`, `insideEdge`).
- **The cut order** is by reach in scene units, widest gives way first; equal reaches by heat rank, an unranked planet
  first, then the lower-ranked; then by id, so two systems never swap while the sky turns. It is worked out once per
  model and the edges once per camera change; nothing is allocated per frame.
- **A planet with a belt and no moons has a system too**, out to its belt's outer edge, as the design defines a
  system: it is kept whole against a wider neighbour, whose lines stop at its belt.
- **Moons inside a selected planet's system** (a ruling): a moon of another planet whose centre is inside the selected
  planet's system edge is not drawn either, whatever the cut order; the selected planet's own moons are never hidden.
  The design's reason for hiding a moon applies there, since the selected planet's clearing removes the neighbour's
  lines inside its system.
- **"How it works"**, Moons, says: "A planet with more than 6 moons packs their orbits closer together, so it reaches
  little or no further than one with 6; there a moon arriving or leaving shifts the other orbits a little." and
  "Where two planets’ systems overlap, the one that reaches less far is kept whole: the wider one’s orbit lines stop
  at its edge, and a moon passing through it, or behind any planet, is not drawn until it comes out; selecting a
  planet shows all its moons and its orbits whole." The number is quoted from `SCENE`.
- **The test scene** the design asked for is a dev-only switch: `?moons=N` (1 to 40) in the development server
  repeats a planet's sample moons, and the page says "Test scene: sample moons repeated", on the wide sky and on a
  small screen alike (a small change of its own, #120: at first a small screen did not say it). It is not in the
  built site; a search of the built scripts finds it absent.
- **Checked:** 60.0 fps headless, worst frame 17 ms, at 1600 x 900, 1280 x 720 and 375 x 812, on the built site and
  on the test scene with 14 moons a planet, with a drag, a selection, a zoomed selection and reduced motion. In the
  look, a wide system's lines stop at a smaller neighbour's edge with a thin clear border, the smaller system is whole,
  a selected planet is whole (zoomed too), and the strip at 375 x 812 and reduced motion show the same.

Rulings made while building, in order, each with its cost:

1. **Moons inside the selected planet's system are not drawn.** A moon of another planet whose centre is inside the
   selected planet's system edge is not drawn, whatever the cut order; the selected planet's own moons are never
   hidden. Why: the design's reason for hiding moons (no moon left among another planet's orbits without its own line)
   applies there, since the selected planet's clearing removes the neighbour's lines inside its system. Cost if wrong:
   one condition and one test.
2. **Models per seat.** Implementers ran on opus (sonnet for Task 2 and the dev-note fix), task reviewers on opus or
   sonnet by the size of the change, the whole-plan review on the most capable model, as in plans 7 and 8. Cost:
   tokens.
3. **A commit's Co-Authored-By trailer names the model that wrote it**, as in plans 6 to 8. Cost: none.
4. **The three numbers stay as the design started them** (6, 0.24, margin 3). Why: the look shows a thin clear
   border, distinct orbits at 9 and 14 moons, and no overlap the cut does not tidy. Cost if wrong: three numbers in
   `SCENE` and a re-upload.
5. **The dev-only note is also shown on a small screen**, as a small reviewed change of its own (#120). Why: the look
   found that at 375 x 812 the page did not say the test scene was on, and the owner's rule has no size exception.
   Cost: a few lines, dev only.

Left for the owner's eye:

- **The real case on live data**, such as SPCX beside NVDA. The repository's sample has no two systems that overlap,
  so the cut was seen only in the test scene with repeated sample moons.
- **The moon rule:** a moon is not drawn while its centre is inside a kept neighbour's system. It was "my call, for
  the owner to correct" in the design; the ruling above extends it to the selected planet's system.
- **A planet with a belt and no moons** also cuts a wider neighbour's lines over its belt.
- **Whether orbits at the smallest step** (0.24 radii, from 12 moons on) read well on live data.
