# Recorder runbook

This is the step-by-step guide for running the SOLarSystem recorder and its publisher: first on your Mac for an hour, then on AWS for good. Follow it top to bottom the first time. Every step gives the exact command, says what it does, what you should see, and what to do if you see something else.

How to read the commands:

- Text in `<angle brackets>` is a placeholder. Replace the whole thing, brackets included, with your own value. For example `<instance-id>` becomes something like `i-0abc...`.
- Commands under **On the Mac** run in Terminal on your Mac, from the repository folder unless the step says otherwise.
- Commands under **On the server** run inside a Session Manager session (section 6, Check 2 shows how to open one).
- Never paste the output of `aws sts get-caller-identity`, a stack ARN, an instance id, a bucket name, the site address (`SiteUrl`), the alarm topic ARN, your email address or the API key into the repository, an issue, a pull request or a chat with the agents. The repository is public.
- **Once the site has a domain (section 25), every `cdk diff` and `cdk deploy` in this runbook needs two more values at its end: `-c siteDomain=solarsystem.<domain> -c siteCertId=<certificate-id>`.** Sections 5, 9 and 11 were written before the domain and show their commands without them; each has a reminder beside it. A deploy without the two values takes the domain off the site: the new address stops working until you deploy again with them.
- Some steps put a private value into a shell variable such as `$SITE` or `$BUCKET` instead of asking you to type it. The command that fills the variable prints nothing; the value stays in that one terminal window and is gone when you close it. In a new window, run the command again.

## 0. What this sets up

1. A private storage bucket (Amazon S3). It holds three things in separate folders: nightly database backups (`backups/`), the public data files (`data/`) and the web page (`site/`: a small placeholder at first, the web app from `site-v1` on). Backups delete themselves after two to four weeks (section 10), so they are a safety net, not an archive.
2. One small Linux server (an EC2 `t4g.small`) that nobody can connect to from the internet. You reach it only through AWS Session Manager: a shell on the server that goes through your AWS login instead of an open port.
3. A separate 10 GB disk (an EBS volume) on that server that holds the recorder's database. It survives if the server is replaced or the stack is deleted.
4. The recorder itself, running as a background service that restarts on its own, plus a daily backup at 03:00 UTC.
5. The CoinGecko API key, stored encrypted in AWS Parameter Store. It never appears in the code, the stack or the logs.
6. The publisher: a second background service on the same server. Every minute it reads the recorder's database (it never changes it) and writes the public data files to the bucket's `data/` folder. It has no API key and never calls CoinGecko.
7. A public address (Amazon CloudFront, an address like `https://<letters-and-digits>.cloudfront.net`; the stack calls it `SiteUrl`). It serves the bucket's `site/` folder as the web page and `data/` as `/data/...`. Nothing else in the bucket can be reached through it; the backups cannot.
8. Two alarms that email you once you subscribe (section 9.5): one when nothing has been published for about 10 to 15 minutes, one when the recorder has made no API call for about 20 to 25 minutes.
9. A copy of the recorder's, publisher's and backup's log lines in CloudWatch Logs, kept 30 days (section 7, "Logs in CloudWatch").

What it costs, about $21 to $24 a month in `us-east-1`:

