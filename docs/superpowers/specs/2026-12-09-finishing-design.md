# Finishing: submission, domain and video

Date: 9 December 2026. Status: **approved by the owner on 9 December 2026; built on 9 December 2026 (pull requests 146 to 151) except Task 7, the README's links and screenshots, which waits for the owner's word**. What was built differently is listed in "As built" at the end.

SOLarSystem is live and feature-complete (the live site is `site-v13`, a small fix after `site-v12`; the server runs `recorder-v8`). This document plans what is left before the hackathon closes: the submission, a domain, and a demo video that opens like a commercial. It adds no feature to the public site.

## 1. Why, and what counts as done

The work is judged by people who open three things first: the video, the live link and the README. All three must be accurate, easy to follow and consistent with each other.

Done means:

- The project is submitted to the **Analytics, Data & Media** track as **SOLarSystem**, with the owner's X handle `NimoDreams`, before 15 December 2026, 23:59 UTC. The owner aims to be finished on 13 December.
- The live site answers on a sub-domain of a domain the owner bought, over HTTPS, and the address is public only because the owner said so.
- The README matches what is running and has every part the rules ask for.
- A video of at most 3 minutes is posted on the owner's X account and viewable by anyone with the link.

### Goals

1. A submission that meets every listed requirement, with nothing left to chance on the last day.
2. A domain the owner can reuse for other projects, with this project on a sub-domain.
3. A video with an idealized, entertaining intro that leads into the real site.

### Not goals

- New features or visual changes in the public site.
- Cleaning up the runbook's size (noted by the owner as not a priority).
- Automating DNS or certificates in code.

### What would make this a failure

- Anything personal or secret reaching the public repository: the domain before the owner declares it public, a certificate identifier, an account id, the CloudFront address, a local path, a logo file.
- An invented figure or an unlabelled reconstruction in the video, README or site.
- A video the judges cannot open, or one longer than 3 minutes.
- A deploy that removes the domain or disturbs the recorder.

## 2. Rules that bind every step

These are the owner's standing rules. They apply to every task a builder takes from this document.

- The repository is public. No API keys, real names, emails, home-folder paths, AWS account ids, instance ids, IP addresses, bucket names or the real CloudFront address, in files, commit messages, branch names or pull requests. Run `npm run check:sensitive` before every commit.
- The domain is not written anywhere in the repository until the owner says it is public. Until then documents use `<domain>` and `solarsystem.<domain>`. The builder may open the site at the private address to check, measure and record it; the rule is about what is written down.
- The git identity is a GitHub no-reply address. Check it; never change it.
- Work only inside the repository folder. Never read `../.env`.
- No trades, no fabricated data, no invented figures.
- No logo artwork is added to the repository. Logos in the video are covered in section 7.4.
- Node 24: `source ~/.nvm/nvm.sh && nvm use` at the start of every shell.
- Never force-push or rewrite pushed history.
- Every change, this document included, goes through a pull request with CI and an independent review. If anything is merged without one, the owner is told plainly.
- The owner buys the domain and makes every DNS and AWS change. The builder never buys anything, never runs `aws` or `cdk deploy`, and never holds credentials.

## 3. What the hackathon asks for

Source: the "What to submit" part of the Superteam Earn listings for the CoinGecko "Long Tail" hackathon, which is the same text on each track. The owner has confirmed the deadline and that the hub page adds nothing further.

A submission contains:

1. A link to the live app.
2. A public GitHub repository.
3. A demo video of up to 3 minutes on YouTube, Loom or X, viewable by anyone with the link.
4. A README with: setup steps; a `.env.example` with no real keys; a short section "How Coingecko API is used"; a section "How Solana is used"; two to four screenshots or GIFs; and, for a project that existed before, what was built from 1 December.
5. CoinGecko data attributed wherever it is shown.

Judging looks at usefulness, CoinGecko data at work, execution, Solana integration, and design and demo ("clear 3-minute story"). The Analytics track asks whether the insight is original and accurate and whether people would share it. Entries with no working build, a re-skinned Builder Kit recipe, leaked keys or fabricated results are not considered.

Dates: submissions close 15 December 2026, 23:59 UTC; winners 22 December; API access ends 31 December.

## 4. Approaches considered

### 4.1 Where to register the domain

