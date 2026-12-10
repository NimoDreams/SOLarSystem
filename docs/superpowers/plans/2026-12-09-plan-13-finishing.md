# Plan 13: Finishing (submission, domain, video): Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The README is accurate and complete for the hackathon, the stack can serve the site on the owner's sub-domain, and a three-minute video exists whose first 27 seconds are a coded, idealized intro that hands over to the real site.

**Architecture:** Seven tasks. Task 1 is documents: the README's text and `.env.example`. Task 2 is the only `infra/` change: two optional deploy-time values. Tasks 3 and 4 are the intro, a development-only page in `web/intro/` that draws frame *n* from *n* alone and sends each frame to the development server. Task 5 is the scripts that make the narrator's stand-in, the sounds and the final file with ffmpeg. Task 6 rewrites the demo storyboard as a cue sheet. Task 7 is the README's links and screenshots, which waits for the owner's word. A last section lists what the owner does and when.

**Tech Stack:** TypeScript, Node 24, Vite (development server only for the intro), three.js through the site's existing renderer, 2D canvas, AWS CDK, vitest, ffmpeg and macOS `say` (both already on the Mac).

**Spec:** `docs/superpowers/specs/2026-12-09-finishing-design.md` (approved 9 Dec 2026). Its section numbers are used below as "design 5.1" and so on.

## Global Constraints

- The repository is public: no API keys, real names, emails, `/Users/` paths, AWS account ids, instance ids, IP addresses, bucket names or the real CloudFront address in files, commit messages, branch names, pull requests or fixtures. Run `npm run check:sensitive` before every commit. Never change the repo's git identity (a GitHub no-reply address).
- The owner's domain is never written in the repository until the owner says it is public. Use `<domain>` and `solarsystem.<domain>`. Tests use `solarsystem.example.com`.
- Work only inside the repository folder. Do not read `../.env`. Nothing from `../` is copied in.
- Never run `aws`, `cdk deploy` or `cdk diff`. Never buy anything. Never hold credentials.
- No trades, no fabricated data, no invented figures, in the site, the documents, the intro or the scripts.
- No logo file is added to the repository. Logos, audio, frames, recordings and finished video live only under `.superpowers/video/`, which `.gitignore` covers.
- Nothing in `web/src/`, `shared/`, `recorder/` or the published file shapes changes. No task changes what `npm run build` puts in `web/dist/`.
- The built site passes the live Content-Security-Policy unchanged; the policy in `infra/lib/solarsystem-stack.ts` and `web/vite.config.ts` is not edited.
- Node 24: run `source ~/.nvm/nvm.sh && nvm use` at the start of every shell.
- No raw control, bidi or zero-width characters in files; use `\u` escapes.
- Never force-push; never rewrite pushed history. Implementers commit and never push.
- Each task is its own branch and pull request, with CI and an independent review before merge. If anything is merged without one, the owner is told plainly.
- No new dependency in any `package.json`.
- Feature freeze is 13 Dec 2026: Tasks 1 to 6 are merged before that day. Task 7 is documents only and may land on it.

## Exact values

| Name | Value |
|---|---|
| Context value: sub-domain | `siteDomain` |
| Context value: certificate | `siteCertId`, the certificate's short id (36 characters, the part after `certificate/`) |
| New stack output | `SiteDomainUrl` |
| Security policy with a domain | `TLSv1.2_2021`, SNI only |
| Intro length | 27 s at 30 frames a second: 810 frames |
| Intro layout / saved size | 1600 x 900 css px, device pixel ratio 1.2: 1920 x 1080 px |
| Shots (id, start s, end s) | `pads` 0-9, `columns` 9-13, `climb` 13-19, `belt` 19-23, `reveal` 23-27 |
| Pads, in order | `pump-fun` "pump.fun", `stonkfun` "StonkFun", `meteora-dbc` "Meteora", `raydium` "Raydium" |
| Followed coin | Super Inu, mint `DEW9dSN6QpWyNthphCpMmAbZP1Q4cEKR9xQXAri98WDP`, planet `nvidia` |
| Caption A (13-19 s) | `Super Inu · 21 Sep 2026` |
| Caption B (13-23 s) | `Launch drawn from CoinGecko's pool creation time. Live recording began in December.` |
| Time skip words | `September → December` |
| Title (23-27 s) | `SOLarSystem` |
| Narration, one line per shot | `In a world… where anyone can launch a coin before breakfast…` / `…they leave the pad around the clock.` / `Almost none are heard from again.` / `This one is still up there.` / `This is the story of where they went.` |
| Video folder | `.superpowers/video/` with `logos/`, `audio/`, `frames/`, `takes/`, `out/` |
| Logo file names | `logos/pump-fun.png`, `logos/stonkfun.png`, `logos/meteora-dbc.png`, `logos/raydium.png` (`.svg` also accepted) |
| Final file | `.superpowers/video/out/solarsystem-demo.mp4`, 1920 x 1080, 30 fps, H.264, AAC, at most 180 s |

## Review Focus

