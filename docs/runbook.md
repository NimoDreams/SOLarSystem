# Recorder runbook

This is the step-by-step guide for running the SOLarSystem recorder: first on your Mac for an hour, then on AWS for good. Follow it top to bottom the first time. Every step gives the exact command, says what it does, what you should see, and what to do if you see something else.

How to read the commands:

- Text in `<angle brackets>` is a placeholder. Replace the whole thing, brackets included, with your own value. For example `<instance-id>` becomes something like `i-0abc...`.
- Commands under **On the Mac** run in Terminal on your Mac, from the repository folder unless the step says otherwise.
- Commands under **On the server** run inside a Session Manager session (section 6, Check 2 shows how to open one).
- Never paste the output of `aws sts get-caller-identity`, a stack ARN, an instance id, a bucket name or the API key into the repository, an issue, a pull request or a chat with the agents. The repository is public.

## 0. What this sets up

1. A private storage bucket (Amazon S3) for nightly database backups. Backups delete themselves after two to four weeks (section 9), so they are a safety net, not an archive.
2. One small Linux server (an EC2 `t4g.small`) that nobody can connect to from the internet. You reach it only through AWS Session Manager: a shell on the server that goes through your AWS login instead of an open port.
3. A separate 10 GB disk (an EBS volume) on that server that holds the recorder's database. It survives if the server is replaced or the stack is deleted.
4. The recorder itself, running as a background service that restarts on its own, plus a daily backup at 03:00 UTC.
5. The CoinGecko API key, stored encrypted in AWS Parameter Store. It never appears in the code, the stack or the logs.

What it costs, about $17 to $18 a month in `us-east-1`:

| Item | About |
|---|---|
| Server, `t4g.small`, on all month | $12.30 |
| Public IPv4 address (needed to reach CoinGecko without a NAT gateway) | $3.65 |
| Disks: 8 GB system + 10 GB data, gp3 | $1.44 |
| Bucket, encryption key use, Parameter Store, requests | under $0.50 |

What it deliberately does not include yet (a later plan adds them):

- No public website and no CloudFront.
- No alarm. Nothing tells you if the recorder stops. Until the alarm exists, look at the status once a day (section 7).
- No log shipping to CloudWatch. Logs stay on the server.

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
| Memecoins by tier | moon about 20 (an estimate: that run predates the $50,000 moon bar), asteroid 1,700, dust 4,100, faded 800 |
| Companies with Solana token | 1,117 |
| Planets | 45 |
| API calls today | 2,400 (the first 8 minutes are the one-time company list) |
| Last success ... | a time for every job, no `failures` |
| Incomplete sweeps in a row | `activeSweep 0, fullSweep 0` |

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

The server is built from an Amazon Linux 2023 image (an "AMI"). AWS publishes the newest image id in a public parameter. You look it up once, write it down, and use the same value on every later deploy. A different value replaces the server, which needs care (section 10).

**On the Mac:**

```
aws ssm get-parameter --region us-east-1 --name /aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-arm64 --query Parameter.Value --output text
```

Expect one line like `ami-` followed by 17 letters and digits. That is `<ami-id>` in the rest of this runbook.

Keep it in your own notes, next to the tag you deploy. Do not commit it. (If you prefer, you can also put it in a file `infra/cdk.context.json` containing `{"amiId": "<ami-id>"}`; git ignores that file. The commands below still pass `-c amiId=<ami-id>` so nothing depends on that file.)

The rule: **change the image id only on purpose**, following section 10. Do not re-run this lookup before routine deploys.

## 5. First deploy

### 5.1 Before you deploy

1. **Pick the version.** `<tag>` is the git tag the agents tell you to deploy (for the first deploy, `recorder-v3`). Check it exists on GitHub and contains the server unit files:

   ```
   git ls-remote --tags origin <tag>
   git fetch --tags
   git ls-tree -r --name-only <tag> infra/lib/systemd
   ```

   The first command asks GitHub directly (the server downloads from there): expect one or two lines ending in `refs/tags/<tag>`. Nothing printed means the tag is not on GitHub yet; ask the agents. For the last command expect three lines: `infra/lib/systemd/solarsystem-backup.service`, `infra/lib/systemd/solarsystem-backup.timer`, `infra/lib/systemd/solarsystem-recorder.service`. If you see `Not a valid object name`, the tag does not exist yet; ask the agents.

