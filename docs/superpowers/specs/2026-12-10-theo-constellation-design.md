# A fourth constellation, Theo - NIO: short design record

Date: 10 Dec 2026. Status: approved by the owner on 10 Dec 2026 and built. Site only; ends in tag `site-v14`.

## Intent

A fourth tribute in the sky, beside Solana, CoinGecko and Superteam: this one to a viral meme born in the Solana
ecosystem. Its name is "Theo - NIO" (id `theo`) and its panel line is "a tribute to Theo 'Rat King' Von". The other
three are marks drawn in a few lines; here the goal is different: a visitor should recognise the face.

## Tried and rejected

- **Line drawings placed by hand**, with 24, 45 and 57 points. Each read as a generic face made of polygons, not as
  this one.
- **A line portrait traced along contours.** About 700 line points, most of them without a star. The owner rejected it.
- **Star clouds of 400 to 900 stars.** Shown to the owner side by side; the owner chose 700.

## The approach chosen

A star cloud with no lines. The stars are placed by the brightness of a reference image: more stars where the image
is brighter, with the contrast tuned so the features read, and the neck trimmed slightly. The reference image is not
in the repository and must never be added; the repository holds numbers only, 700 offsets in
`web/src/content/constellations.json`.

## Constraints kept

- Every star is a real tokenized stock, and none is used twice: the 700 are the published star stocks that Solana,
  CoinGecko and Superteam do not already use as stars or reserves.
- No market cap, FDV or other market figure decides who is in or where. The stocks are taken in alphabetical order of
  id. One seat is chosen by hand: NIO sits at the tip of the nose. Twelve reserves follow in the same alphabetical
  order.
- Lines and stars only, no artwork. This one has stars only.
- Which stock sits where means nothing, and "How it works" says so, as before.

## The limit

`MAX_VERTICES` in `web/src/constellations/defs.ts` goes from 24 to 720: a recognisable face needs hundreds of points,
and 720 leaves a little room above 700 without opening the file to anything larger. The limits on lines (48),
reserves (12) and the centre's elevation (60 degrees) are unchanged.

## A crowd

A constellation with more than `SCENE.tickerCrowd` (48) points is a crowd. Only Theo - NIO is one today; the other
three behave as before. The numbers are in `SCENE` in `web/src/scene/legend.ts`.

- **Tickers.** Selected and not zoomed, a crowd shows no tickers beside its stars: no side of a star is free inside
  it. Once it is zoomed in `SCENE.crowdTickersFrom` (1.6) times or more, tickers are placed beside the stars on screen
  wherever a side is free; at the limit nearly every star has one.
- **Zoom.** While a crowd is selected on the wide sky and no planet is selected, the wheel, a trackpad pinch and the
  + and - keys zoom in on it, from the view selecting it gives up to `SCENE.crowdZoomMax` (4) times that, never
  further out. The zoom rule shows it. It is the control a selected planet has (whose limit, `selectZoomMax`, is 2).
- **One star.** Pointing at any star still shows the tip with ticker, issuer and price. A selected star's ticker
  inside a crowd is drawn on a small paper-coloured ground.

Three more rules came out of the independent review before merge:

- How far in a crowd is zoomed is read from the camera's target, not kept beside it, so a turn, a drag or a new aim
  never leaves the zoom rule saying one thing and the view another.
- While a crowd is selected the view tilts up as far as its topmost star, past `tiltLimitDeg`: without that, a third of
  the stars could not be brought on screen at the zoom limit. The limit is raised upward only. Let go, the limit is
  the sky's again, and the camera eases down to it (a second review caught it being cut there in one frame).
- A crowd has no lines to pick it by, so a click anywhere in the box round its vertices selects it. A crowd already
  selected and in view is not turned to again: closing one of its stars' cards leaves the view and the zoom where
  they were. Turned out of view, it is turned to as any constellation is. A selected crowd has no tip of its own.

## Position and extents

Centre at azimuth 180 degrees, directly opposite Solana, so behind the visitor at landing, and elevation 30.5 degrees.
About 17 degrees wide and 16.5 high, from about 22.3 to 38.8 degrees of elevation: bigger than the other three, which
each fit in 12 by 9 degrees. The compass strip, which is drawn from the data, gains a fourth gold mark.

## What it costs

- The sample has 1,010 star stocks. The first three constellations claim 62 as stars or reserves, which leaves 948
  free. Theo - NIO seats 700 of them (and names 12 more as reserves), so 266 stay loose in the rest of the sky (the 248 not named by any constellation, and the 18 named only as reserves).
- Its panel is a table of 700 rows.

## Non-goals

- The Solana, CoinGecko and Superteam constellations are unchanged: shapes, places, stocks and behaviour.
- No recorder, publisher or stack change. Nothing new is published or fetched.
- No artwork or image in the repository, and no zoom in the sky strip on a small screen.