| Item | About |
|---|---|
| Server, `t4g.small`, on all month | $12.30 |
| Public IPv4 address (needed to reach CoinGecko without a NAT gateway) | $3.65 |
| Disks: 8 GB system + 10 GB data, gp3 | $1.44 |
| Bucket uploads by the publisher: about 15,000 to 25,000 a day | $2.50 to $4 |
| Two custom metrics (the publisher's heartbeat) | $0.60 |
| Two alarms | $0.20 |
| Log storage in CloudWatch | under $1 |
| CloudFront, at hackathon traffic | within the free tier, $0 |
| Alarm emails | free |
| Bucket storage, encryption key use, Parameter Store, other requests | under $0.50 |

What it deliberately does not include yet (a later plan adds them):

- A custom domain is optional and is not set up by the first deploy. Until you add one (section 25), the site lives on the `cloudfront.net` address the stack prints.
- On a phone the sky is a strip above the tables, which the visitor turns but cannot tilt. From `site-v1` on, the address shows the web app with its tables, panels, cards and "How it works" page (section 15); from `site-v3` on, the drawn sky is the page, with the tables in a drawer over it (section 17); from `site-v4` on, the sky can replay the last 30 days (section 18); from `site-v7` on, the sky has the Solana, CoinGecko and Superteam constellations, the page has a search box, each table says where its figures come from, the planets can be stepped through by keyboard, and under 900 pixels wide the sky is a strip above the tables (section 19; `site-v6` is `site-v5` plus the Superteam constellation, `site-v7` is `site-v6` with the three constellations set higher, and `site-v5` and `site-v6` were tagged but never uploaded); from `site-v8` on, the sky turns without its edges racing, a planet has one ink ring for its issuers, a memecoin's card has three small link icons, the launchpads are rocket pads that open a card, and a selected planet holds still and can be turned and zoomed (section 20); from `site-v9` on, a planet with more than six moons packs its orbits closer, and a planet's orbit lines and moons stay out of a smaller neighbour's system (section 21); from `site-v10` on, the planets stand in four rows spaced so that no two systems touch when nothing is moving, a planet reaches no further with a dozen moons than with six, a planet's neighbours in its row make room when its system grows, and the launchpads sit lower, found with a drag upward of about half the window's height (section 22); from `site-v11` on, the planets sit a little above or below their row lines with uneven gaps between them, and the constellations stand 2 degrees higher, so at landing Solana shows only its lower bar (section 23); from `site-v12` on, a selected planet says "Drag to rotate", a press on any of its moons or belt pieces turns its system, the wheel zooms wherever the view has been moved, an asteroid shows on top of a moon and a planet covers the moons behind it, a constellation's name and the tickers beside its stars can be clicked, a memecoin's card opens beside the planet's card on a wide window, and a memecoin shows a market cap or an FDV (section 24); from `site-v14` on, the sky has a fourth constellation, Theo - NIO, a cloud of 700 stars opposite Solana that can be zoomed once it is selected (section 26; `site-v13` is `site-v12` with one fix). Before `site-v1` it showed a one-page placeholder with a live status line.
- Before `recorder-v7` there was no replay file: from `recorder-v7` on the publisher also writes the recorded states for replay, every 30 minutes (section 18).
- Before `recorder-v8` a memecoin had no market cap or FDV in the published files: from `recorder-v8` on the recorder keeps both and the publisher writes them (section 24).

## 1. Before you start

You need four tools on the Mac. Check each one.

**Node 24, through nvm.** From the repository folder:

```
nvm use
node -v
```

`nvm use` reads `.nvmrc` and switches this terminal to Node 24. Expect `Now using node v24...` and then `v24.` followed by more numbers. If `nvm` is "command not found", open a new terminal or run `source ~/.nvm/nvm.sh` first. If it says the version is not installed, run `nvm install` (this does not change your default Node). Run `nvm use` in every new terminal you open for this runbook.

**The AWS command line tool (AWS CLI), version 2.**

```
aws --version
```

Expect a line starting `aws-cli/2.`. If it is missing or starts with `aws-cli/1.`, install version 2 from the AWS page "Installing or updating to the latest version of the AWS CLI" (the macOS `.pkg` installer is simplest).

**Which AWS account you are in.** The AWS CLI uses whatever credentials you configured with `aws configure` (or `aws configure sso`).

```
aws sts get-caller-identity
```

Expect a short block of JSON with `UserId`, `Account` and `Arn`. Check that `Account` is the account you mean to use. Keep this output to yourself. If you see `Unable to locate credentials` or `ExpiredToken`, configure or refresh your credentials and try again. If you signed in to a named profile (`aws sso login --profile <name>`), plain commands do not use it until you run `export AWS_PROFILE=<name>`; do that in every terminal window you use for a deploy, together with the region line below. If you sign in with short-lived credentials (`aws configure sso` or similar), refresh them right before a deploy: they can expire half-way through.

**The region.** Everything lives in `us-east-1` (N. Virginia). The stack only knows the server image for that region.

```
aws configure get region
```

If this does not print `us-east-1`, that is fine, but then type this in every terminal before any `cdk` command:

```
export AWS_REGION=us-east-1 AWS_DEFAULT_REGION=us-east-1
```

Every `aws` command in this runbook also says `--region us-east-1` explicitly.

**The Session Manager plugin (one time).** `aws ssm start-session` needs a small add-on to the AWS CLI.

```
session-manager-plugin
```

Expect a message that says the Session Manager plugin was installed successfully. If you see "command not found", install it: either `brew install --cask session-manager-plugin` if you use Homebrew, or follow the AWS page "Install the Session Manager plugin for the AWS CLI" (https://docs.aws.amazon.com/systems-manager/latest/userguide/session-manager-working-with-install-plugin.html), macOS section. Then run the check again.

## 2. Proving run on the Mac (about an hour)

This runs the recorder on your Mac for 60 minutes to prove it works with the real API, then you delete what it recorded. Nothing is kept on the Mac.

**Where the key comes from.** The recorder reads the CoinGecko key from the environment variable `COINGECKO_API_KEY` if it is set; otherwise from the `.env` file in the folder above the repository (the line `COINGECKO-API-KEY=...` or `COINGECKO_API_KEY=...`). It never prints the key. If it cannot find one it stops with `CoinGecko key not found`.

**On the Mac**, from the repository folder:

```
nvm use
npm ci
npm run build
```

`npm ci` installs the exact dependencies from the lock file (a few minutes the first time). `npm run build` compiles the code. Both should finish without `ERR!` lines. If `npm ci` fails, check that `node -v` shows v24 and try again.

Start the run:

```
npm run recorder -- --minutes 60
```

This runs for 60 minutes and then stops by itself. It writes one database file to `./data/solarsystem.db` inside the repository. Expect lines like these, each starting with the time in UTC:

```
2026-12-04T10:00:00.000Z recorder started, database data/solarsystem.db
2026-12-04T10:08:20.000Z job companyList ok in 500000ms
2026-12-04T10:08:21.000Z job newLaunches ok in 900ms
2026-12-04T10:08:24.000Z job mostActive ok in 2500ms
```

The first job, the company list, runs only once ever and takes about 8 minutes on its own, so the first few minutes look quiet. After that, `newLaunches` and `mostActive` log a line every minute, and the two sweeps take a few minutes each.

Normal: an occasional line like `GET /onchain/pools/megafilter retry 1 in 2000ms after HTTP 429`. That is the recorder waiting and trying again; the API asked it to slow down or had a brief error.

A failed job looks like this:

```
2026-12-04T10:31:00.000Z job activeSweep failed: GET /onchain/pools/megafilter failed after 4 retries: HTTP 503
```

One failure now and then is fine: the job is retried after 5 minutes, then 10, then 20 and so on. Many failures in a row, or `access refused: probing`, mean something is wrong: stop with Ctrl-C and tell the agents what the lines say (without the key; the recorder never prints it).

To stop early, press Ctrl-C once. It prints `stopping, the running job is abandoned and retried on the next start` and then `recorder stopped`.

**Check the figures.** Open a second terminal, go to the repository folder, run `nvm use`, then about 20 minutes after the start, and again at the end:

```
npm run recorder:status
```

The agents' own 20-minute live run showed the figures below. Yours will be similar, and somewhat higher (around 500 to 900 new memecoins appear each day):

| Line | After 20 minutes, about |
|---|---|
| Pools | 6,800 |
| Memecoins by tier | a few moons (how many depends on the moon rule of the day, so no figure is given), asteroid 1,700, dust 4,100, faded 800 |
| Companies with Solana token | 1,117 |
| Planets | 45 |
| API calls today | 2,400 (the first 8 minutes are the one-time company list) |
| Last success ... | a time for every job, no `failures` |
| Incomplete sweeps in a row | `activeSweep 0, fullSweep 0, wideActive 0` (any number for `wideActive` is also fine: section 12) |

If a figure is far off (for example Pools in the hundreds, or Planets 0), keep the output and tell the agents.

**Delete what was recorded.** When the run has ended (or you pressed Ctrl-C):

```
rm -rf ./data
ls data
```

The first command deletes the recorded database permanently. The second should say `No such file or directory`. You do not need this data: the server starts its own recording from scratch.

## 3. Store the API key in AWS

The server reads the key from Parameter Store, an AWS service that keeps small settings, here encrypted (a "SecureString"). You type the key once; it never appears on screen or in your shell history.

**On the Mac**, run these three commands one at a time:

```
read -s CG
```

The terminal waits without showing anything. Paste the key and press Enter. Nothing is printed; that is expected.

```
aws ssm put-parameter --region us-east-1 --name /solarsystem/coingecko-api-key --type SecureString --value "$CG"
```

This stores the key encrypted with the account's default Parameter Store key. For the second or so this command runs, the key is on its command line, visible to other programs on your Mac; that is acceptable on a Mac only you use. Expect `{"Version": 1, "Tier": "Standard"}` (spread over a few lines). If it says `ParameterAlreadyExists`, a key is already stored there; to replace it, run the same command with `--overwrite` added at the end.

```
unset CG
```

This removes the key from the terminal's memory.

**Confirm it exists without printing it:**

```
aws ssm describe-parameters --region us-east-1 --parameter-filters Key=Name,Values=/solarsystem/coingecko-api-key --query 'Parameters[].[Name,Type,Version]' --output table
```

Expect one row: `/solarsystem/coingecko-api-key | SecureString | 1`. If the table is empty, the name is different; the name must be exactly `/solarsystem/coingecko-api-key`, with the leading slash. Never run `get-parameter` with `--with-decryption` on the Mac; there is no need to see the key.

## 4. Find and record the server image id, once

The server is built from an Amazon Linux 2023 image (an "AMI"). AWS publishes the newest image id in a public parameter. You look it up once, write it down, and use the same value on every later deploy. A different value replaces the server, which needs care (section 11).

**On the Mac:**

```
aws ssm get-parameter --region us-east-1 --name /aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-arm64 --query Parameter.Value --output text
```

Expect one line like `ami-` followed by 17 letters and digits. That is `<ami-id>` in the rest of this runbook.

Keep it in your own notes, next to the tag you deploy. Do not commit it. (If you prefer, you can also put it in a file `infra/cdk.context.json` containing `{"amiId": "<ami-id>"}`; git ignores that file. The commands below still pass `-c amiId=<ami-id>` so nothing depends on that file.)

The rule: **change the image id only on purpose**, following section 11. Do not re-run this lookup before routine deploys.

## 5. First deploy

### 5.1 Before you deploy

This section is for a deploy into an account where the stack does not exist yet. If the stack already exists and the server runs `recorder-v3`, do not use this section: section 9 adds the publisher and the public address to it.

1. **Pick the version.** `<tag>` is the git tag the agents tell you to deploy (for a first deploy today, `recorder-v4`). Check it exists on GitHub and contains the server unit files:

   ```
   git ls-remote --tags origin <tag>
   git fetch --tags
   git ls-tree -r --name-only <tag> infra/lib/systemd
   ```

   The first command asks GitHub directly (the server downloads from there): expect one or two lines ending in `refs/tags/<tag>`. Nothing printed means the tag is not on GitHub yet; ask the agents. For the last command expect five lines: `infra/lib/systemd/solarsystem-backup.service`, `infra/lib/systemd/solarsystem-backup.timer`, `infra/lib/systemd/solarsystem-logship.service`, `infra/lib/systemd/solarsystem-publisher.service`, `infra/lib/systemd/solarsystem-recorder.service`. If you see only three (no `logship` or `publisher` line), the tag is older than `recorder-v4`; ask the agents. If you see `Not a valid object name`, the tag does not exist yet; ask the agents.

2. **Deploy from that same version.** The stack is built from the code on your Mac, so check it out first:

   ```
   git checkout <tag>
   npm ci
   ```

   Expect `HEAD is now at ...` (git also explains "detached HEAD"; that is fine). Stay on the tag for the whole of section 5 and while you upload the placeholder page (section 9.4); the end of 5.4 says when to switch back to `main`.

3. **The key parameter exists** (section 3). Without it the recorder restarts every 30 seconds until it exists.

### 5.2 Bootstrap (once per account and region)

CDK (the AWS Cloud Development Kit, the tool that turns `infra/` into AWS resources) needs a small setup stack of its own in the account before its first deploy. This is "bootstrapping". It creates a CloudFormation stack called `CDKToolkit` holding a staging bucket, a container registry, a few roles CDK deploys through, and a version parameter. It costs next to nothing. You do it once per account and region, never again.

**On the Mac:**

```
cd infra
npx cdk bootstrap -c recorderRef=<tag> -c amiId=<ami-id>
```

The `-c` values are there because CDK reads the app before bootstrapping, and the app refuses to load without them. Expect a few minutes of progress lines and then `Environment aws://<account-id>/us-east-1 bootstrapped`. The region in that line must be `us-east-1`; if it is not, set the region (section 1) and run it again. If it says the environment is already bootstrapped or "no changes", that is fine.

You may also see a note that some feature flags are not configured, and a warning `Hardcoded AMI ID`. Both are expected: the image id is pinned on purpose.

### 5.3 Preview the changes

**On the Mac**, still in `infra/`:

```
npx cdk diff -c recorderRef=<tag> -c amiId=<ami-id>
```

**If the site has a domain (section 25), add `-c siteDomain=solarsystem.<domain> -c siteCertId=<certificate-id>` to the end of this command.** Without them the domain is taken off the site. On the very first deploy there is no domain yet, so the command is used as written.

This compares what is in AWS with what would be deployed, and changes nothing. On the first deploy everything is new, marked `[+]`. Expect:

- An "IAM Statement Changes" table. These are the server's permissions: `sts:AssumeRole` for EC2, the Session Manager agent actions (`ssm:...`, `ssmmessages:...`, `ec2messages:...`), `ssm:GetParameter` on the one key parameter, `kms:Decrypt` limited to that parameter, `s3:PutObject` on `backups/*` and `data/*` of the bucket, `cloudwatch:PutMetricData` (with a condition naming the `SOLarSystem` namespace), and `logs:CreateLogStream`, `logs:PutLogEvents`, `logs:DescribeLogStreams` on the log group. The bucket's own rules are in the same table: a "Deny" for non-HTTPS access, and an "Allow" of `s3:GetObject` for `cloudfront.amazonaws.com` on `site/*` and `data/*` only (never `backups/*` or the whole bucket).
- A "Security Group Changes" table with one outbound rule: TCP 443 to everywhere. No inbound rule.
- `Parameters`: `BootstrapVersion`. `Mappings`: one image map. `Outputs`: `BucketName`, `InstanceId`, `SiteUrl`, `DistributionId` and `AlarmTopicArn`.
- `Resources`: exactly these 26 (the names after the type end in random-looking letters and digits):

| Type | Count | What it is |
|---|---|---|
| `AWS::S3::Bucket` | 1 | the bucket for backups, public data files and the page |
| `AWS::S3::BucketPolicy` | 1 | HTTPS-only rule, and CloudFront's read of `site/` and `data/` |
| `AWS::CloudFront::Distribution` | 1 | the public address |
| `AWS::CloudFront::OriginAccessControl` | 1 | lets the distribution sign its reads from the private bucket |
| `AWS::CloudFront::CachePolicy` | 1 | how long `/data/...` files are cached (each file says) |
| `AWS::CloudFront::ResponseHeadersPolicy` | 1 | the security headers on every response |
| `AWS::SNS::Topic` | 1 | where the alarms send their emails |
| `AWS::CloudWatch::Alarm` | 2 | "nothing published" and "recorder idle" |
| `AWS::Logs::LogGroup` | 1 | `/solarsystem/recorder`, the shipped log lines |
| `AWS::EC2::VPC` | 1 | the private network |
| `AWS::EC2::Subnet` | 1 | one public subnet |
| `AWS::EC2::RouteTable` | 1 | its routing |
| `AWS::EC2::SubnetRouteTableAssociation` | 1 | |
| `AWS::EC2::Route` | 1 | route to the internet |
| `AWS::EC2::InternetGateway` | 1 | the network's way out |
| `AWS::EC2::VPCGatewayAttachment` | 1 | |
| `AWS::EC2::SecurityGroup` | 1 | the firewall: nothing in, HTTPS out |
| `AWS::IAM::Role` | 1 | the server's identity |
| `AWS::IAM::Policy` | 1 | its permissions |
| `AWS::IAM::InstanceProfile` | 1 | attaches the role to the server |
| `AWS::EC2::LaunchTemplate` | 1 | requires the safer metadata service (IMDSv2) |
| `AWS::EC2::Instance` | 1 | the server |
| `AWS::EC2::Volume` | 1 | the 10 GB data disk |
| `AWS::EC2::VolumeAttachment` | 1 | attaches the disk to the server |
| `AWS::CDK::Metadata` | 1 | CDK's version note |

If you see anything else, in particular any NAT gateway, load balancer, `AWS::SSM::Parameter` or a second instance, stop and ask the agents.

### 5.4 Deploy

**On the Mac**, still in `infra/`:

```
npx cdk deploy -c recorderRef=<tag> -c amiId=<ami-id>
```

**If the site has a domain (section 25), add `-c siteDomain=solarsystem.<domain> -c siteCertId=<certificate-id>` to the end of this command.** Without them the domain is taken off the site. On the very first deploy there is no domain yet, so the command is used as written.

CDK shows the permission changes again and asks `Do you wish to deploy these changes (y/n)?`. Type `y` and Enter. Expect progress lines for each resource, ending after roughly 10 to 25 minutes (most of it is the CloudFront distribution, which often takes 5 to 15 minutes on its own) with:

```
 ✅  SolarSystemStack

Outputs:
SolarSystemStack.AlarmTopicArn = arn:aws:sns:us-east-1:<account-id>:<topic-name>
SolarSystemStack.BucketName = <bucket-name>
SolarSystemStack.DistributionId = <distribution-id>
SolarSystemStack.InstanceId = <instance-id>
SolarSystemStack.SiteUrl = https://<letters-and-digits>.cloudfront.net
```

(the order of the five lines may differ) and a `Stack ARN` line. Write `<bucket-name>` and `<instance-id>` in your notes (they are needed below). The other three are read straight from the stack when needed (section 9.4). All five are private: keep them out of the repository. If you lose them:

```
aws cloudformation describe-stacks --region us-east-1 --stack-name SolarSystemStack --query 'Stacks[0].Outputs' --output table
```

If the deploy fails and says it rolled back, see section 12.

If the terminal shows an error part-way through (for example your credentials expired) the deploy usually carries on inside AWS anyway. Open the CloudFormation console, stack `SolarSystemStack`, and watch its status. Do not run `cdk deploy` again while the status ends in `IN_PROGRESS`; wait for `CREATE_COMPLETE` (or a `ROLLBACK` status, section 12). The outputs are then on the stack's Outputs tab.

"Deploy finished" only means AWS created the resources. The server is now booting and setting itself up, which takes several more minutes. One deploy sets up everything: first boot installs the update script from the tag, builds the release, and starts the recorder, the publisher and the log shipping. Nothing needs to be run twice. Go to section 6.

Stay on the tag until you have uploaded the placeholder page (section 9.4, which you reach from Check 12 after section 6): the page is uploaded from this checkout, and that step says when to go back to the main branch.

## 6. Check the server

**Not yet verified.** Agents never touch AWS, so none of the following has been run for real. The commands come from reading the scripts; the expected output is what the code will print, described as "expect something like". Until your first deploy, treat these as unverified:

- the bootstrap, diff and deploy output and timings in section 5;
- how long first boot takes, and the exact wording in `cloud-init-output.log`;
- device names (`nvme1n1`) and the console labels ("Managed", "available");
- the Session Manager connection with the hand-written agent permissions (Check 2);
- the backup object appearing in the bucket (Check 8);
- the update and rollback output on a real server (Check 9, section 8);
- the restore through a presigned link (section 10);
- the image change in section 11, including how CloudFormation reports the old volume attachment;
- re-running first-boot setup from the saved script (section 12);
- the sealed-off build (`systemd-run` as the recorder's user) during first boot and updates, and that the update really carries on when a session drops (section 8);
- reattaching the data disk by hand after a rolled-back image change (section 11);
- everything added for `recorder-v4` in section 9: how `cdk diff` draws the changes, how long the distribution takes, the two update runs on the real server, the CloudWatch agent install, the exact headers `curl` prints, how fast the alarms change state and what their emails look like.

How releases are checked: before tagging a release the agents run `npm run rehearse`, which runs the server's real build and the update script's whole life (the update from `recorder-v3`, the self-update, the publisher, a rollback and a roll forward, first boot) in an Amazon Linux container. The container has no systemd and no AWS, so it cannot show how the services actually start or anything that talks to AWS.

If anything differs from what is described, note what you saw and tell the agents; that is how this runbook gets corrected.

### Check 1. Before deploy (done in section 5.1)

The tag contains `infra/lib/systemd/` and the key parameter exists. If you skipped either, do it now: section 5.1 and section 3.

### Check 2. The server shows up in Session Manager, and a session opens

Wait 3 to 5 minutes after the deploy finished. **On the Mac:**

```
aws ssm describe-instance-information --region us-east-1 --query 'InstanceInformationList[].[InstanceId,PingStatus,PlatformName]' --output table
```

Expect a row with your `<instance-id>`, `Online` and `Amazon Linux`. In the AWS console the same shows under Systems Manager, Fleet Manager, as a managed node.

Then open a session:

```
aws ssm start-session --region us-east-1 --target <instance-id>
```

Expect `Starting session with SessionId: ...` and then a prompt like `sh-5.2$`. Type `bash` and Enter for a nicer shell. You are now **on the server** as a user called `ssm-user`, which can use `sudo`. Type `exit` (twice if you typed `bash`) to leave. Sessions close by themselves after about 20 minutes without typing.

If not:
- Empty table after 10 minutes: see "Server never appears in Session Manager" in section 12.
- `SessionManagerPlugin is not found`: install the plugin (section 1).
- The table shows the server but the session fails to start: in the console, open Systems Manager, Session Manager, Preferences. If session encryption with a KMS key, or session logging to S3 or CloudWatch, is switched on for the account, the server's permissions do not cover it. Switch those off for this account, or tell the agents.

### Check 3. First boot reached the end

First boot installs packages, downloads Node, prepares the data disk, then downloads and builds the recorder. Expect it to take 5 to 30 minutes (a new `t4g` server starts without CPU credits, so the build can be slow). **On the server**, to watch it live:

```
sudo tail -f /var/log/cloud-init-output.log
```

Press Ctrl-C to stop watching (this does not affect the setup). To check whether it has finished:

```
sudo cloud-init status --long
```

Expect `status: done` and no errors. `status: running` means wait. `status: error` means something failed; see section 12. (Exception: the server that was set up by hand after its first boot failed, before `recorder-v4`, says `status: error` for ever. That is known and harmless there; do not try to fix it.)

Then check the last steps:

```
sudo grep -n "building release\|active release\|log shipping" /var/log/cloud-init-output.log
```

Expect `building release <tag>-<sha> (this takes a few minutes)...`, then `log shipping: /solarsystem/recorder`, then `active release: /opt/solarsystem/releases/<tag>-<sha>`, where `<sha>` is 12 letters and digits. Near the end of the log, lines like `Failed to stop solarsystem-publisher.service: Unit solarsystem-publisher.service not loaded.` and the same for `solarsystem-recorder.service` are normal on first boot: there was nothing to stop yet. A line starting `warning: log shipping:` instead of `log shipping: /solarsystem/recorder` means only the copy of the logs to CloudWatch is not set up; the recorder and publisher run as usual. Carry on, and once the checks are done run `sudo solarsystem-update <tag>` once to try again (section 8).

If not: if the log ends with `user-data:` or `solarsystem-update:` followed by a message (for example `user-data: unknown ref <tag>` or `user-data: the update script is missing from <tag>`), or stops before `building release`, see "cloud-init-output.log stops before the update step" in section 12.

### Check 4. The data disk is the right one and is mounted safely

**On the server:**

```
lsblk -o NAME,SIZE,SERIAL,MOUNTPOINT
findmnt /var/lib/solarsystem
grep solarsystem /etc/fstab
```

Expect:
- `lsblk`: a 10G disk (usually `nvme1n1`) whose SERIAL is `vol` followed by the data volume's id without the dash, mounted at `/var/lib/solarsystem`. The 8G disk is the system disk.
- `findmnt`: one line with `/var/lib/solarsystem`, a device such as `/dev/nvme1n1`, `xfs`.
- `fstab`: one line `UUID=<uuid> /var/lib/solarsystem xfs defaults,nofail 0 2`. `nofail` means the server still boots if the disk is ever missing.

If not: if `findmnt` prints nothing, the disk is not mounted and the recorder will not start (it refuses to run without it). See section 12.

### Check 5. The service user has the fixed ids

```
id solarsystem
sudo ls -ln /var/lib/solarsystem
```

Expect `uid=2400(solarsystem) gid=2400(solarsystem) groups=2400(solarsystem)`, and every entry in the listing (`home`, and `solarsystem.db` with its `-wal`/`-shm` companions once the recorder has started) owned by `2400 2400`. The fixed ids mean a replacement server can read the files on the retained disk.

If not: tell the agents and include the two outputs.

### Check 6. The release is complete, read-only and has nothing extra

```
readlink /opt/solarsystem/current
ls /opt/solarsystem/current/recorder/dist/main.js
ls -l /opt/solarsystem/current/node_modules/@solarsystem/shared
ls /opt/solarsystem/current/node_modules/better-sqlite3/build/Release/*.node
ls /opt/solarsystem/current/node_modules/aws-cdk-lib
stat -c '%U %A %n' /opt/solarsystem /opt/solarsystem/releases /opt/solarsystem/current/ /opt/solarsystem/current/recorder/dist/main.js
sudo -u solarsystem touch /opt/solarsystem/current/test
```

Expect, line by line:
- `/opt/solarsystem/releases/<tag>-<sha>`.
- the `main.js` path printed back (it exists).
- a link: `... shared -> ../../shared`.
- one `.node` file path (the database driver, built for this server).
- `No such file or directory`: the deploy tools are deliberately not installed on the server.
- every line starts with `root`, and none has a `w` in the last six permission letters (for example `drwxr-xr-x` or `-rw-r--r--`).
- `Permission denied`: the recorder's user cannot change its own code.

If not: tell the agents and include the outputs.

### Check 7. The recorder runs and stays up

```
sudo systemctl status solarsystem-recorder --no-pager
```

Expect `Active: active (running) since <time>; <n>min ago`. Wait a minute and run it again: the `since` time must be the same. If it says `activating (auto-restart)` or the `since` time keeps moving, the recorder is restarting every 30 seconds; see section 12.

```
sudo journalctl -u solarsystem-recorder -n 100 --no-pager
```

Expect lines like `recorder started, database ../../../../var/lib/solarsystem/solarsystem.db`, then (after about 8 minutes for the one-time company list) `job companyList ok in ...ms`, then `job newLaunches ok ...` and `job mostActive ok ...` every minute.

```
sudo journalctl -u solarsystem-recorder --no-pager | grep -ciE 'EACCES|read-only file system|fatal'
sudo journalctl -u solarsystem-recorder --no-pager | grep -c 'CG-'
```

Expect `0` from both. The second counts lines containing the start of a CoinGecko key without printing them; it must be 0. If it is not 0, treat it as a leaked key: section 14.

```
sudo solarsystem-status
```

Expect a first line `Publisher: active`, then the same kind of report as on the Mac (section 2), growing over the first 20 minutes to similar figures.

If sudo says `command not found`, use the full path: `sudo /usr/local/bin/solarsystem-status`.

**The publisher.** It starts together with the recorder and runs once a minute:

```
sudo systemctl status solarsystem-publisher --no-pager
sudo journalctl -u solarsystem-publisher -n 20 --no-pager
```

Expect `Active: active (running)`, and in the log `publisher started, database ../../../../var/lib/solarsystem/solarsystem.db` (or the same with another path to that file) followed, about once a minute, by lines like `<time> published 61 files, 0 unchanged, 1800 ms`. The numbers vary: the first cycle, and one cycle every 30 minutes, writes many more files (the memecoin tables); the others mostly say `unchanged`. If `Publisher:` says `inactive`, `failed` or `activating`, see "Publisher not active" in section 12. On a brand-new recording the first lines may say `the recorder database is not ready (...), retrying every 30 s`: the publisher waits until the recorder has created its database, then starts by itself.

### Check 8. A backup works

```
sudo systemctl start solarsystem-backup.service
sudo systemctl status solarsystem-backup.service --no-pager
```

The first command runs one backup now and returns when it is done (a few seconds), printing nothing. The status should show `status=0/SUCCESS`. If it failed, see section 12.

**On the Mac:**

```
aws s3 ls --region us-east-1 s3://<bucket-name>/backups/
aws s3api get-bucket-versioning --region us-east-1 --bucket <bucket-name>
aws s3api get-bucket-lifecycle-configuration --region us-east-1 --bucket <bucket-name> --query 'Rules[].ID'
```

Expect one object named with today's UTC date, like `<date>.db.gz` (`<date>` looks like `2026-12-05`); `"Status": "Enabled"`; and four rule names: `expire-backups`, `expire-noncurrent`, `remove-expired-delete-markers`, `abort-incomplete-uploads`. The same is visible in the S3 console: the bucket's Properties tab (Bucket Versioning: Enabled) and Management tab (four lifecycle rules).

### Check 9. Update and rollback drill

Do this once now, so you know the commands work before you need them. It uses the same code under a second name, so nothing new runs.

**On the server**, first re-run the current version:

```
sudo solarsystem-update <tag>
```

Expect `release <tag>-<sha> is already built`, `stopping the recorder ...`, `log shipping: /solarsystem/recorder`, `active release: /opt/solarsystem/releases/<tag>-<sha>`. It restarts the recorder and the publisher; nothing else changes.

If sudo says `command not found`, use the full path: `sudo /usr/local/sbin/solarsystem-update <tag>` (the same for every `solarsystem-update` command below). If it prints `another solarsystem-update is running`, wait a few minutes and run it again; right after first boot this is normal.

Now build the same commit under another name. `<sha>` is the 12 characters at the end of the release name from `readlink /opt/solarsystem/current`:

```
sudo solarsystem-update <sha>
```

Expect `building release <sha>-<sha> ...`, a few minutes of build output, then (before it stops the recorder, and again at the end):

```
previous release: <tag>-<sha>
roll back with: sudo solarsystem-update --rollback <tag>-<sha>
```

Then roll back with exactly the printed command:

```
sudo solarsystem-update --rollback <tag>-<sha>
```

Expect `active release: /opt/solarsystem/releases/<tag>-<sha>` and a hint pointing back at `<sha>-<sha>`. Check Check 7 again (`systemctl status`, `solarsystem-status`).

If your session drops at any point during these commands, open a new one, run the same command again (it reuses a release that was already built and finishes the switch), then run Check 7.

Later, after a fourth different release exists, `ls /opt/solarsystem/releases` should show three releases (the update keeps the newest three, and never deletes the active one or the one you would roll back to).

### Check 10. After any later deploy that changes `recorderRef` or the first-boot script

A deploy with a different `recorderRef`, or one whose `infra/lib/user-data.sh` changed, stops and starts the server once (it does not replace it and does not change the running code; section 8). From `recorder-v4` on, changes to the update script alone no longer do this: the server fetches that script from the repository instead of carrying a copy. After such a restart, open a session and repeat Check 4 (`findmnt /var/lib/solarsystem`) and Check 7 (`systemctl status`, `solarsystem-status`, which must say `Publisher: active`). The recorder and the publisher should be running again within a minute or two of the server starting.

### Check 11. After an image change

Only when you change the image on purpose: follow section 11, then repeat Checks 4 to 7 on the new server.

### Check 12. After a first deploy: the public side

On a first deploy (section 5), the stack has made the public address, but the placeholder page is not uploaded and nobody receives the alarm emails yet. Do sections 9.4, 9.5 and 9.6 now, still on the tag you deployed. Skip 9.1 to 9.3: they are only for adding `recorder-v4` to a server that runs `recorder-v3`.

## 7. Day to day

The two alarms (below) email you when publishing stops or the recorder goes quiet, so you no longer need to look every day. A look now and then, and after every alarm email, is still worth it.

**Status.** On the server:

```
sudo solarsystem-status
```

The first line says whether the publisher is running (`Publisher: active`). Then it shows counts, the API calls used today (UTC day) against the 22,000 cap, the database size, and for each job the start time of its last successful run. Times are UTC.

**The log.** On the server:

```
sudo journalctl -u solarsystem-recorder -n 200 --no-pager
sudo journalctl -u solarsystem-recorder --since "1 hour ago" --no-pager | grep -E 'failed|refused|ended|interrupted|skipped'
```

The first shows the last 200 lines. The second shows only the lines worth reading. The log is capped at 200 MB in total, so old lines disappear on their own.

**How often each job runs:**

| Job | Runs | What |
|---|---|---|
| `newLaunches` | every minute | newest pools; never paused by the budget |
| `mostActive` | every minute | highest-volume pools, 2 pages (3 before `recorder-v6`) |
| `stockMarkets` | every 15 minutes | prices and market caps of the stocks |
| `activeSweep` | every 30 minutes or longer | every pool with volume; the interval grows as the universe grows, to keep to its share of the daily budget |
| `fullSweep` | every 12 hours or longer | every pool, newest first; also grows |
| `companyList` | daily (full refresh weekly) | the list of tokenized stocks; the very first run takes about 8 minutes |
| `wideActive` | every 2 hours (from `recorder-v6`) | the wider collection: the traded pools of the stock tokens the main listing covers thinly or not at all (section 16) |

When a sweep's interval grows, the log says `activeSweep interval lengthened to <n>s (<pages> pages)`. That is expected.

**Healthy after an hour:** `Last success newLaunches` and `mostActive` within the last two minutes, except while a sweep runs: the jobs run one at a time, so the one-minute jobs pause during a sweep (about 1.5 minutes for the active sweep and about 6 for the full sweep today, longer as the universe grows), and from `recorder-v6` also for about two minutes every two hours while the wider pass runs (114 seconds measured), which is normal; `stockMarkets` within 15 minutes; `activeSweep` within its interval (30 minutes at first); `fullSweep` and `companyList` once, near the start; no `failures`; `Incomplete sweeps in a row: activeSweep 0, fullSweep 0, wideActive 0` (from `recorder-v6`, `wideActive` may show any number: see below); API calls well under 22,000.

**Healthy after a day:** the same, plus `fullSweep` within the last 12 hours and `companyList` within 24 hours. Pools and memecoins grow by several hundred a day. API calls stay under 22,000; the budget pauses the less urgent jobs before the cap (the log says `job <name> skipped: daily budget` once a day if it happens). Seeing that regularly means the universe has outgrown the budget: tell the agents.

**"(n failures, next retry <time>)" after a job.** That job failed n times in a row and will try again at that time (after 5 minutes, then 10, 20, and so on, never later than its normal interval). One or two now and then are normal (a network hiccup or a busy API). A number that keeps rising over hours means it keeps failing: look at the log lines with `failed` and tell the agents.

**"Incomplete sweeps in a row" above 0.** A sweep ended without reaching its end: a page came back unreadable, it hit its page cap, or it failed. A sweep stopped by a restart or an update does not count. If it keeps growing over several sweeps, tell the agents. Until then, nothing is lost: pools are only marked inactive after two complete sweeps missed them. **`wideActive` is different:** it counts the wider passes in a row in which at least one stock token was not read to its end. At today's size every pass stops at its call limit before it has read every token (the rest are read in later passes), and a busy stock token can have more traded pools than one pass reads, so it grows by one every pass (about 12 a day). That is normal and needs nothing; see the `wideActive` row in section 12.

**"ACCESS REFUSED SINCE <time>" (probing).** CoinGecko refused the key (HTTP 401 or 403). The recorder stops all jobs and makes one test call every 10 minutes. If access comes back it resumes by itself and logs `access restored`.

**"RECORDING ENDED AT <time>".** The refusal lasted over an hour. The recorder keeps everything recorded so far and now tests once an hour; it still resumes by itself if access comes back.

What to do for either: check the key in your CoinGecko developer dashboard (is it still active, is the quota used up?). If you replaced the key, store the new one with the commands in section 3 plus `--overwrite`, then on the server run `sudo systemctl restart solarsystem-recorder`. The recorder picks up the new key on start and resumes at its next test call (within 10 minutes, or within an hour once "recording ended" shows).

**Disk space.** Now and then:

```
df -h /var/lib/solarsystem /
```

The data disk is 10 GB, the system disk 8 GB. If either is over 70% used, tell the agents.

**The publisher.** On the server:

```
sudo journalctl -u solarsystem-publisher -n 50 --no-pager
sudo journalctl -u solarsystem-publisher --since "1 hour ago" --no-pager | grep -E 'failed|not ready|could not'
```

The first shows the last 50 lines: normally one line a minute like `published <n> files, <m> unchanged, <ms> ms`. The second shows only the lines worth reading: `publish cycle failed: ...` (that minute's upload did not finish; the next minute tries again), `heartbeat failed: ...` (the files were published but the alarm metric was not sent), `the recorder database is not ready ...`, and `could not ...` about the planet history; from `recorder-v7` on also `replay state failed: ...` (that 30-minute build of the replay file failed; everything else was published, and it is tried again 30 minutes later; section 18.2). One now and then is harmless. The same message every minute for 10 minutes means something is wrong: tell the agents what it says, replacing any ids, names or addresses with placeholders.

**The publisher's own small database.** The publisher keeps one sample per planet per hour in `/var/lib/solarsystem/publisher.db`, beside the recorder's database, to work out each planet's "usual activity". It is **not** backed up, on purpose: everything in it can be lost without harm. If it is ever lost, the publisher starts a new one by itself, and "usual activity" simply counts from that day. If it is damaged, the publisher logs `could not open the planet history, publishing without it` and carries on publishing everything else; tell the agents. Never delete or move `solarsystem.db`; `publisher.db` is the only file there that is safe to lose.

**Alarm emails.** Once you have subscribed (section 9.5), AWS emails you whenever an alarm changes state: once when it goes into alarm (`ALARM`) and once when it recovers (`OK`). The email's subject names the alarm; its name contains `PublishedOk` or `RecorderIdle`. Both alarms are measured by the publisher, which sends two numbers to CloudWatch every minute; if it sends nothing, both alarms count that as bad.

| Email | What it means | What to do |
|---|---|---|
| `ALARM` for `PublishedOk` | Nothing has been published successfully for about 10 to 15 minutes. The site keeps showing the last files, and its label beside the name turns to "Delayed: data is <n> minutes old" (on the old placeholder page, "Stale"). | On the server: `sudo solarsystem-status` (first line) and the publisher's log (above). If the publisher is not active, see "Publisher not active" in section 12. If it is active and the log shows `publish cycle failed`, tell the agents what it says, replacing any ids, names or addresses with placeholders. If the log shows normal `published` lines but also `heartbeat failed`, the files are fine and only the alarm metric is failing: tell the agents. |
| `ALARM` for `RecorderIdle` | The recorder has made no API call for about 20 to 25 minutes. Also expected once the recording has ended. (While CoinGecko refuses the key and the recorder is only probing, every request still counts, so this alarm stays quiet.) | On the server: `sudo solarsystem-status`. `ACCESS REFUSED SINCE` or `RECORDING ENDED AT`: see those entries above. Otherwise check Check 7 (is the recorder running?) and its log with `failed`. If the recorder looks healthy, tell the agents. |
| Both `ALARM` emails at about the same time | Most likely the publisher itself has stopped (it measures both). | As for `PublishedOk`, first. |
| `OK` for either | That alarm has recovered. | Nothing. |

Right after a deploy that creates the alarms, both are in `ALARM` until the publisher has run for a few minutes (section 9.6 explains the emails you may get then). After a rollback to a release from before the publisher, both go into `ALARM` within about 15 minutes; that is intended (section 9.8).

**Logs in CloudWatch.** The recorder's, publisher's and backup's log lines are also copied to CloudWatch Logs, log group `/solarsystem/recorder`, kept 30 days. This lets you read them without a session, and keeps them if the server is lost. Lines are copied from the moment the copying was set up; nothing older. To read them, in the AWS console: CloudWatch, Logs, Log groups, `/solarsystem/recorder`, then the one log stream (it is named after the instance). Or on the Mac:

```
aws logs tail /solarsystem/recorder --region us-east-1 --since 10m --format short
```

Expect the same lines as `journalctl` shows on the server, each starting with a time. Nothing printed means no lines arrived in the last 10 minutes: see "Logs do not reach CloudWatch" in section 12. The copying is optional by design: if it breaks, the recorder and the publisher carry on.

## 8. Update the recorder to a new version, and roll back

**This is the only way the running code changes.** A `cdk deploy` with a new `recorderRef` does not change it (it only restarts the server; section 6, Check 10).

When the agents tell you there is a new version `<tag>`, **on the server:**

```
sudo solarsystem-update <tag>
```

**One run is enough** (from `recorder-v4` on; the one-time exception, the move from `recorder-v3` to `recorder-v4`, is in section 9.3). The update script updates itself: if the new version carries a newer copy of `solarsystem-update`, the command installs that copy, says `updating solarsystem-update itself...` (before `building release`), and carries on with the new copy in the same run.

It checks the data disk is mounted and no other update is running, downloads the new version, builds a copy of it as the recorder's user (in a sealed-off build that cannot see the data disk) while the old one keeps recording, makes the result read-only, checks its scripts are exactly the downloaded ones and that it has every file it needs, and only then stops the publisher and the recorder and switches. Then it starts both again and refreshes the log shipping. Expect, after a few minutes of build output:

```
building release <tag>-<sha> (this takes a few minutes)...
...
previous release: <old-release-name>
roll back with: sudo solarsystem-update --rollback <old-release-name>
stopping the recorder (can take up to 5 minutes while it finishes its current step)...
log shipping: /solarsystem/recorder
active release: /opt/solarsystem/releases/<tag>-<sha>
previous release: <old-release-name>
roll back with: sudo solarsystem-update --rollback <old-release-name>
```

Copy the `roll back with` line into your notes. Then run Check 7 (it includes the publisher).

Stay in the session until it finishes. The update ignores a dropped session and carries on, but you cannot see the result. If your session drops at any point, open a new one, run the same command again (it reuses the release if it was already built and finishes the switch), then run Check 7.

After an update, the server runs newer code than the stack's `recorderRef`. That does not matter day to day. It matters only when the server is rebuilt (sections 11 and 12), which is why those steps tell you to deploy with the running tag.

Possible messages and what they mean:

| Message | Meaning |
|---|---|
| `unknown ref` | the tag does not exist on GitHub; check the spelling |
| `invalid ref` | the name has characters that are not allowed |
| `another solarsystem-update is running` | another update is still running; wait a few minutes and run the command again (right after first boot this is normal) |
| `the build changed ...`, `the build added or removed files ...`, `the build left links ...` | the build touched the server scripts, which it must never do; nothing was switched; tell the agents |
| `/var/lib/solarsystem is not mounted ...` | the data disk is missing; nothing was changed; section 12 |
| `release ... is missing <file>; the recorder was not touched` | that version is incomplete; tell the agents |
| `npm error` lines, then the command ends | the build failed; the old version is still running; tell the agents |
| `updating solarsystem-update itself...` | the new version has a newer update script; it was installed and the run carries on with it. Normal |
| `warning: log shipping: <what failed> (the recorder and publisher are unaffected)` | only the copy of the logs to CloudWatch could not be set up or refreshed; the update itself succeeded. Run the same update command again later; if the warning comes back, tell the agents with its text |
| `this release has no log shipping files; log shipping is left as it is` | you switched to a release from before `recorder-v4`; the log copying keeps running as it was. Normal on such a rollback |
| `Failed to stop solarsystem-publisher.service: Unit solarsystem-publisher.service not loaded.` (or `not found`) | there was no publisher to stop yet. Normal the first time a server gets the publisher |

**If the update command itself is ever broken.** Should a self-update ever install a broken `solarsystem-update` (every run fails at once with a shell error, before `building release`), put back the copy that came with the running release, then run your update again:

```
sudo install -m 755 /opt/solarsystem/current/infra/lib/update-recorder.sh /usr/local/sbin/solarsystem-update
```

This prints nothing when it works. Use this command only while a `recorder-v4` or later release is active (`readlink /opt/solarsystem/current`): after a rollback to a `recorder-v3-` release it would put back the old two-run update script. Then tell the agents.

**Roll back** to the version you had before:

```
sudo solarsystem-update --rollback <old-release-name>
```

It switches to a version already on the server, without downloading anything. To see which versions are on the server: `ls /opt/solarsystem/releases`. The three newest are kept, plus always the active one and the last rollback target.

A rollback keeps the newest `solarsystem-update`: it never puts back an older copy of the update script. Rolling back to a release from before the publisher (a name starting `recorder-v3-`) stops and disables the publisher; section 9.8 says what that means for the site and the alarms. To go forward again, run `sudo solarsystem-update <tag>` with the newer tag (one run; it reuses the release already built).

## 9. Publisher and public address (release recorder-v4)

This section adds the publisher, the public address, the two alarms and the log copying to the stack and server you already have, which run `recorder-v3`. Do it once, top to bottom. It takes about an hour, most of it waiting.

If you are deploying from scratch instead (no stack yet), section 5 sets all of this up in one deploy: skip 9.1 to 9.3, and do 9.4 to 9.6 after section 6 (Check 12 sends you here).

What happens to the recording: the deploy in 9.2 stops and starts the server once (a minute or two without recording), and each update run in 9.3 stops the recorder for up to 5 minutes while it switches. Nothing recorded is lost; the recorder carries on where it stopped.

### 9.1 Before you deploy: check the server and take a backup

This is the first time the server will be stopped and started on purpose (by the deploy in 9.2). Check that it will come back by itself, and take a fresh backup first. Do not deploy anything until this step is done.

Open a session (section 6, Check 2) with the `<instance-id>` from your notes. **On the server:**

```
grep solarsystem /etc/fstab
systemctl is-enabled solarsystem-recorder
sudo systemctl start solarsystem-backup.service
sudo systemctl status solarsystem-backup.service --no-pager
```

Expect:
- `grep`: exactly one line, `UUID=<uuid> /var/lib/solarsystem xfs defaults,nofail 0 2`. This line is what mounts the data disk again after the server is stopped and started. Without it the recorder would not come back.
- `is-enabled`: `enabled`.
- the third command is the "Take one now" backup of section 10; it prints nothing and returns in a few seconds. The status must show `status=0/SUCCESS`.

If the `grep` prints nothing, or `is-enabled` says anything other than `enabled`, or the backup failed: **do not deploy.** Tell the agents what you saw (in words; no ids). Then type `exit` to leave the session.

### 9.2 Preview and deploy

**On the Mac**, in a terminal where you have set `AWS_PROFILE` and the region (section 1), from the repository folder:

```
git fetch --tags
git ls-remote --tags origin recorder-v4
git checkout recorder-v4
source ~/.nvm/nvm.sh && nvm use
npm ci
```

The second command must print one or two lines ending in `refs/tags/recorder-v4`; if it prints nothing, the tag is not on GitHub yet: stop and ask the agents. Expect `HEAD is now at ...` from the checkout. Stay on this tag until 9.4 says to go back to the main branch.

Preview the changes. Use the same `<ami-id>` as always (section 4); a different one would replace the server.

```
cd infra
npx cdk diff -c recorderRef=recorder-v4 -c amiId=<ami-id>
```

**If the site has a domain (section 25), add `-c siteDomain=solarsystem.<domain> -c siteCertId=<certificate-id>` to the end of this command.** Without them the domain is taken off the site. (This section records the `recorder-v4` release, which was deployed before the domain existed.)

This changes nothing. Read the whole output. Expect:

- An "IAM Statement Changes" table whose lines all start with `[+]` (added): `cloudwatch:PutMetricData` (with a condition naming the `SOLarSystem` namespace); `logs:CreateLogStream`, `logs:PutLogEvents`, `logs:DescribeLogStreams` on the new log group; and `s3:GetObject` for the principal `Service:cloudfront.amazonaws.com` on the bucket's `site/*` and `data/*` (never on `backups/*` or on the whole bucket).
- `Resources`, added, each marked `[+]`: one `AWS::CloudFront::Distribution`, one `AWS::CloudFront::OriginAccessControl`, one `AWS::CloudFront::CachePolicy`, one `AWS::CloudFront::ResponseHeadersPolicy`, one `AWS::SNS::Topic`, two `AWS::CloudWatch::Alarm`, one `AWS::Logs::LogGroup`. Eight in all.
- `Resources`, changed in place, each marked `[~]`:
  - `AWS::S3::Bucket` `Bucket83908E77`: `LifecycleConfiguration` (two rules added: earlier versions of `data/` files expire after a day, and old table files after two days).
  - `AWS::S3::BucketPolicy`: the CloudFront read above.
  - `AWS::IAM::Policy` (the server's permissions): the additions above.
  - `AWS::EC2::Instance` `InstanceC1063A87`: `UserData` only, followed by a long block of changed text (the first-boot script; you do not need to read it). Inside that block, lines marked `[-]` (old text) and `[+]` (new text) are expected. This change makes CloudFormation **stop and start** the server once. It must not say it replaces it.
  - `AWS::CDK::Metadata`: CDK's own note; harmless.
- `Outputs`, added: `SiteUrl`, `DistributionId`, `AlarmTopicArn`.

**Stop and ask the agents, without deploying,** if you see any of these:

- a resource line starting with `[-]`, like `[-] AWS::...` (a resource removed), or a `[-]` line in the "IAM Statement Changes" table (a permission removed). `[-]` lines inside the server's `UserData` block are fine (above);
- the words `requires replacement` or a `[-/+]` mark on any resource: those mean a definite replacement;
- the words `may be replaced` on anything other than the two expected cases. **Expected whenever the server's `UserData` changes, as it does in this release:** the server, `InstanceC1063A87`, says `may be replaced` with `UserData (may cause replacement)` as the only property under it, and `DataVolumeAttachment` says `may be replaced` with `InstanceId (may cause replacement)` and a value like `{{changeSet:KNOWN_AFTER_APPLY}}`. CloudFormation cannot promise in a preview that the server keeps its id, so it hedges; for a server like this one (its root disk is an EBS volume) a `UserData` change restarts the server and does not replace it, and the attachment is then left alone. If the server lists any property besides `UserData`, or any other resource says `may be replaced`, stop;
- any change at all to `DataVolume175940C2` (the data disk). The ones that must never be replaced are `Bucket83908E77` (the bucket), `DataVolume175940C2` (the data disk), `InstanceC1063A87` (the server), `DataVolumeAttachment`, `InstanceRole3CCE2F1D` (the server's identity), `Vpc8378EB38` (the network) and `InstanceSg4966687D` (the firewall);
- a change to the server other than `UserData` (for example its image, type, subnet or disks);
- a resource type not listed above.

When you ask, describe what you saw in words, or copy the lines after replacing every account id, bucket name and other value with a placeholder like `<bucket-name>`.

If the preview matches, deploy:

```
npx cdk deploy -c recorderRef=recorder-v4 -c amiId=<ami-id>
```

**If the site has a domain (section 25), add `-c siteDomain=solarsystem.<domain> -c siteCertId=<certificate-id>` to the end of this command.** Without them the domain is taken off the site.

CDK lists the permission changes and asks `Do you wish to deploy these changes (y/n)?`. Type `y` and Enter. Expect progress lines for about 10 to 25 minutes; the CloudFront distribution alone often takes 5 to 15. Somewhere in the middle the server is stopped and started (the instance shows `UPDATE_IN_PROGRESS` for a few minutes); recording pauses for a minute or two and resumes by itself. The deploy ends with `✅  SolarSystemStack` and an `Outputs:` list of five values: `AlarmTopicArn`, `BucketName`, `DistributionId`, `InstanceId` and `SiteUrl`. The `BucketName` and `InstanceId` are the same as before. All five are private: do not copy them anywhere shared. You do not need to write the new ones down; the steps below read them from the stack.

If the terminal stops with an error part-way, do not run the deploy again while the stack is busy: open the CloudFormation console, stack `SolarSystemStack`, and wait until its status is `UPDATE_COMPLETE` or `UPDATE_ROLLBACK_COMPLETE`. A rollback puts everything back as it was; read the Events tab for the first failure and see section 12.

The deploy does **not** change the code running on the server: it still runs `recorder-v3`, without a publisher. That is the next step.

### 9.3 Update the server: run the update twice, this one time

Open a session (section 6, Check 2) with the `<instance-id>` from your notes. Wait two or three minutes after the deploy finished, so the server has started again. **On the server**, first check that it came back properly (this is section 6, Check 10):

```
findmnt /var/lib/solarsystem
sudo systemctl status solarsystem-recorder --no-pager
```

Expect `findmnt` to print one line with `/var/lib/solarsystem`, a device such as `/dev/nvme1n1` and `xfs`, and the status to show `Active: active (running)`. There is no publisher yet, so `sudo solarsystem-status` shows no `Publisher:` line or says `Publisher: inactive`; that is right at this point. If `findmnt` prints nothing, the data disk did not mount: do not run the update; see "`solarsystem-update` says the data disk is not mounted" in section 12 and tell the agents.

Then, still **on the server**:

```
sudo /usr/local/sbin/solarsystem-update recorder-v4
```

**Why twice, this one time only.** The command that runs is the update script already on the server, from `recorder-v3`, which does not know about the publisher. This first run builds `recorder-v4`, switches the recorder to it, and installs the new update script, but it cannot start the publisher. The second run uses the new script: it finds the release already built, then installs and starts the publisher and sets up the log copying. From now on the update script updates itself, and one run is always enough.

**Run 1.** Expect, over a few minutes (the `...` stands for the build output):

```
building release recorder-v4-<sha> (this takes a few minutes)...
...
previous release: recorder-v3-<sha>
roll back with: sudo solarsystem-update --rollback recorder-v3-<sha>
stopping the recorder (can take up to 5 minutes while it finishes its current step)...
active release: /opt/solarsystem/releases/recorder-v4-<sha>
previous release: recorder-v3-<sha>
roll back with: sudo solarsystem-update --rollback recorder-v3-<sha>
```

(the two `<sha>` values differ; `recorder-v3-<sha>` is the name of the release running now, which `readlink /opt/solarsystem/current` also shows). **Copy the `roll back with` line into your notes now**: run 2 does not print it again, because by then the active release is already `recorder-v4`. At this point `sudo solarsystem-status` starts with `Publisher: inactive`. That is expected until run 2.

If run 1 ends with `solarsystem-update:` and a message, see the table of messages in section 8; nothing was switched unless you saw `active release`.

**Run 2.** The same command again:

```
sudo /usr/local/sbin/solarsystem-update recorder-v4
```

Expect, after a minute or two (installing the CloudWatch agent takes most of it):

```
release recorder-v4-<sha> is already built
stopping the recorder (can take up to 5 minutes while it finishes its current step)...
Failed to stop solarsystem-publisher.service: Unit solarsystem-publisher.service not loaded.
...
log shipping: /solarsystem/recorder
active release: /opt/solarsystem/releases/recorder-v4-<sha>
```

The `Failed to stop solarsystem-publisher.service` line (its last words may be `not found` instead) is harmless: the script stops the publisher before every switch, and this time there was none yet. A few `Created symlink ...` lines are normal too. There is no `roll back with` line this time (see run 1).

If you see `warning: log shipping: ... (the recorder and publisher are unaffected)` instead of `log shipping: /solarsystem/recorder`, only the log copying failed; carry on with the checks below, then run `sudo solarsystem-update recorder-v4` once more later. If the warning comes back, tell the agents its text.

If your session drops during either run, the run carries on by itself. Open a new session and run the same command again; if it says `another solarsystem-update is running`, the dropped run is still going: wait a few minutes and try again. What counts is the end state: once a run has ended with `active release: /opt/solarsystem/releases/recorder-v4-<sha>`, `sudo solarsystem-status` must start with `Publisher: active`; if it says `inactive`, run the command once more.

**Check the publisher:**

```
sudo solarsystem-status
sudo journalctl -u solarsystem-publisher -n 20 --no-pager
```

The status must start with `Publisher: active`. The log must show `publisher started, database ...` and then, within two minutes, a line like `<time> published <n> files, 0 unchanged, <ms> ms`; after that one line a minute. If not, see "Publisher not active" in section 12. Then run Check 7 for the recorder.

**Check the log copying:**

```
systemctl is-active solarsystem-logship
sudo tail -n 3 /var/log/solarsystem/services.log
systemctl is-enabled logrotate.timer
sudo tail -n 20 /opt/aws/amazon-cloudwatch-agent/logs/amazon-cloudwatch-agent.log
```

Expect, in order: `active`; three recent lines from the recorder or publisher (each with today's date and time); `enabled`; and agent lines with no `AccessDenied` in them. If `logrotate.timer` is not `enabled`, or the agent log shows `AccessDenied`, tell the agents (the recorder and publisher are unaffected either way). In a few minutes the lines also appear in the console: CloudWatch, Logs, Log groups, `/solarsystem/recorder`, with one log stream holding recent lines.

### 9.4 Upload the placeholder page

**From `site-v1` on, the public page is the web app, uploaded by sections 15.4 to 15.6.** This section remains only for going back to the placeholder from the `recorder-v4` tag (15.7).

The public address shows whatever is in the bucket's `site/` folder. Until you upload the page, it answers "not found".

**On the Mac**, in the repository folder (if you are still in `infra/`, type `cd ..`), with `recorder-v4` still checked out. First put the bucket name into a variable, without printing it:

```
BUCKET=$(aws cloudformation describe-stacks --region us-east-1 --stack-name SolarSystemStack --query "Stacks[0].Outputs[?OutputKey=='BucketName'].OutputValue" --output text)
case "$BUCKET" in "" | None) echo "BucketName is NOT set";; *) echo "BucketName is set";; esac
```

Expect `BucketName is set`. If not, check your profile and region (section 1).

Then a dry run, which changes nothing and lists what the upload would do:

```
aws s3 sync infra/site "s3://$BUCKET/site/" --delete --cache-control "max-age=60" --region us-east-1 --dryrun
```

Expect exactly four lines starting `(dryrun) upload: infra/site/`, for `404.html`, `index.html`, `site.css` and `status.js`, and **no** line with `delete`. Check that the command says `/site/` after the bucket: `--delete` removes anything in the target folder that is not in `infra/site`, so pointed at the whole bucket it would delete the backups and data files. If you see a `delete` line whose path is not under `/site/`, stop and ask the agents.

Now the same command without `--dryrun`:

```
aws s3 sync infra/site "s3://$BUCKET/site/" --delete --cache-control "max-age=60" --region us-east-1
```

Expect the same four lines without `(dryrun)`. `max-age=60` means a later upload shows up on the site within about a minute. Run this step again whenever the agents change the placeholder page.

Now you can go back to the main branch: `git checkout main`.

### 9.5 Subscribe to the alarm emails

Do this after the publisher is running (9.3), so you do not start with a pile of alarm emails. The alarms send nothing until an address is subscribed and confirmed. Run these in your terminal only; never paste the topic ARN or your email address anywhere shared.

**On the Mac:**

```
TOPIC=$(aws cloudformation describe-stacks --region us-east-1 --stack-name SolarSystemStack --query "Stacks[0].Outputs[?OutputKey=='AlarmTopicArn'].OutputValue" --output text)
case "$TOPIC" in arn:aws:sns:*) echo "AlarmTopicArn is set";; *) echo "AlarmTopicArn is NOT set";; esac
aws sns subscribe --region us-east-1 --protocol email --topic-arn "$TOPIC" --notification-endpoint <your-email>
```

Expect `AlarmTopicArn is set`, then `{"SubscriptionArn": "pending confirmation"}` (spread over a few lines). Within a few minutes an email from AWS Notifications arrives at that address, with a subject like "AWS Notification - Subscription Confirmation". Open it and click **Confirm subscription**. A page saying the subscription is confirmed opens in the browser.

Check it:

```
aws sns list-subscriptions-by-topic --region us-east-1 --topic-arn "$TOPIC" --query "length(Subscriptions[?SubscriptionArn!='PendingConfirmation'])" --output text
```

Expect `1`. `0` means the link in the email was not clicked yet (AWS lists an unconfirmed subscription as `PendingConfirmation`). This prints a count only, never the ARN. If no email arrives within 10 minutes, look in the spam folder; if it is not there, run the `subscribe` command again (check the address). The confirmation link stops working after a few days; then also run `subscribe` again.

### 9.6 Checks, from the Mac

Wait until the publisher has run for at least five minutes. **On the Mac**, put the site address into a variable without printing it:

```
SITE=$(aws cloudformation describe-stacks --region us-east-1 --stack-name SolarSystemStack --query "Stacks[0].Outputs[?OutputKey=='SiteUrl'].OutputValue" --output text)
case "$SITE" in https://*.cloudfront.net) echo "SiteUrl is set";; *) echo "SiteUrl is NOT set";; esac
```

Expect `SiteUrl is set`.

**1. The newest data file is served, compressed, with its cache time and the security headers:**

```
curl -sI "$SITE/data/v1/meta.json"
```

Expect a first line `HTTP/2 200`, and among the other lines (in any order, mixed with others such as `date`, `etag`, `x-cache` and `via`):

```
content-type: application/json
content-encoding: gzip
cache-control: public, max-age=15
strict-transport-security: max-age=31536000
x-content-type-options: nosniff
x-frame-options: DENY
referrer-policy: strict-origin-when-cross-origin
content-security-policy: default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: https://assets.coingecko.com https://coin-images.coingecko.com; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
```

If the first line says `404`: the publisher has not published yet, or is not running; go back to "Check the publisher" in 9.3, wait a minute (a "not found" answer is remembered for 10 seconds) and try again. If any of the five security headers (the last five lines) is missing, tell the agents which.

**2. It updates every minute:**

```
curl -s --compressed "$SITE/data/v1/meta.json" | grep -o '"generatedAt":[0-9]*\|"state":"[a-z]*"'
```

Expect two lines: `"generatedAt":` followed by a number (the time of that file, in seconds), and `"state":"live"`. Wait two minutes and run it again: the number must be larger, by about 60 to 180. If it has not moved after five minutes, the publisher is not publishing; see "Publisher not active" in section 12. If `state` is `paused` or `ended`, CoinGecko is refusing the key (section 7).

**3. The backups cannot be reached through the public address:**

```
curl -sI --path-as-is "$SITE/backups/" | head -n 1
curl -sI --path-as-is "$SITE/backups/x" | head -n 1
curl -sI --path-as-is "$SITE/../backups/x" | head -n 1
curl -sI --path-as-is "$SITE/data/../backups/x" | head -n 1
```

`--path-as-is` makes `curl` send the `..` exactly as typed instead of tidying it away itself. Expect `HTTP/2 404` from each of the four. A `400` instead is also fine: the request was refused. If any answers `200`, or a page listing files, **stop and tell the agents at once**; until they answer, nothing else needs doing, but do not leave it.

**4. The page and the "not found" page:**

```
curl -sI "$SITE/" | head -n 1
curl -sI "$SITE/status.js" | grep -i '^cache-control\|^content-type'
curl -sI "$SITE/no-such-page" | grep -i '^HTTP\|^content-type'
```

Expect `HTTP/2 200`; then `cache-control: max-age=60` and a `content-type` of `text/javascript` or `application/javascript`; then `HTTP/2 404` with `content-type: text/html`. If the last one shows `application/xml` instead, the `404.html` page is missing: do 9.4 again.

Checks 4 and 5 are for the placeholder page. Once the web app is uploaded (`site-v1` and later), use the checks in 15.6 instead; for `site-v3` and later, the checks in the browser are in 17.4.

**5. In a browser:**

```
open "$SITE"
```

This opens the page in your default browser (the address is in the address bar; keep it out of screenshots you share). Expect the name SOLarSystem, a status line in green saying `LIVE, updated <n> seconds ago` (n is normally under 90), a line with the counts (planets, stars, memecoins, moons), "Data by CoinGecko API" and the two lines saying it is not affiliated with CoinGecko and is not financial advice. The status refreshes every 30 seconds.

If not:
- `Stale: last update <n> minutes ago`: the publisher has stopped publishing; see "Publisher not active" in section 12.
- `Status unavailable`: the page could not read `/data/v1/meta.json`; repeat check 1.
- `Paused` or `Recording ended on <date>`: CoinGecko is refusing the key (section 7).
- `Live status needs JavaScript.` stays: the browser did not run the page's script. Reload once. If it stays, tell the agents which browser you use.
- "not found": do 9.4 again.

**6. Both alarms read OK.** Within 15 minutes of the publisher starting:

```
aws cloudwatch describe-alarms --region us-east-1 --query 'MetricAlarms[].[MetricName,StateValue]' --output table
```

Expect two rows, `PublishedOk | OK` and `RecorderIdleSec | OK` (if the account has other alarms, they are listed too). The same is in the console under CloudWatch, Alarms, All alarms. Both alarms are in `ALARM` from the moment the deploy created them until the publisher has reported for a few minutes, so depending on when you confirmed the subscription you get either nothing, one `OK` email per alarm, or one `ALARM` and then one `OK` email per alarm. All three are fine. If either still says `ALARM` 15 minutes after the publisher started, look in the publisher's log for `heartbeat failed` (section 7) and tell the agents what it says, replacing any ids, names or addresses with placeholders.

### 9.7 Day to day from now on

Section 7 now covers the publisher too. Read its new parts once: "Alarm emails" (what each email means and what to do), "The publisher" (where its log is: `sudo journalctl -u solarsystem-publisher -n 50 --no-pager`), "The publisher's own small database" (`publisher.db` is not backed up, and why that is fine), and "Logs in CloudWatch".

### 9.8 Rolling back

If `recorder-v4` misbehaves, roll back with the line you noted in run 1, **on the server**:

```
sudo solarsystem-update --rollback recorder-v3-<sha>
```

Expect `this release has no log shipping files; log shipping is left as it is`, `active release: /opt/solarsystem/releases/recorder-v3-<sha>` and a `roll back with` hint pointing at `recorder-v4-<sha>`. The recorder runs the old version again. Because `recorder-v3` has no publisher, the rollback stops and disables the publisher (its service file stays on the server, unused). Then:

- the public files stay exactly as last written, so the page shows `Stale: last update <n> minutes ago`;
- both alarms go into `ALARM` within about 10 to 15 minutes (the publisher sends both measurements, and nothing sent counts as bad). That is intended: the alarms are telling you the public data has stopped;
- the log copying keeps running, and the update script stays the new one;
- `solarsystem-status` on `recorder-v3` has no `Publisher:` line, so Check 7 and the "Publisher not active" row in section 12, which look for that line, do not apply until you go forward again. Its absence is expected here.

Tell the agents what went wrong. To go forward again later: `sudo solarsystem-update recorder-v4` (or the newer tag the agents give you), once; the update script is already the new one.

### 9.9 Cost

About $21 to $24 a month in all, up from $17 to $18: the publisher's uploads to the bucket, two metrics, two alarms and a little log storage. CloudFront itself stays within the free tier at hackathon traffic. Section 0 has the breakdown.

### 9.10 Tear down

`cdk destroy` (section 13) now also deletes the distribution, the alarm topic with its subscription, both alarms and the log group with its logs. The bucket and the data disk stay, as before; the bucket then still holds the last public files and the page (section 13 says how to find and delete it).

## 10. Backups

**When:** every day at 03:00 UTC, as a compressed copy of the database in `s3://<bucket-name>/backups/<date>.db.gz`. The copy is taken safely while the recorder keeps running. If the server was off at 03:00, the backup runs when it next starts. A second backup on the same day replaces that day's file (the older copy stays as an earlier version).

**How long they are kept:** each daily file for about 14 days as the current object, plus up to 14 more days as an earlier version after it expires or is replaced. So you can go back roughly two to four weeks. This keeps running even after a tear-down: **every backup in the bucket is deleted automatically within about four weeks of the last one.** To keep a backup for good, fetch it to your own storage.

**See when the next one runs**, on the server:

```
systemctl list-timers solarsystem-backup.timer --no-pager
```

**Take one now**, on the server:

```
sudo systemctl start solarsystem-backup.service
```

**List them**, on the Mac:

```
aws s3 ls --region us-east-1 s3://<bucket-name>/backups/
aws s3api list-object-versions --region us-east-1 --bucket <bucket-name> --prefix backups/ --query 'Versions[].[Key,VersionId,LastModified,IsLatest]' --output table
```

The first shows the current files, the second also the earlier versions.

**Fetch one to the Mac** (your own AWS credentials can read the bucket; the server's cannot):

```
aws s3 cp --region us-east-1 s3://<bucket-name>/backups/<date>.db.gz ./backup.db.gz
gunzip backup.db.gz
SOLARSYSTEM_DB=./backup.db npm run recorder:status
```

The last line shows the backup's status report (run it from the repository folder after `npm run build`). For an earlier version, use `aws s3api get-object --region us-east-1 --bucket <bucket-name> --key backups/<date>.db.gz --version-id <version-id> ./backup.db.gz` instead of the first line. Delete the file when you are done (`rm backup.db`): the Mac is not meant to keep data.

### Restore a backup onto the server

**Restoring replaces everything recorded since that backup.** Launches seen after it are mostly recovered by the next sweeps, but tier changes and other history in between are lost. Only restore if the database on the server is damaged or lost.

The server is not allowed to read the bucket, so you create a short-lived download link on the Mac and download it on the server over HTTPS.

1. **On the Mac**, create a link valid for 15 minutes:

   ```
   aws s3 presign --region us-east-1 s3://<bucket-name>/backups/<date>.db.gz --expires-in 900
   ```

   Expect one long `https://` line. It lets anyone holding it download that one file for 15 minutes: paste it only into your session below, nowhere else.

   The link is signed with your own credentials. If those are short-lived (single sign-on), the link stops working when they expire, even inside the 15 minutes.

2. **On the server**, stop the recorder, the publisher, the backup timer and any backup in progress:

   ```
   sudo systemctl stop solarsystem-backup.timer solarsystem-backup.service solarsystem-publisher solarsystem-recorder
   sudo systemctl is-active solarsystem-publisher solarsystem-recorder solarsystem-backup.service
   ```

   The stop can take up to 5 minutes. The second command must print `inactive` (or `failed`, which also means stopped) on all three lines.

3. Download and unpack it onto the data disk. The first command waits for you to paste the link and press Enter; this keeps the link out of the shell history, and the second hands it to `curl` on its input (`--config -`), so it does not appear in the server's process list either:

   ```
   read -r URL
   printf 'url = "%s"\n' "$URL" | sudo -u solarsystem curl -fsS --proto '=https' -o /var/lib/solarsystem/restore.db.gz --config -
   unset URL
   sudo -u solarsystem gunzip /var/lib/solarsystem/restore.db.gz
   sudo -u solarsystem sqlite3 /var/lib/solarsystem/restore.db 'PRAGMA integrity_check;'
   ```

   The last command must print `ok`. If `curl` prints an error with `403`, the link expired: make a new one.

4. Keep the old database aside, then put the backup in its place:

   ```
   sudo -u solarsystem mkdir /var/lib/solarsystem/pre-restore
   sudo -u solarsystem bash -c 'mv /var/lib/solarsystem/solarsystem.db* /var/lib/solarsystem/pre-restore/'
   sudo -u solarsystem mv /var/lib/solarsystem/restore.db /var/lib/solarsystem/solarsystem.db
   sudo ls -ln /var/lib/solarsystem /var/lib/solarsystem/pre-restore
   ```

   The old `solarsystem.db` and its `-wal`/`-shm` files are now in `pre-restore`, and the restored `solarsystem.db` is owned by `2400 2400`. If `pre-restore` already exists from an earlier restore, use another name, like `pre-restore-2`.

5. Check it, then start again:

   ```
   sudo solarsystem-status
   sudo systemctl start solarsystem-recorder solarsystem-publisher solarsystem-backup.timer
   ```

   The status should show the figures as of the backup date. Then run Check 7. A line `job <name> was interrupted: backing off` right after a restore is normal (the backup was taken while that job ran). The count of API calls used today also comes from the backup (lower, or none if the backup is from an earlier day), so on the day of a restore the recorder may make somewhat more calls than the 22,000 cap; the reserve in the plan's total call allowance covers that.

6. After a few days of normal running, delete the old copy to free space. This is permanent: `sudo rm -rf /var/lib/solarsystem/pre-restore`.

## 11. Changing the server image on purpose

Do this only when there is a reason (for example the agents ask for a newer Amazon Linux). It replaces the server; the data disk and the backups stay. Take a backup first (section 10).

Use the tag the server is **running now** as `recorderRef`, not the one from your first deploy: the new server builds that tag on first boot, and older code must never open a database that newer code has already changed. On the old server:

```
readlink /opt/solarsystem/current
```

It prints `/opt/solarsystem/releases/<release-name>`. The tag is the release name without its last part, the dash and the 12 characters after it (for `recorder-v2-0123abcd4567` the tag is `recorder-v2`; a `_` in the name stands for a `/` in a branch name). Below, `<tag>` means this tag, and you check it out on the Mac as in section 5.1.

1. Look up the new image id (section 4) and write it in your notes next to the old one.
2. **On the old server**, stop the recorder, the publisher and the backup timer, and unmount the data disk:

   ```
   cd /
   sudo systemctl stop solarsystem-backup.timer solarsystem-backup.service solarsystem-publisher solarsystem-recorder
   sudo umount /var/lib/solarsystem
   findmnt /var/lib/solarsystem
   ```

   `findmnt` must print nothing. If `umount` says `target is busy`, make sure no session is inside that folder (`cd /`) and try again.
3. **In the AWS console**, EC2, Volumes: find the 10 GiB volume attached to `<instance-id>` (it carries the tag `project = solarsystem`). Write down its volume id. Choose Actions, Detach volume. Wait until its state shows **available**. Stopping the server is not enough: the volume stays attached to a stopped server. Detaching by hand is a deliberate step CloudFormation does not know about; from here until step 5 the recorder is not running.
4. **On the Mac**, from `infra/`, with the tag checked out as in section 5.1, deploy with the new image id soon after (the new server waits only 10 minutes for the disk to appear):

   ```
   npx cdk diff -c recorderRef=<tag> -c amiId=<new-ami-id>
   npx cdk deploy -c recorderRef=<tag> -c amiId=<new-ami-id>
   ```

   **If the site has a domain (section 25), add `-c siteDomain=solarsystem.<domain> -c siteCertId=<certificate-id>` to the end of both commands.** Without them the domain is taken off the site. With them, the preview must not list the distribution's alternate name or certificate as removed.

   The diff should show the instance and the volume attachment being replaced, and nothing else being replaced or removed. If it shows the data volume or the bucket being replaced or removed, stop and ask the agents. The output prints a new `InstanceId`. In the CloudFormation Events tab, a failure to remove the *old* volume attachment during the final clean-up step may appear because you already detached it; the stack should still end in `UPDATE_COMPLETE`. Whether that clean-up could ever affect the *new* attachment is not verified; Check 4 right after the deploy catches it.
5. Run Checks 2 to 7 against the new `<instance-id>`, starting with Check 4 (the disk is mounted). The status should show the figures from before, still growing.

**If this deploy rolls back** (`UPDATE_ROLLBACK_COMPLETE`), CloudFormation keeps the old server but does **not** reattach the disk you detached, and the recorder stays stopped with no alarm. Put it back by hand:

1. EC2 console, Volumes: the data volume must show **available**. If it shows "in-use" attached to a different instance, stop and tell the agents.
2. Select it, Actions, Attach volume: choose the **old** `<instance-id>` and device name `/dev/sdf`. Wait for "in-use".
3. On the old server: `sudo mount /var/lib/solarsystem`, then `sudo systemctl start solarsystem-recorder solarsystem-publisher solarsystem-backup.timer`.
4. Run Checks 4 to 7. Then find the cause of the rollback (section 12) before trying again from step 2.

From now on use the new image id on every deploy. If the new server's first boot gave up waiting for the disk, see section 12.

## 12. If something goes wrong

| Symptom | Likely cause | What to do |
|---|---|---|
| `cdk deploy` ends with `ROLLBACK_COMPLETE` or `UPDATE_ROLLBACK_COMPLETE` | The message names the resource and reason. Usual ones: wrong region (`Unable to get mapping` for the image map), a mistyped or wrong-region image id (`image id ... does not exist`), bootstrap missing (`Has the environment been bootstrapped?`). | Read the first red line, or the CloudFormation console, stack SolarSystemStack, Events tab. Fix the cause. A failed **first** deploy leaves the stack in `ROLLBACK_COMPLETE`: delete it from `infra/` with `npx cdk destroy -c recorderRef=<tag> -c amiId=<ami-id>`, then delete the empty bucket and volume it left behind (section 13), then deploy again. A failed **later** routine deploy (`UPDATE_ROLLBACK_COMPLETE`) has put the stack back as it was; fix and deploy again. **Exception:** after an image change you had detached the disk by hand, and the rollback does not reattach it: follow "If this deploy rolls back" in section 11. |
| Server never appears in Session Manager (Check 2) | The server has not finished starting; or the agent cannot reach AWS; or the permissions miss something the account needs. | Wait 10 minutes. In the EC2 console check the instance is "Running" with "2/2 checks passed". Look at its boot log without a session: `aws ec2 get-console-output --region us-east-1 --instance-id <instance-id> --latest --output text`. Check Session Manager Preferences (Check 2). If still nothing, tell the agents: the role's agent permissions are hand-written and may miss an action. |
| `cloud-init-output.log` stops before the update step, or `cloud-init status` says `error` | First-boot setup failed: the data disk did not appear within 10 minutes, a package install or the Node download failed, or the build failed. | Read the last 80 lines: `sudo tail -n 80 /var/log/cloud-init-output.log` (a failed build shows its `npm error` lines there). `sudo journalctl -u solarsystem-build --no-pager` shows when the build ran and how it ended. **On the server you run today** (first booted before `recorder-v4`, then set up by hand), `cloud-init status` says `error` for ever: that is known and harmless. **Never re-run its first-boot script**: it carries an old copy of the update script, and re-running it would install that copy over the current one and switch the recorder to old code. To change the code on that server, use `sudo solarsystem-update <tag>` (section 8). Re-running first-boot setup is only for a server that was first deployed at `recorder-v4` or later, whose first boot failed, and that has never been updated with `solarsystem-update` since: re-running reinstalls the update script from the deploy-time tag and builds that tag, which on an updated server would put back older code and an older update script. If the server has been updated, stop and tell the agents. Otherwise find the saved copy with `sudo ls /var/lib/cloud/instance/scripts/` (expect one file, usually `part-001`), fix the cause (for a disk that was late, check `lsblk` shows it now), then re-run it: `sudo bash /var/lib/cloud/instance/scripts/part-001`. If that folder is empty, the same script is in `/var/lib/cloud/instance/user-data.txt`. It ends with `active release: ...` when it works. If the server is ever rebuilt by a deploy, use the running tag as `recorderRef` (section 11). If it keeps failing on a **first** deploy (nothing recorded yet), the clean way is to start over: from `infra/`, `npx cdk destroy -c recorderRef=<tag> -c amiId=<ami-id>`, delete the leftover empty bucket and volume (section 13), and deploy again. If the disk holds recorded data, do not destroy anything; tell the agents. |
| Recorder restarts every 30 seconds (`activating (auto-restart)`) | Usually the key parameter is missing, misnamed or empty. | `sudo journalctl -u solarsystem-recorder -n 30 --no-pager`. `ParameterNotFound`: create it (section 3); the recorder starts by itself within 30 seconds. (A misnamed parameter also shows as `ParameterNotFound`.) `AccessDeniedException`: more likely the parameter was created with your own KMS key instead of the default one, or the stack was deployed with a different `keyParamName`; recreate it with the exact section 3 command. `the key parameter is empty`: store it again with `--overwrite`. `is not mounted` or `EACCES`: see Checks 4 and 5. |
| Status shows `ACCESS REFUSED SINCE` or `RECORDING ENDED AT` | CoinGecko refuses the key. | Section 7. |
| Disk filling (`df -h` over 70%) | The database grows with the universe; on `/`, old releases or logs. | Tell the agents with the `df -h` output and the database size from the status. Do not delete files under `/var/lib/solarsystem` by hand. |
| Backup unit failed (`systemctl status solarsystem-backup.service` shows `failed`) | Upload refused, the database busy for over 30 seconds, or the disk full. | `sudo journalctl -u solarsystem-backup -n 50 --no-pager`. `AccessDenied`: the bucket name in `/etc/solarsystem/recorder.env` does not match the stack's bucket; tell the agents. Otherwise run it again with `sudo systemctl start solarsystem-backup.service`; if it fails twice, tell the agents. |
| `solarsystem-update` says the data disk is not mounted | The disk was detached or did not mount at boot (`nofail` lets the server boot without it). | `lsblk` to see whether the disk is there. If it is: `sudo mount /var/lib/solarsystem`, then `sudo systemctl start solarsystem-recorder solarsystem-publisher`. If it is not: check in the EC2 console that the volume is attached to the instance. |
| `solarsystem-status` says `Publisher: inactive`, `failed` or `activating`, or the page says "Delayed" (the placeholder said "Stale") ("Publisher not active") | The publisher stopped, keeps crashing, or was never installed on this server. | Restarting the publisher never affects the recorder, so the steps below are always safe. `sudo systemctl status solarsystem-publisher --no-pager` and `sudo journalctl -u solarsystem-publisher -n 50 --no-pager`. `Unit solarsystem-publisher.service could not be found`: the second update run of section 9.3 was not done; run `sudo solarsystem-update recorder-v4` once. `inactive` and `disabled` right after a rollback to a `recorder-v3-...` release: expected (section 9.8). `activating (auto-restart)` with `fatal: ...` in the log: it crashes and restarts every 30 seconds; tell the agents what it says, replacing any ids, names or addresses with placeholders. `publish cycle failed: ...` every minute: the uploads fail (for example `AccessDenied`); tell the agents what it says, replacing any ids, names or addresses with placeholders. After 10 failed minutes in a row the publisher exits by itself and systemd starts it again 30 seconds later; that is intended. Otherwise: `sudo systemctl restart solarsystem-publisher`, wait two minutes and look at the log again; if it stopped again, tell the agents. |
| An alarm email | See the table under "Alarm emails" in section 7. | Section 7. |
| The page still says "Loading the latest data." after a minute, or the label beside the name stays `Loading` or `Delayed`, or `curl` on `/data/v1/meta.json` answers 404 (on the old placeholder page: `Status unavailable`) | `meta.json` has not been published yet, or cannot be read. | Run section 9.6 check 1. If it answers 404, check the publisher (row above). If it answers 200 but the page still says so, tell the agents (with the first red line of the browser's console, 15.6). |
| A "not found" answer comes back as a short XML text (`AccessDenied`) instead of the not-found page | `404.html` is missing from the bucket's `site/` folder. | Upload the page again: section 15.5 for the web app (section 9.4 only for the placeholder). |
| `curl` reaches anything under `/backups/` (an answer `200`) | It must never happen: the bucket policy should allow CloudFront `site/*` and `data/*` only. | Stop and tell the agents at once. |
| `cdk diff` shows a replacement (`requires replacement`, `[-/+]`) or a removal (`[-] AWS::...`) | Something in the change would recreate or delete a resource. | Do not deploy. Tell the agents what you saw, with account ids, instance ids and names replaced by placeholders (section 9.2). |
| `cdk diff` says `may be replaced` | A preview's hedge. It is expected on the server when `UserData` is the only property changing, and on `DataVolumeAttachment` at the same time (section 9.2): that is a restart, not a replacement. Anywhere else it may be a real replacement. | For the two expected cases, carry on. For anything else, do not deploy; tell the agents what you saw, with ids and names replaced by placeholders. |
| Logs do not reach CloudWatch ("Logs in CloudWatch" in section 7 shows nothing new) | The copying is not set up, or the agent cannot write. | On the server: `systemctl is-active solarsystem-logship` (must say `active`), `sudo tail -n 3 /var/log/solarsystem/services.log` (recent lines?), `sudo tail -n 20 /opt/aws/amazon-cloudwatch-agent/logs/amazon-cloudwatch-agent.log`. If the logship unit is not active, run `sudo solarsystem-update <tag>` with the running tag once, and read any `warning: log shipping:` line. If the agent log shows `AccessDenied`, tell the agents. The recorder and publisher are not affected either way. |
| `solarsystem-status` shows a number above 0 for `wideActive` in `Incomplete sweeps in a row` (from `recorder-v6`) | Normal. At today's size every pass of the wider collection stops at its call limit of 150 before it has read every stock token, and a busy stock token can have more traded pools than one pass reads, so the pass counts as incomplete; the number grows by one every pass (about 12 a day). The tokens not read wait for a later pass; nothing is lost. | Nothing. Look instead at `Last success wideActive`: tell the agents only if it is more than 6 hours old, or if the `wideActive:` log line says `hot 0/<n>` with `<n>` above 0 on two passes running (section 16.4). Send those lines, replacing any ids, names or addresses with placeholders. |
| A memecoin you expect to be a moon is shown as an asteroid (from `recorder-v6`) | A memecoin becomes a moon only when both bars are met at the same reading: the liquidity of its deepest pool at least $25,000 **and** its 24h volume at least $5,000. A quiet day keeps a moon a moon, but it does not make one. | On the site, open its card and click its badge: the card shows its liquidity and 24h volume, and "How it works" states the two bars. If one is under its bar, nothing is wrong; it becomes a moon at the first reading that meets both. If the card shows both at or above their bars for more than 2 hours and it is still an asteroid, tell the agents its name and its planet. |

## 13. Tear down

Backups left in the bucket keep deleting themselves after a tear-down: within about four weeks of the last backup they are all gone. After that, the retained data volume, or a copy you fetched, is the only lasting history. So steps 1 and 2 are required.

1. **Take a final backup**, on the server: `sudo systemctl start solarsystem-backup.service`, and check it succeeded (Check 8).
2. **Fetch it to your own storage**, on the Mac, as in section 10 ("Fetch one to the Mac"), and keep it somewhere other than this Mac's repository folder.
3. **Stop everything and unmount the disk**, on the server, so it is not being written while AWS detaches it:

   ```
   cd /
   sudo systemctl stop solarsystem-backup.timer solarsystem-backup.service solarsystem-publisher solarsystem-recorder
   sudo systemctl is-active solarsystem-publisher solarsystem-recorder solarsystem-backup.service
   sudo umount /var/lib/solarsystem
   findmnt /var/lib/solarsystem
   ```

   `is-active` must print `inactive` (or `failed`) three times; `findmnt` must print nothing. Then type `exit`.
4. **Destroy the stack**, on the Mac, from `infra/`:

   ```
   npx cdk destroy -c recorderRef=<tag> -c amiId=<ami-id>
   ```

   It asks `Are you sure you want to delete: SolarSystemStack (y/n)?`. Type `y`. It deletes the server, the network, the role and the permissions, and also the CloudFront distribution (the public address stops working), the alarm topic with your email subscription, both alarms, and the log group with the copied logs. Expect `SolarSystemStack: destroyed` after about 15 to 30 minutes: CloudFront first switches the distribution off everywhere before it can delete it.

**Deliberately left behind**, so recorded history is never deleted by accident:

- **The bucket**, whose backups expire on their own within about four weeks (see above). The public files in `data/` and the page in `site/` do **not** expire (only old table files and earlier versions do): they stay until you empty the bucket. Nobody can reach them once the distribution is gone.
- **The 10 GB data volume** with the live database.

They keep costing a little (about $0.80 a month for the volume, pennies for the bucket). The CDK bootstrap stack (`CDKToolkit`) also stays; it costs next to nothing.

To find them later, on the Mac:

```
aws ec2 describe-volumes --region us-east-1 --filters Name=tag:project,Values=solarsystem --query 'Volumes[].[VolumeId,Size,State]' --output table
aws s3 ls | grep -i solarsystem
```

To delete them, only when you are sure (both are permanent and cannot be undone):

- Volume: `aws ec2 delete-volume --region us-east-1 --volume-id <volume-id>` (it must show `available`).
- Bucket: in the S3 console, select the bucket, choose **Empty** (this also removes earlier versions), confirm, then **Delete**.

**Recreating the stack does not reattach the old volume.** A new deploy creates a new, empty data volume and starts recording from scratch. To carry history over, restore a backup onto the new server (section 10). The old volume stays until you delete it.

## 14. If a secret or personal detail is ever pushed to the public repository

1. **Rotate first, before anything else.** Deleting the file or the commit does not help: the repository is public and copies may already exist.
   - CoinGecko key: in your CoinGecko developer dashboard, revoke or regenerate the key. Then store the new one on AWS with the section 3 commands plus `--overwrite`, and on the server run `sudo systemctl restart solarsystem-recorder`. Put the new key in the `.env` file in the folder above the repository.
   - AWS access key: in the AWS console, IAM, your user, Security credentials: deactivate and delete that access key, create a new one, and run `aws configure` again.
2. **Stop work and tell the agents** what was pushed and where (file and commit), without repeating the secret itself. They stop all work until you decide how to clean the history.
3. For a personal detail (a name, email, path, account id, instance id, bucket name), there is nothing to rotate: go straight to step 2.

## 15. Token details, stock tokens and the web app (releases recorder-v5 and site-v1)

Subsections 15.1 to 15.3 cover `recorder-v5`, the server half. Subsections 15.4 to 15.7 cover `site-v1`, the web app that replaces the placeholder page: you build it on the Mac and upload it to the bucket. The two are released separately; do 15.1 to 15.3 first.

### 15.1 What changes and what does not

`recorder-v5` makes the recorder fetch three more things from CoinGecko: the Solana tokens of listed stocks (two jobs) and per-token details such as holder counts. The publisher then writes them into the public files, and a new file, `moons.json`, appears beside the others. Nothing visible changes on the placeholder page; the web app (15.4 to 15.7) shows the new data.

- **No `cdk deploy`.** No part of the stack changes. Do not run `cdk deploy` for this release.
- **One update run on the server**, as in section 8. It is one run, not two: the two-run exception in section 9.3 was for the move from `recorder-v3` to `recorder-v4` only.
- **Recording pauses for up to 5 minutes** while the update stops the recorder and publisher and starts the new ones. The public files stay as last written during that time, and the alarms can raise a short false alarm that clears by itself.
- The database gains new tables by itself the first time `recorder-v5` starts. `recorder-v4` can still read it, so rolling back (15.3) is safe.
- From the next recorder release after `recorder-v5`, the server's build also installs a test library the web app's tests need (about 22 MB, never run on the server), so the build takes slightly longer. Nothing to do.

### 15.2 On the server

Open a session (section 6, Check 2) with the `<instance-id>` from your notes. Then:

```
sudo solarsystem-update recorder-v5
```

Expect what section 8 describes: build output, then

```
previous release: <old-release-name>
roll back with: sudo solarsystem-update --rollback <old-release-name>
stopping the recorder (can take up to 5 minutes while it finishes its current step)...
log shipping: /solarsystem/recorder
active release: /opt/solarsystem/releases/recorder-v5-<sha>
previous release: <old-release-name>
roll back with: sudo solarsystem-update --rollback <old-release-name>
```

**Copy the `roll back with` line into your notes.** If the command ends with `solarsystem-update:` and a message, see the table in section 8; nothing was switched unless you saw `active release`.

Then, after a minute:

```
sudo solarsystem-status
```

Expect the first line `Publisher: active`. Further down are nine lines starting `Last success`, one for each of these jobs: `newLaunches`, `mostActive`, `stockMarkets`, `activeSweep`, `fullSweep`, `companyList`, `stockTokensPlanets`, `stockTokensStars`, `tokenDetails`. Within 15 minutes of the update, the three new ones (`stockTokensPlanets`, `stockTokensStars`, `tokenDetails`) must show a time (like `2026-12-05T09:14:03.000Z`) instead of `never`; check again after a few minutes if one still says `never`. A job that failed shows `(1 failure, next retry <time>)` after its time: one failure that goes away at the next check is fine. If you update late in a busy UTC day, the three new jobs may wait for the next UTC day's call budget before their first run; that is normal, and `never` then clears after 00:00 UTC. If a new job still says `never` after 15 minutes on an ordinary day, or `Publisher:` is not `active`, run `sudo journalctl -u solarsystem-recorder -n 50 --no-pager`, and tell the agents what it says, replacing any ids, names or addresses with placeholders.

### 15.3 From the Mac, after five minutes

`$SITE` is set as in section 9.6 (the command that fills it prints nothing; in a new terminal window, run it again). First, the published `meta.json` names the new file:

```
curl -s --compressed "$SITE/data/v1/meta.json" | grep -o '"moons":"[0-9a-f]*"'
```

Expect one line, like `"moons":"0123456789abcdef"` (any 16 hex characters). Then the file itself:

```
curl -sI "$SITE/data/v1/moons.json" | head -n 1
```

Expect `HTTP/2 200`. If the first command prints nothing, or the second says `404`, wait two more minutes (the edge remembers an old answer for up to 30 seconds) and try again; then check `Publisher: active` (15.2) and see "Publisher not active" in section 12.

**Rolling back.** If `recorder-v5` misbehaves, **on the server** use the line you copied in 15.2:

```
sudo solarsystem-update --rollback <old-release-name>
```

This is the section 8 rollback. The recorder and publisher run `recorder-v4` again, against the same database. The public files then lose the new fields (`moons.json` stops being updated, and issuers carry no token details). Once the web app is uploaded, it shows "not available" in their place. Tell the agents what went wrong. To go forward again later, run `sudo solarsystem-update recorder-v5` (or the newer tag the agents give you), once.

### 15.4 Build the site on the Mac

The web app is a set of plain files (two pages, a stylesheet for the "not found" page and a folder of scripts, styles and fonts). You build them on the Mac from the release tag and upload them in 15.5. Nothing on the server changes, and no `cdk deploy` is needed. The server stays on `recorder-v5` (or whatever 15.2 left it on). A site release needs no server update, as long as the site release can read the server release that is running (the table in 15.7).

**On the Mac**, in the repository folder (if you are in `infra/`, type `cd ..`):

```
git fetch --tags
git ls-remote --tags origin site-v1
git checkout site-v1
source ~/.nvm/nvm.sh && nvm use
npm ci
npm run build
```

What to expect, command by command:

- `git ls-remote` prints one or two lines ending in `refs/tags/site-v1`. If it prints nothing, the tag is not on GitHub yet: stop and ask the agents.
- `git checkout` prints `HEAD is now at ...` (git also explains "detached HEAD"; that is fine). If it refuses because of "local changes", you have edited a file in the folder: tell the agents which file `git status` names, and do not go on.
- `nvm use` prints `Now using node v24...`.
- `npm ci` takes a minute or two and ends with a line like `added <n> packages`, perhaps followed by a note about funding or vulnerabilities (those notes are fine). If it ends with `npm error` instead, tell the agents the last ten lines, with any `/Users/...` path replaced by `<path>`.
- `npm run build` builds every part of the project and takes well under a minute. Its last lines are the web app's: a list of files under `dist/`, then `✓ built in <n>ms`. If it ends with `error` or `npm error` instead, tell the agents the last twenty lines, with any path replaced as above.

Then check what was built:

```
ls web/dist web/dist/assets
```

Expect, under `web/dist`, exactly four names: `404.css`, `404.html`, `assets` and `index.html`. Under `web/dist/assets`, 14 files whose names end in a short code of letters and digits before the extension (like `index-AbC123xY.js`): one ending in `.js`, one ending in `.css` and twelve fonts ending in `.woff2`. About 540 KB in all for `site-v1`; the size differs a little between releases. If `web/dist` is missing or holds anything else, do not upload: tell the agents what `ls` printed.

Stay on this tag until 15.5 is done.

### 15.5 Upload the site

Two uploads, each with a dry run first. **First the asset files, then the pages**, so the page never points at a file that is not there yet. Old asset files from an earlier release are left in place on purpose: a visitor who still has the old page open needs them, and they are small.

**On the Mac**, in the repository folder, with `site-v1` still checked out. Put the bucket name into `BUCKET` exactly as in section 9.4 (the two lines starting `BUCKET=` and `case`), and expect `BucketName is set`. If it says `BucketName is NOT set`, do not go on: check your profile and region as in section 1, then set `BUCKET` again.

**Running this section again** (a later site release, or a retry): `aws s3 sync` only sends what is new or changed. A dry run that prints nothing, or lists only some of the files, is fine; the real run then does the same.

**Upload 1: the assets.** Dry run (changes nothing):

```
aws s3 sync web/dist/assets "s3://$BUCKET/site/assets/" --cache-control "public, max-age=31536000, immutable" --region us-east-1 --dryrun
```

Expect only lines starting `(dryrun) upload: web/dist/assets/`, one for each file under `web/dist/assets` (on the first upload of `site-v1`, all 14), each going to a path ending in `/site/assets/<the same name>`. No `delete` line (this command has no `--delete`). If any line names a path not under `/site/assets/`, stop and ask the agents.

Then the same command without `--dryrun`:

```
aws s3 sync web/dist/assets "s3://$BUCKET/site/assets/" --cache-control "public, max-age=31536000, immutable" --region us-east-1
```

Expect the same lines without `(dryrun)`. These files never change once named: a new release brings files with new names, so they can be kept by browsers for a year.

**Upload 2: the pages.** Dry run:

```
aws s3 sync web/dist "s3://$BUCKET/site/" --exclude "assets/*" --delete --cache-control "max-age=60" --region us-east-1 --dryrun
```

On the first upload of `site-v1` (over the placeholder), expect exactly five lines:

- three starting `(dryrun) upload: web/dist/`, for `index.html`, `404.html` and `404.css`;
- two starting `(dryrun) delete: s3://`, for the placeholder's `site.css` and `status.js`, each path ending in `/site/site.css` and `/site/status.js`.

Nothing under `assets/` is listed: `--exclude "assets/*"` keeps this command away from that folder, including its `--delete`. On a later site release the deletes are gone, and the uploads are the pages that changed (often all three).

**If the dry run lists fewer uploads than you expect, or none** (for example only the two `delete` lines, as on 5 Dec): that is normal when the pages are already in the bucket, for instance from an earlier try. `aws s3 sync` skips a file that has the same size and is not newer than the copy in the bucket. One check settles whether the pages in the bucket are the ones you just built. Put the site address into `SITE` as in section 9.6 (expect `SiteUrl is set`), then:

```
grep -o 'assets/[^"]*\.js' web/dist/index.html
curl -s "$SITE/" | grep -o 'assets/[^"]*\.js'
```

Each prints one line like `assets/index-AbC123xY.js`.

- **The same path twice:** the page in the bucket is the one you just built. Go ahead with the upload below (it then does only what the dry run listed, which may be just the deletes, or nothing).
- **Two different paths, or the second command prints nothing:** stop, do not upload, and tell the agents what both commands printed, with the site address replaced by `<site>`.

**The same warning as in 9.4:** check that the command says `/site/` after the bucket. `--delete` removes anything in the target folder that is not in `web/dist`, so pointed at the whole bucket it would delete the data files and the backups. If you see a `delete` line for anything other than `/site/site.css` or `/site/status.js`, or any line whose path is not under `/site/`, do not run the upload: stop and ask the agents.

If the dry run matches, the same command without `--dryrun`:

```
aws s3 sync web/dist "s3://$BUCKET/site/" --exclude "assets/*" --delete --cache-control "max-age=60" --region us-east-1
```

Expect the same lines as the dry run, without `(dryrun)` (on the first upload of `site-v1`, the five above).

The address keeps the pages for up to a minute (`max-age=60`), so the new page normally shows within about a minute. (If it does not, CloudFront may be holding an older copy of the page: section 17.3, "Check the page itself is the new one", has the check and the cure.) Now you can go back to the main branch: `git checkout main`.

### 15.6 Checks, from the Mac

Put the site address into `SITE` as in section 9.6, and expect `SiteUrl is set`. Wait a minute after 15.5.

**1. The page answers:**

```
curl -sI "$SITE/" | head -n 1
```

Expect `HTTP/2 200`.

**2. A script file is served, as a script, to be kept for a year:**

```
curl -s "$SITE/" | grep -o 'assets/[^"]*\.js'
```

Expect one line like `assets/index-AbC123xY.js`. Use it in the next command in place of `<that path>`:

```
curl -sI "$SITE/<that path>" | grep -i '^HTTP\|^cache-control\|^content-type'
```

Expect three lines, in any order: `HTTP/2 200`, `cache-control: public, max-age=31536000, immutable`, and a `content-type` of `text/javascript` or `application/javascript`.

If the first command prints nothing, the old placeholder page is probably still being served: wait a minute and try again; if it stays, do 15.5 again, and if it still stays, CloudFront may be holding a stored copy of the old page: use the cure under "Two different paths" at the end of 17.3 (it works for any release, with that release still built). If the second command shows `HTTP/2 404` with `content-type: text/html` (the "not found" page, with `cache-control: max-age=60`), the script file is missing from the bucket: do upload 1 of 15.5 again.

**3. The "not found" page:**

```
curl -sI "$SITE/no-such-page" | grep -i '^HTTP\|^content-type'
```

Expect `HTTP/2 404` and `content-type: text/html`. If it shows `application/xml`, `404.html` is missing: do upload 2 of 15.5 again.

**4. The security policy is still sent with the page:**

```
curl -sI "$SITE/" | grep -i '^content-security-policy'
```

Expect one line, the same policy as in 9.6, check 1, starting `content-security-policy: default-src 'none'; script-src 'self'`. If there is no line, tell the agents.

**5. In a browser:**

```
open "$SITE"
```

The address is in the address bar; keep it out of screenshots you share. Expect, within a few seconds:

- the name SOLarSystem at the top left, with SOL in gold;
- beside it, `LIVE`. If the published data is more than five minutes old, or the page cannot fetch it, it says `Delayed: data is <n> minutes old` instead: that is the publisher or the connection, not the page (see the last point under "If not" below); `Paused` or `Recording ended on <date>` mean CoinGecko is refusing the key (section 7);
- four tabs, Planets, Moons, Asteroids and Stars, with rows under the open one;
- on a wide window, a "New arrivals" column on the left;
- at the bottom right, "How it works" and "Data by CoinGecko API".

Then try it:

1. Click a row in the Planets tab. A panel opens on the right with that company's issuers and its Solana figures.
2. Open the Moons tab and click a row. Its card opens; click the `moon` badge on it. A sentence says why it is a moon, with its numbers.
3. Click "How it works" at the bottom right. A page opens over the tables with the rules and where the data comes from; close it with Esc or its close button.

If not:

- The page is blank, or still says "Loading the latest data." after a minute: open the browser's console (Chrome: View, Developer, JavaScript Console; Safari: first Settings, Advanced, "Show features for web developers", then Develop, Show JavaScript Console) and tell the agents the first red line, with the site address replaced by `<site>`.
- You see the old placeholder (`LIVE, updated <n> seconds ago` and a line of counts): wait a minute and reload. If it is still the old page, do 15.5 again; if that does not change it, CloudFront may be holding a stored copy of the old page: use the cure under "Two different paths" at the end of 17.3 (it works for any release, with that release still built).
- `Delayed` stays after a reload: either the publisher has stopped publishing (the published data is more than five minutes old) or the page cannot fetch the data files. Run section 9.6 check 2; if `generatedAt` does not move, see "Publisher not active" in section 12; if it moves, tell the agents.

### 15.7 Going back

The site and the server are released separately, and a site release can be rolled back on its own. But not every site release reads every server release correctly:

| Site release | Server releases it reads correctly |
|---|---|
| `site-v1` | `recorder-v5` only. On `recorder-v6` and `recorder-v7` it misstates the moon rule and words the new demotions as low-liquidity ones (16.6). |
| `site-v2` | `recorder-v5`, `recorder-v6` and `recorder-v7` |
| `site-v3` | `recorder-v5`, `recorder-v6` and `recorder-v7` (on `recorder-v7` it ignores the replay file: 18.5) |
| `site-v4` | `recorder-v5`, `recorder-v6` and `recorder-v7`. On `recorder-v5` and `recorder-v6` its replay shows launches only over the whole ruler, and says so (18.5). |
| `site-v5` | Tagged but never uploaded: `site-v7` replaces it. `recorder-v5`, `recorder-v6` and `recorder-v7`, as `site-v4`: on `recorder-v5` and `recorder-v6` its replay shows launches only over the whole ruler, and says so. The constellations, search, the tables' source lines and the strip on a phone work on all three (19.1). |
| `site-v6` | Tagged but never uploaded: `site-v7` replaces it. The same as `site-v5`: `recorder-v5`, `recorder-v6` and `recorder-v7`. On `recorder-v5` and `recorder-v6` its replay shows launches only over the whole ruler, and says so. The three constellations, search, the tables' source lines and the strip on a phone work on all three (19.1). |
| `site-v7` | The same as `site-v6`: `recorder-v5`, `recorder-v6` and `recorder-v7`. On `recorder-v5` and `recorder-v6` its replay shows launches only over the whole ruler, and says so. The three constellations, search, the tables' source lines and the strip on a phone work on all three (19.1). |
| `site-v8` | The same as `site-v7`: `recorder-v5`, `recorder-v6` and `recorder-v7`. On `recorder-v5` and `recorder-v6` its replay shows launches only over the whole ruler, and says so. Everything new in it works on all three (20.1). |
| `site-v9` | The same as `site-v8`: `recorder-v5`, `recorder-v6` and `recorder-v7`. On `recorder-v5` and `recorder-v6` its replay shows launches only over the whole ruler, and says so. Everything new in it works on all three (21.1). |
| `site-v10` | The same as `site-v9`: `recorder-v5`, `recorder-v6` and `recorder-v7`. On `recorder-v5` and `recorder-v6` its replay shows launches only over the whole ruler, and says so. Everything new in it works on all three (22.1). |
| `site-v11` | The same as `site-v10`: `recorder-v5`, `recorder-v6` and `recorder-v7`. On `recorder-v5` and `recorder-v6` its replay shows launches only over the whole ruler, and says so. Everything new in it works on all three (23.1). |
| `site-v12` | `recorder-v5`, `recorder-v6`, `recorder-v7` and `recorder-v8`. On `recorder-v5` and `recorder-v6` its replay shows launches only over the whole ruler, and says so. A memecoin's market cap or FDV shows only on `recorder-v8`: on the earlier three the figure is the missing mark, and everything else in it works (24.1). |
| `site-v13` | The same as `site-v12`: it is `site-v12` with one fix, a selected star's ticker stays in capitals. |
| `site-v14` | The same as `site-v13`: `recorder-v5`, `recorder-v6`, `recorder-v7` and `recorder-v8`. The fourth constellation is part of the page and works on all four (26.1). |

Every site release above up to `site-v11` also reads `recorder-v8` exactly as it reads `recorder-v7`: it ignores the two new fields (24.1). So before going back to a site release, check in the table that it reads the server release that is running (`readlink /opt/solarsystem/current` on the server shows it). If it does not, roll the server back first. From `recorder-v6` on, going back to `site-v1` therefore means rolling the server back to `recorder-v5` first (16.6).

- **To an earlier site release:** check out the earlier site tag (for example `git checkout site-v1`), build as in 15.4 and upload as in 15.5. The upload puts the earlier pages back; the earlier asset files are still in the bucket (15.5 never deletes them), and upload 1 puts back any that are missing.
- **To the placeholder page:** check out `recorder-v4` (the placeholder lives there, in `infra/site`; `git checkout recorder-v4`) and do section 9.4. Its dry run then also lists `delete` lines for `404.css` and for every file under `/site/assets/` (the web app's files), because `infra/site` has none of them; all of them must be under `/site/`. That is expected. Afterwards go back to the main branch: `git checkout main`.

Going back on the site never changes the server, and going back on the server never changes the site.

## 16. Moon rule and wider collection (releases recorder-v6 and site-v2)

This release has two halves: `site-v2`, the web app that explains the new rules, and `recorder-v6`, the server that runs them. **Upload the site first (16.2 and 16.3), then update the server (16.4).** The order matters: the new site is written to read either server, and on the old one it states only the rules that server reports. The old site is not written to read the new server: it would state the moon rule without its volume half, and word the new demotions (when the rule changed, and after 7 days without trading) as low-liquidity demotions. 16.5 is what to check in the browser after both, and 16.6 how to go back.

### 16.1 What changes and what does not

- **A new moon rule.** A memecoin becomes a moon when the liquidity of its deepest pool is at least $25,000 **and** its 24h volume is at least $5,000 (it was: liquidity of at least $50,000, nothing about volume). A moon loses the title in two ways only: its liquidity stays under $15,000 for 24 hours (the bar was $25,000), or it has not traded for 7 days. A quiet day costs it nothing.
- **The rule change is applied once.** The first time `recorder-v6` starts, it judges every existing moon again as if it were new. A moon that does not meet the new rule at that moment loses the title, with the reason recorded ("Demoted when the rule changed", and which bar it missed). This happens once only: a restart, a rollback and a roll forward never run it again. This is what removes the setup and test tokens that nobody trades, such as the "fee vault setup" tokens, from the Moons tab at once.
- **Some tokens are no longer counted as memecoins:** a token that is itself a listed tokenized asset (a stock token pooled against another stock token), and the currencies stocks are quoted in (USDC, SOL, USDT and a few more). They leave every public file and count. Nothing is deleted: their history stays in the database. A stock whose only "memecoins" were such tokens becomes a star again. One more token is left out the same way by your decision: "Anthropic - Backpack Securities" (symbol ANT), a tokenized asset that CoinGecko's stock list does not carry; it was the top moon of one planet in the live run and will no longer show.
- **A second listing, the wider collection** (job `wideActive`), a pass every 2 hours. CoinGecko's main pool listing covers almost only xStocks tokens. The wider collection reads, token by token, the traded pools of every stock token with on-chain liquidity that the main listing covers thinly or not at all (about 230 today, xStocks tokens with few pools in the main listing among them, not only other issuers' tokens), with the pair either way round. One pass cannot read them all: the tokens known to carry traded pools are read on every pass, and the rest in turn, a share each pass. For those stocks only memecoins that trade are collected, so a new one appears only once it trades, and on a token with nothing traded yet it can be several passes late (several times 2 hours); "How it works" says so.
- **No `cdk deploy`.** No part of the stack changes. Do not run `cdk deploy` for this release.
- **One update run on the server**, as in section 8.
- **Recording pauses for up to 5 minutes** while the update stops the recorder and publisher and starts the new ones. The public files stay as last written during that time, and the alarms can raise a short false alarm that clears by itself.
- The database gains one column and one table by itself the first time `recorder-v6` starts. `recorder-v5` can still read it, so rolling back (16.6) is safe.

**The call budget, for your notes.** The wider collection uses about 1,800 of the 22,000 daily calls (at most 150 a pass, 12 passes a day). To pay for it, "most active" now reads two pages a minute instead of three. At the most the plan allows, when the sweeps have grown to their full share, the day's total stays under the cap. Nothing to do.

### 16.2 Upload the site first

Do 15.4 and then 15.5 exactly, with `site-v2` in place of `site-v1` everywhere (in `git ls-remote` and `git checkout`). The server needs nothing for this step and stays on `recorder-v5` for now.

What differs from the first upload described there:

- `ls web/dist web/dist/assets`: the same four names, and again 14 files under `assets` (one `.js`, one `.css`, twelve fonts), about 570 KB in all for `site-v2`. The `.js` and `.css` names differ from `site-v1`'s.
- **Upload 1 (the assets):** lines starting `(dryrun) upload: web/dist/assets/`, among them the new `.js` and the new `.css`. The fonts may be listed too (their names are unchanged; `aws s3 sync` sends them again because the build is newer). No `delete` line.
- **Upload 2 (the pages):** no `delete` lines at all (the placeholder's two files went with `site-v1`). Uploads for the pages, usually all three (`index.html`, `404.html`, `404.css`). If `index.html` is not among them, use the check under "If the dry run lists fewer uploads than you expect" in 15.5 before going on. If there is any `delete` line, do not run the upload: stop and ask the agents.

Then go back to the main branch (`git checkout main`) and run checks 1 to 4 of 15.6, which are unchanged. Check 2 now prints the new script's name.

### 16.3 Check that the new site is up, on the old server

`SITE` is set as in section 9.6. Wait a minute after 16.2, then:

```
open "$SITE"
```

The address is in the address bar; keep it out of screenshots you share. Expect what 15.6 check 5 describes (`LIVE`, four tabs, "How it works" and "Data by CoinGecko API"). The server still runs `recorder-v5`, so the page explains that server's rules, and that is expected until 16.4:

1. Click "How it works" at the bottom right. It has **twelve** rules: there is no "The moon volume bar" and no "The silence limit". "Where the data comes from" has no row for `/onchain/networks/solana/tokens/{mint}/pools` yet.
2. Open the Moons tab, click a row, then the `moon` badge on its card. A sentence opens beside the badge, fully on screen, stating the old rule: `Moon since <date>: it had at least $50,000 of liquidity. Now: liquidity <amount>, 24 hour volume <amount>.`

Both sites look alike, so tell the new one from the old by the moon badge's sentence: the new site's begins `Moon since`, the old site's begins `Moon: liquidity`. Or compare script names: `grep -o 'assets/[^"]*\.js' web/dist/index.html` (with `site-v2` still built) and 15.6 check 2 (`curl -s "$SITE/" | grep -o 'assets/[^"]*\.js'`) must print the same path. If the old site is still served after a minute and a reload, CloudFront may be holding a stored copy of the old page: use the cure under "Two different paths" at the end of 17.3 (it works for any release, with that release still built). If the page is blank or something else is wrong: as under "If not" in 15.6. Do not go on to 16.4 until it is right.

### 16.4 Update the server

Open a session (section 6, Check 2) with the `<instance-id>` from your notes. Then:

```
sudo solarsystem-update recorder-v6
```

Once. Expect what section 8 describes: build output, then

```
previous release: <old-release-name>
roll back with: sudo solarsystem-update --rollback <old-release-name>
stopping the recorder (can take up to 5 minutes while it finishes its current step)...
log shipping: /solarsystem/recorder
active release: /opt/solarsystem/releases/recorder-v6-<sha>
previous release: <old-release-name>
roll back with: sudo solarsystem-update --rollback <old-release-name>
```

`<old-release-name>` starts with `recorder-v5-`. **Copy the `roll back with` line into your notes.** If the command ends with `solarsystem-update:` and a message, see the table in section 8; nothing was switched unless you saw `active release`.

**The status.** About 20 minutes after the update has finished, run:

```
sudo solarsystem-status
```

Expect the first line `Publisher: active`. Further down are now **ten** lines starting `Last success`, the last one new:

```
Last success wideActive:      2026-12-05T09:14:03.000Z
```

It shows a time (the start of the first pass, any time after the update) once the first pass has **ended**. The first pass starts within about 10 to 20 minutes of the update, because the jobs that are due when the recorder starts run first, in order, and a full sweep alone can take about six minutes; the pass itself takes a few minutes more. If it still says `never` at 20 minutes, run `sudo solarsystem-status` again at 30 minutes. Right below the ten comes:

```
Incomplete sweeps in a row:   activeSweep 0, fullSweep 0, wideActive 0
```

The `wideActive` number may already be `1` or more, and it grows by one every pass. That is normal at today's size: every pass stops at its call limit of 150 before it has read every stock token, and then that pass counts as incomplete (section 12). It needs no action.

If `Last success wideActive` still says `never` at 30 minutes:

- with `(1 failure, next retry <time>)` after it: a token could not be read in the first pass, so the job is retried after 5 minutes. Check again after that time. One failure that goes away at the next check is fine.
- If you updated late in a busy UTC day, the new job may wait for the next UTC day's call budget (the log says `job wideActive skipped: daily budget`); `never` then clears after 00:00 UTC.
- Otherwise, run the log command below and tell the agents what it says, replacing any ids, names or addresses with placeholders.

**The log.** Then:

```
sudo journalctl -u solarsystem-recorder --since "3 hours ago" --no-pager | grep -E 'rule change|wideActive'
```

Each line starts with the date, the server's name and the process, then a time; after that, expect these, in this order:

```
rule change applied: judged <n> moons, demoted <m>
wideActive: hot <h>/<H>, cold <c>/<C>, <e> of <t> tokens read to their end, <p> pages, <q> pools, <r> refresh calls, incomplete: stopped at the call limit of 150
job wideActive ok in <ms>ms
```

- The `rule change applied` line appears **once**, when `recorder-v6` first started. `<n>` is how many moons were stored before the change and `<m>` how many lost the title. Both counts include a few stored tokens the site never shows (stock tokens pooled against other stock tokens), so `<m>` can be a little higher than the number of moons that disappear from the site. Note the line in your notes.
- A `wideActive:` line comes after each pass, about every 2 hours. `<t>` is the number of stock tokens the wider collection reads (about 230 today), `<e>` how many it read to their end. `<H>` of them are hot (known to carry traded pools; read every pass) and `<C>` cold (nothing traded found yet; read in turn); `<h>` and `<c>` are how many of each this pass read. Expect `<h>` equal to `<H>` and `<c>` well under `<C>`.
- At today's size the `wideActive:` line ends with `incomplete: stopped at the call limit of 150`, often followed by `; still trading at the page cap: <symbols>`. Both are **normal** and need no action (they are why the status number above grows); so is `<k> moon pools left for the next pass` after the refresh calls, and `complete` in place of the `incomplete: ...` part on a pass that read every token. `aborted` is normal for a pass that a restart or an update interrupted. `not every token read to its end`, with no other reason, is fine once; if every pass for a day says it, tell the agents. `<f> token(s) failed` means one or more tokens could not be read this time; the job then logs `job wideActive failed: ...` instead of `ok` and tries again after 5 minutes; fine if it goes away.
- Tell the agents, with the `wideActive:` lines, only when `Last success wideActive` in the status is more than 6 hours old, or when the line says `hot 0/<H>` with `<H>` above 0 on two passes running.
- If there is no `rule change applied` line at all, the update may have been more than 3 hours ago: run the command with `"1 day ago"` in place of `"3 hours ago"`. If it is still missing, tell the agents.

When you share log lines, replace the server's name (it can look like an address) with `<server>`.

**Rolling back** is in 16.6.

### 16.5 Checks in the browser, after both

Do this at least 20 minutes after the server update. In the browser window of 16.3, reload the page (or `open "$SITE"` again). Expect, beyond what 15.6 check 5 describes:

1. **The Moons tab no longer lists the setup tokens.** Tokens named like "Noah fee vault setup", which nobody trades, are gone from it. It lists memecoins that trade.
2. **More planets.** Stocks that showed no memecoins before can now be planets, because the wider collection reads their pools. Allow about 20 minutes after the server update for the first pass, and several passes (each 2 hours apart) for the rest: a pass reads the stock tokens known to carry traded pools every time, and the others in turn. For example, Take-Two and DraftKings, which you asked about, may appear in the Planets tab. **If they do not, that is not a failure:** a stock becomes a planet only once a pass has found a memecoin of it that trades, and a memecoin is a moon only when it has both $25,000 of liquidity and $5,000 of 24h volume at that moment. What **is** a failure: two hours after the update, not a single stock has gained memecoins, and the `wideActive:` lines of the log (16.4) say `0 pools`. Then tell the agents with those lines.
3. **A moon's reason states the new rule.** In the Moons tab, click a row, then the `moon` badge on its card. The sentence now reads like `Moon since <date>: it had at least $25,000 of liquidity and $5,000 of 24 hour volume. Now: liquidity <amount>, 24 hour volume <amount>.` A moon that has not traded for a day also shows when it would lose the title.
4. **"How it works" explains the new rules.** It now has **fourteen** rules, among them "The moon volume bar" and "The silence limit". "Where the data comes from" has a row for the wider collection, with the endpoint `/onchain/networks/solana/tokens/{mint}/pools`, "a pass every 2 hours", and a sentence that stock tokens known to carry traded pools are read on every pass and the others in turn. "Known limits" has two more: that listed tokenized assets, currencies and a short fixed list of other tokenized assets (currently one) are not counted as memecoins, and that for stocks the main listing does not cover only memecoins that trade are collected.
5. On a wide window, the "New arrivals" column may show a group of `Demoted when the rule changed` entries at the time of the update. That is the one-time pass of 16.1.

Two things that look wrong and are not:

- **For about a minute during the server update** the site can show the old moon list beside the new rule text: the publisher can publish once before the one-time pass of 16.1 has run. It corrects itself at the next publish.
- **A stock can read as "surging" for up to a week after the update** when its memecoins are newly collected by the wider collection (SpaceX is the clear case): its recorded volume jumps, while its usual level was recorded without those pools. It is an artefact of the first week, not a change in trading.

If not:

- "How it works" still shows twelve rules and a moon's sentence names only liquidity: the published data still comes from `recorder-v5`. Check that 16.4 ended with `active release: /opt/solarsystem/releases/recorder-v6-<sha>` (`readlink /opt/solarsystem/current` on the server), and that `Publisher: active`. The page itself is right: it explains only the rules the server reports.
- "How it works" shows the new rules, but the Moons tab still lists the "fee vault setup" tokens 20 minutes after the update: find the `rule change applied` line (16.4) and tell the agents what it says.
- Anything else that is wrong: as under "If not" in 15.6.

### 16.6 Going back

Go back in the reverse order: **the server first, then, only if needed, the site.**

**The server.** If `recorder-v6` misbehaves, **on the server** use the line you copied in 16.4:

```
sudo solarsystem-update --rollback <old-release-name>
```

This is the section 8 rollback, to `recorder-v5`, against the same database. Nothing recorded is lost, but know what it means:

- The old rule runs again: a moon needs only $50,000 of liquidity, and the silence limit is not applied. Tokens that the rule change demoted can become moons again under the old rule.
- Listed stock tokens and currencies are counted as memecoins again on the site, and so is the one excluded token.
- The wider collection stops, and the old active sweep zeroes the 24h volume of the pools that only the wider collection reads (it never sees them). Those memecoins then show a 24h volume of 0 and can turn to dust.
- `site-v2` stays truthful on `recorder-v5`: it explains only the rules that server reports, as in 16.3. The site does not need to go back for a server rollback.

Tell the agents what went wrong. To go forward again later, run `sudo solarsystem-update recorder-v6` (or the newer tag the agents give you), once. The wider collection restores its pools' volume within a pass, about 2 hours. The one-time pass of 16.1 does **not** run again. A token that became a moon again under the old rule and has not traded for 7 days loses the title at the first sweep after the roll forward; only tokens that traded within the last 7 days keep it, until they have been silent that long (or their liquidity stays low, as usual).

**The site.** Only if `site-v2` itself misbehaves: first make sure the server is back on `recorder-v5` (above), then upload `site-v1` again as 15.7 describes (check out `site-v1`, build as in 15.4, upload as in 15.5).

**If `site-v1` is ever up while the server runs `recorder-v6`,** its moon badges and "How it works" state the moon rule as liquidity of at least $25,000 with no volume requirement, and it words the demotions from the rule change and after 7 days without trading as low-liquidity demotions in the "New arrivals" column. That is the old site's wording, not a fault in the data. The fix is to upload `site-v2` again (16.2).

## 17. The sky (release site-v3)

`site-v3` makes the drawn sky the page: the planets with their belts and moons, the stars and the factories, as an engraved star atlas that fills the window. The tables are still there, in a drawer that the "Tables" switch raises over the sky. This release is the page only. 17.1 says what changes, 17.2 and 17.3 build and upload it, 17.4 is what to check in the browser, and 17.5 how to go back. About 15 minutes in all.

### 17.1 What changes and what does not

- **The page only.** No server update, no `solarsystem-update` command, no `cdk deploy`, nothing to run on the server. The server stays on the release it runs (`recorder-v6`, or `recorder-v5` after a rollback); `site-v3` reads both (the table in 15.7).
- **On a window at least 900 pixels wide, the sky is the page.** Over it sit the name and the `LIVE` label (top left), "New arrivals" (left), a switch with two halves, "Sky" and "Tables" (top centre), a ruled compass strip (bottom centre), and "How it works" and "Data by CoinGecko API" (bottom right). Clicking a planet opens the same panel as before; the tables, panels, cards and "How it works" all work as in `site-v2`.
- **Under 900 pixels wide** (a phone, or a narrow browser window), the page is exactly the tables page of `site-v2`: no sky.
- **A browser that cannot draw the sky** gets the tables page with a one-line notice saying why (17.4, "The notice").
- **More and larger files.** The sky and the drawing library it uses (three.js) come in two script files of their own, fetched after the rest of the page is drawn, so the tables never wait for them. The site is about twice the size of `site-v2`.
- **Old links still work.** A link from before this release, such as one ending `/?tab=moons`, opens the sky with that tab chosen in the drawer. A link ending `view=tables` opens with the drawer raised.
- **Not in this release:** constellations, the replay and search come in later plans. When a memecoin becomes a moon, loses the title, or a star becomes a planet, the sky simply redraws it in its new form at the next update, without an animation.

### 17.2 Build the site on the Mac

**On the Mac**, in the repository folder (if you are in `infra/`, type `cd ..`):

```
git fetch --tags
git ls-remote --tags origin site-v3
git checkout site-v3
source ~/.nvm/nvm.sh && nvm use
npm ci
npm run build
```

What to expect, command by command:

- `git ls-remote` prints one or two lines ending in `refs/tags/site-v3`. If it prints nothing, the tag is not on GitHub yet: stop and ask the agents.
- `git checkout` prints `HEAD is now at ...` (git also explains "detached HEAD"; that is fine). If it refuses because of "local changes", you have edited a file in the folder: tell the agents which file `git status` names, and do not go on.
- `nvm use` prints `Now using node v24...`.
- `npm ci` takes a minute or two and ends with a line like `added <n> packages`, perhaps followed by a note about funding or vulnerabilities (those notes are fine). If it ends with `npm error` instead, tell the agents the last ten lines, with any `/Users/...` path replaced by `<path>`.
- `npm run build` takes well under a minute. Its last lines are the web app's: a list of files under `dist/`, then `✓ built in <n>ms`. If it ends with `error` or `npm error` instead, tell the agents the last twenty lines, with any path replaced as above.

Then check what was built:

```
ls web/dist web/dist/assets
```

Expect, under `web/dist`, the same four names as before: `404.css`, `404.html`, `assets` and `index.html`. Under `web/dist/assets`, now **17** files (`site-v2` had 14):

- three ending in `.js`, whose names start `index-`, `SkyView-` and `renderer-` (the last one holds the drawing library and is the largest file);
- two ending in `.css`, starting `index-` and `SkyView-`;
- twelve fonts ending in `.woff2`, the same names as in `site-v2`.

About 1.15 MB in all for `site-v3` (`site-v2` was about 570 KB). If `web/dist` is missing, or `web/dist/assets` holds a different number of files, do not upload: tell the agents what `ls` printed.

Stay on this tag until 17.3 is done.

### 17.3 Upload the site

The same two uploads as in 15.5, each with a dry run first. **First the asset files, then the pages**, so the page never points at a file that is not there yet. Old asset files from `site-v2` stay in the bucket on purpose: a visitor who still has the old page open needs them, and 17.5 can use them.

**On the Mac**, in the repository folder, with `site-v3` still checked out. Put the bucket name into a variable, without printing it:

```
BUCKET=$(aws cloudformation describe-stacks --region us-east-1 --stack-name SolarSystemStack --query "Stacks[0].Outputs[?OutputKey=='BucketName'].OutputValue" --output text)
case "$BUCKET" in "" | None) echo "BucketName is NOT set";; *) echo "BucketName is set";; esac
```

Expect `BucketName is set`. If it says `BucketName is NOT set`, do not go on: check your profile and region as in section 1, then run the two lines again.

**Upload 1: the assets.** Dry run (changes nothing):

```
aws s3 sync web/dist/assets "s3://$BUCKET/site/assets/" --cache-control "public, max-age=31536000, immutable" --region us-east-1 --dryrun
```

Expect only lines starting `(dryrun) upload: web/dist/assets/`, each going to a path ending in `/site/assets/<the same name>`. On the first upload of `site-v3`, among them must be the three new `.js` files (`index-`, `SkyView-`, `renderer-`) and the two `.css` files; when you run it again, fewer lines or none is fine (15.5, "Running this section again"). The fonts may be listed too (their names are unchanged; `aws s3 sync` sends them again because the build is newer). No `delete` line (this command has no `--delete`). If any line names a path not under `/site/assets/`, stop and ask the agents.

Then the same command without `--dryrun`:

```
aws s3 sync web/dist/assets "s3://$BUCKET/site/assets/" --cache-control "public, max-age=31536000, immutable" --region us-east-1
```

Expect the same lines without `(dryrun)`.

**Upload 2: the pages.** Dry run:

```
aws s3 sync web/dist "s3://$BUCKET/site/" --exclude "assets/*" --delete --cache-control "max-age=60" --region us-east-1 --dryrun
```

Expect lines starting `(dryrun) upload: web/dist/`, usually for all three pages (`index.html`, `404.html`, `404.css`), and **no `delete` line at all**. If `index.html` is not among them, use the check under "If the dry run lists fewer uploads than you expect" in 15.5 before going on. If there is any `delete` line, or any line whose path is not under `/site/`, do not run the upload: stop and ask the agents. (The same warning as in 9.4: `--delete` pointed at the whole bucket would delete the data files and the backups. Check that the command says `/site/` after the bucket.)

If the dry run matches, the same command without `--dryrun`:

```
aws s3 sync web/dist "s3://$BUCKET/site/" --exclude "assets/*" --delete --cache-control "max-age=60" --region us-east-1
```

Expect the same lines as the dry run, without `(dryrun)`. The new page normally shows within about a minute; the last check of this section makes sure of it.

**Check the sky's two script files are served.** The page itself names only the first script; the sky's two are fetched later, so check them by name. Put the site address into a variable as in section 9.6:

```
SITE=$(aws cloudformation describe-stacks --region us-east-1 --stack-name SolarSystemStack --query "Stacks[0].Outputs[?OutputKey=='SiteUrl'].OutputValue" --output text)
case "$SITE" in https://*.cloudfront.net) echo "SiteUrl is set";; *) echo "SiteUrl is NOT set";; esac
ls web/dist/assets | grep -E '^(SkyView|renderer)-.*\.js$'
```

Expect `SiteUrl is set`, then two names, like `SkyView-AbC123xY.js` and `renderer-AbC123xY.js`. For each of the two, in place of `<that name>`:

```
curl -sI "$SITE/assets/<that name>" | head -n 1
```

Expect `HTTP/2 200` both times. A `404` means upload 1 did not finish: do it again, then check again.

**Check the page itself is the new one.** Wait a minute, then compare the script the page you built names with the script the live page names (`web/dist` must still hold the `site-v3` build):

```
grep -o 'assets/[^"]*\.js' web/dist/index.html
curl -s "$SITE/" | grep -o 'assets/[^"]*\.js'
```

Each prints one line like `assets/index-AbC123xY.js`. **The same path twice:** the new page is live; go on.

**Two different paths:** CloudFront is still handing out a copy of the old page that it stored earlier. This happened on 5 Dec with `site-v3`: the uploads were right, but CloudFront's stored copy of the `site-v2` page carried no expiry time of its own, and it keeps such a copy for up to a day. Two commands cure it. First send the page again by name, so the copy in the bucket is certainly the new one and carries the one-minute expiry (in a new terminal window `BUCKET` is empty: set it again as at the top of this section first):

```
aws s3 cp web/dist/index.html "s3://$BUCKET/site/index.html" --cache-control "max-age=60" --region us-east-1
```

Expect one line starting `upload: web/dist/index.html to s3://` and ending in `/site/index.html`. Then tell CloudFront to drop its stored copy of the page:

```
DIST=$(aws cloudformation describe-stacks --region us-east-1 --stack-name SolarSystemStack --query "Stacks[0].Outputs[?OutputKey=='DistributionId'].OutputValue" --output text)
aws cloudfront create-invalidation --distribution-id "$DIST" --paths "/" "/index.html"
```

Expect a short block of JSON with `"Status": "InProgress"`. It changes nothing in the stack and costs nothing at this size (the first 1,000 paths a month are free). Wait a minute and run the two comparing commands again: they must now print the same path. If either command stops with an error (access denied, or `DIST` is empty), or the paths still differ after two more minutes, tell the agents what was printed, with the site address replaced by `<site>`. The stored copy also expires on its own, within a day of when CloudFront stored it.

Now go back to the main branch (`git checkout main`) and run checks 1 to 4 of 15.6, which are unchanged. Check 2 still prints one line, now the new `index-` script's name.

### 17.4 Checks in the browser

Wait a minute after 17.3. Use a browser window at least 900 pixels wide (a laptop screen with the browser filling it is fine):

```
open "$SITE"
```

The address is in the address bar; keep it out of screenshots you share. Expect, within a few seconds:

1. **The sky opens.** A night-blue paper background with faint ruled lines. Planets drawn as engraved globes, in **loose rows** around the middle of the window (three rows in `site-v3` to `site-v9`, four from `site-v10`, 22.3): scattered, not in one straight line. Most have their ticker below them (a label that would run into a bigger planet's shows when you point at its planet), most have a belt of small glowing points around them, and some have small moons on thin ruled orbits. Small glowing points above and below are stars. Below the planets, a little right of centre, a small drawing of a factory labelled `pump.fun` (from `site-v8` a rocket on its pad, called a launchpad). Until `site-v9` it stood just above the ruled strip at the bottom, and on a shorter window it or its label could sit behind the strip: press on empty sky and drag upward a little to bring it into view. From `site-v10` it stands lower and is out of sight at landing: 22.3 says how to find it. Over the sky: the name and `LIVE` at the top left, "New arrivals" on the left, the "Sky" and "Tables" switch at the top centre with "Sky" filled in, and a ruled strip near the bottom with `HOTTEST NOW` in the middle and `QUIET` at both ends.
2. **Dragging turns it.** Press on empty sky and drag sideways: the sky turns left or right, all the way round if you keep going. Drag up or down: it tilts a little, and stops at a limit. The white brackets on the compass strip move with the view.
3. **A planet.** Hover over a planet: a small label shows its ticker and number of bodies. Click it: the sky turns and zooms so the planet sits left of centre, the other planets dim, and its panel opens on the right (the same panel as in `site-v2`). Click a moon of that planet: its card opens. Press Esc once to close the card, again to step back out to the wide view, still turned toward that planet (clicking empty sky also steps back).
4. **The drawer.** Click "Tables" at the top centre. A drawer rises over the lower part of the window with the four tabs, Planets, Moons, Asteroids and Stars. Click a row in the Planets tab: the drawer closes, the sky turns to that planet and its panel opens. Click "Sky" to lower the drawer without choosing a row.
5. **The compass strip.** Click anywhere on the strip at the bottom: the sky turns to that direction. The dots on it are the planets, all the way round.
6. **"How it works".** Click it at the bottom right. Besides the rules and sources of `site-v2`, it now has a section **"Reading the sky"**, with entries such as "Planet size", "Where a planet sits", "Moons", "Stars" and "Factories and launches". Close it with Esc or its close button.
7. **A narrow window shows the tables.** Make the browser window narrower than 900 pixels (drag its right edge to about half the screen width). The page becomes the tables page of `site-v2`: four tabs filling the page, no sky, no "Sky" and "Tables" switch. Widen the window again and the sky comes back. If it does not change, reload the page.
8. **"Data by CoinGecko API"** is visible at the bottom right, on the sky, with the drawer raised, and on the narrow tables page.
9. **A launch flies.** Leave the page open and in front for a few minutes. When a new launch appears at the top of "New arrivals" while you watch, a gold point flies from its factory to its planet's belt, drawing a dashed gold line behind it, and a thin gold ring grows where it lands; at the same moment a gold ring spreads from that planet's dot on the compass strip, so a launch behind you shows there. Three things to know:
   - This needs a launch to happen while you watch. Launches come often on most days, but there may be none for a while. Seeing no flight is not a failure; try again another time. Launches already in the list when the page opened do not fly.
   - Only launches from the five factories (pump.fun, StonkFun, LetsBonk, Raydium LaunchLab and Meteora) fly. A launch from any other launchpad appears with the gold ring alone, no flight. The feed row says which launchpad.
   - If your Mac has "Reduce motion" turned on (System Settings, Accessibility, Display), every launch shows its ring without the flight, and the belts do not drift. That is intended.

**The notice.** If a wide window shows the tables page with one of these sentences at the top, the sky could not be drawn in this browser, and the tables hold the same data:

- `Your browser cannot show the sky (WebGL is unavailable). The tables hold the same data.` The browser cannot draw the sky at all: an old browser, or one with graphics acceleration turned off. Try the page in Chrome or Safari. This is not a fault of the site.
- `The sky could not be shown this time. Reloading the page will try again; the tables hold the same data.` The sky's script could not be fetched, or the browser took its drawing away (this can happen when a laptop wakes from sleep). Reload the page. If it stays after a reload, do the "Check the sky's two script files" step of 17.3; if both answer `HTTP/2 200`, open the browser's console as in 15.6 ("If not") and tell the agents the first red line, with the site address replaced by `<site>`.

If not:

- **The old page** (on a wide window, the tables fill the page and there is no "Sky" and "Tables" switch): wait a minute and reload. Then compare script names as in 16.3: `grep -o 'assets/[^"]*\.js' web/dist/index.html` (with `site-v3` still built) and `curl -s "$SITE/" | grep -o 'assets/[^"]*\.js'` must print the same path. If they differ, CloudFront is still handing out its stored copy of the old page: do the two commands under "Two different paths" at the end of 17.3 (doing the uploads again does not help).
- **The page is blank**, or the sky stays empty with no planets while the tables in the drawer have rows: open the browser's console as in 15.6 ("If not") and tell the agents the first red line, with the site address replaced by `<site>`.
- Anything else that is wrong: as under "If not" in 15.6.

### 17.5 Going back

If `site-v3` misbehaves, upload `site-v2` again, as 15.7 describes: check out `site-v2`, build as in 15.4 and upload as in 15.5, with `site-v2` in place of `site-v1` in `git ls-remote` and `git checkout`. Its asset files are still in the bucket, and upload 1 puts back any that are missing. Upload 2's dry run lists the three pages and no `delete` line. Then `git checkout main`.

This is safe because the server did not change for `site-v3`: `site-v2` reads both `recorder-v5` and `recorder-v6` (the table in 15.7), so nothing on the server needs to go back with it. A link shared in the meantime that ends `view=tables` simply opens the tables page of `site-v2`. To go forward again later, do 17.2 and 17.3 once more.

## 18. Replay (releases recorder-v7 and site-v4)

This release adds replay: a scrubber under the compass strip that plays the last 30 days back on the sky, and a button on a memecoin's card that plays that one coin's life. It has two halves: `recorder-v7`, whose publisher writes one new file with the states it has recorded, and `site-v4`, the page that plays them. **Update the server first (18.2), then upload the site (18.3).** Either order is safe (18.5 says why), but this way the new site finds the new file at once. 18.4 is what to check in the browser, and 18.5 how to go back. About 30 minutes in all.

### 18.1 What changes and what does not

- **No `cdk deploy`.** No part of the stack changes. Do not run `cdk deploy` for this release.
- **Only the publisher's code is new on the server.** The recorder's jobs, what it asks CoinGecko and how often, are exactly as in `recorder-v6`, and the database is not changed in any way: no new table, no new column. The publisher still only reads it.
- **One new public file**, `/data/v1/replay/state.json`, rebuilt every 30 minutes (the first time within a minute of the update). It holds, hour by hour, each memecoin's tier and its liquidity and volume as the recorder saw them change. On a copy of the 6 Dec backup it was about 145 KB compressed and took 150 milliseconds to build; it grows as the recording goes on. `meta.json` names it with one new field, `"replay"`. If a build ever fails, the publisher logs why, keeps publishing everything else every minute, and tries again 30 minutes later.
- **One update run on the server**, as in section 8. Even though only the publisher changed, the update stops and starts both the recorder and the publisher, as every update does: **recording pauses for up to 5 minutes**, and the alarms can raise a short false alarm that clears by itself.
- **The page.** On a window at least 900 pixels wide, a replay scrubber now sits inside the box of the compass strip, under a thin line. Each memecoin's card on the sky has a button "Replay this coin's life". Under 900 pixels wide nothing changes: the tables page has no scrubber and fetches nothing for replay.
- **What replay shows.** While a replay is on screen, the belts, the launches and the moons are as they were at the replayed moment. Everything else is today's: the planets keep today's size, place and rings, and the panels, cards, tables and "New arrivals" show today's figures (the feed dims to say so). The line under the scrubber says this too.
- **"Launches only" before 4 Dec.** The recorder started recording states on 4 Dec 2026 at 17:57 UTC; the scrubber, which counts in whole hours, says 17:00. Before that only the launches themselves are known (from the time each pool was created), so a memecoin is drawn from its launch as it is today, and the ruler hatches that stretch and labels it `launches only`.
- **Promotions and demotions are shown**, on the live sky and in a replay alike: when a memecoin becomes a moon, a gold point travels from its place in the belt to its new moon over about a second and a half, the moon grows, its orbit line draws itself in, and a thin gold ring closes on it; losing the title is the reverse, in ink, with no ring. This is the page only; it needs nothing from the server. With "Reduce motion" on, for a planet that is not in view, or when six are already running, the moon simply appears or disappears.
- **Not in this release:** a link with the replay time in it (a link always opens the live sky), replayed figures in the panels and cards, a star becoming a planet during a replay, and rebuilding the history of chosen memecoins from before 4 Dec (that waits for your 9 Dec decision).

### 18.2 Update the server

Open a session (section 6, Check 2) with the `<instance-id>` from your notes. Then:

```
sudo solarsystem-update recorder-v7
```

Once. Expect what section 8 describes: build output, then

```
previous release: <old-release-name>
roll back with: sudo solarsystem-update --rollback <old-release-name>
stopping the recorder (can take up to 5 minutes while it finishes its current step)...
log shipping: /solarsystem/recorder
active release: /opt/solarsystem/releases/recorder-v7-<sha>
previous release: <old-release-name>
roll back with: sudo solarsystem-update --rollback <old-release-name>
```

`<old-release-name>` starts with `recorder-v6-`. **Copy the `roll back with` line into your notes.** If the command ends with `solarsystem-update:` and a message, see the table in section 8; nothing was switched unless you saw `active release`.

Then, after a minute:

```
sudo solarsystem-status
```

Expect the first line `Publisher: active`. The rest is as it was before the update: the same ten `Last success` lines (the recorder's jobs did not change).

**From the Mac, within two minutes of the update.** `$SITE` is set as in section 9.6 (the command that fills it prints nothing; in a new terminal window, run it again). First, the published `meta.json` names the new file:

```
curl -s --compressed "$SITE/data/v1/meta.json" | grep -o '"replay":{"state":"[0-9a-f]*"'
```

Expect one line, like `"replay":{"state":"0123456789abcdef"` (any 16 hex characters). Then the file itself:

```
curl -sI "$SITE/data/v1/replay/state.json" | head -n 1
```

Expect `HTTP/2 200`.

**If the first command still prints nothing after five minutes** (or the second says `404`): the publisher has not managed to build the file. Publishing itself is not affected, so there is no hurry. Look in the publisher's log, as in "Check the publisher" in 9.3, **on the server**:

```
sudo journalctl -u solarsystem-publisher --since "1 hour ago" --no-pager | grep 'replay state'
```

- A line ending `replay state failed: <reason>` says why the build failed. The publisher tries again 30 minutes after each try. If the next try (`replay state:` with numbers, below) does not come, tell the agents what the `failed` line says, replacing any ids, names or addresses with placeholders. Until it works, the new site replays launches only over the whole ruler (18.4 says what that looks like); nothing else is wrong.
- Nothing at all: check that the update ended with `active release: /opt/solarsystem/releases/recorder-v7-<sha>` (`readlink /opt/solarsystem/current` shows it) and that the status says `Publisher: active`. If both are right, tell the agents.

When it works, the same command shows one line every 30 minutes like

```
replay state: <n> coins, <s> steps, <b> bytes gzipped, <ms> ms
```

On the 6 Dec backup these were 3,354 coins, 11,376 steps, 145,248 bytes and 150 ms; all of them grow as days are recorded. Tell the agents, with the line, if `<ms>` is ever over 5000 or `<b>` over 2000000.

**Rolling back** is in 18.5.

### 18.3 Build and upload the site

Do 17.2, and then 17.3 up to but not including its last two steps ("Check the page itself is the new one" and the paragraph after it, which sends you back to the main branch): this section ends with those two, below. Use `site-v4` in place of `site-v3` everywhere (in `git ls-remote` and `git checkout`). Nothing on the server is needed for this step.

What differs from `site-v3`, described there:

- `ls web/dist web/dist/assets`: the same four names under `web/dist`, and again **17** files under `web/dist/assets`, with the same pattern: three `.js` (`index-`, `SkyView-`, `renderer-`), two `.css` (`index-`, `SkyView-`) and the same twelve fonts. About 1.2 MB in all. The `index-` and `SkyView-` names differ from `site-v3`'s.
- **Upload 1 (the assets):** among the `(dryrun) upload:` lines must be the new `index-` and `SkyView-` `.js` files and the two `.css` files. The `renderer-` file and the fonts may be listed or not. No `delete` line.
- **Upload 2 (the pages):** usually all three pages (`index.html`, `404.html`, `404.css`) and **no `delete` line**. If `index.html` is not among them, use the check under "If the dry run lists fewer uploads than you expect" in 15.5 before going on. If there is any `delete` line, do not run the upload: stop and ask the agents.
- **"Check the sky's two script files are served"** is unchanged: expect `HTTP/2 200` for both names.

**Finish with "Check the page itself is the new one" from 17.3.** It is the step that tells you the new page is really being served. Wait a minute after upload 2, then, with `web/dist` still holding the `site-v4` build:

```
grep -o 'assets/[^"]*\.js' web/dist/index.html
curl -s "$SITE/" | grep -o 'assets/[^"]*\.js'
```

Each prints one line like `assets/index-AbC123xY.js`. **The same path twice:** the new page is live; go on. **Two different paths:** CloudFront is still handing out its stored copy of the old page. Do the two commands under "Two different paths" in 17.3 (send `index.html` again by name, then the invalidation), wait a minute and compare again; they must now print the same path. Doing the uploads again does not help.

Then go back to the main branch (`git checkout main`) and run checks 1 to 4 of 15.6, which are unchanged.

### 18.4 Checks in the browser

Wait a minute after 18.3. Use a browser window at least 900 pixels wide:

```
open "$SITE"
```

The address is in the address bar; keep it out of screenshots you share. Expect the sky as in 17.4, and in addition:

1. **The scrubber, with `LIVE`.** In the engraved box at the bottom centre, under the compass strip and a thin line: a small round play button at the left with `30 days in 12 s` beside it, a ruled line with a short tick for each day (longer every 5 days), a white upright line with a small round knob on the ruler, at the ruler's right end (the playhead), and a gold `LIVE` at the right. Until you point at the scrubber there are no bars above the ruler and the play button is greyed out. That is intended: the launch record is only fetched when someone reaches for the scrubber.
2. **Pointing at it fills the day bars.** Move the mouse over the scrubber. For a few seconds the right end may say `Loading the launch record…`, then `LIVE` again, and a row of gold bars appears above the ruler, one per day, as tall as that day's launches. The play button can now be pressed.
3. **The `launches only` band.** Under the bars, the ruler is hatched from its left end up to 4 Dec (the day the recorder started), labelled `launches only`. The days after it, up to today, are not hatched. Each new day the unhatched part is a day longer.
4. **Play.** Click the play button. The right end now shows `REPLAY` over a date 30 days ago (like `7 Nov 2026, 10:00 UTC`); the playhead runs to the right across the whole ruler in about 12 seconds, then the scrubber shows `LIVE` again. While it plays: the bars are gold up to the playhead and faint after it; belts grow as their memecoins launch, with gold points flying from the factories and gold rings where they land; the "New arrivals" column dims; and a line under the ruler reads `Belts, launches and moons as they were. Planets, panels and tables are today's.`, followed, while the playhead is in the hatched part, by `Before 4 Dec 2026, 17:00 UTC only launches were recorded: bodies appear at today's state.` Click the button again during play to pause, and again to go on. If your Mac has "Reduce motion" turned on, play moves one whole day a second instead (about 30 seconds for the ruler), and launches show their ring without the flight.
5. **The slow speed over the Berkshire burst (1 Dec, 23:00 UTC).** While `LIVE`, turn the sky to Berkshire Hathaway: click "Tables", then in the Planets tab the Berkshire row, then press Esc once to step back to the wide view still turned toward it (as in 17.4). Click `30 days in 12 s`: it now reads `1 hour a second`. Press on the ruler and drag the playhead until the date at the right reads about `1 Dec 2026, 21:00 UTC`, let go, then click play. At 23:00 a burst begins: almost 200 Berkshire memecoins launched in that hour and nearly 100 in the next, so many gold flights head for Berkshire, its belt fills with gold rings and visibly thickens, and gold rings spread from its dot on the compass strip. Click `1 hour a second` to go back to `30 days in 12 s`.
6. **A drag.** Press on the ruler and move left and right without letting go: the playhead follows, the date changes, and the belts redraw for each moment, with no flights. Let go near the right end (in about the last half day) and it snaps back to `LIVE`. The keyboard works too: press Tab until the knob turns hollow (the playhead has the focus), then Left and Right move one hour, Shift with Left or Right one day, Home goes to the start of the ruler, End back to `LIVE`, and Space plays and pauses.
7. **"Replay this coin's life" on a moon's card.** Click "Tables", open the Moons tab and click a row: the sky turns to its planet and the moon's card opens. Click `Replay this coin's life` on the card. Expect: the button now reads `Stop the replay`; the ruler runs from the coin's launch day (written at its left end, like `18 Nov 2026 UTC`) to `now` at its right end, with no day bars; under it a line reads `The life of <SYMBOL>` with a button `Back to 30 days`; the speed button reads `This life in 12 s`; and the life plays from the launch to now in about 12 seconds, then `LIVE` and the 30-day ruler come back. The coin keeps a white ring all the while. Press Esc during the life: the card closes and the replay goes on, the coin still ringed while its planet stays selected. `Stop the replay` on the card and `Back to 30 days` under the ruler both return to `LIVE` at once. If you press the button before the launch record has loaded (on a fresh page, before pointing at the scrubber), the life waits at the launch and starts by itself when the record arrives, a few seconds later.
8. **A promotion, replayed.** A real one was recorded on 5 Dec: the Nvidia memecoin "Poopcoin" became a moon. While `LIVE`, click "Tables", then the Nvidia row in the Planets tab: the sky turns to Nvidia and its panel opens. Click `30 days in 12 s` so it reads `1 hour a second`. Drag the playhead until the date at the right reads about `5 Dec 2026, 15:00 UTC`; to land on it exactly, press Tab until the knob turns hollow and use Left and Right (one hour each). Click play. As the date reaches `5 Dec 2026, 16:00 UTC`, at the edge of Nvidia a small moon grows, its orbit line draws itself in, and a thin gold ring closes on it and fades, all within about a second and a half (a gold point also travels from the belt to it; it is small and easy to miss). Then click `1 hour a second` to go back to `30 days in 12 s`, and drag the playhead to the right end of the ruler to go back to `LIVE`. Two things to know:
   - The promotion was recorded at 16:56:59 UTC but shows at 16:00: recorded states are kept to the hour, so a change shows at the start of its hour.
   - The move comes from what was recorded, so it should play even if the coin is no longer a moon today. If on the day you check it does not (for example the coin has since left the data), that is not a failure and this check no longer applies as written: any promotion will do. "New arrivals" lists recent ones as `<coin> became a moon of <planet>`, with their time; replay that hour the same way, with the coin's planet chosen.
9. **A narrow window has no scrubber.** Make the window narrower than 900 pixels: the tables page of 17.4, check 7, with no scrubber and no `Replay this coin's life` button. If a replay was on, it ends. Widen the window again: the sky comes back, `LIVE`.
10. **"How it works".** "Reading the sky" now has an entry "Replay" that explains the scrubber, the two speeds, what is today's and the `launches only` stretch. "Known limits" has two more: that replay before the recorder's start shows launches only, and that history rebuilt afterwards is labelled reconstructed.

Things that look wrong and are not:

- **Few flights in a fast replay.** At `30 days in 12 s` a whole day passes in less than half a second, so most launches only appear in their belt: at most 12 fly and 40 more get a ring at each step, and a drag shows no flights at all. Only launches from the five factories fly. The bars and the belts still count every launch. To watch launches arrive, use `1 hour a second`.
- **Today's numbers in the panels and cards during a replay.** Panels, cards, tables and the feed always show today's figures; only the sky is replayed. The line under the ruler says so.
- **A moon that appears or disappears without its move.** The move is left out with "Reduce motion" on, for a planet that is not in view, when six moves are already running, and when the page cannot tell where the coin was a moment before (it never makes a place up). When six are already running, a move on the selected planet takes the place of one not yet drawn, so the selected planet's move is still shown. In a replay a drag shows no moves, as it shows no flights. The moon is still drawn in its new form.
- **A moon that is a moon from its launch.** In the hatched stretch before 4 Dec every memecoin is drawn as it is today, so a coin that is a moon now shows as a moon from the day it launched. Most moons today launched before 4 Dec, so most of a moon's life is in that stretch.
- **A launch from the last half hour is missing from a replay.** The launch record behind the replay is refreshed every 30 minutes, and recorded states every 30 minutes too.

If not:

- **No scrubber on a wide window** (the compass box has only the strip): the old page is still being served. Compare script names as at the end of 18.3; if they differ, do the two commands under "Two different paths" in 17.3.
- **The whole ruler is hatched,** and the line under it, while replaying, ends `Over this ruler only launches were recorded: bodies appear at today's state.`: the page does not find the new file. Run the two `curl` commands of 18.2. If they fail, see what follows them in 18.2. If they pass, wait a minute and reload.
- **`Replay is unavailable: the launch record could not be loaded.`** at the right of the scrubber: reload the page. If it stays, open the browser's console as in 15.6 ("If not") and tell the agents the first red line, with the site address replaced by `<site>`.
- Anything else that is wrong: as under "If not" in 17.4.

### 18.5 Going back

Each half can go back alone; the other half carries on correctly.

**The site.** If `site-v4` misbehaves, upload `site-v3` again: check out `site-v3`, build as in 17.2 and upload as in 17.3 (its asset files are still in the bucket; upload 2's dry run lists the three pages and no `delete` line), then `git checkout main`. `site-v3` on `recorder-v7` is exactly today's site: it ignores the new field in `meta.json` and never reads the new file. The server needs nothing.

**The server.** If `recorder-v7` misbehaves, **on the server** use the line you copied in 18.2:

```
sudo solarsystem-update --rollback <old-release-name>
```

This is the section 8 rollback, to `recorder-v6`, against the same database; nothing recorded is lost, and recording pauses for up to 5 minutes as in any update. The `recorder-v6` publisher stops naming the replay file in `meta.json` (the last file stays in the bucket, unused). `site-v4` then replays **launches only** over the whole ruler: the ruler is hatched end to end, and the line under it, while replaying, ends `Over this ruler only launches were recorded: bodies appear at today's state.` That is the site working as designed on the old server, not a fault; the site does not need to go back for a server rollback.

Tell the agents what went wrong. To go forward again later, run `sudo solarsystem-update recorder-v7` (or the newer tag the agents give you), once; the replay file is named again within a minute.

## 19. Constellations, search and the sky on a phone (release site-v7)

`site-v5` and `site-v6` were tagged and never uploaded. `site-v6` is `site-v5` plus the Superteam constellation. `site-v7` is `site-v6` with the three constellations set higher in the sky, and not all at one height, so there is more space between them and the planets. `site-v7` is the release to upload here.

`site-v7` adds the Solana, CoinGecko and Superteam constellations to the sky, a search box, a line above each table saying where its figures come from and how old they are, and a way to step through the planets by keyboard; the "New arrivals" box over the sky can now be folded away; and under 900 pixels wide the sky is a strip above the tables. This release is the page only. 19.1 says what changes, 19.2 builds and uploads it, 19.3 is what to check in the browser, and 19.4 how to go back. About 20 minutes in all.

### 19.1 What changes and what does not

- **The page only.** No server update, no `solarsystem-update` command, no `cdk deploy`, nothing to run on the server. The server stays on the release it runs. `site-v7` reads `recorder-v5`, `recorder-v6` and `recorder-v7` (the table in 15.7): on `recorder-v7` it is `site-v4` plus what follows; on `recorder-v5` or `recorder-v6` its replay shows launches only over the whole ruler, as `site-v4` did there (18.5), and everything below works the same.
- **Three constellations.** High above the planets, a little right of the middle, three slanted bars outlined in faint gold lines, with the name `Solana` to their right. At landing only the lower part of it shows, near the top of the sky; the rest comes into view with a small tilt upward, or whole when it is selected. Each corner is a real tokenized stock. A small gold mark on the compass strip, just right of `HOTTEST NOW`, stands for it and can be pressed. A link can open it: it ends `?constellation=solana`. The second, `CoinGecko`, sits higher than Solana and well to the left (out of view at landing): eleven points of light, ten of them joined by gold lines. Its gold mark is on the compass strip to the left of `HOTTEST NOW`, and its link ends `?constellation=coingecko`. The third, `Superteam`, sits almost as high as CoinGecko and well to the right (also out of view at landing): two blocks that read as an S, and a T beside them, 21 points of light joined by gold lines. To reach it, press its gold mark on the compass strip, the one furthest to the right of `HOTTEST NOW` (past Solana's), or use its link, which ends `?constellation=superteam`.
- **Search.** A search box at the top right of the sky (on the tables page, under the name). It finds a company by name or ticker at once, and a memecoin by name, symbol or address once the memecoin list has loaded; the first click into the box starts that load. The `/` key jumps to it.
- **Where each figure comes from.** Above each table, one line names the source of its figures (for example `CoinGecko on-chain pools`, `CoinGecko RWA markets (all chains)` or `Recorded by SOLarSystem`) and the time of the file, with its age. Pointing at a number in a table shows the same sentence. A planet's moon list and "New arrivals" end with such a line too.
- **The planets by keyboard.** With the sky focused, Page Down and Page Up step through the planets, hottest first.
- **"New arrivals" folds.** Over the sky its title row has a `Hide` button; folded, it reads `Show`. On a window under 800 pixels tall it starts folded.
- **Under 900 pixels wide** (a phone, or a narrow window): the tables page, now with the search box and the source lines, and the sky as a strip between the name and the tables. The strip turns when dragged sideways, and a tap on a planet or star opens its panel. It has no "New arrivals" over it, no compass strip and no scrubber, and the visitor cannot tilt it; choosing something (a tap, a table row, search or a link) turns it up or down to that thing, and stepping back levels it. The page now scrolls as a whole. A phone with WebGL now downloads the sky's two script files. A browser without WebGL still gets the tables alone, with a notice saying why.

### 19.2 Build and upload the site

Do 17.2, and then 17.3 up to but not including its last two steps ("Check the page itself is the new one" and the paragraph after it, which sends you back to the main branch): this section ends with those two, below. Use `site-v7` in place of `site-v3` everywhere (in `git ls-remote` and `git checkout`). Nothing on the server is needed for this step.

**One step more in 17.2: check the tag before you build.** Right after `git checkout site-v7`, and before `source ~/.nvm/nvm.sh && nvm use`, run:

```
git describe --tags --exact-match
```

Expect exactly one line: `site-v7`. If it prints `site-v6`, `site-v5` or any other name, or a line starting `fatal: no tag exactly matches`, the folder is not on `site-v7`: run `git checkout site-v7` again, then this check again. Do not build until it prints `site-v7`. This matters because `site-v6` would pass every check in 19.3: it has the same three constellations, only lower.

What differs from `site-v3`, described there:

- `ls web/dist web/dist/assets`: the same four names under `web/dist`, and again **17** files under `web/dist/assets`, with the same pattern: three `.js` (`index-`, `SkyView-`, `renderer-`), two `.css` (`index-`, `SkyView-`) and the same twelve fonts. About 1.2 MB in all. The `index-` and `SkyView-` names differ from `site-v4`'s.
- **Upload 1 (the assets):** among the `(dryrun) upload:` lines must be the new `index-` and `SkyView-` `.js` files and the two `.css` files. The `renderer-` file and the fonts may be listed or not. No `delete` line.
- **Upload 2 (the pages):** usually all three pages (`index.html`, `404.html`, `404.css`) and **no `delete` line**. If `index.html` is not among them, use the check under "If the dry run lists fewer uploads than you expect" in 15.5 before going on. If there is any `delete` line, do not run the upload: stop and ask the agents.
- **"Check the sky's two script files are served"** is unchanged: expect `HTTP/2 200` for both names.

**Finish with "Check the page itself is the new one" from 17.3.** It is the step that tells you the new page is really being served. Wait a minute after upload 2, then, with `web/dist` still holding the `site-v7` build:

```
grep -o 'assets/[^"]*\.js' web/dist/index.html
curl -s "$SITE/" | grep -o 'assets/[^"]*\.js'
```

Each prints one line like `assets/index-AbC123xY.js`. **The same path twice:** the new page is live; go on. **Two different paths:** CloudFront is still handing out its stored copy of the old page. Do the two commands under "Two different paths" in 17.3 (send `index.html` again by name, then the invalidation), wait a minute and compare again; they must now print the same path. Doing the uploads again does not help.

Then go back to the main branch (`git checkout main`) and run checks 1 to 4 of 15.6, which are unchanged.

### 19.3 Checks in the browser

Wait a minute after 19.2. Use a browser window at least 900 pixels wide and at least 800 pixels tall (a laptop screen with the browser filling it is usually fine):

```
open "$SITE"
```

The address is in the address bar; keep it out of screenshots you share. Expect the sky as in 17.4 and the scrubber as in 18.4, and in addition the checks below. On a narrow window, check 12 below replaces 17.4 check 7 and 18.4 check 9: under 900 pixels wide the page now has the sky as a strip.

1. **The constellation at rest.** Near the top of the sky, a little right of the middle, only the lower part of the Solana constellation shows: one or two slanted bars outlined in faint gold lines, with a gold point of light at each corner. The rest is above the window's top edge; that is intended. Press on empty sky and drag downward to tilt it into view: three slanted bars, the middle bar slanting the other way, with `Solana` in italics to their right, and a gold point at each corner (twelve in all). The lines slowly brighten and dim. On the compass strip at the bottom, a small gold eight-point mark sits just right of `HOTTEST NOW`; a second one, further to the left of `HOTTEST NOW`, is the CoinGecko constellation, and a third, further to the right, past Solana's, is the Superteam constellation (both in check 5). If your Mac has "Reduce motion" turned on, the lines stay still; that is intended.
2. **Hovered.** Move the mouse onto one of the gold lines: within about a third of a second the lines turn bright gold with a soft glow, and the name turns full gold. Move away and they fade back.
3. **Selected.** Click a gold line (or Solana's gold mark on the compass strip, just right of `HOTTEST NOW`). The sky turns to the constellation and zooms in, the lines stay lit, each corner is labelled with its stock's ticker, and a panel opens on the right: the title `Solana`, the line `Constellation · a tribute to Solana`, a note that its stars are real tokenized stocks and which one sits where means nothing, and a table of twelve stocks with ticker, issuer and price. The address bar now ends `?constellation=solana`. Click a ticker in that table: that stock's card opens and the shape stays lit (the address ends `&constellation=solana`). Press Esc once: the card closes. Press Esc again: the constellation is let go and the view steps back.
4. **From its link.** Add `?constellation=solana` to the end of the address in the address bar (so it ends `.cloudfront.net/?constellation=solana`) and press Return. The page opens with the constellation selected, as in check 3. Then change the end to `?company=nvidia&constellation=solana` and press Return: Nvidia opens alone, its panel showing, and the address changes to end `?company=nvidia`. That is intended: a company that is not one of the constellation's stocks wins.
5. **The CoinGecko and Superteam constellations.** Click the second gold mark on the compass strip, the one to the left of `HOTTEST NOW`. The sky turns well to the left and zooms in on eleven gold points of light: ten of them joined by gold lines in one open chain, and one inside it with no line. Each point is labelled with its stock's ticker, `CoinGecko` in gold italics sits to the right of the shape, and the panel shows the title `CoinGecko`, the line `Constellation · a tribute to CoinGecko`, the same note as in check 3, and a table of eleven stocks. The address bar now ends `?constellation=coingecko`. Press Esc: the constellation is let go and the view steps back, still facing it. Move the mouse onto one of its lines: the lines and the name light up, as in check 2. Then change the end of the address to `?constellation=coingecko` and press Return: the page opens with it selected. Press Esc to let it go. Now click the third gold mark, the one furthest to the right of `HOTTEST NOW` (past Solana's). The sky turns well to the right and zooms in on 21 gold points of light joined by gold lines in three closed outlines: two blocks that read as an S, and a T beside them. Each point is labelled with its stock's ticker, `Superteam` in gold italics sits to the right of the shape, and the panel shows the title `Superteam`, the line `Constellation · a tribute to Superteam`, the same note as in check 3, and a table of 21 stocks. The address bar now ends `?constellation=superteam`. The points sit close together, so two tickers along the top sit side by side and one ticker lies on a line of the T; that is known. Press Esc: the constellation is let go and the view steps back.
6. **Search by ticker.** Click the search box at the top right (or press `/` while no text box has the cursor). Type `tsla`. A list opens under the box; its first row ends `TSLA · Planet`. Press Return (it chooses the first row; the Down arrow moves down the list): the sky turns to Tesla, its panel opens, and the box empties. The first time you click into the box, memecoins may take a few seconds to load: the box says `Memecoins are loading.` meanwhile.
7. **Search by name.** Click the box again and type `brk.b`: the first row reads `Berkshire Hathaway BRK.B · Planet`. Now type `berkshire` instead: memecoins named after the company, such as BerkshireCoin, come first and the planet follows them. That is intended: a ticker or symbol that is, or begins with, what you typed ranks above a name that begins with it. Type a memecoin's name, such as `poopcoin`: memecoins are listed, at most eight, with their planet. Choose one: the sky turns to its planet and the memecoin's card opens. Type `zzzzqq`: the box says `Nothing matches.` Press Esc to empty the box.
8. **Search by pasted address.** On an open memecoin card, click `Copy address`. Click the search box, paste (Command and V) and wait a moment: that memecoin is offered, once for each company it is paired against (usually once). Choose it.
9. **A table's source line and a cell's title.** Click "Tables". Between the filter box and the table of each tab there is now one line naming where the figures come from and ending like `As of 6 Dec 04:05 UTC, 15 h ago.` (the date and age are the file's). Rest the mouse on a number in the table, such as a price: a small tooltip shows the same kind of sentence, starting `Source:`. Look at all four tabs. On the Asteroids tab the line may add one more sentence saying which figures are newer and when. Click "Sky" to lower the drawer.
10. **The Page keys.** Click on empty sky once, so the sky has the keyboard. Press Page Down (on a Mac laptop keyboard: Fn and the Down arrow): the hottest planet is selected, its panel opens and the sky turns to it. Press it again: the next hottest. Page Up goes back. After the last planet it starts again from the hottest. The address follows each step. Press Esc to step back out.
11. **The feed's fold.** At the top left, "New arrivals" has a `Hide` button in its title row. Click it: the list folds away and the button reads `Show`; click again to open it. When open, the list ends with a line starting `Source: Recorded by SOLarSystem.` Now make the window shorter than 800 pixels (drag its bottom edge up) and reload: "New arrivals" starts folded, with `Show`.
12. **On a phone, the strip.** Make the browser window narrower than 900 pixels (drag its right edge to about a third of the screen width), or open the address on a phone, and reload. Expect, from the top: the name and its label, the search box filling the width, then a box with a double ruled border, between about 200 and 340 pixels tall, showing the sky as a strip: planets in their rows, each labelled with its ticker alone (no line of bodies under it), level, with no compass strip, no scrubber, no "Sky" and "Tables" switch and no "New arrivals" over it. Under the strip: "New arrivals", then the tables with the source line above each. The page scrolls as a whole; "How it works" and "Data by CoinGecko API" stay at the foot of the window as it scrolls, on a band of the page's colour that the tables pass under, and at the end of the page they sit after the tables, covering nothing. Then:
    - **Drag sideways** in the strip: it turns, all the way round. **Drag up or down:** it does not tilt. Scroll the page with the trackpad or mouse wheel over the strip: the whole page scrolls.
    - **Click a planet** in the strip: its panel opens over the tables, with `Close` at its top, the strip centres the planet, and the address ends `?company=` and its id. "Data by CoinGecko API" is still at the foot of the window; scroll the page to its end and the panel's last row is above it, not under it. With the panel open, click the search box and type `tsla`: the list opens over the panel, not under it; press Esc to empty the box. The planet shows its ticker alone, with no names of issuers or moons around it. Click another planet in the strip while the panel is open: the panel changes to it. Press Esc (or click `Close`): the panel closes.
    - **The CoinGecko constellation in the strip.** Add `?constellation=coingecko` to the address and press Return. The strip turns up to the constellation: its gold lines and the name `CoinGecko`, with no tickers at the points; the panel lists its eleven stocks. Click a ticker in the panel: that stock's card opens and the strip turns to its point. Press Esc twice: the strip levels again. A constellation is never in view in the strip as it opens; that is intended (it sits higher than the level strip shows), so reach it by a link, search or the tables as here.
    - **Text** in the strip is readable, labels do not run into each other around a selected planet or constellation, and nothing is drawn outside the ruled border.
    - **Widen the window** past 900 pixels: the full sky with its compass strip comes back without a reload, and narrowing it again brings back the strip.
    - **On a real phone**, if you have one to hand: a swipe up or down that starts on the strip scrolls the page, and a swipe sideways turns the sky. This was checked with a mouse only before the release.
13. **"How it works".** "Reading the sky" now has an entry "Constellations", an entry "The sky by keyboard" and an entry "On a small screen". "Known limits" says memecoins are searchable once their list has loaded.

If not:

- **No constellation, and no search box on a wide window, or no strip on a narrow one:** the old page is still being served. Compare script names as at the end of 19.2; if they differ, do the two commands under "Two different paths" in 17.3.
- **Only two gold shapes in the sky and two gold marks on the compass strip (Solana and CoinGecko, no Superteam):** the page uploaded is `site-v5`. Do 19.2 again, making sure the tag you check out is `site-v7` (`git checkout site-v7`).
- **The search box says `Memecoins could not be loaded; showing companies only.`:** companies can still be found. Reload the page. If it stays, open the browser's console as in 15.6 ("If not") and tell the agents the first red line, with the site address replaced by `<site>`.
- **On a narrow window, the tables with a notice that the browser cannot show the sky (WebGL is unavailable):** that browser cannot draw the sky; the tables are the whole page there, as intended. Try another browser to check the strip.
- **The Page keys do nothing:** click on empty sky first, so the sky has the keyboard (not the search box or a panel), then try again.
- Anything else that is wrong: as under "If not" in 17.4.

### 19.4 Going back

If `site-v7` misbehaves, upload `site-v4` again: check out `site-v4`, build as in 17.2 and upload as in 17.3, with `site-v4` in place of `site-v3` in `git ls-remote` and `git checkout`. Its asset files are still in the bucket, and upload 1 puts back any that are missing. Upload 2's dry run lists the three pages and no `delete` line. Then `git checkout main`.

The server needs nothing: no server step came with `site-v7`, and any server release in the table in 15.7 serves both `site-v4` and `site-v7` alike. A link shared in the meantime that ends `?constellation=solana`, `?constellation=coingecko` or `?constellation=superteam` simply opens the sky of `site-v4` without a constellation, and a phone gets the tables alone again. To go forward again later, do 19.2 once more.

## 20. Polish round two (release site-v8)

Two rounds of polish were built after `site-v7`. Round one was never tagged, so `site-v8` carries both, and it is the release to upload here.

`site-v8` makes turning the sky comfortable: the edges of the view no longer race ahead of the middle, and they dim softly while the sky turns. A planet has one cream ring for its issuers instead of one coloured ring each. A memecoin's card has three small link icons, for Solscan, DEX Screener and GeckoTerminal. The launchpads are drawn as rockets on their pads and open a card of what they have in the sky now. A selected planet holds still, turns when dragged, and zooms with the wheel. This release is the page only. 20.1 says what changes, 20.2 builds and uploads it, 20.3 is what to check in the browser, and 20.4 how to go back. About 20 minutes in all.

### 20.1 What changes and what does not

- **The page only.** No server update, no `solarsystem-update` command, no `cdk deploy`, nothing to run on the server. The server stays on the release it runs. `site-v8` reads `recorder-v5`, `recorder-v6` and `recorder-v7` (the table in 15.7), exactly as `site-v7` does, and reads nothing new from the published files.
- **Round one (never uploaded on its own).** Moon orbits pass behind other planets instead of across them, and a selected planet's orbits are drawn whole. A selected planet's moon names keep off its notes and label. A selected constellation's tickers no longer run into each other or lie on its lines (the Superteam fault 19.3 mentions); a ticker with no free side is left out rather than moved, which is as built, not a fault. The phone strip follows a selected planet when the planets re-rank, and has one frame, not two.
- **Turning is comfortable.** The sky is drawn with a different map projection, so the edges move only a little faster than the middle as it turns, and on a window 1600 pixels wide about 91 degrees of sky show from side to side instead of about 80. On the wide sky the edges also fade softly toward the paper while the sky turns, by hand or to a selection or a search, and clear when it stops. Not on the phone strip, and not with "Reduce motion" on.
- **Issuers.** A planet with at least one issuer has one ring in the cream ink, wider for more issuers (up to four). A selected planet names its issuers in one note, such as `Issued by xStocks and Ondo`. The dots on the compass strip are ink, not issuer colours. The coloured issuer chips on cards and tables stay. Stars still glow in their first issuer's colour (an open question for you; 20.3 says more).
- **Rises and falls are marked.** A 24h change has `▲` or `▼` before the figure, in the tables and on the cards, as well as its green or red.
- **Link icons.** A memecoin's card shows three small icons, Solscan, DEX Screener and GeckoTerminal, in place of the `Solscan` and `GeckoTerminal` text links. Each opens the site in a new tab. A stock token's card shows the Solscan icon. The three icon files are part of the site, served from it like the fonts; the Content-Security-Policy does not change.
- **Launchpads.** What the site called factories are now launchpads, each drawn as a rocket on its pad, in the same places. Clicking one, or its name on a memecoin's card, in "New arrivals" or in a table's Origin column, opens its card on the right: its coins in the sky now as moons and belt asteroids, their combined 24h volume and liquidity, the planets with most of them and its biggest coins. While the card is open the planets with none of its coins dim, and the others say how many they have. Nothing moves. A link can open it: it ends `?launchpad=pump-fun` (or `stonkfun`, `letsbonk-fun`, `raydium-launchlab`, `meteora-dbc`). The card opens only on the live sky, not during a replay.
- **Sites of issuers and launchpads.** The page can link an issuer and a launchpad to its own site, from a list kept by hand in the code. An entry is added only with your yes, each address opened and checked first; with no entry there is no link.
- **A selected planet you can hold.** Its moons and belt stand still while it is selected and move on from there when it is closed. On the wide sky a drag that starts inside its outermost orbit turns its moons and belt instead of the sky; `[` and `]` do the same, 15 degrees a press. The wheel, a trackpad pinch and the plus and minus keys zoom in on it, up to twice the view selecting it gives. The phone strip gets the stillness only.

### 20.2 Build and upload the site

Do 17.2, and then 17.3 up to but not including its last two steps ("Check the page itself is the new one" and the paragraph after it, which sends you back to the main branch): this section ends with those two, below. Use `site-v8` in place of `site-v3` everywhere (in `git ls-remote` and `git checkout`). Nothing on the server is needed for this step.

What differs from `site-v3`, described there:

- `ls web/dist web/dist/assets`: the same four names under `web/dist`, and now **20** files under `web/dist/assets` (`site-v7` had 17): three `.js` (`index-`, `SkyView-`, `renderer-`), two `.css` (`index-`, `SkyView-`), the same twelve fonts, and three icons: `solscan-` and `geckoterminal-` ending in `.svg`, and `dexscreener-` ending in `.png`. About 1.3 MB in all. If `web/dist/assets` holds a different number of files, do not upload: tell the agents what `ls` printed.
- **Upload 1 (the assets):** among the `(dryrun) upload:` lines must be the new `index-` and `SkyView-` `.js` files, the two `.css` files and the three icons. The `renderer-` file and the fonts may be listed or not. No `delete` line.
- **Upload 2 (the pages):** usually all three pages (`index.html`, `404.html`, `404.css`) and **no `delete` line**. If `index.html` is not among them, use the check under "If the dry run lists fewer uploads than you expect" in 15.5 before going on. If there is any `delete` line, do not run the upload: stop and ask the agents.
- **"Check the sky's two script files are served"** is unchanged: expect `HTTP/2 200` for both names.

**One check more: the three icons are served, as images.** Right after "Check the sky's two script files are served", with `$SITE` still set:

```
ls web/dist/assets | grep -E '^(solscan|geckoterminal|dexscreener)-'
```

Expect three names, like `dexscreener-AbC123xY.png`, `geckoterminal-AbC123xY.svg` and `solscan-AbC123xY.svg`. For each of the three, in place of `<that name>`:

```
curl -sI "$SITE/assets/<that name>" | grep -i -E '^(HTTP|content-type)'
```

Expect two lines each time: `HTTP/2 200`, then `content-type: image/svg+xml` for the two `.svg` files and `content-type: image/png` for the `.png`. A `404` means upload 1 did not finish: do it again, then check again. Any other `content-type` (such as `binary/octet-stream`) means the browser will not show that icon: tell the agents which name and what was printed.

**Finish with "Check the page itself is the new one" from 17.3.** It is the step that tells you the new page is really being served. Wait a minute after upload 2, then, with `web/dist` still holding the `site-v8` build:

```
grep -o 'assets/[^"]*\.js' web/dist/index.html
curl -s "$SITE/" | grep -o 'assets/[^"]*\.js'
```

Each prints one line like `assets/index-AbC123xY.js`. **The same path twice:** the new page is live; go on. **Two different paths:** CloudFront is still handing out its stored copy of the old page. Do the two commands under "Two different paths" in 17.3 (send `index.html` again by name, then the invalidation), wait a minute and compare again; they must now print the same path. Doing the uploads again does not help.

Then go back to the main branch (`git checkout main`) and run checks 1 to 4 of 15.6, which are unchanged.

### 20.3 Checks in the browser

Wait a minute after 20.2. Use a browser window at least 900 pixels wide and at least 800 pixels tall, with "Reduce motion" off (System Settings, Accessibility, Display):

```
open "$SITE"
```

The address is in the address bar; keep it out of screenshots you share. Expect the sky as in 17.4, the scrubber as in 18.4 and the constellations, search and strip as in 19.3, with these differences: the factories of 17.4 are now launchpads, drawn as rockets; and on a selected Superteam constellation no two tickers run into each other or lie on a line (a ticker with no free side is left out, as built, not a fault; the panel still lists it). Then the checks below.

1. **The sky turns without the edges racing.** Press on empty sky and drag slowly sideways, then fast. Things at the left and right edges move only a little faster than those in the middle, and nothing at the edges stretches out of shape. While it turns, the edges fade softly toward the paper; when you stop, they clear again within about a second. Click a planet far to one side: the edges fade during the turn to it as well. It should feel calm to watch. If it still makes you queasy, tell the agents.
2. **A planet has one cream ring.** Look at the planets: each that has an issuer has one ring in the same cream colour as the lines and text, wider on planets with more issuers, and no coloured rings. The dots on the compass strip are cream too. Click Nvidia (or any planet with several issuers): above it a note in the same ink names them, like `Issued by xStocks and Ondo` (with four or more, the first three and `and N more`). In the panel, the issuers still have their coloured chips beside their names.
3. **Rises and falls are marked.** Click "Tables": in the Moons tab, each 24h change starts with a small `▲` (green) or `▼` (red); a change of exactly 0.00%, or a missing one, has no mark. Open a planet's panel and a memecoin's card: their 24h change has the mark too.
4. **The three icons on a coin's card open the right pages.** In the Moons tab, click a row: the sky turns to its planet and the memecoin's card opens. Under its address it shows three small square icons on dark tiles, in this order: Solscan, DEX Screener, GeckoTerminal. Rest the mouse on each: its name shows as a tooltip. Click each one: it opens a new tab on that site, on a page for that same coin (the name or symbol on the page matches the card). Close the three tabs. The `Open on …` text links, where the card has them, are still there. On the same card, the line starting `Quoted in` (the stock token the coin is paired with) ends with a single Solscan icon, in place of the old `Solscan` text link; the planet's panel lists each issuer's tokens with a Solscan icon too.
5. **A rocket pad opens its card and dims the other planets.** Below the planets, a little right of the middle, the launchpad labelled `pump.fun` is now a small line drawing of a rocket beside a tower on a platform (stars show through its lines). Click it. A card opens on the right with the heading `pump.fun` (in capitals) and the line `Launchpad · in the sky now`, a sentence saying it counts only coins in the sky now, and, after a few seconds of `Loading the figures.` the first time, its moons, belt asteroids, combined 24h volume and liquidity, a table of planets with the most of its coins and one of its biggest coins, each coin with the three small icons. The address now ends `?launchpad=pump-fun`. Over the sky, the planets with none of its coins dim (by brightness, never colour), each planet with its coins carries a line under its label like `12 from this launchpad now`, and the pad itself turns gold; the compass dots of the dimmed planets dim too. Nothing moves. Click a planet in the card's table: its panel opens and the dimming ends. Open the card again, then press Esc: the card closes, the sky is bright again and the address loses `?launchpad=`. Finally, click a planet in the sky and roll the wheel to zoom in on it, open one of its memecoins, and click `pump-fun` after `launched on` on its card (or in the Origin column of the Asteroids tab): the same card opens, the view goes back to the usual one from where it was (the zoom and the ruled line go), and after that the sky does not turn by itself.
6. **A selected planet stands still, turns when dragged and zooms with the wheel.** Click Tesla (or any planet with moons and a belt) in the sky itself, not from the tables, so the sky has the keyboard. Its moons and belt stop where they are, while the planets around it keep moving. Two small gold arrowheads on its outermost orbit, at the left and right ends, fade slowly in and out. Press inside that orbit (on the belt, say) and drag sideways: the moons and belt turn round the planet together and the sky does not move; the arrowheads go and do not come back. Let go: it stays exactly where you left it. Press `]` and `[`: the system turns a step each press. Now roll the mouse wheel up over the sky (or pinch out on the trackpad): the view zooms in on the planet, up to about twice, and no further; rolling back stops at the view you started from. A short ruled line at the bottom left, just above the compass box, has a tick at each end and a marker that moves with the zoom. The plus and minus keys do the same. Roll in a little again, then press outside the orbit and drag: the sky turns as usual and the view stays as close as it is, but the ruled line goes and the wheel no longer zooms (an arrow key does the same), though the planet stays selected. Click the planet again: the view goes back to it and the wheel and the ruled line come back. Press Esc: the panel closes, the zoom and the line go, and the moons and belt move on from where they were.
7. **On a phone.** Make the window narrower than 900 pixels and reload, as in 19.3 check 12. Click a planet in the strip: its moons and belt stand still; there are no arrowheads and no zoom. In the Asteroids tab, click a `pump-fun` in the Origin column: the launchpad card opens, and in the strip the planets with none of its coins dim. Esc closes it.
8. **"How it works".** "Reading the sky" has the entry "Launchpads and launches" (it was "Factories and launches"). It and the other entries now say how a launchpad's card counts, that a selected planet stands still and can be turned and zoomed, and that the edges fade while the sky turns.

Things that look wrong and are not:

- **Stars still glow in colours.** The issuer colours left the planets' rings and the compass dots, but each lit star still glows in its first issuer's colour. That is as built. Whether stars should turn to cream too is an open question for you.
- **No link to an issuer's or a launchpad's own site.** The list is kept by hand, and an entry goes in only with your yes; with no entry there is no link. That is intended.
- **A launchpad's name reads `pump-fun` on cards, in the feed and in the tables, and `pump.fun` as the card's heading.** The lists show the id, as before this release; the card shows the name.
- **A launchpad that has no coins in the sky now dims every planet**, and its card says `None of its coins are in the sky now.`
- **The pointer is the same open hand inside and outside a selected planet's orbits.** The sky already used it for dragging; the arrowheads are the sign that the system can be turned.
- **At full zoom a drag turns the planet, not the sky.** Zoomed all the way in on a large planet, its orbits can fill most of the window, so a drag almost anywhere turns its moons and belt. Zoom out, or press Esc, to drag the sky again; the arrow keys still turn it.
- **A launchpad cannot be opened during a replay.** Its name on a card is plain text then, and the pads cannot be clicked: its figures are "in the sky now".

If not:

- **Coloured rings round the planets and no rocket pads** on a wide window: the old page is still being served. Compare script names as at the end of 20.2; if they differ, do the two commands under "Two different paths" in 17.3.
- **A coin's card shows empty boxes or broken images where the icons should be:** do the icon check in 20.2 again. If it passes, open the browser's console as in 15.6 ("If not") and tell the agents the first red line, with the site address replaced by `<site>`.
- **The launchpad card says `The figures could not be loaded.`:** reload the page. If it stays, open the browser's console as in 15.6 ("If not") and tell the agents the first red line, with the site address replaced by `<site>`.
- **The keys do nothing on a selected planet:** the sky may not have the keyboard (after choosing the planet from the tables or search, it can still be there). Click the selected planet itself in the sky, then try again. A planet with no moons and no belt does not turn and shows no arrowheads.
- **The wheel does nothing:** a planet must be selected; with none, the wheel does what it did before. With one selected, dragging the sky or pressing an arrow key ends the zoom and the ruled line, and the wheel then does nothing until you click the planet again; that brings them back.
- Anything else that is wrong: as under "If not" in 17.4.

### 20.4 Going back

If `site-v8` misbehaves, upload `site-v7` again: check out `site-v7`, build as in 17.2 and upload as in 17.3, with `site-v7` in place of `site-v3` in `git ls-remote` and `git checkout`. Its asset files are still in the bucket, and upload 1 puts back any that are missing. Upload 2's dry run lists the three pages and no `delete` line. Then do "Check the page itself is the new one" from 17.3, with `web/dist` holding the `site-v7` build: if the two paths differ, do the two commands under "Two different paths" there. Then `git checkout main`.

The server needs nothing: no server step came with `site-v8`, and any server release in the table in 15.7 serves both `site-v7` and `site-v8` alike. A link shared in the meantime that ends `?launchpad=pump-fun` (or any other launchpad) simply opens the sky of `site-v7` without the card. The three icon files stay in the bucket, unused. To go forward again later, do 20.2 once more.

## 21. Orbits that stay out of a neighbour's system (release site-v9)

After `site-v8` went live, one planet's moon orbits could still run across a neighbour (SPCX's orbit lines through NVDA's belt and across NVDA's own orbits). `site-v9` tidies that in two ways. A planet with more than six moons packs its orbits closer together, so its system stops growing with every new moon. And where two planets' systems still overlap, the smaller one is kept whole: the wider planet's orbit lines stop at its edge. `site-v10` (section 22) changes two things below: past six moons a planet no longer reaches further out, and in the rest of the text where two systems overlap this is now seen only while planets are moving. This release is the page only. 21.1 says what changes, 21.2 builds and uploads it, 21.3 is what to check in the browser, and 21.4 how to go back. About 15 minutes in all.

### 21.1 What changes and what does not

- **The page only.** No server update, no `solarsystem-update` command, no `cdk deploy`, nothing to run on the server. The server stays on the release it runs. `site-v9` reads `recorder-v5`, `recorder-v6` and `recorder-v7` (the table in 15.7), exactly as `site-v8` does, and reads nothing new from the published files.
- **A planet's system** is everything out to its outermost moon orbit, or out to its belt's outer edge when that is further out or it has no moons.
- **Orbits pack closer past six moons.** Up to six moons, a planet's orbits are spaced as before. With seven or more, the outermost orbit stays where the sixth was and the orbits are spaced evenly inside it. From twelve moons on they cannot come any closer, and each further moon reaches a small step further out (until `site-v10`: from then on the orbits keep packing closer and the outermost stays where the sixth was, 22.1). No moon is ever left out, and the moon that has held the title longest is still innermost. On such a planet, when a moon arrives or leaves, the other orbits shift a little at that minute's update.
- **Lines stop at a smaller neighbour's edge.** Where two systems overlap, the one that reaches less far is kept whole, and the wider one's orbit lines stop at its edge, leaving a thin clear border that follows the shape of its outermost orbit. A moon of the wider planet is not drawn while it is inside the smaller system, and comes back when it comes out. When two systems reach equally far, the hotter planet is kept whole.
- **A selected planet is whole.** Its orbits and all its moons are drawn, as in `site-v8`. Its neighbours' lines stop at its edge, and their moons are not drawn inside it.
- **Not changed:** no planet moves (until `site-v10`, which spaces them so that systems do not overlap), the rows and planet sizes are the same, and belts are not cut (a belt may still reach into a neighbour's system). The globe clearing of `site-v8` (orbits pass behind every planet) stays.
- **"How it works"**, under "Moons", has two new sentences (21.3, check 4).

### 21.2 Build and upload the site

Do 17.2, and then 17.3 up to but not including its last two steps ("Check the page itself is the new one" and the paragraph after it, which sends you back to the main branch): this section ends with those two, below. Use `site-v9` in place of `site-v3` everywhere (in `git ls-remote` and `git checkout`). Nothing on the server is needed for this step.

What differs from `site-v3`, described there:

- `ls web/dist web/dist/assets`: the same four names under `web/dist`, and **20** files under `web/dist/assets`, as in `site-v8`: three `.js` (`index-`, `SkyView-`, `renderer-`), two `.css` (`index-`, `SkyView-`), the same twelve fonts and the same three icons (`solscan-`, `geckoterminal-`, `dexscreener-`). About 1.3 MB in all. If `web/dist/assets` holds a different number of files, do not upload: tell the agents what `ls` printed.
- **Upload 1 (the assets):** among the `(dryrun) upload:` lines must be the three new `.js` files (`index-`, `SkyView-` and `renderer-`): all three changed in this release. The `.css` files, the fonts and the icons may be listed or not. No `delete` line.
- **Upload 2 (the pages):** usually all three pages (`index.html`, `404.html`, `404.css`) and **no `delete` line**. If `index.html` is not among them, use the check under "If the dry run lists fewer uploads than you expect" in 15.5 before going on. If there is any `delete` line, do not run the upload: stop and ask the agents.
- **"Check the sky's two script files are served"** is unchanged: expect `HTTP/2 200` for both names. The icon check of 20.2 needs doing only if you want to: the icons did not change.

**Finish with "Check the page itself is the new one" from 17.3.** It is the step that tells you the new page is really being served. Wait a minute after upload 2, then, with `web/dist` still holding the `site-v9` build:

```
grep -o 'assets/[^"]*\.js' web/dist/index.html
curl -s "$SITE/" | grep -o 'assets/[^"]*\.js'
```

Each prints one line like `assets/index-AbC123xY.js`. **The same path twice:** the new page is live; go on. **Two different paths:** CloudFront is still handing out its stored copy of the old page. Do the two commands under "Two different paths" in 17.3 (send `index.html` again by name, then the invalidation), wait a minute and compare again; they must now print the same path. Doing the uploads again does not help.

Then go back to the main branch (`git checkout main`) and run checks 1 to 4 of 15.6, which are unchanged.

### 21.3 Checks in the browser

Wait a minute after 21.2. Use a browser window at least 900 pixels wide and at least 800 pixels tall, with "Reduce motion" off (System Settings, Accessibility, Display):

```
open "$SITE"
```

The address is in the address bar; keep it out of screenshots you share. Expect the sky as in 20.3, with the differences below. What you can see depends on the data this minute: nothing is drawn that is not in it, so two systems that overlap now may not overlap in an hour, and the other way round.

1. **A wide system beside a smaller one.** Look along the rows for two planets whose systems meet: one planet's orbit lines reaching towards or past a neighbour's belt or orbits. On the live site SPCX's wide system beside NVDA was such a pair; it may or may not be one when you look, and another pair may be. Where they meet, the wider planet's orbit lines stop short of the smaller planet's system, leaving a thin clear border that follows the smaller one's outermost orbit (an oval, tilted like its belt). The smaller planet's orbits and moons are whole, and no line of the wider planet crosses its belt or its orbits. If no two systems meet anywhere in the sky now, there is nothing to see for this check: try again later.
2. **Select the wide planet.** Click it in the sky. Its orbits are drawn whole, over its dimmed neighbours, and all its moons show. The smaller neighbour's orbit lines now stop at the selected planet's edge instead, and its moons are not drawn inside that edge; a smaller system that lies wholly inside it loses all its orbit lines and moons while the wide planet is selected (its globe, belt and label stay). That is intended. Roll the wheel to zoom in on it: it stays whole. Press Esc: the panel closes and the wide planet's lines stop at the smaller one's edge again.
3. **A planet with more than six moons.** Look for a planet with seven or more moons (click a planet: its panel lists its moons by name). Its orbits sit closer together than those of a planet with six or fewer, and its outermost orbit is about as far out as a six-moon planet's (from twelve moons on, a little further; from `site-v10` not further at all). Every moon still has its own orbit. If no planet has more than six moons now, there is nothing to see for this check.
4. **"How it works".** Under "Reading the sky", the entry "Moons" had these two new sentences in `site-v9` (`site-v10` rewords them, 22.3 check 6): "A planet with more than 6 moons packs their orbits closer together, so it reaches little or no further than one with 6; there a moon arriving or leaving shifts the other orbits a little." and "Where two planets’ systems overlap, the one that reaches less far is kept whole: the wider one’s orbit lines stop at its edge, and a moon passing through it, or behind any planet, is not drawn until it comes out; selecting a planet shows all its moons and its orbits whole, and a neighbour’s moons inside its system are not drawn while it is selected."
5. **On a phone.** Make the window narrower than 900 pixels and reload, as in 19.3 check 12. Where two systems meet in the strip, the same cut shows.

Things that look wrong and are not:

- **A moon is missing while it crosses a neighbour's system.** A moon of the wider planet is not drawn while its centre is inside the smaller system, as a moon passing behind a planet was not in `site-v8`. It shows again when it comes out. The panel still lists it. With "Reduce motion" on, moons stand still, so such a moon stays hidden until its planet is selected.
- **A planet's orbits jump a little at an update.** On a planet with more than six moons, a moon arriving or leaving shifts the other orbits to their new spacing at once, with no glide. The arriving moon itself still comes in from the belt as before.
- **A new orbit or a moon crosses a smaller neighbour's system for a moment.** When a moon arrives on or leaves a wide planet beside a smaller one, for about a second and a half its orbit (the new one drawing itself in, or the old one fading out) and the moon may be drawn across the smaller neighbour's system until the move ends.
- **A belt reaches into a neighbour's system.** Belts are not cut; only orbit lines and moons are.
- **A planet with a belt and no moons cuts a wider neighbour's lines.** It has a system too, out to its belt's edge, and it is kept whole like any smaller system.
- **Nothing is cut anywhere.** Then no two systems overlap this minute.

If not:

- **A wide planet's orbit lines still run across a neighbour's belt or orbits**, with no planet selected: the old page may still be served. Compare script names as at the end of 21.2; if they differ, do the two commands under "Two different paths" in 17.3. If they are the same, take a screenshot (without the address bar), note which two planets and the time, and tell the agents.
- **With no planet selected, a smaller system is cut by a wider one; or a selected planet's own orbits or moons are cut:** take a screenshot (without the address bar), note which planets and the time, and tell the agents.
- Anything else that is wrong: as under "If not" in 17.4.

### 21.4 Going back

If `site-v9` misbehaves, upload `site-v8` again: check out `site-v8`, build as in 17.2 and upload as in 17.3, with `site-v8` in place of `site-v3` in `git ls-remote` and `git checkout`. Its asset files are still in the bucket, and upload 1 puts back any that are missing. Upload 2's dry run lists the three pages and no `delete` line. Then do "Check the page itself is the new one" from 17.3, with `web/dist` holding the `site-v8` build: if the two paths differ, do the two commands under "Two different paths" there. Then `git checkout main`.

The server needs nothing: no server step came with `site-v9`, and any server release in the table in 15.7 serves both `site-v8` and `site-v9` alike. No link changes meaning between the two. To go forward again later, do 21.2 once more.


## 22. Systems that never overlap, in four rows (release site-v10)

After `site-v9` went live, the cut of section 21 still left planets whose systems met. `site-v10` goes further: the planets are spaced out so that, when nothing is moving, no planet's belt, orbits or moons touch another planet's system at all. The band gains a fourth row to make the room, and the launchpads move down below it. A planet's neighbours in its row slide aside, over three seconds, when its system grows or shrinks. This release is the page only. 22.1 says what changes, 22.2 builds and uploads it, 22.3 is what to check in the browser, and 22.4 how to go back. About 15 minutes in all.

### 22.1 What changes and what does not

- **The page only.** No server update, no `solarsystem-update` command, no `cdk deploy`, nothing to run on the server. The server stays on the release it runs. `site-v10` reads `recorder-v5`, `recorder-v6` and `recorder-v7` (the table in 15.7), exactly as `site-v9` does, and reads nothing new from the published files.
- **Four rows, not three.** The hottest planet is still straight ahead and the hottest four sit together in front, one in each row. The rows are 11.5 degrees apart (middle, upper, lower and a new lowest row). Planets are dealt to the rows in turn, as before.
- **Each planet takes the room its system needs.** A planet's system is its globe, its issuer ring, its belt, its moon orbits and the moons on them. Along a row, each planet is given a stretch of the circle wide enough for its system plus a small clear gap, so that no two systems touch. A planet that has no moons and no belt takes little room; a big planet with many moons takes the most. The up-and-down scatter of a planet is cut down where its system is tall, so mid-size and large planets with few moons sit a little nearer their row's line and the rows read slightly more regular.
- **A planet's reach has a hard top.** With more than six moons the orbits keep packing closer, and the outermost stays at the place the sixth moon's orbit would have, however many moons there are (20 or 40 included). No moon is left out and no two share an orbit; a planet with very many moons shows its orbits as a dense band until you select it and zoom.
- **Room is made at once, and the neighbours glide.** When a planet gains or loses a moon, or its belt appears or empties, the planets of that row slide a little sideways over three seconds to make or take up the room. The order of the planets and their sizes still change only at the five-minute moment, as before, so the sky does not shuffle every minute. With "Reduce motion" on, they move at once. Nothing moves while you hold the pointer down or a planet is selected: the room is made when you let go or step back out.
- **Launchpads are lower.** They sit below the lowest row, 29 degrees below eye level, and are out of sight at landing. On a window at least 900 pixels wide, two things bring them in: a drag upward (about a quarter of the window's height clears the lowest row, about half puts the pads well in view), or, with nothing selected, one press of Page Up, which steps to the last launchpad, turns the view to it and rings it (Enter then opens its card). Clicking a launchpad's name on a card or in "New arrivals" opens that launchpad's card but leaves the view where it is; only on a small screen (narrower than 900 pixels) does the strip turn to it. Their places round the circle do not change, and a launch still flies from its launchpad.
- **A replay holds its places.** While a replay plays, planets stay in today's places and nothing makes room for a past moment's moons, so two systems can overlap then; the cut of section 21 tidies it. When the replay ends, room is made for the live sky.
- **The cut stays**, as the safety net: where two systems still overlap (while planets glide, during a replay, or while you hold a planet), it works as in 21.1.
- **Not changed:** planet sizes, moon sizes, belts and the order of the planets.
- **"How it works"** says "four loose rows", says that planets are spaced so that no planet's belt or moons reach into another's, and rewords the sentences on moons (22.3, check 6).

### 22.2 Build and upload the site

Do 17.2, and then 17.3 up to but not including its last two steps ("Check the page itself is the new one" and the paragraph after it, which sends you back to the main branch): this section ends with those two, below. Use `site-v10` in place of `site-v3` everywhere (in `git ls-remote` and `git checkout`). Nothing on the server is needed for this step.

What differs from `site-v3`, described there:

- `ls web/dist web/dist/assets`: the same four names under `web/dist`, and **20** files under `web/dist/assets`, as in `site-v9`: three `.js`, two `.css`, twelve fonts and three icons. At the time of writing the three `.js` are `SkyView-Bf4GriuD.js`, `index-CdU-GhmY.js` and `renderer-Cx7pzN8_.js`; the letters after the dash can differ if a later fix changed the build, the count of 20 and the three prefixes should not. About 1.3 MB in all. If `web/dist/assets` holds a different number of files, do not upload: tell the agents what `ls` printed.
- **Upload 1 (the assets):** among the `(dryrun) upload:` lines must be the three new `.js` files (`index-`, `SkyView-` and `renderer-`): all three changed in this release. The `.css` files, the fonts and the icons may be listed or not. No `delete` line.
- **Upload 2 (the pages):** usually all three pages (`index.html`, `404.html`, `404.css`) and **no `delete` line**. If `index.html` is not among them, use the check under "If the dry run lists fewer uploads than you expect" in 15.5 before going on. If there is any `delete` line, do not run the upload: stop and ask the agents.
- **"Check the sky's two script files are served"** is unchanged: expect `HTTP/2 200` for both names.

**Finish with "Check the page itself is the new one" from 17.3.** It is the step that tells you the new page is really being served. Wait a minute after upload 2, then, with `web/dist` still holding the `site-v10` build:

```
grep -o 'assets/[^"]*\.js' web/dist/index.html
curl -s "$SITE/" | grep -o 'assets/[^"]*\.js'
```

Each prints one line like `assets/index-AbC123xY.js`. **The same path twice:** the new page is live; go on. **Two different paths:** CloudFront is still handing out its stored copy of the old page. Do the two commands under "Two different paths" in 17.3 (send `index.html` again by name, then the invalidation), wait a minute and compare again; they must now print the same path. Doing the uploads again does not help.

Then go back to the main branch (`git checkout main`) and run checks 1 to 4 of 15.6, which are unchanged.

### 22.3 Checks in the browser

Wait a minute after 22.2. Use a browser window at least 900 pixels wide and at least 800 pixels tall, with "Reduce motion" off (System Settings, Accessibility, Display):

```
open "$SITE"
```

The address is in the address bar; keep it out of screenshots you share. Expect the sky as in 21.3 (which builds on 20.3 and 17.4), with the differences below. What you can see depends on the data this minute: nothing is drawn that is not in it.

1. **Four rows.** The planets stand in four loose rows round the middle of the window: three a little further apart than in `site-v9`, and a new row below them. The hottest planet is straight ahead. At 1600 x 900 the lowest row lands behind the ruled compass strip at the bottom, so its planets show only dimly through it until you press on empty sky and drag upward by about a quarter of the window's height; that is expected (see "Things that look wrong and are not").
2. **No two systems touch.** Judge this with the view level or nearly level: as at landing, or after only a small drag up or down. Leave the sky alone for a few seconds, so nothing is moving, and look along each row and between rows. No planet's belt, orbit lines or moons reach into another planet's belt, orbits or moons: there is always a clear gap. Only a planet's own label, the glow round a surging planet, a launch's flight or the gold ring where a launch lands may cross it. Press on empty sky and drag sideways (straight across, not up or down) to turn the sky all the way round, once, and look again. If you can find two systems that touch while nothing is moving, no planet is selected and no replay is playing, take a screenshot (without the address bar), note which two planets and the time, and tell the agents.
3. **A planet with more than six moons reaches no further than one with six.** Click planets until you find one with seven or more moons (its panel lists its moons by name; the planets with the most moons are usually the bigger ones). Compare it with a planet that has six moons: its outermost orbit is about the same distance out from its globe as the six-moon planet's, and its orbits sit closer together. If no planet has more than six moons now, there is nothing to see for this check.
4. **Launchpads are lower.** At landing the launchpads are out of sight. Press on empty sky and drag upward. A drag of about a quarter of the window's height clears the whole lowest row of the strip, with the `pump.fun` pad just showing above it; about half the height puts the pads well in view. Keep dragging until the launchpads come in below the lowest row: the `pump.fun` rocket on its pad and the other four, round the circle. Click the `pump.fun` pad: its card opens as in 20.3. Another way to bring the launchpads in: press Esc until nothing is selected, click once on empty sky so the sky has the keyboard, and press Page Up once (on a Mac laptop keyboard: Fn and the Up arrow). The view turns and tilts down to the last launchpad and a ring goes round it; press Enter and its card opens. (Clicking a launchpad's name on a memecoin's card or in "New arrivals" opens the launchpad's card, but on a wide window the view stays where it is: it does not bring the launchpads into view.)
5. **On a small screen.** Make the window narrower than 900 pixels and reload, as in 19.3 check 12. The strip shows three rows and nothing of the lowest row at rest, and the strip cannot be tilted, so a planet of the lowest row cannot be clicked in it. Open the Planets table below the strip and click the planet with heat rank 4 (the lowest row holds the planets of heat rank 4, 8, 12 and so on; the table and a planet's card show the heat rank), or find it with the search box. The strip turns and tilts to it, with a launchpad in view below it, and its card opens under the strip.
6. **"How it works".** Under "Reading the sky", "Where a planet sits" says the planets are spread over four loose rows and that they are spaced so that no planet's belt or moons reach into another's, and that when a planet gains or loses a moon its neighbours in the row move a little to keep it so. "Moons" now says that a planet with more than 6 moons packs their orbits closer together, so it reaches no further than one with 6 however many it has, and that while planets are moving to new places two systems can briefly overlap, when the one that reaches less far is kept whole as before.
7. **A system growing, if you see one.** Leave the page open and in front. If a planet gains or loses a moon while you watch (a moon appears or goes in the planet's panel or "New arrivals"), its neighbours in the same row slide sideways over about three seconds and then stand clear again; nothing else in the sky moves. This is not likely to happen in any one visit; if it does not, there is nothing to see for this check.

Things that look wrong and are not:

- **Two systems overlap while planets are moving.** During the three-second glide of a change, or while a planet is selected or you hold the pointer down, a system that has grown can overlap its neighbour until the room is made. The cut of section 21 tidies it. It ends within a few seconds of the glide ending, or when you let go or step back out.
- **Two systems overlap during a replay.** Places hold still then, whatever the past moments' moons; the cut tidies it. When the replay ends, the live sky is spaced again.
- **Two large systems almost touch with the sky dragged far down or far up.** With the sky dragged far down, so you look up above the planets, or far up, two large systems in neighbouring rows can come very close, or just touch, near the left or right side of the window. Drag back until the view is level (or reload) and they stand clear.
- **A planet with many moons has packed orbits.** Its orbits sit close together, as a dense band, until you select it and zoom in. That is the price of a planet never reaching further than one with six.
- **The lowest row is dim or half hidden at landing.** It sits behind the ruled strip at the bottom of a 1600 x 900 window. A drag upward of about a quarter of the window's height brings the whole row clear of the strip.
- **The launchpads are not in view at landing.** See check 4.
- **On a small screen the lowest row is not in the strip.** It comes in only when one of its planets is chosen (check 5).
- **The rows look more regular than in `site-v9`.** Big systems are scattered up and down less, so rows read as rows a little more.
- **A row's planets glide a little while you watch.** A moon or belt has appeared or gone on one of them and its neighbours are making room; that is the point.

If not:

- **Planets still stand in three rows, or the launchpads are in their old place just above the strip:** the old page may still be served. Compare script names as at the end of 22.2; if they differ, do the two commands under "Two different paths" in 17.3. If they are the same, take a screenshot (without the address bar), note the time, and tell the agents.
- **Two systems touch while nothing is moving, nothing is selected and no replay plays:** as in check 2.
- **A planet or a launchpad is missing, or the sky stutters:** reload once; if it stays, take a screenshot and note your window size and browser, and tell the agents.
- Anything else that is wrong: as under "If not" in 17.4.

### 22.4 Going back

If `site-v10` misbehaves, upload `site-v9` again: check out `site-v9`, build as in 17.2 and upload as in 17.3, with `site-v9` in place of `site-v3` in `git ls-remote` and `git checkout`. Its asset files are still in the bucket, and upload 1 puts back any that are missing. Upload 2's dry run lists the three pages and no `delete` line. Then do "Check the page itself is the new one" from 17.3, with `web/dist` holding the `site-v9` build: if the two paths differ, do the two commands under "Two different paths" there. Then `git checkout main`.

The server needs nothing: no server step came with `site-v10`, and any server release in the table in 15.7 serves both `site-v9` and `site-v10` alike. No link changes meaning between the two. To go forward again later, do 22.2 once more.


## 23. Looser rows, constellations higher (release site-v11)

After `site-v10` went live, the planets still read too much like four lines. `site-v11` loosens them: along a row the gaps between neighbours are uneven, and each planet sits a little above or below its row line, as far as the planets around it leave room. The three constellations stand 2 degrees higher. No two systems touch, as before. This release is the page only. 23.1 says what changes, 23.2 builds and uploads it, 23.3 is what to check in the browser, and 23.4 how to go back. About 15 minutes in all.

### 23.1 What changes and what does not

- **The page only.** No server update, no `solarsystem-update` command, no `cdk deploy`, nothing to run on the server. The server stays on the release it runs. `site-v11` reads `recorder-v5`, `recorder-v6` and `recorder-v7` (the table in 15.7), exactly as `site-v10` does, and reads nothing new from the published files.
- **Uneven gaps along a row.** Each planet still takes the room its system needs, plus the small clear gap. What is left of the circle in a row is shared out unevenly: one planet gets about a fifth of its usual share of the spare, another nearly twice it, fixed by the planet's id. So the gaps along a row differ, and the planets read less like beads on a string.
- **Planets drift off their row line.** The old small up-and-down nudge is gone. Instead each planet has a wish to sit up to 5.5 degrees above or below its row's height, fixed by its id, and takes as much of it as the sky around it allows: it tries the whole wish, then nine tenths of it and so on, and takes the first place where its system is clear of the planets of the other rows (also when the view is tilted), under the constellations and above the launchpads. If nothing is clear it stays on its row line. The hottest planets, which hardly moved before, now sit visibly off their lines, and the hottest planet is still straight ahead (it may be a little above or below its row line). A planet never crosses to the other side of its row line.
- **A drifted planet's label stays clear.** A planet does not drift to where its label would lie on the system below it, or reach down to the launchpads.
- **Neighbours in other rows may glide too.** When a planet gains or loses a moon, or its belt appears or empties, planets of the rows above and below it, not only its own row, may glide a little (up or down), over three seconds as before. Nothing moves while you hold the pointer down or a planet is selected, and a replay holds its places, as in 22.1.
- **Constellations 2 degrees higher.** The centres are Solana 27, CoinGecko 31 and Superteam 30 degrees above eye level (25, 29 and 28 before). At landing on a window of about 16:9 (1600 x 900, for example), Solana shows only its lower bar, just under the top edge, until you drag the sky downward; it was its lower two bars before. A squarer or taller window (1440 x 900, for example) shows more of it. On a small screen, a chosen star on Solana's top bar sits a little (0.6 degrees) above the middle of the strip.
- **Not changed:** planet sizes, moon sizes, belts, the reach cap, the order of the planets, the hottest planet's place straight ahead, the rows' heights and the launchpads.
- **"How it works"** gains one sentence under "Where a planet sits", and the sentence before it now says "its neighbours move a little" instead of "its neighbours in the row move a little" (23.3, check 6).

### 23.2 Build and upload the site

Do 17.2, and then 17.3 up to but not including its last two steps ("Check the page itself is the new one" and the paragraph after it, which sends you back to the main branch): this section ends with those two, below. Use `site-v11` in place of `site-v3` everywhere (in `git ls-remote` and `git checkout`). Nothing on the server is needed for this step.

What differs from `site-v3`, described there:

- `ls web/dist web/dist/assets`: the same four names under `web/dist`, and **20** files under `web/dist/assets`, as in `site-v10`: three `.js`, two `.css`, twelve fonts and three icons. At the time of writing the three `.js` are `SkyView-BB97M6ud.js`, `index-Cr9El1Ux.js` and `renderer-CwQ2E_Es.js`; the letters after the dash can differ if a later fix changed the build, the count of 20 and the three prefixes should not. About 1.3 MB in all. If `web/dist/assets` holds a different number of files, do not upload: tell the agents what `ls` printed.
- **Upload 1 (the assets):** among the `(dryrun) upload:` lines must be the three new `.js` files (`index-`, `SkyView-` and `renderer-`): all three changed in this release. The `.css` files, the fonts and the icons may be listed or not. No `delete` line.
- **Upload 2 (the pages):** usually all three pages (`index.html`, `404.html`, `404.css`) and **no `delete` line**. If `index.html` is not among them, use the check under "If the dry run lists fewer uploads than you expect" in 15.5 before going on. If there is any `delete` line, do not run the upload: stop and ask the agents.
- **"Check the sky's two script files are served"** is unchanged: expect `HTTP/2 200` for both names.

**Finish with "Check the page itself is the new one" from 17.3.** It is the step that tells you the new page is really being served. Wait a minute after upload 2, then, with `web/dist` still holding the `site-v11` build:

```
grep -o 'assets/[^"]*\.js' web/dist/index.html
curl -s "$SITE/" | grep -o 'assets/[^"]*\.js'
```

Each prints one line like `assets/index-AbC123xY.js`. **The same path twice:** the new page is live; go on. **Two different paths:** CloudFront is still handing out its stored copy of the old page. Do the two commands under "Two different paths" in 17.3 (send `index.html` again by name, then the invalidation), wait a minute and compare again; they must now print the same path. Doing the uploads again does not help.

Then go back to the main branch (`git checkout main`) and run checks 1 to 4 of 15.6, which are unchanged.

### 23.3 Checks in the browser

Wait a minute after 23.2. Use a browser window at least 900 pixels wide and at least 800 pixels tall, with "Reduce motion" off (System Settings, Accessibility, Display):

```
open "$SITE"
```

The address is in the address bar; keep it out of screenshots you share. Expect the sky as in 22.3 (which builds on 21.3, 20.3 and 17.4), with the differences below. What you can see depends on the data this minute: nothing is drawn that is not in it.

1. **Planets off their row lines, with uneven gaps.** At landing the planets still stand in four rows, but the rows no longer read as lines: planets sit visibly above or below the middle of their row, and the gaps between neighbours in a row differ, some close, some wide. The hottest four are still together in front, the hottest planet straight ahead, and it may sit a little above or below its row line. If the rows still look like straight lines of beads, take a screenshot (without the address bar) and tell the agents: the amount of drift is one number, and you are being asked whether it is enough.
2. **Solana's lower bar at the top.** At 1600 x 900, Solana shows only its lower bar, just under the top edge of the window (about two bars before). This holds for a window of about 16:9; a squarer or taller window shows more of Solana, and that is fine. Press on empty sky and drag downward: the rest of Solana comes into view, with CoinGecko and Superteam to the left and right of it as you turn the sky, all a little higher than in `site-v10`.
3. **No two systems touch.** As in 22.3 check 2: with the view level or nearly level, leave the sky alone for a few seconds and look along each row and between rows. No planet's belt, orbit lines or moons reach into another's. Look in particular at planets that sit well above or below their line and at their neighbours in the rows above and below: there is a clear gap. Only a planet's own label, the glow round a surging planet, a launch's flight or the gold ring where a launch lands may cross it. If you can find two systems that touch while nothing is moving, no planet is selected and no replay is playing, take a screenshot (without the address bar), note which two planets and the time, and tell the agents.
4. **A turn each way.** Press on empty sky and drag sideways, straight across, to turn the sky once all the way round to the right, and then once to the left. Look again as in check 3, and look at the labels: no planet's ticker lies across a planet below it. A label that would run into another still shows only when you point at its planet, as before.
5. **Tilted.** Drag up a little and down a little (a quarter of the window's height at most). No two systems touch. Far down or far up, two large systems in neighbouring rows may come close near the sides of the window; see "Things that look wrong and are not".
6. **"How it works".** Under "Reading the sky", "Where a planet sits" says "when a planet gains or loses a moon, its neighbours move a little to keep it so." (it said "its neighbours in the row" before), and then has a new sentence: "A planet sits a little above or below its row, as far as the planets around it leave room."
7. **A system growing, if you see one.** Leave the page open and in front. If a planet gains or loses a moon while you watch (a moon appears or goes in the planet's panel or "New arrivals"), its neighbours in its row, and perhaps a planet or two in the rows above and below, glide a little over about three seconds and then stand clear again. This is not likely to happen in any one visit; if it does not, there is nothing to see for this check.

Things that look wrong and are not:

- **Two systems overlap while planets are moving, during a replay, or while a planet is selected.** As in 22.3: the cut of section 21 tidies it, and it ends when the glide ends, or when you let go or step back out.
- **Two large systems almost touch with the sky dragged far down or far up.** As in 22.3. `site-v11` is no worse than `site-v10` here, and in the recorded sky it is better.
- **A planet sits above or below the middle of its row, or the hottest planet is not level with the rest of its row.** That is the point of this release.
- **Planets of other rows glide a little when a planet's moons change.** They are making room; that is expected from this release.
- **Solana shows only its lower bar at landing.** The rest comes in when you drag the sky downward, or by its mark on the compass strip.
- **The lowest row is dim or half hidden at landing, and the launchpads are out of sight.** As in 22.3.
- **On a small screen, a chosen star on Solana's top bar sits a little above the middle of the strip.** About half a degree; it cannot sit exactly on it.

If not:

- **The rows still look like four straight lines, or Solana shows its two lower bars at landing at 1600 x 900:** the old page may still be served. Compare script names as at the end of 23.2; if they differ, do the two commands under "Two different paths" in 17.3. If they are the same, take a screenshot (without the address bar), note the time, and tell the agents.
- **Two systems touch while nothing is moving, nothing is selected and no replay plays:** as in check 3.
- **A planet or a launchpad is missing, or the sky stutters:** reload once; if it stays, take a screenshot and note your window size and browser, and tell the agents.
- Anything else that is wrong: as under "If not" in 17.4.

### 23.4 Going back

If `site-v11` misbehaves, upload `site-v10` again: check out `site-v10`, build as in 17.2 and upload as in 17.3, with `site-v10` in place of `site-v3` in `git ls-remote` and `git checkout`. Its asset files are still in the bucket, and upload 1 puts back any that are missing. Upload 2's dry run lists the three pages and no `delete` line. Then do "Check the page itself is the new one" from 17.3, with `web/dist` holding the `site-v10` build: if the two paths differ, do the two commands under "Two different paths" there. Then `git checkout main`.

The server needs nothing: no server step came with `site-v11`, and any server release in the table in 15.7 serves both `site-v10` and `site-v11` alike. No link changes meaning between the two. To go forward again later, do 23.2 once more.

## 24. The close-up round (releases recorder-v8 and site-v12)

This release answers feedback about one place, the close-up of a selected planet, and adds a market cap to a memecoin. It has two halves: `recorder-v8`, whose recorder and publisher keep and publish two more figures for each memecoin, and `site-v12`, the page that shows them and changes the close-up. **Update the server first (24.2), then upload the site (24.3).** Either order is safe (24.5 says why), but this way the new page finds the figures as soon as the server has them. 24.4 is what to check in the browser, and 24.5 how to go back. About 30 minutes in all.

### 24.1 What changes and what does not

- **No `cdk deploy`.** No part of the stack changes and nothing in `infra/` changed. Do not run `cdk deploy` for this release.
- **No new CoinGecko call.** The recorder asks CoinGecko for exactly what it asked for in `recorder-v7`, as often. The two new figures are in answers it already receives.
- **The database gains four nullable columns, and its schema version is unchanged.** `market_cap_usd` and `fdv_usd` are added to both the pools table and the memecoins table when the recorder starts and finds them missing. Nothing else in the database changes and no existing value is touched. The columns stay empty for a memecoin until a sweep reads its pool again, so right after the update most memecoins have no figure (24.2 says what to expect).
- **Two new fields on each memecoin in the published files.** `marketCapUsd` and `fdvUsd`, each a number or `null`, in the planet files, the moons file and the tables, and nothing else in any file. They are as old as the memecoin's deepest pool's last reading, like its 24 hour change. The replay file and `meta.json` are as before.
- **One update run on the server**, as in section 8. The update stops and starts the recorder and the publisher, as every update does: **recording pauses for up to 5 minutes**, and the alarms can raise a short false alarm that clears by itself.
- **The page, on a window at least 900 pixels wide.**
  - A selected planet that can be turned shows the words "Drag to rotate" with its two gold arrowheads, below the one at the right-hand end of the outermost orbit (below the left-hand one where the right has no room; left out where neither has). The words go with the arrowheads at the first turn. On a planet whose outermost moon sits at the end of the orbit you may see only the arrowheads.
  - A press on any moon or belt piece of the selected planet, or a little past its outermost orbit, turns the system instead of the sky. A press that does not move is still a click on what is under it.
  - The wheel, a pinch and the plus and minus keys zoom for as long as a planet stays selected, also after the view has been moved away from it by a drag or an arrow key.
  - Where a moon of the selected planet is drawn over an asteroid, the asteroid shows through on top of the moon. A selected planet covers the moons behind it: the far half of its moons passes behind the planet, and a turn brings them out.
  - A constellation's name can be clicked, and so can the ticker beside a star of a selected constellation. The name also works on a small screen.
  - On a window **1100 pixels wide or wider**, a memecoin's card opens to the left of the planet's card, smaller and quieter, and the view moves the planet left so the system is not under it. Under 1100 pixels, on a small screen and on the tables page, the card opens under the planet's card as before.
  - A memecoin's card and the moons and asteroids tables show **"Market cap"**, **"FDV"** or the missing mark. The card shows "Market cap" where CoinGecko has one for the token, otherwise "FDV" (the fully diluted value: the price in its deepest pool times its total supply, which a thin pool can make large), otherwise "Market cap" with the missing mark. Most memecoins show FDV. In the tables one column, "Market cap", shows the same, with "FDV" written beside a fully diluted value. During a replay the card shows the missing mark, since nothing was recorded.
- **Not changed:** the size, tier, brightness, heat and order of everything in the sky. A market cap or an FDV never sets any of them. Planet places, the rows, the replay, the strip on a small screen and the tables page otherwise look and behave as in `site-v11`.
- **"How it works"** has changed to match: the entry on the figures is under "Where the data comes from", and the sentences on the hint, the turn, zoom, asteroids on a moon, the covering and the two cards are in the rules (24.4, check 10).

### 24.2 Update the server

Open a session (section 6, Check 2) with the `<instance-id>` from your notes. Then:

```
sudo solarsystem-update recorder-v8
```

Once. Expect what section 8 describes: build output, then

```
previous release: <old-release-name>
roll back with: sudo solarsystem-update --rollback <old-release-name>
stopping the recorder (can take up to 5 minutes while it finishes its current step)...
log shipping: /solarsystem/recorder
active release: /opt/solarsystem/releases/recorder-v8-<sha>
previous release: <old-release-name>
roll back with: sudo solarsystem-update --rollback <old-release-name>
```

`<old-release-name>` starts with `recorder-v7-`. **Copy the `roll back with` line into your notes.** If the command ends with `solarsystem-update:` and a message, see the table in section 8; nothing was switched unless you saw `active release`.

Then, after a minute:

```
sudo solarsystem-status
```

Expect the first line `Publisher: active`. The rest is as it was before the update: the same ten `Last success` lines (the recorder's jobs did not change).

**What to expect over the next hours.** The recorder adds the four columns the moment it starts, with no output of its own. The figures arrive as it reads pools: each sweep that comes round to a memecoin's deepest pool stores that pool's market cap and FDV, and the publisher carries them into the files within a minute. So right after the update most memecoins show the missing mark on their card and in the tables, and they fill in as the sweeps come round to each pool. Nothing is to be done and nothing is wrong. How long the last memecoin takes depends on when a sweep comes round to its pool; look again the next day. A memecoin that CoinGecko gives neither figure for keeps the missing mark.

**If something is wrong:** `sudo solarsystem-status` says `Publisher: inactive` or `failed` for more than five minutes, or a `Last success` line stays old: the first thing to try is the update's own safety net, the rollback line you copied (24.5). Tell the agents what the status printed, replacing any ids, names or addresses with placeholders.

**Rolling back** is in 24.5.

### 24.3 Build and upload the site

Do 17.2, and then 17.3 up to but not including its last two steps ("Check the page itself is the new one" and the paragraph after it, which sends you back to the main branch): this section ends with those two, below. Use `site-v12` in place of `site-v3` everywhere (in `git ls-remote` and `git checkout`). Nothing on the server is needed for this step.

What differs from `site-v3`, described there:

- `ls web/dist web/dist/assets`: the same four names under `web/dist`, and **20** files under `web/dist/assets`, as in `site-v11`: three `.js`, two `.css`, twelve fonts and three icons. At the time of writing the three `.js` are `SkyView-C1VdE70x.js`, `index-By2QJAB9.js` and `renderer-DUCOrhV9.js`; the letters after the dash can differ if a later fix changed the build, so what to check is the count of 20 and the three prefixes (`SkyView-`, `index-`, `renderer-`). You can see them in your own build: `ls web/dist/assets | grep -E '\.js$'` prints exactly three names. About 1.3 MB in all. If `web/dist/assets` holds a different number of files, do not upload: tell the agents what `ls` printed.
- **Upload 1 (the assets):** among the `(dryrun) upload:` lines must be the new `.js` files (`index-` and `SkyView-` certainly; `renderer-` only if the drawing library's file changed, so it may be absent) and the new `.css` files. The fonts and the icons may be listed or not. No `delete` line.
- **Upload 2 (the pages):** usually all three pages (`index.html`, `404.html`, `404.css`) and **no `delete` line**. If `index.html` is not among them, use the check under "If the dry run lists fewer uploads than you expect" in 15.5 before going on. If there is any `delete` line, do not run the upload: stop and ask the agents.
- **"Check the sky's two script files are served"** is unchanged: expect `HTTP/2 200` for both names.

**Finish with "Check the page itself is the new one" from 17.3.** It is the step that tells you the new page is really being served, and it ends in the check and the cure for CloudFront's stored copy of `index.html`. Wait a minute after upload 2, then, with `web/dist` still holding the `site-v12` build:

```
grep -o 'assets/[^"]*\.js' web/dist/index.html
curl -s "$SITE/" | grep -o 'assets/[^"]*\.js'
```

Each prints one line like `assets/index-AbC123xY.js`. **The same path twice:** the new page is live; go on. **Two different paths:** CloudFront is still handing out its stored copy of the old page. Do the two commands under "Two different paths" in 17.3 (send `index.html` again by name, then the invalidation), wait a minute and compare again; they must now print the same path. Doing the uploads again does not help.

Then go back to the main branch (`git checkout main`) and run checks 1 to 4 of 15.6, which are unchanged.

### 24.4 Checks in the browser

Wait a minute after 24.3. Use a browser window at least 1100 pixels wide and at least 800 pixels tall, with "Reduce motion" off (System Settings, Accessibility, Display):

```
open "$SITE"
```

The address is in the address bar; keep it out of screenshots you share. Expect the sky as in 23.3 (which builds on 22.3, 21.3, 20.3 and 17.4), and in addition. What you can see depends on the data this minute: nothing is drawn that is not in it.

1. **"Drag to rotate".** Click "Tables", open the Planets tab and click a planet that has moons (Nvidia had some on 6 Dec; the Moons tab lists others). The sky turns to the planet and its panel opens. On its outermost orbit two small gold arrowheads fade slowly in and out, and the words "Drag to rotate" in gold italic stand below the one at the right-hand end. If the words are not there, look below the left-hand arrowhead: they go there when something is in the way on the right, and they are left out where neither end has room (a moon at the very end of the orbit can do that). That is intended; the arrowheads still show. Press on the orbit and drag sideways: the system turns, the arrowheads and the words go, and they do not come back while the planet stays selected.
2. **A press on a moon turns the system.** On the selected planet, press on a moon (also on its outer edge, on the outermost orbit) or on an asteroid at the belt's outer edge, and drag sideways: the system turns and the sky stays still. A press just past the outermost orbit does the same. A press on the same moon that does not move opens its card, as before. A press well outside the system turns the sky.
3. **The wheel zooms wherever the view is.** With the planet still selected, drag the empty sky a little, so the view moves off the planet, then use the wheel (or `+` and `-`): the view zooms in and out, between the selection's view and twice that, and does not jump back to the planet. The small ruled zoom mark at the bottom left stays and moves. Click the planet again: the view returns to it at the zoom you had set.
4. **Asteroids on top of a moon.** Look where a moon on the selected planet crosses the belt, and turn the system a little (drag, or `[` and `]`): where the moon's disc lies over an asteroid, the asteroid shows on top of the moon, with a thin dark edge. Dust, the faint fine part of the belt, stays under the moon. Whether this reads well is for your eye; tell the agents if it does not.
5. **The planet on top.** A moon on the far half of the orbit passes behind the planet's disc and slides behind its edge; the same moon on the near half passes in front. A moon on the far half is covered where it overlaps the planet's disc, part of the moon at most: at today's sizes no moon is wholly hidden. A turn of the system brings it out. Every moon is still listed in the planet's panel.
6. **A constellation's name.** Press Esc until nothing is selected and the view is level, then turn the sky to a constellation (its gold eight-point mark on the compass strip does it). Move the mouse onto the name written beside the shape: it lights up with the lines, and a click selects the constellation. With it selected, click the ticker beside one of its stars: that star's card opens and the constellation stays lit.
7. **A moon's card stands beside the planet's.** On a window 1100 pixels wide or wider, with a planet selected, click a moon in the panel's list: the moon's card opens to the left of the planet's card, narrower and with a thinner border, level with its top, with a thin line across the gap at the height of its title. The view moves the planet to the left so its system is clear of the card, and moves back when you close the card (Esc). A tall card scrolls by itself. Narrow the window to under 1100 pixels: the card is under the planet's card as before.
8. **"Market cap", "FDV" or the missing mark, on a moon's card.** The card shows one more figure after "24h volume". It is labelled "Market cap" (with the note "CoinGecko's market cap for this token, as of its deepest pool's last reading."), or "FDV" (with the note "Fully diluted value: the price in its deepest pool times its total supply. A thin pool can make this large."), or "Market cap" with the missing mark and no note. Open several moons: right after the server update most show the missing mark, and as the sweeps come round to each pool more fill in (24.2, "What to expect over the next hours"). Look again a few hours later, and the next day. Most that have a figure show FDV.
9. **The tables.** Click "Tables", then the Moons tab: a column headed "Market cap" is there, after the volume column. Click its heading: the rows sort by the value shown (largest first on the first click). A row that shows a fully diluted value has "FDV" written beside the figure in small capitals; a row with neither shows the missing mark. The Asteroids tab has the column too. Make the window narrow: the column is still there and does not collapse to nothing. Planets and Stars tabs have no new column; the Planets tab's "Market cap (all chains)" is the company's and is not changed.
10. **"How it works".** Under "Where the data comes from" there is a "Market cap and FDV" entry that says what the two figures are, that they are as old as the deepest pool's last reading, which figure is shown (the market cap where CoinGecko has one, otherwise the FDV, marked as FDV, and with neither a figure marked as not available), and that neither shapes the sky. The rules for a selected planet mention the words beside the arrowheads, the turn area, zoom wherever the view is, asteroids on a moon, a planet covering the moons behind it, the clickable names and the card beside the planet's card.
11. **During a replay.** Start a replay (the play button) with a moon's card open: its figure shows "Market cap" with the missing mark and no note. Nothing is made up for the past. Go back to `LIVE` and the figure returns.
12. **A small screen is unchanged.** Make the window narrower than 900 pixels: the tables page of 17.4, check 7, with the strip above it, as in `site-v11`; the cards stack under each other, and the Moons table has the new column. A tap on a constellation's name on the strip selects it.

Things that look wrong and are not:

- **Most memecoins show the missing mark for the first hours after the server update.** The figures arrive as sweeps come round to each pool (24.2).
- **Most figures say "FDV".** CoinGecko fills a market cap only for a token whose circulating supply it has verified; when measured on 3 Dec 2026 it was empty for 98% of these pools. The FDV is the price in the deepest pool times the total supply.
- **A large FDV beside a small liquidity.** A thin pool can make the fully diluted value large (on 3 Dec 2026 about 40 tokens showed over $1 million with under $10,000 of liquidity). The note on the card says so. The figure is CoinGecko's, shown as it is, and drives nothing in the sky. Whether such figures read acceptably is for your eye; tell the agents what you think.
- **No words under the arrowheads on one planet.** They are left out where a moon or a label is in the way at both ends.
- **The system sits partly under the "New arrivals" panel with a memecoin card open on a window near 1100 pixels wide.** On a window where the system is wider than the free sky it is centred between the left edge and the card. Tell the agents if you want that changed.
- **Part of a moon is missing behind the planet.** A moon on the far half of its orbit is covered where it overlaps the planet's disc, part of the moon at most; none is wholly hidden at today's sizes. Turn the system and it comes out. The planet's panel lists every moon.
- **The card does not open beside the planet's card.** The window is under 1100 pixels wide, or no planet is selected. Widen the window.

If not:

- **No "Drag to rotate" on a planet that has moons, and no "Market cap" column in the Moons table:** the old page may still be served. Compare script names as at the end of 24.3; if they differ, do the two commands under "Two different paths" in 17.3. If they are the same, take a screenshot (without the address bar), note the time, and tell the agents.
- **The "Market cap" column is there but every moon shows the missing mark a day after the update:** on the server, run `sudo solarsystem-status` and check that the first line says `Publisher: active` and `readlink /opt/solarsystem/current` shows `recorder-v8-` followed by letters and digits. If both are right, tell the agents (with any ids, names or addresses replaced by placeholders).
- **A planet or a moon is missing, or the sky stutters:** reload once; if it stays, take a screenshot and note your window size and browser, and tell the agents.
- Anything else that is wrong: as under "If not" in 17.4.

### 24.5 Going back

Each half can go back alone; the other half carries on correctly. Either order of the two installs is also safe, for the same reason: the page reads each memecoin's two figures when they are there and treats a file that does not have them as holding `null` for both, so `site-v12` on the old server shows the missing mark everywhere and nothing else is lost, and `site-v11` (and every earlier site release) ignores the two fields on the new server.

**The site.** If `site-v12` misbehaves, upload `site-v11` again: check out `site-v11`, build as in 17.2 and upload as in 17.3, with `site-v11` in place of `site-v3` in `git ls-remote` and `git checkout`. Its asset files are still in the bucket, and upload 1 puts back any that are missing. Upload 2's dry run lists the three pages and no `delete` line. Then do "Check the page itself is the new one" from 17.3, with `web/dist` holding the `site-v11` build: if the two paths differ, do the two commands under "Two different paths" there. Then `git checkout main`. The server needs nothing: `site-v11` on `recorder-v8` is today's site, ignoring the two new fields.

**The server.** If `recorder-v8` misbehaves, **on the server** use the line you copied in 24.2:

```
sudo solarsystem-update --rollback <old-release-name>
```

This is the section 8 rollback, to `recorder-v7`, against the same database, which keeps the four new columns: they are additive and empty or full as they were, and `recorder-v7` does not use them. Nothing recorded is lost, and recording pauses for up to 5 minutes as in any update. The `recorder-v7` publisher writes memecoin rows without the two fields, and `site-v12` then shows the missing mark for every figure, which is the site working as designed on the old server, not a fault; the site does not need to go back for a server rollback. A later `solarsystem-update recorder-v8` finds the columns already there. `recorder-v7` does not refresh the two figures, so after going forward again a memecoin shows its figure from before the rollback until its deepest pool is next read; it corrects itself.

Tell the agents what went wrong. To go forward again later, run `sudo solarsystem-update recorder-v8` (or the newer tag the agents give you), once, and, for the site, do 24.3 once more.

## 25. A domain for the site (release: the stack, no site release)

This section gives the site its own address, `https://solarsystem.<domain>`, in front of the same CloudFront distribution. The `cloudfront.net` address keeps working. It has one change in the stack and four things you do by hand: buy the name, ask for a certificate, run one deploy, and make two DNS records. Throughout, `<domain>` is the name you bought; it is never written into the repository.

### 25.1 What changes and what does not

- **The stack gains two optional values.** `-c siteDomain=solarsystem.<domain>` and `-c siteCertId=<certificate-id>`. Give both or neither; one alone stops the deploy with a message naming the missing one. The domain must be plain lower case (no `https://`, no dot at the end, no `*`), and the certificate value must be the short id only (36 characters), not the long address with the account number in it.
- **With both values the distribution changes and nothing else does.** It gains the alternate name, the certificate, and a minimum of TLS 1.2 (before this the site was held at the old TLS 1.0 minimum, which the default CloudFront certificate cannot leave). The server, the bucket, the alarms and the permissions are untouched. A new output, `SiteDomainUrl`, shows the new address. `SiteUrl` is still the `cloudfront.net` address, and the upload steps of section 15 still test that one.
- **The stack does not make DNS records.** You make two by hand (25.6).
- **The site, its policy and its files do not change.** The page reads its data from the address it was opened on, so the figures follow the new name by themselves. No site release, no server update.
- **With neither value the template is the same as before.** That is the trap in the next point.

**From now on every `cdk deploy` carries `-c siteDomain=... -c siteCertId=...`. A deploy without them takes the domain off the site.** The distribution drops its alternate name and certificate, and `https://solarsystem.<domain>` shows a certificate error until you deploy again with both. Nothing is lost and a second deploy puts it back, but the preview (25.4) is where you notice: if it shows the alternate name and the certificate being removed, you forgot the values. The same goes for `cdk diff`.

**Use the same `recorderRef` and `amiId` as the last deploy. A different one changes the server.** `amiId` is the server's machine image; the stack asks for it on every deploy, even one that only touches the site's address. You have used one value throughout the project, so give that same one again. `recorderRef` is trickier: the server's code is updated on the server (section 8), not by a deploy, so the value last given to a deploy may be older than the release the server runs now (the last deploy command written in section 9 names `recorder-v4`). 25.4 settles it with the preview.

### 25.2 Buy the domain

1. **On the Mac**, open the AWS console in the browser and sign in as the everyday administrator user, **not as root**. Check the region at the top right is `us-east-1` (N. Virginia).
2. In the search box at the top type `Route 53` and open it. In the left menu choose **Registered domains**, then **Register domains**.
3. Type the name you want and press **Search**. Before choosing an ending, look at two things in the result: the **renewal price** (it can be much higher than the first-year price), and that the ending supports **privacy protection** (some endings publish the buyer's name and address; avoid those).
4. Choose the name and press **Proceed to checkout**. Fill in your contact details. Leave **Privacy protection** **on** and **Auto-renew** **on**. Complete the purchase on the page.
5. Expect an email to the contact address from the registry or the registrar. **Open it and follow its verification link.** A domain whose contact address is not verified is suspended after about two weeks.
6. Expect the status in **Registered domains** to become `Registered` within minutes to a few hours. Route 53 creates a **hosted zone** for the name by itself (left menu **Hosted zones**); it costs a small amount a month, in addition to the domain.

### 25.3 Ask for a certificate

CloudFront reads certificates from `us-east-1` only, wherever the site's other parts are.

1. In the console search box type `Certificate Manager` and open it. The region at the top right must say **N. Virginia (us-east-1)**. If it says anything else, change it first; a certificate made in another region cannot be used.
2. Press **Request**, choose **Request a public certificate**, **Next**.
3. In **Fully qualified domain name** type `solarsystem.<domain>`. Choose **DNS validation**. Leave the key algorithm as it is. Press **Request**.
4. Open the certificate from the list. Its status is `Pending validation`. Under **Domains**, press **Create records in Route 53**, then **Create records** on the page that follows. Expect a green banner.
5. Wait. Expect the status to turn `Issued` within a few minutes (refresh the list; it can take up to 30 minutes).
6. **Write down the certificate's id, in a file under `.superpowers/` (for example `.superpowers/domain-notes.txt`), never in the repository.** The page shows its ARN, `arn:aws:acm:us-east-1:<account-id>:certificate/<certificate-id>`. The id is only the 36 characters after `certificate/`, like `xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx`. The ARN itself contains the account number, so do not copy that part. `.superpowers/` is covered by `.gitignore`; a file there stays on this Mac.

### 25.4 Preview the change

**On the Mac**, with your credentials set up as in section 1 and the same Node as always (`source ~/.nvm/nvm.sh && nvm use` at the repository's top level first). Before running anything, in the repository folder (its top level, not `infra/`), type these two commands:

```
git checkout main
git pull
```

This is the one deploy done from `main` rather than from a release tag, because only the site's address changes; the server's code is not touched by it. Then go into `infra/` (`cd infra`) and run:

```
npx cdk diff -c recorderRef=recorder-v8 -c amiId=<ami-id> -c siteDomain=solarsystem.<domain> -c siteCertId=<certificate-id>
```

`<ami-id>` is the one you have always used. Read the output:

- **Right:** the only resource listed is `AWS::CloudFront::Distribution`, with an alternate name (`Aliases`), the certificate and the security policy added, plus the new output `SiteDomainUrl`. Nothing marked `[-]`, nothing marked `[-/+]`, no `requires replacement`. Go to 25.5.
- **Wrong:** the server (`AWS::EC2::Instance`, or its `UserData`), the data volume, the bucket, the alarms or any permission appears. **Do not deploy.** This means `recorderRef` or `amiId` is not what the last deploy used. Run the same command again with the older release (the one in section 9 was `recorder-v4`; try the ones in between if you know them) and look again.

**Only deploy with the value whose preview lists the distribution alone.** If no value you try gives that, stop and tell the agents what you saw, with account ids, instance ids and names replaced by placeholders (section 9.2).

The value in force can also be read in the CloudFormation console: open **CloudFormation**, stack `SolarSystemStack`, the **Template** tab. The server's release is the text after `RECORDER_REF=` in the server's start-up script, and the image id is the `ImageId` of the server's entry.

### 25.5 Deploy

Run the same command with `cdk deploy` instead of `cdk diff`, with exactly the values that gave the right preview:

```
npx cdk deploy -c recorderRef=<the value that previewed right> -c amiId=<ami-id> -c siteDomain=solarsystem.<domain> -c siteCertId=<certificate-id>
```

CDK may start at once without asking; if it does ask `Do you wish to deploy these changes (y/n)?`, type `y`. The preview in 25.4 is therefore the last check. Expect several minutes (a change to the distribution is slow) and then `UPDATE_COMPLETE` in the CloudFormation console and a list of outputs that now includes `SiteDomainUrl = https://solarsystem.<domain>`. If it rolls back, section 12; the table at the end of this section has the usual cause.

### 25.6 Make the two DNS records

The deploy does not make DNS records. Until you do, the new name leads nowhere.

1. In the console open **Route 53**, **Hosted zones**, and open the hosted zone for `<domain>`.
2. Press **Create record**. In **Record name** type `solarsystem`. **Record type** `A`. Turn **Alias** **on**. In **Route traffic to** choose **Alias to CloudFront distribution**, then click the box and choose your distribution (it is the one whose address matches `SiteUrl`). Press **Create records**.
3. Do the same again with **Record type** `AAAA`. Both are needed: the A record is for IPv4 visitors, the AAAA record for IPv6 visitors.
4. Expect both records in the list within seconds. A visitor sees the change within a few minutes.

### 25.7 Check

1. Open `https://solarsystem.<domain>` in a browser. Expect the site, with a padlock and no certificate warning.
2. Wait for the sky. Expect the figures to appear and the "last updated" time to be current. The data comes from the same address, so it needs nothing more.
3. Open the old `cloudfront.net` address. Expect the same site.

After the first deploy with the domain, measure the load time over the public address by the design's method (three runs, cold cache, 1600 by 900, navigation to the first sky frame). The agents do this and report the numbers; neither the README nor the video says anything about speed unless that measurement backs it.

### 25.8 If something is not as expected

| What you see | Why | What to do |
|---|---|---|
| The certificate stays `Pending validation` for more than 30 minutes | The validation record is missing from the hosted zone, or the certificate was asked for in a hosted zone of a different name | In Certificate Manager open the certificate and press **Create records in Route 53** again. Check the record's name is under `<domain>`. If the domain was bought minutes ago, wait and try again. |
| The deploy fails with a certificate error (`Invalid certificate`, `The specified SSL certificate doesn't exist, isn't in us-east-1 region, isn't valid, or doesn't include a valid certificate chain`) | The certificate was made in a region other than `us-east-1`, the id has a typing mistake, the certificate is not `Issued` yet, or its name is not `solarsystem.<domain>` | Open Certificate Manager in `us-east-1`, check the status is `Issued`, the name, and copy the id again. Deploy again with the same values. |
| The deploy stops at once with `Invalid siteDomain` or `Invalid siteCertId`, or `Missing context value` | The value has capitals, a `https://`, a dot at the end, or is the long ARN; or only one of the two was given | Read the message, which names the value. Give the plain host name and the 36-character id. |
| The browser shows a certificate warning at the new address | The DNS records were made before the deploy had finished, or they point somewhere other than this distribution, or the address has a typing mistake | Wait for `UPDATE_COMPLETE`, check the two records in Route 53 are aliases to this distribution, and open the page in a private window. |
| The new address does not load at all (`DNS_PROBE_FINISHED_NXDOMAIN` or similar) | The two records are missing or in the wrong hosted zone | Do 25.6, and check the zone belongs to `<domain>`. |
| The preview lists the server, the volume, the bucket or the alarms | `recorderRef` or `amiId` differs from the last deploy | Do not deploy. Follow 25.4: try the other release value. |
| The preview shows the alternate name and the certificate being removed | The two `-c` values were left out | Add them. A deploy without them takes the domain off the site. |
| The site loads at the new address but the figures do not appear | This should not happen: the data is read from the same address | Open the old `cloudfront.net` address. If the figures show there, wait a few minutes and clear the browser's cache; if they do not show there either, section 12. |
| The domain's status turns to suspended after a couple of weeks | The verification email (25.2, step 5) was not answered | Find the email and follow its link, or ask Route 53 to send it again (**Registered domains**, the domain, the warning at the top). |

## 26. A fourth constellation, Theo - NIO (release site-v14)

`site-v13` is `site-v12` with one fix (a selected star's ticker stays in capitals); it was uploaded the same way as `site-v12` and has no section of its own. `site-v14` adds a fourth constellation to the sky, `Theo - NIO`: a cloud of 700 stars with no lines, which together make a face. This release is the page only. 26.1 says what changes, 26.2 builds and uploads it, 26.3 is what to check in the browser, and 26.4 how to go back. About 15 minutes in all.

### 26.1 What changes and what does not

- **The page only.** No server update, no `solarsystem-update` command, no `cdk deploy`, nothing to run on the server. The server stays on the release it runs. `site-v14` reads `recorder-v5` to `recorder-v8` (the table in 15.7), exactly as `site-v13` does, and reads nothing new from the published files.
- **A fourth constellation.** `Theo - NIO`, with the tribute line "a tribute to Theo 'Rat King' Von". It has no lines: it is 700 stars, each a real tokenized stock, placed so that together they make a face. It stands directly opposite Solana, so it is behind you at landing: a half turn of the sky either way brings it in. Its centre is 30.5 degrees above eye level, and it is bigger than the other three: about 17 degrees wide and 16.5 high, where each of the others fits in 12 by 9.
- **Which stocks are in it.** The 700 are the star stocks that Solana, CoinGecko and Superteam do not already use, taken in alphabetical order of their ids, so no market figure decides who is in it or where. One seat is chosen by hand: NIO sits at the tip of the nose. Twelve more stocks, the next in the same order, are its reserves. Which stock sits where means nothing, as for the other three. The rest of the star stocks stay loose in the sky as before, fewer than there were (266 in the sample).
- **A fourth gold mark on the compass strip.** The strip has four gold eight-point marks instead of three. The new one is at the left end of the strip, which stands for the point directly behind you.
- **Selected, it shows no tickers at first.** The other three name each star when selected. This one has too many stars for that: selected and not zoomed, it is the clean face, and the panel lists all 700 stocks.
- **It can be zoomed.** While it is selected on the wide sky and no planet is selected, the wheel, a trackpad pinch and the `+` and `-` keys zoom in on it, from the view selecting it gives up to 4 times that, never further out. The small ruled zoom mark at the bottom left shows it, as for a selected planet. Once it is zoomed in 1.6 times or more, tickers are placed beside the stars on screen wherever a side is free; at 4 times nearly every star has one.
- **The tip and a selected star.** Pointing at any of its stars shows the tip with ticker, issuer and price, as for any star. A selected star's ticker inside it is drawn on a small paper-coloured ground, so it reads among its neighbours.
- **Not changed:** the Solana, CoinGecko and Superteam constellations (shapes, places, stocks, tickers when selected), the planets, moons, belts, launchpads, search, the tables and the strip on a small screen, where a selected constellation still shows no tickers and cannot be zoomed.
- **The view tilts higher on it, and a click among its stars selects it.** While it is selected the view tilts up as far as its topmost star (about 39 degrees), past the 30 degrees the rest of the sky keeps, so the top of the face can be brought on screen when zoomed in; it tilts no further down than usual, and let go, the limit is 30 again and the view eases down to it. It has no lines to click, so a click anywhere inside the box round its stars selects it; a click on a star opens that stock. Closing a stock's card leaves the view where it was and as far in as it was zoomed, as does selecting it again while any of it is on screen; turned right out of view, its compass mark turns the sky back to it.
- **"How it works"** gains six sentences under "Constellations" and one under "The sky by keyboard" (26.3, check 7).

### 26.2 Build and upload the site

Do 17.2, and then 17.3 up to but not including its last two steps ("Check the page itself is the new one" and the paragraph after it, which sends you back to the main branch): this section ends with those two, below. Use `site-v14` in place of `site-v3` everywhere (in `git ls-remote` and `git checkout`). Nothing on the server is needed for this step.

What differs from `site-v3`, described there:

- `ls web/dist web/dist/assets`: the same four names under `web/dist`, and **20** files under `web/dist/assets`, as in `site-v12`: three `.js`, two `.css`, twelve fonts and three icons. The letters after the dash in a name differ from build to build, so what to check is the count of 20 and the three prefixes (`SkyView-`, `index-`, `renderer-`): `ls web/dist/assets | grep -E '\.js$'` prints exactly three names. If `web/dist/assets` holds a different number of files, do not upload: tell the agents what `ls` printed.
- **Upload 1 (the assets):** among the `(dryrun) upload:` lines must be the new `.js` files (`index-` and `SkyView-` certainly; `renderer-` only if the drawing library's file changed, so it may be absent). The `.css` files, the fonts and the icons may be listed or not. No `delete` line.
- **Upload 2 (the pages):** usually all three pages (`index.html`, `404.html`, `404.css`) and **no `delete` line**. If `index.html` is not among them, use the check under "If the dry run lists fewer uploads than you expect" in 15.5 before going on. If there is any `delete` line, do not run the upload: stop and ask the agents.
- **"Check the sky's two script files are served"** is unchanged: expect `HTTP/2 200` for both names.

**Finish with "Check the page itself is the new one" from 17.3.** It is the step that tells you the new page is really being served, and it ends in the check and the cure for CloudFront's stored copy of `index.html`. Wait a minute after upload 2, then, with `web/dist` still holding the `site-v14` build:

```
grep -o 'assets/[^"]*\.js' web/dist/index.html
curl -s "$SITE/" | grep -o 'assets/[^"]*\.js'
```

Each prints one line like `assets/index-AbC123xY.js`. **The same path twice:** the new page is live; go on. **Two different paths:** CloudFront is still handing out its stored copy of the old page. Do the two commands under "Two different paths" in 17.3 (send `index.html` again by name, then the invalidation), wait a minute and compare again; they must now print the same path. Doing the uploads again does not help.

Then go back to the main branch (`git checkout main`) and run checks 1 to 4 of 15.6, which are unchanged.

### 26.3 Checks in the browser

Wait a minute after 26.2. Use a browser window at least 1100 pixels wide and at least 800 pixels tall, with "Reduce motion" off (System Settings, Accessibility, Display):

```
open "$SITE"
```

The address is in the address bar; keep it out of screenshots you share. Expect the sky as in 24.4 (which builds on 23.3, 22.3, 21.3, 20.3 and 17.4), and in addition:

1. **Four gold marks on the compass strip.** The strip at the bottom has four small gold eight-point marks, where it had three: Solana's just right of `HOTTEST NOW`, CoinGecko's to the left, Superteam's to the right, and a new one at the left end of the strip.
2. **The face, opposite Solana.** Click the fourth mark, or press on empty sky and drag sideways until the sky has turned half way round, then drag downward a little. High in the sky, where Solana would be if you had not turned, stands a cloud of gold points of light with no lines between them, and the name `Theo - NIO` in italics beside it. Together the points make a face. Whether you recognise it is for your eye; tell the agents if you do not.
3. **Selected: a clean face and a long panel.** With it selected (the mark on the compass strip selects it, as does a click on its name or anywhere among its stars; a click on a star itself opens that stock), the sky has turned to it and zoomed in, and there are **no tickers** beside its stars. The panel on the right has the title `Theo - NIO`, the line `Constellation · a tribute to Theo 'Rat King' Von`, the same note as the other three (its stars are real tokenized stocks, and which one sits where means nothing), and a table of **700** stocks with ticker, issuer and price, which scrolls. The address bar now ends `?constellation=theo`.
4. **The wheel zooms, and tickers appear.** With it still selected, turn the wheel (or pinch on a trackpad, or press `+`). The view zooms in on the face, and the small ruled zoom mark at the bottom left shows how far. Once the view is in 1.6 times, tickers appear beside stars, each where a side is free; further in, more of them. At the end of the mark (4 times) nearly every star on screen has its ticker, and the wheel goes no further. Drag the sky while zoomed in to look round the face: with it selected the view tilts up as far as its topmost star, higher than the sky tilts otherwise, so the hair can be read as well as the chin. Turn the wheel back, or press `-`: the tickers go again and the view stops at the view the selection gave, never further out.
5. **The tip, and a selected star.** At any zoom, move the mouse onto one of its stars: the tip shows the stock's ticker, issuer and price. Find the star at the tip of the nose: it is NIO. Click a ticker in the panel: that stock's card opens, the face stays selected, and the star's ticker stands beside it on a small ground of the paper's colour. Press Esc once: the card closes, and the view stays where it was and as far in as it was zoomed. Press Esc again: the constellation is let go, and the wheel no longer zooms.
6. **The other three look as before.** Click each of the other three gold marks in turn. Solana, CoinGecko and Superteam are drawn in gold lines where they were, each names its stars with tickers when selected, as in 19.3 and 24.4, and the wheel does not zoom on them.
7. **"How it works".** Under "Reading the sky", "Constellations" now says that a constellation may have no lines and be a cloud of stars, that one with more than 48 stars is a crowd that shows no tickers at first, that the wheel, a pinch and the plus and minus keys zoom in on a selected crowd up to 4 times, that tickers are placed from 1.6 times on, that pointing at a star shows its ticker, issuer and price, and that while it is selected the view tilts up to its topmost star and a click among its stars selects it. "The sky by keyboard" has one new sentence about the plus and minus keys on such a constellation.
8. **A small screen.** Make the window narrower than 900 pixels and add `?constellation=theo` to the address: the strip turns up to the cloud, with no tickers, and the panel under it lists the 700 stocks. There is no zoom in the strip; that is intended.

Things that look wrong and are not:

- **No tickers on the face when it is first selected.** That is the point: 700 tickers would cover it. Zoom in for them, point at a star for one, or read the panel.
- **A click on empty sky between its stars does not let it go.** While it is selected, a click anywhere inside the box round its stars is a click on it. Press Esc, or Close in its panel, to let it go. When you do so with the view high in the face, the sky eases back down to its usual tilt.
- **No tip beside the pointer between its stars while it is selected.** The tip is for its stars there; the name's tip shows only while it is not selected.
- **Some stars have no ticker even zoomed right in.** A ticker is placed only where a side of its star is free; the tip and the panel name every star.
- **The face is behind you at landing and not in view.** It stands opposite Solana on purpose. Its mark on the compass strip turns the sky to it.
- **The face does not fit the window when selected, on a low or narrow window.** It is bigger than the other three. Drag the sky to see the rest, or make the window larger.
- **A star of the face is missing.** When a stock there is no longer a star, a reserve takes its place; with no reserve left, the place is empty. Nothing is made up.
- **Fewer loose stars in the rest of the sky than in `site-v13`.** 700 of them now sit in the face.

If not:

- **Three gold marks and no face:** the old page may still be served. Compare script names as at the end of 26.2; if they differ, do the two commands under "Two different paths" in 17.3. If they are the same, take a screenshot (without the address bar), note the time, and tell the agents.
- **The wheel does nothing with the face selected:** check that the panel on the right is the constellation's and no planet is selected, that the window is at least 900 pixels wide, and that the pointer is over the sky. If it still does nothing, tell the agents your browser and window size.
- **The sky stutters with the face in view or while zooming:** reload once; if it stays, take a screenshot and note your window size and browser, and tell the agents.
- Anything else that is wrong: as under "If not" in 17.4.

### 26.4 Going back

If `site-v14` misbehaves, upload `site-v13` again: check out `site-v13`, build as in 17.2 and upload as in 17.3, with `site-v13` in place of `site-v3` in `git ls-remote` and `git checkout`. Its asset files are still in the bucket, and upload 1 puts back any that are missing. Upload 2's dry run lists the three pages and no `delete` line. Then do "Check the page itself is the new one" from 17.3, with `web/dist` holding the `site-v13` build: if the two paths differ, do the two commands under "Two different paths" there. Then `git checkout main`.

The server needs nothing: no server step came with `site-v14`, and any server release in the table in 15.7 serves both `site-v13` and `site-v14` alike. A link shared in the meantime that ends `?constellation=theo` opens the sky on `site-v13` without the face. To go forward again later, do 26.2 once more.