- **Route 53 (chosen by the owner).** Everything stays in AWS, which the owner uses for other projects. Certificate validation is one click.
- Cloudflare Registrar: usually the cheapest renewals, but a second provider to manage.
- Other registrars: no advantage here.

### 4.2 How to build the intro

- **A. Its own scene beside the app (chosen by the owner).** A development-only page draws the commercial world in colour and hands over to the site's real drawing code for the last shots. No new dependencies.
- B. A "commercial mode" inside the real scene: most continuity, but it changes product code days before the freeze and the atlas drawing code would fight a colourful look.
- C. Remotion, a toolkit for video in code: handles sound and joining, but it is a large new dependency with its own browser download and licence, and the real drawing code is harder to bring inside it.

### 4.3 How to record the demo part

The live site cannot be stepped frame by frame, so it is recorded in real time. Three routes, tried in this order:

1. **The assistant drives the in-app browser while the Mac's screen recorder records that window.** No install. Unknowns: the pauses between the assistant's clicks are uneven, and no mouse pointer is drawn. A five-minute trial decides whether the result is usable; uneven pauses can be trimmed in the join.
2. **The owner clicks through a timed cue sheet while the Mac records.** No install; the fallback.
3. **Playwright, a scripted browser.** Only with the owner's yes, because it is a new development dependency that downloads a browser.

## 5. The submission checklist

| Item | State today | Who | By |
|---|---|---|---|
| Live app | Running on the CloudFront address | exists | — |
| Public repository | Exists | exists | — |
| `.env.example` | Exists with the API key only; the code also reads six `SOLARSYSTEM_*` variables, which are added with safe example values | builder | 10 Dec |
| README accuracy | Stale: says "factories", stops at `site-v7` | builder | 10 Dec |
| README "How Coingecko API is used" | Missing under that name; the endpoint list exists | builder | 10 Dec |
| README "How Solana is used" | Missing | builder | 10 Dec |
| README built-during-hackathon note | Missing | builder | 10 Dec |
| Domain bought, certificate issued | Not started | owner | 10 Dec |
| Stack accepts a domain | Not built | builder | 10 Dec |
| Domain deployed and checked | Not started | owner | 11 Dec |
| README screenshots (three) | None in the repository | builder captures, owner approves | 11 Dec |
| Intro, first cut | Not built | builder | 11 Dec |
| Intro corrections and narrator choice | — | owner reviews | 12 Dec |
| Demo recording and owner's voice | — | owner, with the builder | 12 Dec |
| Final video file | — | builder joins, owner approves | 12 Dec |
| Owner declares the domain public | — | owner | 13 Dec |
| README live link and video link | Waits on the line above | builder | 13 Dec |
| Video posted on X | — | owner | 13 Dec |
| Earn form submitted | — | owner | 13 Dec |
| Open the submission's links in a private window | — | owner | 13 Dec |

14 and 15 December are kept free for anything that slips.

Things only the owner can do: buy the domain; request the certificate; create DNS records; run the deploy; say when the domain is public; download each logo; pick the music; record the voice; post on X; submit the form.

### 5.1 The README

Two pull requests.

**First (10 Dec), text only:**

- Opening paragraph rewritten to what the site is now: launches leave **launchpads**, the four planet rows, moons, the belt, dust, replay, constellations, search, tables.
- Releases brought up to `recorder-v8` and `site-v13`. The owner has confirmed `site-v13` is the release uploaded to the live site.
- "How Coingecko API is used": a short section with exactly that heading, above the existing endpoint list. It says which endpoints feed which part of the picture and how often they are called. Figures come from the code and the design document, not from memory.
- "How Solana is used": what is read from Solana through CoinGecko's onchain data (tokenized-stock tokens, their pools, the memecoins paired with them, launchpad origin, holders and authorities). It says plainly that the project reads chain data and sends no transactions.
- "Built during the hackathon": the first commit date and that all of it was built in the hackathon window. The builder takes the date from `git log`.
- Setup steps checked by following them on a clean checkout.
- The "not affiliated with or endorsed by" line stays.

**Second (13 Dec), after the owner says the domain is public:**

- The live link and the video link at the top.
- Three screenshots in `docs/images/`: the system view; Nvidia's planet view with a moon card open; the replay of a launch burst. Page content only, no browser frame, 1600×900. Each shows the CoinGecko attribution the page already carries. Taken from the live site, never edited.

