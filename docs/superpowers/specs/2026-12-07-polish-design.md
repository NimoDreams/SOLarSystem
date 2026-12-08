# SOLarSystem polish, round one: short design

Date: 7 Dec 2026. Status: approved by the owner on 7 Dec 2026; built (plan 7) on 7 Dec 2026, on `main` and untagged. "As built" at the end says what differs.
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

## As built (7 Dec 2026)

Plan 7 built the six goals in pull requests #94 to #97, on `main`, untagged; `site-v8` follows round two. The full
record, with every ruling and its cost, is in the parent design, "Changes since approval: polish round one (plan 7)".
What differs from the text above, or was left to the builder:

- **The clear margin** round a globe and its rings is 3 reference px (`SCENE.orbitClear`), scaled with the planet.
  A moon whose centre is behind another planet's cleared disc is not drawn unless its own planet is selected.
- **Goal 3 as worded already held for a plain re-rank**: a new layout is held while a planet is selected (plan 4's
  rule), so a re-rank never moves a selected planet. What was built: the strip turns when new data changes the
  direction of what is selected (a planet that becomes a star, for one), and a planet selected while the planets
  glide to new ranks is kept in the middle of the strip until the glide ends. The second is proved by tests only:
  the sample is one fixed moment.
- **The order a ticker tries its sides**: right, left, above, below; hidden when none is free. The selected member
  star's own label counts as taken.
- **Where a moved note goes**: no note moves. A moon's name moves instead, right of its moon or else left, and is not
  drawn that frame when it would cover a note, the planet's label or another name. The selected planet's ticker and
  "N bodies" line carry the paper halo.
- **Goal 1's live fault was not seen in a browser**: in the sample data no orbit reaches another planet's globe, so
  before and after look alike there. It is proved by tests.
- **Frame rate**: 60 fps headless at 1600 x 900, 1280 x 720 and 375 x 812, measured during the build.
- **Left for round two**: a moon of an unselected planet can pass over that planet's own ticker; a selected planet's
  moon can pass behind the issuer notes' leader lines, and a moon name can run across them; a ticker can touch a
  selected member star's selection ring; and, older than this round, turning reduced motion on during a glide leaves
  a followed camera target at the mid-glide place. Under reduced motion moons stand still, so what goals 1 and 5
  hide stays hidden, not momentary: a moon behind another planet until its own planet is selected, a blocked moon
  name while its planet stays selected (the panel lists every moon); whether to hide less there is left for round two
  to decide. Tighter orbits and the owner-kept token list stay follow-ups as above.
- **The owner's look (7 Dec 2026)**: the owner ran the build from `main` in a local preview, on the sample data, and
  was happy with it overall; no change was asked for. Goal 1's crossing case and goal 3's selection during a glide are
  not in the sample, so they still rest on tests until the live site carries this round. Round two's design is the
  owner's, from their own and friends' findings.