2. **Deploy from that same version.** The stack is built from the code on your Mac, so check it out first:

   ```
   git checkout <tag>
   npm ci
   ```

   Expect `HEAD is now at ...` (git also explains "detached HEAD"; that is fine). Stay on the tag for the whole of section 5; you switch back to `main` only at the very end of 5.4.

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

This compares what is in AWS with what would be deployed, and changes nothing. On the first deploy everything is new, marked `[+]`. Expect:

- An "IAM Statement Changes" table. These are the server's permissions: `sts:AssumeRole` for EC2, the Session Manager agent actions (`ssm:...`, `ssmmessages:...`, `ec2messages:...`), `ssm:GetParameter` on the one key parameter, `kms:Decrypt` limited to that parameter, `s3:PutObject` on `backups/*` and `data/*` of the bucket, and a "Deny" for non-HTTPS access to the bucket.
- A "Security Group Changes" table with one outbound rule: TCP 443 to everywhere. No inbound rule.
- `Parameters`: `BootstrapVersion`. `Mappings`: one image map. `Outputs`: `BucketName` and `InstanceId`.
- `Resources`: exactly these 18 (the names after the type end in random-looking letters and digits):

| Type | Count | What it is |
|---|---|---|
| `AWS::S3::Bucket` | 1 | the backup bucket |
| `AWS::S3::BucketPolicy` | 1 | HTTPS-only rule for the bucket |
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

CDK shows the permission changes again and asks `Do you wish to deploy these changes (y/n)?`. Type `y` and Enter. Expect progress lines for each resource, ending after roughly 3 to 6 minutes with:

```
 ✅  SolarSystemStack

Outputs:
SolarSystemStack.BucketName = <bucket-name>
SolarSystemStack.InstanceId = <instance-id>
```

and a `Stack ARN` line. Write `<bucket-name>` and `<instance-id>` in your notes (they are needed below). They are private: keep them out of the repository. If you lose them:

```
aws cloudformation describe-stacks --region us-east-1 --stack-name SolarSystemStack --query 'Stacks[0].Outputs' --output table
```

If the deploy fails and says it rolled back, see section 11.

If the terminal shows an error part-way through (for example your credentials expired) the deploy usually carries on inside AWS anyway. Open the CloudFormation console, stack `SolarSystemStack`, and watch its status. Do not run `cdk deploy` again while the status ends in `IN_PROGRESS`; wait for `CREATE_COMPLETE` (or a `ROLLBACK` status, section 11). The outputs are then on the stack's Outputs tab.

"Deploy finished" only means AWS created the resources. The server is now booting and setting itself up, which takes several more minutes. Go to section 6.

Afterwards, go back to the main branch: `cd ..` then `git checkout main`.

## 6. Check the server

**Not yet verified.** Agents never touch AWS, so none of the following has been run for real. The commands come from reading the scripts; the expected output is what the code will print, described as "expect something like". Until your first deploy, treat these as unverified:

- the bootstrap, diff and deploy output and timings in section 5;
- how long first boot takes, and the exact wording in `cloud-init-output.log`;
- device names (`nvme1n1`) and the console labels ("Managed", "available");
- the Session Manager connection with the hand-written agent permissions (Check 2);
- the backup object appearing in the bucket (Check 8);
- the update and rollback output on a real server (Check 9, section 8);
- the restore through a presigned link (section 9);
- the image change in section 10, including how CloudFormation reports the old volume attachment;
- re-running first-boot setup from the saved script (section 11);
- the sealed-off build (`systemd-run` as the recorder's user) during first boot and updates, and that the update really carries on when a session drops (section 8);
- reattaching the data disk by hand after a rolled-back image change (section 10).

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
- Empty table after 10 minutes: see "Server never appears in Session Manager" in section 11.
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

Expect `status: done` and no errors. `status: running` means wait. `status: error` means something failed; see section 11.

Then check the last steps:

```
sudo grep -n "building release\|active release" /var/log/cloud-init-output.log
```

Expect two lines like `building release <tag>-<sha> (this takes a few minutes)` and `active release: /opt/solarsystem/releases/<tag>-<sha>`, where `<sha>` is 12 letters and digits. Near the end of the log a line like `Failed to stop solarsystem-recorder.service: Unit solarsystem-recorder.service not loaded.` is normal on first boot: there was no recorder to stop yet.

If not: if the log ends with `user-data:` or `solarsystem-update:` followed by a message, or stops before `building release`, see "cloud-init-output.log stops before the update step" in section 11.

### Check 4. The data disk is the right one and is mounted safely

**On the server:**

```
lsblk -o NAME,SIZE,SERIAL,MOUNTPOINT
findmnt /var/lib/solarsystem
grep solarsystem /etc/fstab
```

Expect:
- `lsblk`: a 10G disk (usually `nvme1n1`) whose SERIAL is `vol` followed by the data volume's id without the dash, mounted at `/var/lib/solarsystem`. The 8G disk is the system disk.
- `findmnt`: one line with `/var/lib/solarsystem`, the 10G device, `xfs`.
- `fstab`: one line `UUID=<uuid> /var/lib/solarsystem xfs defaults,nofail 0 2`. `nofail` means the server still boots if the disk is ever missing.

If not: if `findmnt` prints nothing, the disk is not mounted and the recorder will not start (it refuses to run without it). See section 11.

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

Expect `Active: active (running) since <time>; <n>min ago`. Wait a minute and run it again: the `since` time must be the same. If it says `activating (auto-restart)` or the `since` time keeps moving, the recorder is restarting every 30 seconds; see section 11.

```
sudo journalctl -u solarsystem-recorder -n 100 --no-pager
```

Expect lines like `recorder started, database ../../../../var/lib/solarsystem/solarsystem.db`, then (after about 8 minutes for the one-time company list) `job companyList ok in ...ms`, then `job newLaunches ok ...` and `job mostActive ok ...` every minute.

```
sudo journalctl -u solarsystem-recorder --no-pager | grep -ciE 'EACCES|read-only file system|fatal'
sudo journalctl -u solarsystem-recorder --no-pager | grep -c 'CG-'
```

Expect `0` from both. The second counts lines containing the start of a CoinGecko key without printing them; it must be 0. If it is not 0, treat it as a leaked key: section 13.

```
sudo solarsystem-status
```

Expect the same kind of report as on the Mac (section 2), growing over the first 20 minutes to similar figures.

If sudo says `command not found`, use the full path: `sudo /usr/local/bin/solarsystem-status`.

### Check 8. A backup works

```
sudo systemctl start solarsystem-backup.service
sudo systemctl status solarsystem-backup.service --no-pager
```

The first command runs one backup now and returns when it is done (a few seconds), printing nothing. The status should show `status=0/SUCCESS`. If it failed, see section 11.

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

Expect `release <tag>-<sha> is already built`, `stopping the recorder ...`, `active release: /opt/solarsystem/releases/<tag>-<sha>`. It restarts the recorder; nothing else changes.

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

### Check 10. After any later deploy that changes `recorderRef` or the scripts

Such a deploy stops and starts the server (it does not replace it and does not change the running code; section 8). After it, open a session and repeat Check 4 (`findmnt /var/lib/solarsystem`) and Check 7 (`systemctl status`, `solarsystem-status`). The recorder should be running again within a minute or two of the server starting.

### Check 11. After an image change

Only when you change the image on purpose: follow section 10, then repeat Checks 4 to 7 on the new server.

## 7. Day to day

Look once a day until the alarm exists (a later plan).

**Status.** On the server:

```
sudo solarsystem-status
```

It shows counts, the API calls used today (UTC day) against the 22,000 cap, the database size, and for each job the start time of its last successful run. Times are UTC.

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
| `mostActive` | every minute | highest-volume pools, 3 pages |
| `stockMarkets` | every 15 minutes | prices and market caps of the stocks |
| `activeSweep` | every 30 minutes or longer | every pool with volume; the interval grows as the universe grows, to keep to its share of the daily budget |
| `fullSweep` | every 12 hours or longer | every pool, newest first; also grows |
| `companyList` | daily (full refresh weekly) | the list of tokenized stocks; the very first run takes about 8 minutes |

When a sweep's interval grows, the log says `activeSweep interval lengthened to <n>s (<pages> pages)`. That is expected.

**Healthy after an hour:** `Last success newLaunches` and `mostActive` within the last two minutes, except while a sweep runs: the jobs run one at a time, so the one-minute jobs pause during a sweep (about 1.5 minutes for the active sweep and about 6 for the full sweep today, longer as the universe grows); `stockMarkets` within 15 minutes; `activeSweep` within its interval (30 minutes at first); `fullSweep` and `companyList` once, near the start; no `failures`; `Incomplete sweeps in a row: activeSweep 0, fullSweep 0`; API calls well under 22,000.

**Healthy after a day:** the same, plus `fullSweep` within the last 12 hours and `companyList` within 24 hours. Pools and memecoins grow by several hundred a day. API calls stay under 22,000; the budget pauses the less urgent jobs before the cap (the log says `job <name> skipped: daily budget` once a day if it happens). Seeing that regularly means the universe has outgrown the budget: tell the agents.

**"(n failures, next retry <time>)" after a job.** That job failed n times in a row and will try again at that time (after 5 minutes, then 10, 20, and so on, never later than its normal interval). One or two now and then are normal (a network hiccup or a busy API). A number that keeps rising over hours means it keeps failing: look at the log lines with `failed` and tell the agents.

**"Incomplete sweeps in a row" above 0.** A sweep ended without reaching its end: a page came back unreadable, it hit its page cap, or it failed. A sweep stopped by a restart or an update does not count. If it keeps growing over several sweeps, tell the agents. Until then, nothing is lost: pools are only marked inactive after two complete sweeps missed them.

**"ACCESS REFUSED SINCE <time>" (probing).** CoinGecko refused the key (HTTP 401 or 403). The recorder stops all jobs and makes one test call every 10 minutes. If access comes back it resumes by itself and logs `access restored`.

**"RECORDING ENDED AT <time>".** The refusal lasted over an hour. The recorder keeps everything recorded so far and now tests once an hour; it still resumes by itself if access comes back.

What to do for either: check the key in your CoinGecko developer dashboard (is it still active, is the quota used up?). If you replaced the key, store the new one with the commands in section 3 plus `--overwrite`, then on the server run `sudo systemctl restart solarsystem-recorder`. The recorder picks up the new key on start and resumes at its next test call (within 10 minutes, or within an hour once "recording ended" shows).

**Disk space.** Now and then:

```
df -h /var/lib/solarsystem /
```

The data disk is 10 GB, the system disk 8 GB. If either is over 70% used, tell the agents.

## 8. Update the recorder to a new version, and roll back

**This is the only way the running code changes.** A `cdk deploy` with a new `recorderRef` does not change it (it only restarts the server; section 6, Check 10).

When the agents tell you there is a new version `<tag>`, **on the server:**

```
sudo solarsystem-update <tag>
```

It checks the data disk is mounted and no other update is running, downloads the new version, builds a copy of it as the recorder's user (in a sealed-off build that cannot see the data disk) while the old one keeps recording, makes the result read-only, checks its scripts are exactly the downloaded ones and that it has every file it needs, and only then stops the recorder and switches. Expect, after a few minutes of build output:

```
building release <tag>-<sha> (this takes a few minutes)...
...
previous release: <old-release-name>
roll back with: sudo solarsystem-update --rollback <old-release-name>
stopping the recorder (can take up to 5 minutes while it finishes its current step)...
active release: /opt/solarsystem/releases/<tag>-<sha>
previous release: <old-release-name>
roll back with: sudo solarsystem-update --rollback <old-release-name>
```

Copy the `roll back with` line into your notes. Then run Check 7.

Stay in the session until it finishes. The update ignores a dropped session and carries on, but you cannot see the result. If your session drops at any point, open a new one, run the same command again (it reuses the release if it was already built and finishes the switch), then run Check 7.

After an update, the server runs newer code than the stack's `recorderRef`. That does not matter day to day. It matters only when the server is rebuilt (sections 10 and 11), which is why those steps tell you to deploy with the running tag.

Possible messages and what they mean:

| Message | Meaning |
|---|---|
| `unknown ref` | the tag does not exist on GitHub; check the spelling |
| `invalid ref` | the name has characters that are not allowed |
| `another solarsystem-update is running` | another update is still running; wait a few minutes and run the command again (right after first boot this is normal) |
| `the build changed ...`, `the build added or removed files ...`, `the build left links ...` | the build touched the server scripts, which it must never do; nothing was switched; tell the agents |
| `/var/lib/solarsystem is not mounted ...` | the data disk is missing; nothing was changed; section 11 |
| `release ... is missing <file>; the recorder was not touched` | that version is incomplete; tell the agents |
| `npm error` lines, then the command ends | the build failed; the old version is still running; tell the agents |

**Roll back** to the version you had before:

```
sudo solarsystem-update --rollback <old-release-name>
```

It switches to a version already on the server, without downloading anything. To see which versions are on the server: `ls /opt/solarsystem/releases`. The three newest are kept, plus always the active one and the last rollback target.

## 9. Backups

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

2. **On the server**, stop the recorder, the backup timer and any backup in progress:

   ```
   sudo systemctl stop solarsystem-backup.timer solarsystem-backup.service solarsystem-recorder
   sudo systemctl is-active solarsystem-recorder solarsystem-backup.service
   ```

   The stop can take up to 5 minutes. The second command must print `inactive` (or `failed`, which also means stopped) on both lines.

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
   sudo systemctl start solarsystem-recorder solarsystem-backup.timer
   ```

   The status should show the figures as of the backup date. Then run Check 7. A line `job <name> was interrupted: backing off` right after a restore is normal (the backup was taken while that job ran). The count of API calls used today also comes from the backup (lower, or none if the backup is from an earlier day), so on the day of a restore the recorder may make somewhat more calls than the 22,000 cap; the reserve in the plan's total call allowance covers that.

6. After a few days of normal running, delete the old copy to free space. This is permanent: `sudo rm -rf /var/lib/solarsystem/pre-restore`.

## 10. Changing the server image on purpose

Do this only when there is a reason (for example the agents ask for a newer Amazon Linux). It replaces the server; the data disk and the backups stay. Take a backup first (section 9).

Use the tag the server is **running now** as `recorderRef`, not the one from your first deploy: the new server builds that tag on first boot, and older code must never open a database that newer code has already changed. On the old server:

```
readlink /opt/solarsystem/current
```

It prints `/opt/solarsystem/releases/<release-name>`. The tag is the release name without its last part, the dash and the 12 characters after it (for `recorder-v2-0123abcd4567` the tag is `recorder-v2`; a `_` in the name stands for a `/` in a branch name). Below, `<tag>` means this tag, and you check it out on the Mac as in section 5.1.

1. Look up the new image id (section 4) and write it in your notes next to the old one.
2. **On the old server**, stop the recorder and the backup timer, and unmount the data disk:

   ```
   cd /
   sudo systemctl stop solarsystem-backup.timer solarsystem-backup.service solarsystem-recorder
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

   The diff should show the instance and the volume attachment being replaced, and nothing else being replaced or removed. If it shows the data volume or the bucket being replaced or removed, stop and ask the agents. The output prints a new `InstanceId`. In the CloudFormation Events tab, a failure to remove the *old* volume attachment during the final clean-up step may appear because you already detached it; the stack should still end in `UPDATE_COMPLETE`. Whether that clean-up could ever affect the *new* attachment is not verified; Check 4 right after the deploy catches it.
5. Run Checks 2 to 7 against the new `<instance-id>`, starting with Check 4 (the disk is mounted). The status should show the figures from before, still growing.

**If this deploy rolls back** (`UPDATE_ROLLBACK_COMPLETE`), CloudFormation keeps the old server but does **not** reattach the disk you detached, and the recorder stays stopped with no alarm. Put it back by hand:

1. EC2 console, Volumes: the data volume must show **available**. If it shows "in-use" attached to a different instance, stop and tell the agents.
2. Select it, Actions, Attach volume: choose the **old** `<instance-id>` and device name `/dev/sdf`. Wait for "in-use".
3. On the old server: `sudo mount /var/lib/solarsystem`, then `sudo systemctl start solarsystem-recorder solarsystem-backup.timer`.
4. Run Checks 4 to 7. Then find the cause of the rollback (section 11) before trying again from step 2.

From now on use the new image id on every deploy. If the new server's first boot gave up waiting for the disk, see section 11.

## 11. If something goes wrong

| Symptom | Likely cause | What to do |
|---|---|---|
| `cdk deploy` ends with `ROLLBACK_COMPLETE` or `UPDATE_ROLLBACK_COMPLETE` | The message names the resource and reason. Usual ones: wrong region (`Unable to get mapping` for the image map), a mistyped or wrong-region image id (`image id ... does not exist`), bootstrap missing (`Has the environment been bootstrapped?`). | Read the first red line, or the CloudFormation console, stack SolarSystemStack, Events tab. Fix the cause. A failed **first** deploy leaves the stack in `ROLLBACK_COMPLETE`: delete it from `infra/` with `npx cdk destroy -c recorderRef=<tag> -c amiId=<ami-id>`, then delete the empty bucket and volume it left behind (section 12), then deploy again. A failed **later** routine deploy (`UPDATE_ROLLBACK_COMPLETE`) has put the stack back as it was; fix and deploy again. **Exception:** after an image change you had detached the disk by hand, and the rollback does not reattach it: follow "If this deploy rolls back" in section 10. |
| Server never appears in Session Manager (Check 2) | The server has not finished starting; or the agent cannot reach AWS; or the permissions miss something the account needs. | Wait 10 minutes. In the EC2 console check the instance is "Running" with "2/2 checks passed". Look at its boot log without a session: `aws ec2 get-console-output --region us-east-1 --instance-id <instance-id> --latest --output text`. Check Session Manager Preferences (Check 2). If still nothing, tell the agents: the role's agent permissions are hand-written and may miss an action. |
| `cloud-init-output.log` stops before the update step, or `cloud-init status` says `error` | First-boot setup failed: the data disk did not appear within 10 minutes, a package install or the Node download failed, or the build failed. | Read the last 80 lines: `sudo tail -n 80 /var/log/cloud-init-output.log` (a failed build shows its `npm error` lines there). `sudo journalctl -u solarsystem-build --no-pager` shows when the build ran and how it ended. First-boot setup is written to be safe to run again, but re-run it **only on a server that has never been updated** with `solarsystem-update` since first boot: it puts back the deploy-time code first, which would switch an updated server to older code. If the server has been updated, stop and tell the agents. Otherwise find the saved copy with `sudo ls /var/lib/cloud/instance/scripts/` (expect one file, usually `part-001`), fix the cause (for a disk that was late, check `lsblk` shows it now), then re-run it: `sudo bash /var/lib/cloud/instance/scripts/part-001`. If that folder is empty, the same script is in `/var/lib/cloud/instance/user-data.txt`. It ends with `active release: ...` when it works. If the server is ever rebuilt by a deploy, use the running tag as `recorderRef` (section 10). If it keeps failing on a **first** deploy (nothing recorded yet), the clean way is to start over: from `infra/`, `npx cdk destroy -c recorderRef=<tag> -c amiId=<ami-id>`, delete the leftover empty bucket and volume (section 12), and deploy again. If the disk holds recorded data, do not destroy anything; tell the agents. |
| Recorder restarts every 30 seconds (`activating (auto-restart)`) | Usually the key parameter is missing, misnamed or empty. | `sudo journalctl -u solarsystem-recorder -n 30 --no-pager`. `ParameterNotFound`: create it (section 3); the recorder starts by itself within 30 seconds. (A misnamed parameter also shows as `ParameterNotFound`.) `AccessDeniedException`: more likely the parameter was created with your own KMS key instead of the default one, or the stack was deployed with a different `keyParamName`; recreate it with the exact section 3 command. `the key parameter is empty`: store it again with `--overwrite`. `is not mounted` or `EACCES`: see Checks 4 and 5. |
| Status shows `ACCESS REFUSED SINCE` or `RECORDING ENDED AT` | CoinGecko refuses the key. | Section 7. |
| Disk filling (`df -h` over 70%) | The database grows with the universe; on `/`, old releases or logs. | Tell the agents with the `df -h` output and the database size from the status. Do not delete files under `/var/lib/solarsystem` by hand. |
| Backup unit failed (`systemctl status solarsystem-backup.service` shows `failed`) | Upload refused, the database busy for over 30 seconds, or the disk full. | `sudo journalctl -u solarsystem-backup -n 50 --no-pager`. `AccessDenied`: the bucket name in `/etc/solarsystem/recorder.env` does not match the stack's bucket; tell the agents. Otherwise run it again with `sudo systemctl start solarsystem-backup.service`; if it fails twice, tell the agents. |
| `solarsystem-update` says the data disk is not mounted | The disk was detached or did not mount at boot (`nofail` lets the server boot without it). | `lsblk` to see whether the disk is there. If it is: `sudo mount /var/lib/solarsystem`, then `sudo systemctl start solarsystem-recorder`. If it is not: check in the EC2 console that the volume is attached to the instance. |

## 12. Tear down

Backups left in the bucket keep deleting themselves after a tear-down: within about four weeks of the last backup they are all gone. After that, the retained data volume, or a copy you fetched, is the only lasting history. So steps 1 and 2 are required.

1. **Take a final backup**, on the server: `sudo systemctl start solarsystem-backup.service`, and check it succeeded (Check 8).
2. **Fetch it to your own storage**, on the Mac, as in section 9 ("Fetch one to the Mac"), and keep it somewhere other than this Mac's repository folder.
3. **Stop everything and unmount the disk**, on the server, so it is not being written while AWS detaches it:

   ```
   cd /
   sudo systemctl stop solarsystem-backup.timer solarsystem-backup.service solarsystem-recorder
   sudo systemctl is-active solarsystem-recorder solarsystem-backup.service
   sudo umount /var/lib/solarsystem
   findmnt /var/lib/solarsystem
   ```

   `is-active` must print `inactive` (or `failed`) twice; `findmnt` must print nothing. Then type `exit`.
4. **Destroy the stack**, on the Mac, from `infra/`:

   ```
   npx cdk destroy -c recorderRef=<tag> -c amiId=<ami-id>
   ```

   It asks `Are you sure you want to delete: SolarSystemStack (y/n)?`. Type `y`. It deletes the server, the network, the role and the permissions. Expect `SolarSystemStack: destroyed` after a few minutes.

**Deliberately left behind**, so recorded history is never deleted by accident:

- **The bucket**, whose backups expire on their own within about four weeks (see above).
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

**Recreating the stack does not reattach the old volume.** A new deploy creates a new, empty data volume and starts recording from scratch. To carry history over, restore a backup onto the new server (section 9). The old volume stays until you delete it.

## 13. If a secret or personal detail is ever pushed to the public repository

1. **Rotate first, before anything else.** Deleting the file or the commit does not help: the repository is public and copies may already exist.
   - CoinGecko key: in your CoinGecko developer dashboard, revoke or regenerate the key. Then store the new one on AWS with the section 3 commands plus `--overwrite`, and on the server run `sudo systemctl restart solarsystem-recorder`. Put the new key in the `.env` file in the folder above the repository.
   - AWS access key: in the AWS console, IAM, your user, Security credentials: deactivate and delete that access key, create a new one, and run `aws configure` again.
2. **Stop work and tell the agents** what was pushed and where (file and commit), without repeating the secret itself. They stop all work until you decide how to clean the history.
3. For a personal detail (a name, email, path, account id, instance id, bucket name), there is nothing to rotate: go straight to step 2.
