# SOLarSystem polish, round one: short design

Date: 7 Dec 2026. Status: approved by the owner on 7 Dec 2026.
Parent design: `2026-12-03-solarsystem-design.md`. This note adds to it and changes none of its rules.

## Intent

The six plans are live as `site-v7`. Before the feature freeze on 13 Dec 2026 the owner wants the small visual
faults that are already known cleared, so the site is at its best for the judges. A second round, from the owner's
own list and from friends who tried the site, follows this one and is designed separately.

## Goals

1. **Moon orbits pass behind every planet.** Today a planet hides only what lies under its own globe, and planets
   are drawn smallest first, so the orbits of a big planet run across every smaller neighbour (seen live: SPCX's
   orbits across AMD). After the change no orbit line of one planet is drawn over another planet's globe or issuer
   rings, with a small clear margin round them.
2. **A selected planet shows its orbits whole.** While a planet is selected its own orbit lines are drawn complete,
   over its neighbours, which are already veiled. Only its own globe hides them.
3. **The phone strip follows a selected planet through a re-rank.** When new data moves the selected planet, the
   strip turns to its new place.
4. **Constellation tickers do not collide.** Seen in Superteam: USFR and APP side by side, SMH on the T's left line.
   A ticker that would overlap another ticker, or lie on one of its own constellation's lines, is moved to another
   side of its star; if no side is free it is hidden, as colliding planet labels already are.
5. **A selected planet's notes do not cover its text.** Seen on SPCX in the wide sky: the "new arrivals" note over
   a moon name, and a moon and its name over the "bodies" line under the ticker.
6. **The phone strip has one frame.** The overlay's own double frame is not drawn inside the strip's border.

## Non-goals

- Planet sizes following the screen: the owner finds the sizes right as they are (7 Dec 2026).
- Moving planets, changing rows, or changing how far orbits reach. If orbits still read as crowded after goal 1,
  tighter orbits for planets with many moons is the next thing to try, in round two.
- Anything in `recorder/`, `infra/`, `shared/` or the published file shapes.

## Anti-goals

- A star, ticker or line drawn where no stock is, or a moon drawn that is not a moon this minute.
- A drop in frame rate: the sky stays at 60 fps headless at 1600 x 900, 1280 x 720 and 375 x 812.
- A fourth script, or anything the live Content-Security-Policy would refuse.

## Approaches considered for the orbits

1. **Orbits pass behind every planet (chosen by the owner, 7 Dec 2026, with goal 2 added).** Draw every planet's
   orbit lines first, then let every globe and its rings clear what is under them, then draw the selected planet's
   lines and all moons. Nothing in the sky moves. Cost: the lines still run through a neighbour's belt and across
   its own orbits.
2. **The first, plus a cap on how far the outermost orbit reaches.** Fewer overlaps at all, but a planet with many
   moons packs them closer. Held for round two.
3. **Room for orbits in the layout.** Rejected: the whole sky would reshuffle, planets would shift when a moon
   arrives, and it does not cure overlaps between rows, which is the case the owner saw.

## Constraints

Every hard rule of plans 1 to 6 stands: public repository with nothing personal or secret; no CoinGecko call; no
`aws` or `cdk`; no logo artwork; published text rendered as text only; three scripts; Node 24; no raw control,
bidi or zero-width characters; no force-push.

## Release

Site-only, and it must work on `recorder-v5`, `recorder-v6` and `recorder-v7`. Controller's call, for the owner
to correct: this round is merged to `main` without a tag, and one tag, `site-v8`, is made after round two, so the
owner uploads once. The runbook gains its upload section with that tag.

## Left to the builder

The size of the clear margin round a globe; the order in which a ticker tries its sides; where a moved note goes.
Each is checked in a real browser by the controller, and the owner sees screenshots of goals 1, 2, 4 and 5 before
the tag.

## Follow-up, not in this release

An owner-kept list of established tokens that are not memecoins (HYPE, ORE and the like). It lives in
`EXCLUDED_TOKENS` in `shared/src/currencies.ts`, which the recorder's publisher reads, so it needs a recorder
release, a server update by the owner, and the owner's list.