## 6. The domain

### 6.1 What the owner decides and buys

- A name based on "NimoDreams", ending chosen by the owner after browsing prices. Before paying, check two things on the ending: the **renewal price**, and that the ending supports **privacy protection** (some endings publish the buyer's name and address; avoid those).
- Register it in the AWS account that hosts the site, signed in as the everyday administrator user, not as root.
- Turn on privacy protection and auto-renew. Answer the verification email from the registry, or the domain is suspended after about two weeks.
- Route 53 creates a hosted zone for the domain automatically. It carries a small monthly charge.

### 6.2 Steps, in order

The builder writes these in full as a new runbook section, in the runbook's style: every step says where to click, what to type and what to expect. In outline:

1. **Register the domain** in Route 53. Expect an email, then status "Registered" within minutes to hours.
2. **Request a certificate** in Certificate Manager, in the **us-east-1** region (CloudFront reads certificates only from there), for `solarsystem.<domain>`, with DNS validation. Press "Create records in Route 53". Expect "Issued" within minutes.
3. **Keep the certificate's identifier out of the repository.** It contains the account id. It goes in a file under `.superpowers/`, which `.gitignore` covers. (`owner-notes.local.md` is kept out of git only by this machine's own exclude list.)
4. **Preview the change.** From `infra/`, at the release that contains the change in 6.3, run `npx cdk diff` with **the same `recorderRef` and `amiId` as the last deploy** plus the two new values. A different `recorderRef` or `amiId` changes the server, so the owner looks up what was last used before starting.
   - `amiId` is the server's machine image. The stack asks for it on every deploy, even one that only touches the site's address. The owner has used one value throughout the project; the same one is passed again.
   - `recorderRef`: the owner believes the last deploy used `recorder-v8`. The runbook says the server's code is updated on the server, not by a deploy, so the value last given to a deploy may be older (the runbook's last written deploy command names `recorder-v4`). The preview settles it: try `recorder-v8`; if the preview lists the server, run it again with the older value. The value in force can also be read in the CloudFormation console. Deploy only with the value whose preview lists the distribution alone. Expect changes to the distribution only: an alternate name, the certificate, the security policy. If the server or the bucket appears in the list, stop.
5. **Deploy** with the same values. Expect `UPDATE_COMPLETE` after several minutes.
6. **Create two DNS records** in the hosted zone for `solarsystem.<domain>`: type A and type AAAA, both "Alias" to the CloudFront distribution.
7. **Check.** `https://solarsystem.<domain>` shows the site with a padlock; the data loads (figures appear, the "last updated" time is current); the old CloudFront address still works.

**A trap the runbook must state in bold:** from then on, every `cdk deploy` must carry the two new values. A deploy without them takes the domain off the distribution.

### 6.3 The change in `infra/`

One small pull request.

- Two optional context values, passed with `-c` like `recorderRef` and `amiId`: the sub-domain name and the certificate's identifier. The builder names them. Neither value is ever committed; `infra/cdk.json` stays empty.
- Both given: the distribution gets the alternate name, the certificate, and a minimum protocol of TLS 1.2. Neither given: the distribution is exactly as today, and the existing test that asserts no alternate name and no certificate stays as that case. Only one given: the stack fails with a clear message.
- The stack does not create DNS records. It stays free of account and region settings, and the owner makes the two records by hand (step 6).
- The `SiteUrl` output is left alone: the runbook's upload steps test it against the CloudFront address. A new output shows the sub-domain address when one is set, and the test that pins the list of outputs is updated.
- The certificate value may be passed as its short id, with the stack building the full identifier, so that no account id is typed on the command line. Test values must be plainly fake and must pass `npm run check:sensitive`.
- The runbook's and the design's "no custom domain" lines are corrected in the same pull request.
- Tests in `infra/test/stack.test.ts` for the three cases.
- No change to the Content Security Policy in the stack or in `web/vite.config.ts`: every source in it is `'self'` or CoinGecko's image hosts.
- No change to the web app: it reads data from the relative path `data/v1/`, which follows whatever address the page was opened on.

### 6.4 After the domain is live