1. A deploy with only one of `siteDomain` and `siteCertId`, or with a domain in capitals, with a trailing dot, with a scheme, or a certificate value that is a full ARN: the stack throws naming the value, and nothing is synthesized. (Task 2)
2. A deploy with neither value: the template is identical to today's, so an owner who forgets the values sees the domain leave in the preview, not a broken stack. The runbook says this in bold. (Task 2)
3. A logo file that is missing, empty, not an image, or named with `..`: the pad shows its name in lettering, the page still renders all 810 frames, and the server reads nothing outside `logos/`. (Tasks 3 and 4)
4. A frame posted out of range, twice, with a non-numeric index, larger than a frame can be, or by a page that is not the development server's own: written at most once to `frames/`, never elsewhere, and refused otherwise. (Task 4)
5. A narrator take longer or shorter than its shot, or absent: the join reports the overrun in seconds and stops, or runs silent for that line; it never cuts a word and never passes 180 s. (Task 5)
6. Super Inu absent from the sample or no longer a moon in it: the intro page stops with a message naming the mint, and draws no moon that is not in the data. (Task 4)
7. A build of the site after Task 4: no file in `web/dist/` holds any part of the intro. (Task 4)

---

### Task 1: README text and `.env.example`

**Files:**
- Modify: `README.md`
- Modify: `.env.example`
- Add (already written, uncommitted): `docs/superpowers/specs/2026-12-09-finishing-design.md`, `docs/superpowers/plans/2026-12-09-plan-13-finishing.md`
- Test: `scripts/readme.test.mjs` (new)

**Interfaces:**
- Produces: README headings Task 7 adds under. Exactly these second-level headings, in this order after the intro paragraph: `## How Coingecko API is used`, `## How Solana is used`, `## Built during the hackathon`, then the existing sections.

- [ ] **Step 1: Write the failing test** `scripts/readme.test.mjs`

```js
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const envExample = readFileSync(new URL('../.env.example', import.meta.url), 'utf8');
describe('README', () => {
  it('has the sections the hackathon asks for, by their exact names', () => {
    for (const h of ['## How Coingecko API is used', '## How Solana is used', '## Built during the hackathon']) expect(readme).toContain(`\n${h}\n`);
  });
  it('names the releases that are live and says launchpads, not factories', () => {
    expect(readme).toContain('site-v13');
    expect(readme).toContain('recorder-v8');
    expect(readme.replace(/`[^`]*`/g, '')).not.toMatch(/factor(y|ies)/i); // file names in code spans may keep the old word
  });
  it('keeps the attribution and the not-affiliated line', () => {
    expect(readme).toContain('Data by CoinGecko');
    expect(readme).toMatch(/not affiliated with or endorsed by/i);
  });
  it('names every launchpad the code knows', () => {
    for (const n of ['pump.fun', 'StonkFun', 'LetsBonk', 'Raydium LaunchLab', 'Meteora']) expect(readme).toContain(n);
  });
});
describe('.env.example', () => {
  it('lists every variable the code reads, each with an empty or plainly example value', () => {
    for (const v of ['COINGECKO_API_KEY', 'SOLARSYSTEM_DB', 'SOLARSYSTEM_PUBLISHER_DB', 'SOLARSYSTEM_DAILY_CAP', 'SOLARSYSTEM_PUBLISH_DIR', 'SOLARSYSTEM_PUBLISH_BUCKET', 'SOLARSYSTEM_RESUME']) expect(envExample).toMatch(new RegExp(`^#? ?${v}=`, 'm'));
    expect(envExample).not.toMatch(/CG-[A-Za-z0-9]{10,}/);
  });
});
```

- [ ] **Step 2: Run it and see it fail.** `npx vitest run scripts/readme.test.mjs`. Expected: FAIL on the three headings, `site-v13` and "factories".

- [ ] **Step 3: Rewrite the README's text (design 5.1, first).** Rules for the words:
  - Every figure and every endpoint comes from the code or the design document. `recorder/src/` names the endpoints and how often each is called; `shared/src/factories.ts` names the launchpads; `meta.rules` in the published files names the thresholds. Quote none from memory.
  - "How Coingecko API is used": at most 12 lines, above the existing endpoint list, saying which endpoint feeds which part of the picture.
  - "How Solana is used": what is read from Solana through CoinGecko's onchain data, and the sentence "SOLarSystem reads chain data and sends no transactions."
  - "Built during the hackathon": the first commit's date from `git log --reverse --format=%ad --date=short | head -1` and the sentence that everything was built in the hackathon window.
  - Follow the setup steps yourself on a clean clone inside the scratch area of the repository's ignored `.superpowers/` folder; correct any step that fails.
  - No live link, no video link, no screenshots: Task 7 adds them.

- [ ] **Step 4: Extend `.env.example`.** One line per variable in the test, commented out except `COINGECKO_API_KEY=`, each with a one-line note of what it is for, taken from where the code reads it. `SOLARSYSTEM_ENV_FILE` and `SOLARSYSTEM_UPDATE_REEXEC` are the server's own and are not listed; say so in a comment.

- [ ] **Step 5: Run the tests.** `npx vitest run scripts/readme.test.mjs` PASS; `npm test` PASS; `npm run check:sensitive` prints `0 findings`.

- [ ] **Step 6: Commit.** `docs: README matches site-v13; hackathon sections; finishing design and plan (plan 13, task 1)`

---

### Task 2: The stack accepts a sub-domain

**Files:**
- Modify: `infra/lib/solarsystem-stack.ts`
- Modify: `infra/test/stack.test.ts`
- Modify: `docs/runbook.md` (new section 25; the "No custom domain" line near line 42)
- Modify: `docs/superpowers/specs/2026-12-03-solarsystem-design.md` (section 8.4's "no custom domain" line; a "Changes since approval" entry)

**Interfaces:**
- Produces: context values `siteDomain` and `siteCertId`; output `SiteDomainUrl`. The owner's deploy command becomes `npx cdk deploy -c recorderRef=<tag> -c amiId=<ami-id> -c siteDomain=solarsystem.<domain> -c siteCertId=<certificate-id>`.

- [ ] **Step 1: Write the failing tests** in `infra/test/stack.test.ts`, a new `describe('site domain', ...)`:

```ts
const DOMAIN = 'solarsystem.example.com';
const CERT = '00000000-0000-4000-8000-00000000000a';
const withDomain = () => template(base({ siteDomain: DOMAIN, siteCertId: CERT }));
const cfgOf = (t: Template) => (Object.values(t.findResources('AWS::CloudFront::Distribution'))[0] as Json).Properties.DistributionConfig as Json;

