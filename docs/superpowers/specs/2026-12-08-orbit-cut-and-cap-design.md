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