- **Load time.** The design's load-time target was never measured over the public address. Once the sub-domain works, the builder measures it by the design's method (three runs, cold cache, 1600×900, navigation to first sky frame) and reports the numbers to the owner. Neither the README nor the video says anything about speed unless that measurement backs it.
- The domain stays out of the repository until the owner says it is public.

## 7. The video

### 7.1 Shape

One file, at most 3:00, 1920×1080, 30 frames a second, posted on X. The owner's account has Premium, which allows videos far longer than X's standard 2 minutes 20 seconds ([X help](https://help.x.com/en/using-x/premium-longer-videos)).

| Time | Part | Voice |
|---|---|---|
| 0:00–0:27 | Intro: the commercial | generated narrator |
| 0:27–0:47 | The landing view: what the picture means | owner |
| 0:47–1:12 | Nvidia and Super Inu's moon card | owner |
| 1:12–1:47 | Replay: the Berkshire Hathaway launch burst of 1 December | owner |
| 1:47–2:12 | Replay: the Poopcoin promotion of 5 December, caught live | owner |
| 2:12–2:32 | Tables, a constellation, search | owner |
| 2:32–2:52 | How it is built; repository; "Data by CoinGecko"; the address (this last card is added only after the owner says the domain is public) | owner |

Eight seconds are left spare.

### 7.2 The intro, shot by shot

The intro is an idealized rendering, in colour, with each launchpad's logo. It is meant to entertain. It does not look like the site until the hand-over, and the owner has accepted that.

| Seconds | Picture | Narrator |
|---|---|---|
| 0–9 | A slow, continuous zoom-out. The view cuts between four launchpads, about two seconds each: pump.fun, StonkFun, Meteora, Raydium. Each pad has its own colour and carries its logo as a sign. | "In a world… where anyone can launch a coin before breakfast…" |
| 9–13 | Four columns side by side, one pad in each. Each fires a rocket. | "…they leave the pad around the clock." |
| 13–19 | The columns fall away and the view follows the Raydium rocket upward, with Super Inu's own image, round and a little see-through, just above its nose for the first seconds. Caption, small and italic: "Super Inu · 21 Sep 2026". As it climbs, the colour drains to the site's ink and paper, finishing as the shot ends. | "Almost none are heard from again." |
| 19–23 | The rocket's gold trace arcs into Nvidia's asteroid belt and runs round it. This is still the intro's own drawing, made to look like the site's. No words are on screen. | "This one is still up there." |
| 23–27 | The belt cross-fades, still moving, into the site's real drawing code, showing Nvidia with Super Inu as a moon where the belt drew it, then zooms out to the real sky of the landing view, without the site's panels. Title: "SOLarSystem", from half way. | "This is the story of where they went." |

Rules for this part:

- **The followed launch is a labelled reconstruction.** Super Inu's first pool was created on 21 September 2026 at 15:45 UTC on Raydium, by CoinGecko's pool creation time. Recording began in December, so the recorder saw neither the launch nor the move to moon. A small caption during seconds 13–19 reads: "Launch drawn from CoinGecko's pool creation time. Live recording began in December."
- **No promotion moment is shown.** The cut from the belt to the real sky passes over it, with no date or figure for when it became a moon.
- **The columns are illustrative.** Their rockets carry no token names and no figures.
- **The narration states no number.** "Around the clock" replaces any count of daily launches, because no such count is recorded.
- **Raydium is the pad** because the record gives Raydium as where the pool is; it does not say the coin came through a launchpad product. On the site, Raydium's launchpad is "Raydium LaunchLab", and a coin whose origin is plain `raydium` gets no flight there. So the flight is drawn by the intro, never forced into the site's real code.
- **The real drawing code shows only real states.** It appears after the belt, fed with published data in which Super Inu is a moon.
- **The last shot is the sky alone.** The frame saver captures the sky's canvases, not the site's panels (compass, scrubber, "New arrivals"). The full interface first appears when the demo recording begins.
- Before recording, the owner confirms on the live site that Super Inu is still a moon of Nvidia. If it is not, the builder and owner pick another current moon and the caption changes to its recorded facts.

The narration is a draft; the owner corrects the words.

### 7.3 How the intro is made

- **A development-only page** under `web/` but outside `web/src/`, served by the development server and absent from the site build. An existing test lets only `SkyView.tsx` import the drawing code; the builder extends that rule to the intro page and nothing else. A test asserts that the built site contains no part of it.
- **Two halves on one timeline.** The first draws the commercial world itself. The second uses the site's real drawing code with a scripted camera, fed with real published data: the sample already in `web/sample/`, captured on 6 December, in which Super Inu is a moon of Nvidia. A fresher capture would need a copy of the server's database from the owner and is not required.
- **A fixed clock.** The page draws frame *n* from *n* alone, so every render is identical. The drawing code already takes its camera and its time from outside. Known details: three stacked canvases are combined per frame; the frame is read in the same task it is drawn; fonts are loaded before frame 0; frames run in order.
- **One layout size.** The intro is drawn at the 1600×900 layout and saved at 1920×1080, the same layout the demo is recorded at, so the cut between them does not jump.
- **Frames are saved by the development server.** The page, opened with a recording switch, sends each frame to a development-only endpoint, which writes it to a folder git ignores. The existing `web/scripts/sample-data-plugin.ts` is the pattern.
- **A join script** uses ffmpeg, already on the Mac, to turn frames into video and to lay the narrator, music and sounds over it. The same script later joins the intro, the demo recording and the owner's voice into the final file.
- **Everything the video needs that is not code lives in `.superpowers/video/`,** which git already ignores: logos, audio, frames, recordings, finished files.
- **Timing follows the audio.** Shot lengths are read from one small timing file, so re-fitting the picture to a new narrator take is a re-run.

The builder decides the drawing technique, file layout and names.

### 7.4 Logos, colours, sound

- **Logos.** The owner has decided to use the four launchpads' logos in the video, and to honour any request to take the video down. Each logo is downloaded by the owner from that launchpad's own site into `.superpowers/video/logos/`. It is shown unaltered, as a sign on its pad. Raydium publishes a [brand kit](https://docs.raydium.io/resources/brand-kit); pump.fun publishes [trademark guidelines](https://intercom.help/pumpfun-web/en/articles/11397991-trademark-guidelines); no published rules were found for StonkFun or Meteora.
- **No logo enters the repository.** When a logo file is absent, the scene draws the launchpad's name in lettering, so the code runs and is tested without any logo.
- **No CoinGecko, Solana or Superteam mark** is added to the video or README beyond what the site already shows. If that changes, the owner is asked first.
- **Colours.** Each pad's colour is taken from that launchpad's own site. The builder proposes the four; the owner approves them at the first review.
- **The narrator.** First take: the Mac's built-in speech, lowered and shaped with ffmpeg. The owner judges it. If it falls short, the owner generates the same lines in ElevenLabs with a stock voice (not a copy of a real person's voice) and drops the file in the folder.
- **Music.** The owner picks a track and puts the file in the folder. Launch sounds are made by the builder with ffmpeg.
- **The description** of the X post carries "Data by CoinGecko" and the "not affiliated with or endorsed by" line.

### 7.5 The demo part

The storyboard in `docs/demo-script.md` is rewritten to the table in 7.1 as part of this work. It keeps its existing facts and adds nothing unrecorded. For each step it gives the clicks, the seconds, and a draft of the owner's words, which the owner rewrites in their own voice.

Recorded on the live site at its new address, in a 1600×900 window with "reduce motion" off, and scaled to 1920×1080 in the join. The address bar stays out of the picture.

What the live data must show at recording time:

| Step | Needs | If it is not so |
|---|---|---|
| Landing view | A launch arriving while the shot runs | Wait for one; arrivals are frequent. Otherwise show the "New arrivals" list instead. |
| Super Inu's card | Super Inu still a moon | Another current moon (see 7.2). |
| Berkshire burst | The 30-day ruler still reaching 1 December | It does until 31 December. |
| Poopcoin promotion | The step at 5 December, 16:00 UTC in replay | Recorded; no risk seen. |

The owner records the voice afterwards while watching the picture, in short takes, one per row of 7.1.

Items left for the owner's eye after plan 12 (asteroids drawn on a moon, the 1100-pixel threshold, the hint's place, the view easing left for a memecoin card, how market cap and FDV read) are looked at by the owner during the demo trial, since the demo passes through each of them. Anything the owner dislikes is either avoided in the recording or raised as its own small change; it is not fixed inside this work.

## 8. Order of work

Each line that changes the repository is its own pull request with CI and an independent review.

1. This document, by pull request once approved.
2. README, text only (5.1, first).
3. `infra/` domain values, tests, and the new runbook section (6.2, 6.3).
4. The intro page, frame saving, join script, rewritten `docs/demo-script.md` (7.3, 7.5).
5. README links and screenshots, after the owner says the domain is public (5.1, second).

Steps 2, 3 and 4 do not depend on each other. Step 3 comes first in the owner's day, because the domain should be live before the demo is recorded.

No new site or recorder release is expected. If the `infra/` change needs a release tag for the deploy, the builder says which.

## 9. Left to the builder

- Names of the two context values and of the new stack output.
- The intro page's drawing technique, layout and file names; the pad artwork and motion.
- The join script's shape and the sound design.
- The exact wording of the README sections and the runbook section.
- The timings inside each shot, within the totals in 7.1 and 7.2.

## 10. Calls made by the writer, for the owner to check

These were not said by the owner in so many words.

- Sub-domain `solarsystem.<domain>`.
- DNS records made by hand, not by the stack.
- Four launchpads in the intro, with Raydium last; LetsBonk left out. (The site and README name five.)
- The flight into the belt is the intro's own drawing; the site's real code appears only after it, and the last shot is the sky without panels.
- The intro's real half uses the 6 December sample, not a fresh capture.
- `SiteUrl` is left alone and the sub-domain gets its own output.
- "Around the clock" in place of any launch count.
- Three screenshots, and which three.
- The demo recording routes in the order of 4.3.
- Load time measured after the domain is live, and no speed claim without it.
- The plan-12 items handled as in 7.5.

## As built

What the build did differently from the design above, as of pull requests 146 to 151.

- **The certificate is passed as its short id.** The value is `siteCertId`, the 36 characters after `certificate/`; the stack builds the full identifier with its own account, so no account id is typed (6.3).
- **The deploy for the domain is done from `main`, not from a release tag.** Only the site's address changes; the server's code is not touched (runbook section 25.4).
- **The belt shot uses the site's night-blue paper and cream ink** (7.2), with one gold for the trace.
- **The pad colours are proposals.** They were chosen from general knowledge of each launchpad's look, without looking at the launchpads' sites; the owner approves or corrects them (7.4).
- **Three additions in the reveal.** The scripted camera keeps down the edge veil the site raises while a visitor turns the sky. Nvidia is framed where the belt shot drew its planet, so the cut does not jump. A soft veil of the sky's dark paper sits behind the title, so it reads over the planets.
- **A second recording of the frames is refused until `frames/` is emptied by hand.** The development server writes each frame once and answers 409 to a frame already saved (`scripts/video/README.md`, step 0).
- **Sounds.** Besides the launches and the rumble there is a third file, `tone.wav`, a soft tone under the belt and the reveal. In the final cut the music carries on across the cut from the level it had at the end of the intro, then eases down over two seconds to a lower level under the demo and the owner's voice.
- **The stand-in narrator** is the first installed voice from the list in `scripts/video/ffmpeg-args.mjs`; on the owner's Mac that is the Mac's "Daniel" voice, lowered 3.5 semitones with ffmpeg (7.4).
- **Part 5 of the demo drops the old storyboard's `poop` filter** and the click into Poopcoin's card, to fit its 20 seconds. Poopcoin stays in part 4.
- **On 10 Dec 2026, at the owner's request, the time-skip words ("September → December") were removed and the belt flight kept** (7.2); in the same round the coin caption became smaller and italic, and Super Inu's own image rides above the rocket early in the climb, read from `.superpowers/video/logos/super-inu.png` like the pad logos and never entering the repository.

**Left for the owner's eye.** These are judgements of the picture and sound, not faults; the owner decides on them at the first review:

- The cut from the pads to the columns passes through black: the columns drop in over a near-black ground.
- The Raydium logo stays in full colour while the rest of the picture drains to ink and paper, because a logo is shown unaltered.
- The title sits over planets on the last frame.
- The coin caption's italic is the browser's slant of Bodoni Moda, because the site bundles no italic of that face; the ring round Super Inu's image is Raydium's violet.
- The four pad colours.
- The stand-in narrator's voice.
- Part 3's draft words are tight for their seconds.