it('with both values: the alias, the certificate in us-east-1, TLS 1.2, SNI only', () => {
  const c = cfgOf(withDomain());
  expect(c.Aliases).toEqual([DOMAIN]);
  expect(c.ViewerCertificate.MinimumProtocolVersion).toBe('TLSv1.2_2021');
  expect(c.ViewerCertificate.SslSupportMethod).toBe('sni-only');
  const arn = JSON.stringify(c.ViewerCertificate.AcmCertificateArn);
  expect(arn).toContain(':acm:us-east-1:');
  expect(arn).toContain(`certificate/${CERT}`);
  expect(arn).toContain('AWS::AccountId'); // the account comes from the stack, never from the command line
});
it('with both values: SiteUrl is still the CloudFront address and SiteDomainUrl is the sub-domain', () => {
  const outputs = withDomain().toJSON().Outputs as Json;
  expect(Object.keys(outputs).sort()).toEqual(['AlarmTopicArn', 'BucketName', 'DistributionId', 'InstanceId', 'SiteDomainUrl', 'SiteUrl']);
  expect(JSON.stringify(outputs.SiteUrl)).toMatch(/https:\/\/.*DomainName/);
  expect(outputs.SiteDomainUrl.Value).toBe(`https://${DOMAIN}`);
});
it('with both values: nothing but the distribution and the outputs differs', () => {
  const a = template().toJSON() as Json;
  const b = withDomain().toJSON() as Json;
  for (const [id, res] of Object.entries(a.Resources as Json)) if ((res as Json).Type !== 'AWS::CloudFront::Distribution') expect(b.Resources[id], id).toEqual(res);
  expect(Object.keys(b.Resources).sort()).toEqual(Object.keys(a.Resources).sort());
});
it('with neither value: no alias, no certificate, no extra output', () => {
  const t = template();
  expect(cfgOf(t).Aliases).toBeUndefined();
  expect(cfgOf(t).ViewerCertificate).toBeUndefined();
  expect(Object.keys(t.toJSON().Outputs as Json)).not.toContain('SiteDomainUrl');
});
it('fails with only one of the two', () => {
  expect(() => build(base({ siteDomain: DOMAIN }))).toThrow(/siteCertId/);
  expect(() => build(base({ siteCertId: CERT }))).toThrow(/siteDomain/);
});
it('rejects a domain that is not a plain lower-case host name', () => {
  for (const bad of ['Solarsystem.example.com', 'solarsystem.example.com.', 'https://solarsystem.example.com', 'example', 'a b.example.com', '*.example.com', '']) expect(() => build(base({ siteDomain: bad, siteCertId: CERT })), bad).toThrow(/siteDomain/);
});
it('rejects a certificate value that is not a bare id', () => {
  for (const bad of ['arn:aws:acm:us-east-1:<account-id>:certificate/' + CERT, CERT.toUpperCase(), 'abc', '']) expect(() => build(base({ siteDomain: DOMAIN, siteCertId: bad })), bad).toThrow(/siteCertId/);
});
```

The existing tests that pin five outputs and no `Aliases` / `ViewerCertificate` stay as they are: they are the "neither" case.

- [ ] **Step 2: Run and see them fail.** `npx vitest run infra/test/stack.test.ts`. Expected: the seven new tests FAIL; every existing test passes.

- [ ] **Step 3: Implement in `infra/lib/solarsystem-stack.ts`.**
  - `function siteDomainOf(stack: Stack): { domain: string; certArn: string } | null`: reads the two context values with the file's existing `context()` helper; null when both are absent; throws `Error` naming the missing or malformed value otherwise.
  - Domain rule: `/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/`. Certificate rule: `/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/`.
  - The ARN is built with `Stack.formatArn({ service: 'acm', region: 'us-east-1', resource: 'certificate', resourceName: id })` and wrapped with `acm.Certificate.fromCertificateArn`.
  - The distribution gets `domainNames`, `certificate`, `minimumProtocolVersion: SecurityPolicyProtocol.TLS_V1_2_2021` and `sslSupportMethod: SSLMethod.SNI` only when the pair is present. Replace the "No custom domain or certificate" comment with one that states both cases.
  - `new CfnOutput(this, 'SiteDomainUrl', ...)` only when present.

- [ ] **Step 4: Run.** `npx vitest run infra/test/stack.test.ts` PASS; `npm run typecheck` PASS.

- [ ] **Step 5: Write runbook section 25, "A domain for the site".** In the runbook's style: each step says where to click, what to type and what to expect. It contains design 6.1 and 6.2 in full, and these points word for word in bold:
  - **From now on every `cdk deploy` carries `-c siteDomain=... -c siteCertId=...`. A deploy without them takes the domain off the site.**
  - **Use the same `recorderRef` and `amiId` as the last deploy. A different one changes the server.** Then the preview rule from design 6.2 step 4: try `recorder-v8`; if `npx cdk diff` lists anything but the distribution and the outputs, run it again with the older value; deploy only with the value whose preview lists the distribution alone. Say where the value in force is shown in the CloudFormation console.
  - The certificate's id goes in a file under `.superpowers/`, never in the repository.
  - Register the domain signed in as the everyday administrator user, not as root; privacy protection on; auto-renew on; answer the registry's verification email.
  - The two DNS records: type A and type AAAA, "Alias", to the CloudFront distribution.
  - A table "If something is not as expected", at least: certificate stuck in "Pending validation"; deploy fails with a certificate error (wrong region or wrong id); browser shows a certificate warning (DNS record made before the deploy finished, or pointing elsewhere); the site loads but figures do not (should not happen: data is on the same address; check the old address).
  - Section 25 uses `<domain>` throughout.

- [ ] **Step 6: Correct the two "no custom domain" lines** (runbook near line 42; design 8.4) to say a domain is optional and point at section 25. Add a "Changes since approval" entry to the design.

- [ ] **Step 7: Run everything.** `npm test` PASS; `npm run check:sensitive` prints `0 findings`.

- [ ] **Step 8: Commit.** `feat(infra): an optional sub-domain for the site; runbook section 25 (plan 13, task 2)`

---

### Task 3: The intro's timeline, pads and commercial drawing

**Files:**
- Create: `web/intro/timing.json`, `web/intro/timeline.ts`, `web/intro/pads.ts`, `web/intro/commercial.ts`
- Modify: `web/tsconfig.json` (add `"intro"` to `include`)
- Test: `web/test/intro/timeline.test.ts`, `web/test/intro/pads.test.ts`, `web/test/intro/commercial.test.ts`

**Interfaces:**
- Produces:

```ts
// timeline.ts
export const FPS = 30;
export type ShotId = 'pads' | 'columns' | 'climb' | 'belt' | 'reveal';
export interface Shot { id: ShotId; start: number; end: number; line: string } // seconds; line is the narration
export interface Timeline { shots: Shot[]; frames: number }
export function parseTimeline(json: unknown): Timeline;          // throws on gaps, overlaps, unknown ids, total over 27 s
export function at(t: Timeline, frame: number): { shot: Shot; k: number }; // k: 0..1 through the shot; frame clamped to 0..frames-1
export function padOnScreen(k: number): number;                  // in 'pads': which of the four pads, 0..3, about equal time each
// pads.ts
export interface Pad { dex: string; name: string; colour: string; logo: string } // logo: file stem, same as dex
export const PADS: ReadonlyArray<Pad>;                           // the four, in the order of Exact values
export const FOLLOWED = { mint: 'DEW9dSN6QpWyNthphCpMmAbZP1Q4cEKR9xQXAri98WDP', planet: 'nvidia', pad: 'raydium', name: 'Super Inu', launched: '21 Sep 2026' } as const;
export const CAPTION_A: string; export const CAPTION_B: string; export const SKIP_WORDS: string; export const TITLE: string;
// commercial.ts
export type Logos = ReadonlyMap<string, CanvasImageSource>;      // by dex; a pad without an entry shows its name
export function drawCommercial(ctx: CanvasRenderingContext2D, t: Timeline, frame: number, logos: Logos): void; // 1600 x 900 units; shots pads, columns, climb, belt
export function inkOf(frame: number, t: Timeline): number;       // 0 full colour .. 1 the site's ink and paper; rises through 'climb', 1 from 'belt' on
```

- [ ] **Step 1: Write `web/intro/timing.json`** with the five shots of Exact values and their narration lines.

- [ ] **Step 2: Write the failing tests.**

```ts
// timeline.test.ts
it('the shipped timing is 810 frames in five shots with no gap', () => {
  const t = parseTimeline(timing);
  expect(t.frames).toBe(810);
  expect(t.shots.map((s) => [s.id, s.start, s.end])).toEqual([['pads', 0, 9], ['columns', 9, 13], ['climb', 13, 19], ['belt', 19, 23], ['reveal', 23, 27]]);
});
it('finds the shot and how far through it a frame is', () => {
  const t = parseTimeline(timing);
  expect(at(t, 0)).toMatchObject({ shot: { id: 'pads' }, k: 0 });
  expect(at(t, 270).shot.id).toBe('columns');
  expect(at(t, 809).shot.id).toBe('reveal');
  expect(at(t, -5).shot.id).toBe('pads');
  expect(at(t, 99999).shot.id).toBe('reveal');
  expect(at(t, 809).k).toBeLessThanOrEqual(1);
});
it('refuses a gap, an overlap, an unknown shot, a missing line, or more than 27 seconds', () => { /* five malformed inputs, each toThrow */ });
it('shows each of the four pads for about a quarter of the first shot, in order', () => {
  expect([0, 0.24, 0.26, 0.51, 0.76, 1].map(padOnScreen)).toEqual([0, 0, 1, 2, 3, 3]);
});
// pads.test.ts
it('the four pads, Raydium last, each a known colour and a safe file stem', () => {
  expect(PADS.map((p) => p.dex)).toEqual(['pump-fun', 'stonkfun', 'meteora-dbc', 'raydium']);
  for (const p of PADS) { expect(p.colour).toMatch(/^#[0-9a-f]{6}$/); expect(p.logo).toMatch(/^[a-z0-9-]+$/); }
  expect(new Set(PADS.map((p) => p.colour)).size).toBe(4);
});
it('the words on screen are the approved ones and carry no figure but the launch date', () => {
  expect(CAPTION_A).toBe('Super Inu · 21 Sep 2026');
  expect(CAPTION_B).toBe("Launch drawn from CoinGecko's pool creation time. Live recording began in December.");
  expect(SKIP_WORDS).toBe('September → December');
  expect(TITLE).toBe('SOLarSystem');
});
// commercial.test.ts (a recording 2D context, as web/test/scene does for the overlay)
it('draws a pad name in lettering when its logo is absent and the logo, unscaled in shape, when present', () => { /* drawImage called with the logo's own aspect ratio; fillText with the name otherwise */ });
it('the columns shot draws four rockets with no token name and no number', () => { /* no fillText argument matches /\d/ in frames 270..389 */ });
it('the same frame drawn twice issues the same calls', () => { /* determinism */ });
it('colour drains through the climb: inkOf is 0 until 13 s, rises, and is 1 from 19 s', () => {});
it('caption A shows only in climb; caption B from 13 s to 23 s; the skip words only in belt', () => {});
```

- [ ] **Step 3: Run and see them fail.** `npx vitest run web/test/intro`. Expected: FAIL, modules not found.

- [ ] **Step 4: Implement `timeline.ts` and `pads.ts`.** Pad colours: one per launchpad, taken from that launchpad's own site by eye and written as constants with a comment naming the source page. They are proposals; the owner approves them at the first review (Owner's steps, item 4).

- [ ] **Step 5: Implement `commercial.ts`.** A 2D drawing in 1600 x 900 units, a function of `frame` only: no `Math.random`, no `Date`, no state kept between calls. What each shot shows is design 7.2. Design freedom is the implementer's (pad and rocket artwork, exhaust, sky gradient, camera ease) within these fixed points:
  - `pads`: one continuous zoom-out across the whole shot; the pad on screen is `PADS[padOnScreen(k)]`, tinted its colour, its logo as a sign on the gantry.
  - `columns`: four equal columns, one pad each, each firing in turn a quarter of a second apart.
  - `climb`: the columns fall away; the Raydium rocket is followed upward; colour drains by `inkOf`; caption A lower left, caption B small along the bottom.
  - `belt`: in the site's look (ink on paper, the one gold from `web/src/scene/palette.ts`): a dashed gold trace arcs into a belt around a planet in Nvidia's colour from `web/src/content/planet-colours.json`; then `SKIP_WORDS` centred for the last second and a half.
  - Type: the site's own faces (`@fontsource/bodoni-moda`, `@fontsource/source-serif-4`), already dev dependencies.
  - Logos are drawn unaltered: no recolour, no crop, aspect ratio kept.

- [ ] **Step 6: Run.** `npx vitest run web/test/intro` PASS; `npm run typecheck` PASS; `npm run check:sensitive` prints `0 findings`.

- [ ] **Step 7: Commit.** `feat(intro): the intro's timeline, pads and commercial drawing, development only (plan 13, task 3)`

---

### Task 4: The intro page, the real sky and the frame saver

**Files:**
- Create: `web/intro/index.html`, `web/intro/main.ts`, `web/intro/realsky.ts`, `web/intro/intro.css`
- Create: `web/scripts/intro-plugin.ts`
- Modify: `web/vite.config.ts` (add the plugin to `plugins`; nothing else)
- Test: `web/test/intro/intro-plugin.test.ts`, `web/test/intro/realsky.test.ts`; modify `web/test/dist.test.ts` (one new test)

**Interfaces:**
- Consumes: Task 3's `parseTimeline`, `at`, `drawCommercial`, `inkOf`, `PADS`, `FOLLOWED`, `TITLE`. From the site, unchanged: `createRenderer` (`web/src/scene/render/renderer.js`), `buildSky` (`web/src/scene/sky/model.js`), `LANDING` and `focusTarget` (`web/src/scene/sky/camera.js`), the `SkyRenderer`, `Camera` and `Viewport` types.
- Produces:

```ts
// realsky.ts
export function cameraAt(k: number, focus: Camera): Camera;      // 'reveal': k 0 is `focus` (Nvidia selected), k 1 is LANDING; eased; never NaN
export function followedIsMoon(model: SkyModel): boolean;        // nvidia has a moon whose mint is FOLLOWED.mint
// intro-plugin.ts
export function introPlugin(videoDir: string): Plugin;           // apply: 'serve' only
export function logoFileFor(url: string, logosDir: string): string | null;   // /__intro/logos/<stem>.(png|svg); null for anything else
export function frameFileFor(url: string, framesDir: string, frames: number): string | null; // /__intro/frame/<n>; null unless 0 <= n < frames, digits only
export const MAX_FRAME_BYTES = 12 * 1024 * 1024;
```
- The page: `/intro/` plays the intro in real time for review; `/intro/?record=1` renders frames 0 to 809 in order, posts each as PNG to `/__intro/frame/<n>`, and shows `Saved 810 of 810` when done; `/intro/?frame=<n>` shows one still.

- [ ] **Step 1: Write the failing tests.**

```ts
// intro-plugin.test.ts
it('maps a logo request to a file inside logos/, and nothing else', () => {
  expect(logoFileFor('/__intro/logos/raydium.png', '/v/logos')).toBe('/v/logos/raydium.png');
  for (const bad of ['/__intro/logos/../audio/x.png', '/__intro/logos/%2e%2e/x.png', '/__intro/logos/raydium.gif', '/__intro/logos/a/b.png', '/__intro/logos/.png', '/other']) expect(logoFileFor(bad, '/v/logos'), bad).toBeNull();
});
it('maps a frame post to frames/NNNNN.png, zero-padded, and refuses anything out of range', () => {
  expect(frameFileFor('/__intro/frame/7', '/v/frames', 810)).toBe('/v/frames/00007.png');
  for (const bad of ['/__intro/frame/810', '/__intro/frame/-1', '/__intro/frame/1e2', '/__intro/frame/7/..', '/__intro/frame/']) expect(frameFileFor(bad, '/v/frames', 810), bad).toBeNull();
});
it('the middleware writes a PNG body once, refuses a body that is not a PNG, one over MAX_FRAME_BYTES, a GET, and a request whose Origin is not its own host', async () => { /* drive the middleware with fake req/res over a temp folder inside the repo's ignored .superpowers/ */ });
it('answers 404 for a logo that is absent, empty, or not an image by its first bytes', async () => {});
it('is a serve-only plugin', () => { expect(introPlugin('/v').apply).toBe('serve'); });
// realsky.test.ts
it('the camera runs from the focus to the landing view and never leaves the range between them', () => {
  const focus = { az: 40, tilt: -10, zoom: 6 };
  expect(cameraAt(0, focus)).toEqual(focus);
  expect(cameraAt(1, focus)).toEqual(LANDING);
  for (const k of [0.1, 0.5, 0.9, -1, 2, NaN]) { const c = cameraAt(k, focus); expect(Number.isFinite(c.az + c.tilt + c.zoom)).toBe(true); expect(c.zoom).toBeGreaterThanOrEqual(1); expect(c.zoom).toBeLessThanOrEqual(6); }
});
it('knows whether the followed coin is a moon of its planet in a model', () => { /* a model with and without the mint */ });
it('the shipped sample has Super Inu as a moon of Nvidia', () => { /* gunzip web/sample/data/v1/moons.json.gz; one entry with companyId 'nvidia', mint FOLLOWED.mint, tier 'moon' */ });
// dist.test.ts, new test
it('the built site holds no part of the intro', () => {
  expect(distFiles().some((f) => /intro/i.test(path.relative(DIST, f)))).toBe(false);
  for (const file of distFiles().filter((f) => isText(readFileSync(f)))) for (const mark of ['__intro', 'drawCommercial', 'Launch drawn from', 'In a world']) expect(read(file).includes(mark), `${file}: ${mark}`).toBe(false);
});
// and, beside the existing "three.js only through the renderer" test:
it('in web/intro/ only realsky.ts reaches the site\'s drawing code', () => { /* walk web/intro; files importing '../src/scene/render/' equal ['realsky.ts'] */ });
```

- [ ] **Step 2: Run and see them fail.** `npx vitest run web/test/intro web/test/dist.test.ts`.

- [ ] **Step 3: Implement `intro-plugin.ts`,** on the pattern of `web/scripts/sample-data-plugin.ts`. `videoDir` is `path.join(here, '../.superpowers/video')` in `vite.config.ts`. It creates `frames/` when first written to. It never lists a folder and never serves a file outside `logos/`.

- [ ] **Step 4: Implement `realsky.ts`.** It loads the sample through the development server's `/data/v1/` exactly as the site does, builds the model with `buildSky`, and creates a renderer on a host element sized 1600 x 900 with `resize(vp, 1.2)`. Per frame in `reveal`: `setSelection` with planet `nvidia` and coin `FOLLOWED.mint` until `k` passes 0.35, then nothing selected; `setCamera(cameraAt(k, focus))`; `frame(timeSec, timeSec)` with `timeSec = frame / FPS` plus a fixed offset. If `followedIsMoon` is false it throws `Error('Super Inu (DEW9…) is not a moon of nvidia in this data')` with the full mint, and the page shows that message. Reduced motion is passed as false.

- [ ] **Step 5: Implement `main.ts` and `index.html`.** One output canvas, 1920 x 1080. Frames of `pads`, `columns`, `climb`, `belt` come from `drawCommercial` scaled by 1.2. Frames of `reveal`: the renderer's stacked canvases are drawn onto the output canvas in their DOM order, in the same task as `frame()` returns, then `TITLE` over them from `k` 0.5 on. The cut from `belt` to `reveal` is a half-second cross-fade computed from the two pictures. Before frame 0 the page awaits `document.fonts.ready` and every logo's load or failure. Recording runs frames strictly in order and awaits each post's answer before drawing the next.

- [ ] **Step 6: Run.** `npx vitest run web/test/intro web/test/dist.test.ts` PASS; `npm run build` then `npm test` PASS (the dist tests read the build); `npm run typecheck` PASS.

- [ ] **Step 7: Look at it.** `npm run dev:web`, open `/intro/` and `/intro/?frame=` at 0, 135, 300, 480, 640, 720, 809 with no logo files present. Each shows what design 7.2 says; pad names stand in for logos; the last is the real sky with the title. Then `/intro/?record=1`: 810 files appear in `.superpowers/video/frames/`, `00000.png` to `00809.png`, each 1920 x 1080 (`ffprobe` or `sips -g pixelWidth`). Record what you saw in the task report, with nothing the page did not show.

- [ ] **Step 8: Commit.** `feat(intro): the intro page, the real sky's reveal and the frame saver, development only (plan 13, task 4)`. `npm run check:sensitive` first.

---

### Task 5: Narrator stand-in, sounds and the join

**Files:**
- Create: `scripts/video/narrator.mjs`, `scripts/video/sounds.mjs`, `scripts/video/join.mjs`, `scripts/video/ffmpeg-args.mjs`, `scripts/video/README.md`
- Modify: `package.json` (scripts `video:narrator`, `video:sounds`, `video:intro`, `video:final`)
- Test: `scripts/video/ffmpeg-args.test.mjs`

**Interfaces:**
- Consumes: `web/intro/timing.json` (shots and lines); frames from Task 4.
- Produces, all under `.superpowers/video/`:
  - `npm run video:narrator` writes `audio/narrator-standin-<shot>.wav`, one per shot, from the Mac's `say` lowered in pitch with ffmpeg. An owner's take named `audio/narrator-<shot>.wav` (or one file `audio/narrator.wav` for the whole intro) is used in its place when present.
  - `npm run video:sounds` writes `audio/launch.wav` and `audio/rumble.wav`, made with ffmpeg's own generators.
  - `npm run video:intro` writes `out/intro.mp4` from the frames, the narrator, the sounds and `audio/music.*` when present.
  - `npm run video:final` writes `out/solarsystem-demo.mp4` from `out/intro.mp4`, every `takes/demo-*.mov` in name order, `takes/voice-*.wav` laid at the starts given in `takes/cues.json`, and the music under all of it at a lower level.

```js
// ffmpeg-args.mjs: pure functions, no process is started here
export function standinArgs({ text, voice, out })            // -> { say: string[], ffmpeg: string[] }
export function introArgs({ framesDir, fps, lines, sounds, music, out })   // lines: [{ file, start, durationSec }]
export function finalArgs({ intro, takes, voices, music, out, maxSec })
export function overruns(lines, shots)                        // -> [{ shot, bySec }] for each take longer than its shot
export function totalSec(introSec, takeSecs)
```

- [ ] **Step 1: Write the failing tests** `scripts/video/ffmpeg-args.test.mjs`:

```js
it('reports a narrator take that is longer than its shot, in seconds, and none that fits', () => {
  expect(overruns([{ shot: 'pads', durationSec: 9.4 }, { shot: 'columns', durationSec: 3 }], [{ id: 'pads', start: 0, end: 9 }, { id: 'columns', start: 9, end: 13 }])).toEqual([{ shot: 'pads', bySec: 0.4 }]);
});
it('places each narrator line at its shot\'s start and never trims one', () => { /* introArgs: adelay per line = start * 1000; no atrim on a narrator input */ });
it('builds the intro at 30 fps, 1920x1080, H.264 yuv420p, AAC', () => { /* args include -framerate 30, -pix_fmt yuv420p, -c:v libx264, -c:a aac */ });
it('runs without music, without sounds, and with a missing narrator line (that line is silent)', () => {});
it('refuses a final cut longer than 180 seconds', () => { expect(() => finalArgs({ /* 27 + 160 */ maxSec: 180 })).toThrow(/180/); });
it('passes every path as its own argument, never through a shell string', () => { /* a path with a space and a quote stays one array element */ });
it('writes only under the video folder', () => { /* out outside it throws */ });
```

- [ ] **Step 2: Run and see them fail.** `npx vitest run scripts/video`.

- [ ] **Step 3: Implement `ffmpeg-args.mjs`.** The stand-in: `say -v <voice> -r <rate> -o <aiff> <text>`, then ffmpeg lowers the pitch (`asetrate` with `atempo` to keep the speed), adds a little low-end and a short room echo. Choose the deepest English voice that `say -v '?'` lists on the machine; the script prints which it chose.

- [ ] **Step 4: Implement the three runners.** Each starts processes with `execFile` and argument arrays, prints what it wrote, and exits non-zero with a plain sentence when an input is missing (naming the file and the command that makes it) or when `overruns` is non-empty. `join.mjs` reads durations with `ffprobe`.

- [ ] **Step 5: Write `scripts/video/README.md`:** the folder layout of Exact values, the four commands in order, where the owner drops a narrator take, the music and the logos, and how to re-fit timing (edit `web/intro/timing.json`, record frames again, run `video:intro`).

- [ ] **Step 6: Run.** `npx vitest run scripts/video` PASS; `npm test` PASS. Then for real: `npm run video:narrator && npm run video:sounds && npm run video:intro`. Expected: `out/intro.mp4`, 27.0 s, 1920 x 1080 by `ffprobe`. Play it once from start to end and note in the report anything that looks or sounds wrong.

- [ ] **Step 7: Commit.** `feat(video): narrator stand-in, sounds and the join, with ffmpeg (plan 13, task 5)`. `npm run check:sensitive` first. `git status` shows nothing from `.superpowers/`.

---

### Task 6: The storyboard as a cue sheet

**Files:**
- Modify: `docs/demo-script.md`
- Test: `scripts/demo-script.test.mjs` (new)

**Interfaces:**
- Consumes: the shot table of design 7.1 and the facts already in `docs/demo-script.md`.
- Produces: the names of the takes Task 5's `video:final` joins: `demo-1-landing`, `demo-2-super-inu`, `demo-3-burst`, `demo-4-promotion`, `demo-5-tables`, `demo-6-close`, and `voice-1` to `voice-6`, with a `cues.json` example.

- [ ] **Step 1: Write the failing test.**

```js
it('has the seven parts of the approved table, in order, adding up to no more than 180 seconds', () => { /* parse the "| m:ss–m:ss |" column; first row starts 0:00; each row starts where the last ended; last end <= 3:00 */ });
it('keeps every recorded fact the old storyboard had', () => { for (const f of ['188', '97', '1 Dec 2026', '5 Dec 2026, 16:00 UTC', '1600', '900']) expect(doc).toContain(f); });
it('says the intro\'s launch is a reconstruction and gives no promotion time for Super Inu', () => { expect(doc).toContain("Launch drawn from CoinGecko's pool creation time"); });
it('holds no address', () => { expect(doc).not.toMatch(/https?:\/\/(?!superteam|docs\.|help\.)/); expect(doc).not.toMatch(/cloudfront/i); });
```

- [ ] **Step 2: Run and see it fail.** `npx vitest run scripts/demo-script.test.mjs`.

- [ ] **Step 3: Rewrite `docs/demo-script.md`** to design 7.1 and 7.5. For each of the six demo parts: the seconds; each click in order, as a numbered list a person or an assistant can follow without judgement (what to click, what to wait for before the next click); what the live data must show and what to do if it does not (design 7.5's table); and a draft of the owner's words marked "draft: say it your way". Rules for the drafts: every figure is one the page shows at that moment or one the old storyboard already recorded; none is rounded up. Keep "Keep the address out of the recording". Add "How to record": the three routes of design 4.3 in order, window at 1600 x 900, reduce motion off, the Mac's recorder on the selected window, files saved as the take names above. Add "Before recording": confirm on the live site that Super Inu is a moon of Nvidia; if not, stop and tell the builder.

- [ ] **Step 4: Run.** `npx vitest run scripts/demo-script.test.mjs` PASS; `npm run check:sensitive` prints `0 findings`.

- [ ] **Step 5: Commit.** `docs: the demo storyboard as a cue sheet with the intro (plan 13, task 6)`

---

### Task 7: README links and screenshots (waits for the owner's word)

**Do not start until the owner has said, in their own words, that the domain is public, and has given the X post's link.**

**Files:**
- Modify: `README.md`; `scripts/readme.test.mjs`
- Create: `docs/images/system.png`, `docs/images/planet.png`, `docs/images/replay.png`

- [ ] **Step 1: Extend the test:** the README's first screen holds one link to the live site and one to the video; exactly three images, each an existing file under `docs/images/` of at most 1.5 MB with alt text; no image is referenced that is not there.
- [ ] **Step 2: Capture the three pictures** from the live site at 1600 x 900, page content only: the landing view; Nvidia selected with Super Inu's card open; the replay standing in the 1 December burst. Unedited. Each shows the "Data by CoinGecko" line the page carries. The owner looks at the three before they are committed.
- [ ] **Step 3: Add the links and pictures.** The domain is written exactly as the owner gave it.
- [ ] **Step 4: Run.** `npm test` PASS; `npm run check:sensitive`. If the check flags the domain, stop and tell the owner; do not add an allow-list entry without their yes.
- [ ] **Step 5: Commit.** `docs: live link, video and screenshots in the README (plan 13, task 7)`

---

## The owner's steps

None of these is done by a builder. Dates are targets.

| # | When | What | Needs |
|---|---|---|---|
| 1 | 9-10 Dec | Buy the domain in Route 53; request the certificate | Runbook section 25 (Task 2), or design 6.1-6.2 until it is merged |
| 2 | 10-11 Dec | Preview, deploy, make the two DNS records, check the site | Task 2 merged |
| 3 | 10 Dec | Download the four logos into `.superpowers/video/logos/`; pick a music track into `audio/` | Task 5's README for names |
| 4 | 11 Dec | Review the intro's first cut: pad colours, the drawing, the narrator stand-in, the words. Say what to change | Tasks 3-5 |
| 5 | 11 Dec | If the stand-in falls short: generate the five lines in ElevenLabs with a stock voice; drop the file in `audio/` | — |
| 6 | 11 Dec | Five-minute recording trial with the assistant driving the in-app browser; decide the route | Step 2, Task 6 |
| 7 | 12 Dec | Record the six demo takes and the six voice takes | Task 6 |
| 8 | 12 Dec | Review the final file | `npm run video:final` |
| 9 | 13 Dec | Say the domain is public. Post the video on X with "Data by CoinGecko" and the not-affiliated line. Give the link | — |
| 10 | 13 Dec | Approve the screenshots; after Task 7 merges, submit the Earn form (track: Analytics, Data & Media; name: SOLarSystem) and open every link in a private window | Task 7 |

After step 2 the builder measures load time over the new address by the design's method and reports the numbers; no speed claim is written without them (design 6.4).

The last take, `demo-6-close`, shows the address, so it is recorded only after step 9's first sentence. Until then the final file is reviewed without it.

## Order and independence

Tasks 1, 2, 3 and 6 do not depend on each other. Task 4 needs 3; Task 5 needs 3's `timing.json` and 4's frames for its real run. Task 2 goes first in review because the owner's steps 1 and 2 wait on its runbook section.
