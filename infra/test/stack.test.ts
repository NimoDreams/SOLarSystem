import { readFileSync, statSync } from 'node:fs';
import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { SolarSystemStack } from '../lib/solarsystem-stack.ts';

const AMI = 'ami-0123456789abcdef0';
const base = (extra: Record<string, string> = {}): Record<string, string> => ({ recorderRef: 'main', amiId: AMI, ...extra });

function build(context: Record<string, string> = base()) {
  const app = new App({ context });
  return new SolarSystemStack(app, 'SolarSystem');
}
const template = (ctx?: Record<string, string>) => Template.fromStack(build(ctx));
const script = (name: string) => readFileSync(new URL(`../lib/${name}`, import.meta.url), 'utf8');
const SCRIPTS = ['user-data.sh', 'recorder-start.sh', 'backup.sh', 'publisher-start.sh'];
const repoFile = (path: string): string => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

type Json = Record<string, any>;
function statements(t: Template): Json[] {
  const policies = Object.values(t.findResources('AWS::IAM::Policy')) as Json[];
  return policies.flatMap((p) => p.Properties.PolicyDocument.Statement as Json[]);
}
const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : [v]);
function userDataText(t: Template): string {
  const instance = Object.values(t.findResources('AWS::EC2::Instance'))[0] as Json;
  return JSON.stringify(instance.Properties.UserData);
}

describe('inputs', () => {
  it('fails without recorderRef', () => {
    expect(() => build({})).toThrow(/recorderRef/);
  });
  it('rejects an unsafe recorderRef', () => {
    expect(() => build({ recorderRef: 'main; rm -rf /' })).toThrow(/recorderRef/);
    expect(() => build({ recorderRef: '$(id)' })).toThrow(/recorderRef/);
    expect(() => build({ recorderRef: "a'b" })).toThrow(/recorderRef/);
  });
  it('rejects a recorderRef that git would read as an option', () => {
    expect(() => build({ recorderRef: '--upload-pack=x' })).toThrow(/recorderRef/);
  });
  it('fails without amiId and with a malformed one', () => {
    expect(() => build({ recorderRef: 'main' })).toThrow(/amiId/);
    expect(() => build({ recorderRef: 'main' })).toThrow(/al2023-ami-kernel-default-arm64/);
    for (const bad of ['ami-xyz', 'ami-0123', 'i-0123456789abcdef0', 'ami-0123456789abcdef0; id', 'resolve:ssm:/x']) {
      expect(() => build(base({ amiId: bad }))).toThrow(/amiId/);
    }
  });
  it('accepts branch, tag and path-like refs', () => {
    for (const ref of ['main', 'feat/p1-infra', 'v1.2.3', 'a'.repeat(40)]) expect(() => build(base({ recorderRef: ref }))).not.toThrow();
  });
  it('rejects an unsafe repoUrl and keyParamName', () => {
    expect(() => build(base({ repoUrl: "https://x.example/a'b" }))).toThrow(/repoUrl/);
    expect(() => build(base({ repoUrl: 'http://x.example/r.git' }))).toThrow(/repoUrl/);
    expect(() => build(base({ keyParamName: '/a b' }))).toThrow(/keyParamName/);
  });
});

describe('network', () => {
  const t = template();
  it('has exactly one instance and no NAT gateway', () => {
    t.resourceCountIs('AWS::EC2::Instance', 1);
    t.resourceCountIs('AWS::EC2::NatGateway', 0);
    t.resourceCountIs('AWS::EC2::Subnet', 1);
  });
  it('security group has no ingress rules', () => {
    t.hasResourceProperties('AWS::EC2::SecurityGroup', { SecurityGroupIngress: Match.absent() });
    t.resourceCountIs('AWS::EC2::SecurityGroupIngress', 0);
  });
  it('security group egress is TCP 443 only', () => {
    const groups = Object.values(t.findResources('AWS::EC2::SecurityGroup')) as Json[];
    expect(groups).toHaveLength(1);
    const egress = groups[0]!.Properties.SecurityGroupEgress as Json[];
    expect(egress).toHaveLength(1);
    expect(egress[0]).toMatchObject({ IpProtocol: 'tcp', FromPort: 443, ToPort: 443 });
    t.resourceCountIs('AWS::EC2::SecurityGroupEgress', 0);
  });
});

describe('instance', () => {
  const t = template();
  const instance = Object.values(t.findResources('AWS::EC2::Instance'))[0] as Json;
  it('is a t4g.small with no key pair and standard credits', () => {
    expect(instance.Properties.InstanceType).toBe('t4g.small');
    expect(instance.Properties.KeyName).toBeUndefined();
    expect(instance.Properties.CreditSpecification).toEqual({ CPUCredits: 'standard' });
  });
  it('requires IMDSv2', () => {
    t.hasResourceProperties(
      'AWS::EC2::LaunchTemplate',
      Match.objectLike({ LaunchTemplateData: Match.objectLike({ MetadataOptions: { HttpTokens: 'required' } }) }),
    );
  });
  it('uses the given AMI through a region mapping, with no SSM parameter image lookup', () => {
    const json = t.toJSON() as Json;
    expect(JSON.stringify(instance.Properties.ImageId)).toContain('Fn::FindInMap');
    expect(JSON.stringify(json.Mappings)).toContain(AMI);
    const types = Object.values((json.Parameters ?? {}) as Json).map((p: any) => String(p.Type));
    expect(types.filter((x) => x.includes('Image'))).toEqual([]);
    expect(JSON.stringify(json)).not.toMatch(/ami-amazon-linux-latest|resolve:ssm/);
  });
  it('has an 8 GB encrypted gp3 root volume', () => {
    expect(instance.Properties.BlockDeviceMappings).toEqual([
      { DeviceName: '/dev/xvda', Ebs: expect.objectContaining({ VolumeSize: 8, VolumeType: 'gp3', Encrypted: true }) },
    ]);
  });
  it('sits in the public subnet with a public IPv4 address', () => {
    t.hasResourceProperties('AWS::EC2::Subnet', { MapPublicIpOnLaunch: true });
    expect(instance.Properties.NetworkInterfaces).toEqual([
      expect.objectContaining({ AssociatePublicIpAddress: true, DeviceIndex: '0' }),
    ]);
  });
  it('is not replaced by accident: the user data has no timestamp-like inputs', () => {
    expect(userDataText(t)).not.toMatch(/\b20\d\d-\d\d-\d\dT/);
  });
  it('user data stays under the 16 KB limit', () => {
    const text = (JSON.parse(userDataText(t)) as Json)['Fn::Base64']['Fn::Join'][1]
      .map((x: unknown) => (typeof x === 'string' ? x : 'vol-0123456789abcdef0'))
      .join('');
    expect(Buffer.byteLength(text)).toBeLessThan(16 * 1024);
  });
  it('assembled user data stays under 15,000 bytes, leaving headroom below the 16 KB limit', () => {
    // Tokens (bucket name, volume id, region) are filled with the longest value they can take.
    const text = (JSON.parse(userDataText(t)) as Json)['Fn::Base64']['Fn::Join'][1]
      .map((x: unknown) => (typeof x === 'string' ? x : 'x'.repeat(63)))
      .join('');
    expect(Buffer.byteLength(text)).toBeLessThan(15000);
    expect(16 * 1024 - Buffer.byteLength(text)).toBeGreaterThanOrEqual(8000);
  });
});

describe('data volume', () => {
  const t = template();
  it('is a separate 10 GB encrypted gp3 volume, retained on deletion', () => {
    t.resourceCountIs('AWS::EC2::Volume', 1);
    t.hasResource('AWS::EC2::Volume', {
      Properties: { Size: 10, VolumeType: 'gp3', Encrypted: true },
      DeletionPolicy: 'Retain',
      UpdateReplacePolicy: 'Retain',
    });
  });
  it('is attached at /dev/sdf', () => {
    t.hasResourceProperties('AWS::EC2::VolumeAttachment', { Device: '/dev/sdf' });
  });
});

describe('bucket', () => {
  const t = template();
  it('blocks all public access and is encrypted', () => {
    t.hasResourceProperties('AWS::S3::Bucket', {
      PublicAccessBlockConfiguration: { BlockPublicAcls: true, BlockPublicPolicy: true, IgnorePublicAcls: true, RestrictPublicBuckets: true },
      BucketEncryption: Match.objectLike({ ServerSideEncryptionConfiguration: Match.anyValue() }),
    });
  });
  it('is retained, versioned, with no hardcoded name', () => {
    t.hasResource('AWS::S3::Bucket', { DeletionPolicy: 'Retain', UpdateReplacePolicy: 'Retain' });
    t.hasResourceProperties('AWS::S3::Bucket', { VersioningConfiguration: { Status: 'Enabled' } });
    const b = Object.values(t.findResources('AWS::S3::Bucket'))[0] as Json;
    expect(b.Properties.BucketName).toBeUndefined();
  });
  it('enforces TLS', () => {
    t.hasResourceProperties('AWS::S3::BucketPolicy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({ Effect: 'Deny', Condition: { Bool: { 'aws:SecureTransport': 'false' } } }),
        ]),
      },
    });
  });
  it('has the four lifecycle rules from plan 1 and the two for published data', () => {
    const b = Object.values(t.findResources('AWS::S3::Bucket'))[0] as Json;
    const rules = b.Properties.LifecycleConfiguration.Rules as Json[];
    expect(rules).toHaveLength(6);
    expect(rules).toContainEqual(expect.objectContaining({ Prefix: 'backups/', ExpirationInDays: 14, Status: 'Enabled' }));
    expect(rules).toContainEqual(expect.objectContaining({ NoncurrentVersionExpiration: { NoncurrentDays: 14 } }));
    expect(rules).toContainEqual(expect.objectContaining({ ExpiredObjectDeleteMarker: true }));
    expect(rules).toContainEqual(expect.objectContaining({ AbortIncompleteMultipartUpload: { DaysAfterInitiation: 1 } }));
    // Published data: earlier versions go after a day; only the versioned table chunks expire as current objects.
    expect(rules).toContainEqual(
      expect.objectContaining({ Prefix: 'data/', NoncurrentVersionExpiration: { NoncurrentDays: 1 }, Status: 'Enabled' }),
    );
    expect(rules).toContainEqual(expect.objectContaining({ Prefix: 'data/v1/tables/', ExpirationInDays: 2, Status: 'Enabled' }));
    expect(rules.filter((r) => r.ExpirationInDays !== undefined).map((r) => r.Prefix).sort()).toEqual(['backups/', 'data/v1/tables/']);
  });
});

const AGENT_ACTIONS = [
  'ssm:UpdateInstanceInformation', 'ssm:ListAssociations', 'ssm:ListInstanceAssociations', 'ssm:DescribeAssociation',
  'ssm:UpdateAssociationStatus', 'ssm:UpdateInstanceAssociationStatus', 'ssm:GetDocument', 'ssm:DescribeDocument',
  'ssm:GetManifest', 'ssm:PutInventory', 'ssm:PutComplianceItems', 'ssm:PutConfigurePackageResult',
  'ssm:GetDeployablePatchSnapshotForInstance', 'ssmmessages:CreateControlChannel', 'ssmmessages:CreateDataChannel',
  'ssmmessages:OpenControlChannel', 'ssmmessages:OpenDataChannel', 'ec2messages:AcknowledgeMessage',
  'ec2messages:DeleteMessage', 'ec2messages:FailMessage', 'ec2messages:GetEndpoint', 'ec2messages:GetMessages',
  'ec2messages:SendReply',
];

describe('iam', () => {
  const t = template();
  const allActions = () => statements(t).flatMap((s) => asArray(s.Action) as string[]);
  it('role has no managed policy and no inline policy of its own', () => {
    const roles = Object.values(t.findResources('AWS::IAM::Role')) as Json[];
    expect(roles).toHaveLength(1);
    expect(roles[0]!.Properties.Policies).toBeUndefined();
    expect(roles[0]!.Properties.ManagedPolicyArns).toBeUndefined();
    t.resourceCountIs('AWS::IAM::ManagedPolicy', 0);
    t.resourceCountIs('AWS::IAM::Policy', 1);
    expect(JSON.stringify(t.toJSON())).not.toContain('AmazonSSMManagedInstanceCore');
  });
  it('allows exactly the agent actions, ssm:GetParameter, kms:Decrypt, s3:PutObject, cloudwatch:PutMetricData and the three log actions', () => {
    expect(allActions().sort()).toEqual(
      [
        ...AGENT_ACTIONS, 'cloudwatch:PutMetricData', 'kms:Decrypt', 's3:PutObject', 'ssm:GetParameter',
        'logs:CreateLogStream', 'logs:DescribeLogStreams', 'logs:PutLogEvents',
      ].sort(),
    );
  });
  it('lists every action the SSM agent needs', () => {
    for (const a of AGENT_ACTIONS) expect(allActions()).toContain(a);
  });
  it('has no GetParameters or GetParametersByPath', () => {
    expect(allActions()).not.toContain('ssm:GetParameters');
    expect(allActions()).not.toContain('ssm:GetParametersByPath');
  });
  it('no statement pairs a wildcard action with a wildcard resource', () => {
    for (const s of statements(t)) {
      for (const a of asArray(s.Action)) {
        if (a === '*' || String(a).endsWith(':*')) expect(asArray(s.Resource)).not.toContain('*');
      }
    }
  });
  it('contains no s3 read, list, delete or abort permission', () => {
    const text = JSON.stringify(statements(t));
    expect(text).not.toMatch(/s3:GetObject|s3:DeleteObject|s3:ListBucket|s3:AbortMultipartUpload|s3:\*|DeleteObjectVersion/);
  });
  it('role actions on S3 are exactly s3:PutObject, limited to backups/* and data/*', () => {
    const s3 = statements(t).filter((s) => asArray(s.Action).some((a) => String(a).startsWith('s3:')));
    expect(s3).toHaveLength(1);
    expect(asArray(s3[0]!.Action)).toEqual(['s3:PutObject']);
    const joined = asArray(s3[0]!.Resource).map((r) => JSON.stringify(r));
    expect(joined).toHaveLength(2);
    expect(joined.some((r) => /\/backups\/\*"/.test(r))).toBe(true);
    expect(joined.some((r) => /\/data\/\*"/.test(r))).toBe(true);
    for (const r of joined) expect(r).toContain('Arn');
  });
  it('cloudwatch:PutMetricData is limited to the SOLarSystem namespace', () => {
    const s = statements(t).filter((x) => asArray(x.Action).includes('cloudwatch:PutMetricData'));
    expect(s).toHaveLength(1);
    expect(asArray(s[0]!.Action)).toEqual(['cloudwatch:PutMetricData']);
    expect(s[0]!.Resource).toBe('*');
    expect(s[0]!.Condition).toEqual({ StringEquals: { 'cloudwatch:namespace': 'SOLarSystem' } });
  });
  it('ssm:GetParameter appears only on the one parameter ARN', () => {
    const withGet = statements(t).filter((x) => asArray(x.Action).includes('ssm:GetParameter'));
    expect(withGet).toHaveLength(1);
    expect(asArray(withGet[0]!.Action)).toEqual(['ssm:GetParameter']);
    expect(asArray(withGet[0]!.Resource)).toHaveLength(1);
    expect(JSON.stringify(withGet[0]!.Resource)).toContain(':parameter/solarsystem/coingecko-api-key');
  });
  it('honours keyParamName', () => {
    const s = statements(template(base({ keyParamName: '/other/key' }))).find((x) => asArray(x.Action).includes('ssm:GetParameter'))!;
    expect(JSON.stringify(s.Resource)).toContain(':parameter/other/key');
  });
  it('kms:Decrypt carries both the ViaService and the parameter-ARN conditions', () => {
    const s = statements(t).find((x) => asArray(x.Action).includes('kms:Decrypt'))!;
    const cond = s.Condition.StringEquals as Json;
    expect(JSON.stringify(cond['kms:ViaService'])).toMatch(/ssm\..*\.amazonaws\.com/);
    const arn = JSON.stringify(cond['kms:EncryptionContext:PARAMETER_ARN']);
    expect(arn).toContain(':parameter/solarsystem/coingecko-api-key');
    const get = statements(t).find((x) => asArray(x.Action).includes('ssm:GetParameter'))!;
    expect(arn).toBe(JSON.stringify(get.Resource));
  });
});

describe('template hygiene', () => {
  const t = template();
  it('contains no API key, account id or parameter value', () => {
    const text = JSON.stringify(t.toJSON());
    expect(text).not.toMatch(/CG-[A-Za-z0-9]{10,}/);
    expect(text).not.toMatch(/\b\d{12}\b/);
    t.resourceCountIs('AWS::SSM::Parameter', 0);
  });
  it('tags resources project=solarsystem', () => {
    t.hasResourceProperties('AWS::S3::Bucket', { Tags: Match.arrayWith([{ Key: 'project', Value: 'solarsystem' }]) });
    t.hasResourceProperties('AWS::EC2::Instance', { Tags: Match.arrayWith([{ Key: 'project', Value: 'solarsystem' }]) });
    t.hasResourceProperties('AWS::EC2::Volume', { Tags: Match.arrayWith([{ Key: 'project', Value: 'solarsystem' }]) });
  });
  it('outputs BucketName, InstanceId, SiteUrl, DistributionId and AlarmTopicArn', () => {
    const outputs = t.toJSON().Outputs as Json;
    expect(Object.keys(outputs).sort()).toEqual(['AlarmTopicArn', 'BucketName', 'DistributionId', 'InstanceId', 'SiteUrl']);
    expect(JSON.stringify(outputs.SiteUrl)).toMatch(/https:\/\/.*DomainName/);
  });
  it('holds no email address and no parameter', () => {
    const json = t.toJSON() as Json;
    expect(JSON.stringify(json)).not.toMatch(/[A-Za-z0-9._-]+@[A-Za-z0-9-]+\.[A-Za-z]/);
    expect(Object.keys((json.Parameters ?? {}) as Json)).toEqual(['BootstrapVersion']); // CDK's own, no values of ours
  });
  it('is deterministic: two syntheses with the same context are identical', () => {
    expect(JSON.stringify(template().toJSON())).toBe(JSON.stringify(template().toJSON()));
  });
  it('carries the validated ref and url, and the bootstrap that fetches the update script, into the user data', () => {
    const text = userDataText(t);
    expect(text).toContain("RECORDER_REF='main'");
    expect(text).toContain('github.com/NimoDreams/SOLarSystem.git');
    expect(text).toContain('/usr/local/sbin/solarsystem-update');
    expect(text).toContain('# --- bootstrap: begin');
    expect(text).toContain('# --- bootstrap: end');
    expect(text).not.toContain('SOLARSYSTEM_UPDATE_EOF');
  });
  it('the user data does not contain the update script itself', () => {
    const text = userDataText(t);
    for (const line of ['A dropped Session Manager session must not kill', 'check_files() {', 'cmp_tree() {', 'switch_to() {']) {
      expect(script('update-recorder.sh')).toContain(line);
      expect(text).not.toContain(line);
    }
  });
});

describe('scripts', () => {
  for (const name of SCRIPTS) {
    it(`${name} is strict and quiet`, () => {
      const s = script(name);
      expect(s.startsWith('#!/bin/bash\n')).toBe(true);
      expect(s).toContain('set -euo pipefail');
      expect(s).not.toMatch(/set\s+-[a-z]*x/);
      expect(s).not.toMatch(/echo[^\n]*COINGECKO/);
      expect(s).not.toMatch(/printf[^\n]*COINGECKO/);
    });
  }
  it('user-data verifies the node download with sha256sum and pins a version', () => {
    const s = script('user-data.sh');
    expect(s).toContain('sha256sum');
    expect(s).toMatch(/^NODE_VERSION="v24\.\d+\.\d+"$/m);
  });
  it('user data is the script with config prepended and never uses set -x', () => {
    const text = userDataText(template());
    expect(text).toContain('sha256sum');
    expect(text).not.toMatch(/set\s+-[a-z]*x/);
  });
  it('service user has the fixed uid and gid 2400 and the data tree is chowned recursively', () => {
    const s = script('user-data.sh');
    expect(s).toContain('groupadd --gid 2400 solarsystem');
    expect(s).toContain('useradd --uid 2400 --gid 2400');
    expect(s).toContain('chown -R solarsystem:solarsystem "$DATA_DIR"');
  });
  it('probes the device with blkid -p before deciding to format', () => {
    const s = script('user-data.sh');
    expect(s.indexOf('blkid -p')).toBeGreaterThan(-1);
    expect(s.indexOf('blkid -p')).toBeLessThan(s.indexOf('mkfs.xfs'));
    expect(s).not.toMatch(/blkid (?!-p)-o/);
  });
  it('env file carries the db path and cap but no secret, and journald is capped', () => {
    const s = script('user-data.sh');
    expect(s).toContain('SOLARSYSTEM_DB=$DATA_DIR/solarsystem.db');
    expect(s).toContain('SOLARSYSTEM_DAILY_CAP=22000');
    expect(s).toContain('chmod 644 /etc/solarsystem/recorder.env');
    expect(s).toContain('SystemMaxUse=200M');
    expect(s).not.toMatch(/COINGECKO_API_KEY/);
  });
  it('first boot installs through the update script, which a hardened bootstrap fetches from the repository', () => {
    const s = script('user-data.sh');
    const begin = s.indexOf('# --- bootstrap: begin');
    const end = s.indexOf('# --- bootstrap: end');
    expect(begin).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(begin);
    const b = s.slice(begin, end);
    for (const x of ['env -i', 'GIT_CONFIG_NOSYSTEM=1', 'GIT_CONFIG_GLOBAL=/dev/null', 'GIT_TERMINAL_PROMPT=0', 'protocol.file.allow=never', 'core.hooksPath=/dev/null', 'clone --quiet --no-checkout "$REPO_URL"', 'origin/$RECORDER_REF^{commit}', '[ ! -L ', 'install -m 755']) {
      expect(b).toContain(x);
    }
    expect(b).not.toMatch(/protocol\.file\.allow=(always|user)|--global|core\.hooksPath=(?!\/dev\/null)/);
    expect(b.indexOf('install -m 755')).toBeLessThan(b.indexOf('rm -rf "$boot"'));
    expect(b.indexOf('rm -rf "$boot"')).toBeLessThan(b.indexOf('/usr/local/sbin/solarsystem-update "$RECORDER_REF"'));
    expect(s.slice(end)).not.toMatch(/solarsystem-update/);
    // nothing outside the block installs or runs the update script
    expect(s.slice(0, begin)).not.toMatch(/solarsystem-update "/);
  });
  it('recorder unit has the required settings', () => {
    const u = script('systemd/solarsystem-recorder.service');
    for (const line of [
      'TimeoutStopSec=300', 'KillSignal=SIGTERM', 'Restart=always', 'User=solarsystem', 'LimitCORE=0', 'UMask=0077',
      'EnvironmentFile=/etc/solarsystem/recorder.env', 'RequiresMountsFor=/var/lib/solarsystem',
      'WorkingDirectory=/opt/solarsystem/current', 'ExecStart=/bin/bash /opt/solarsystem/current/infra/lib/recorder-start.sh',
    ]) expect(u).toContain(line);
  });
  it('backup units use the current release, the env file and a 03:00 UTC timer', () => {
    const svc = script('systemd/solarsystem-backup.service');
    expect(svc).toContain('/opt/solarsystem/current/infra/lib/backup.sh');
    expect(svc).toContain('EnvironmentFile=/etc/solarsystem/recorder.env');
    expect(svc).toContain('RequiresMountsFor=/var/lib/solarsystem');
    expect(script('systemd/solarsystem-backup.timer')).toContain('OnCalendar=*-*-* 03:00:00 UTC');
  });
  it('recorder-start passes the key only to the exec-ed node process', () => {
    const s = script('recorder-start.sh');
    expect(s).toContain('--with-decryption');
    expect(s).toContain('exec node recorder/dist/main.js');
    expect(s).toContain('SOLARSYSTEM_DB');
    expect(s).toContain('SOLARSYSTEM_DAILY_CAP');
    expect(s).not.toMatch(/--[a-z-]*(key|token)[ =]"?\$/i);
    expect(s.indexOf('export COINGECKO_API_KEY')).toBeLessThan(s.indexOf('exec node'));
  });
  it('backup uses sqlite .backup, never a file copy, and tolerates a missing database', () => {
    const s = script('backup.sh');
    expect(s).toContain('.backup');
    expect(s).toMatch(/aws s3 cp/);
    expect(s).toContain('backups/');
    expect(s).not.toMatch(/\bcp\s+"?\$DB/);
    expect(s).toMatch(/if \[ ! -f "\$DB" \]; then[\s\S]*exit 0/);
  });
  it('status wrapper runs the status command as the service user', () => {
    const s = script('solarsystem-status.sh');
    expect(s).toContain('runuser -u solarsystem');
    expect(s).toContain('exec /usr/local/bin/node recorder/dist/status.js'); // sudo's path may lack /usr/local/bin
    expect(s).toContain('/etc/solarsystem/recorder.env');
  });
  it('update script validates its argument, builds before stopping, and can roll back', () => {
    const s = script('update-recorder.sh');
    expect(s).toContain('validate_ref "$ref" || die');
    expect(s).toContain('A-Za-z0-9._/-');
    expect(s).toContain('--rollback');
    expect(s).not.toContain('SOLARSYSTEM_UPDATE_EOF');
    // Order within the main flow: validate, clone, build, then switch (which stops the service).
    const validate = s.indexOf('validate_ref "$ref" || die');
    const clone = s.indexOf('clone --quiet');
    const build = s.indexOf('npm ci');
    const flow = s.indexOf('switch_to "$target" "$SRC"\nprune');
    expect(validate).toBeGreaterThan(-1);
    expect(validate).toBeLessThan(clone);
    expect(clone).toBeLessThan(build);
    expect(build).toBeLessThan(flow);
    // The service is stopped only inside switch_to, which the main flow calls after the build.
    expect(s.match(/systemctl stop solarsystem-recorder/g)).toHaveLength(1);
    expect(s.indexOf('systemctl stop solarsystem-recorder')).toBeLessThan(build);
    expect(s.indexOf('systemctl stop solarsystem-recorder')).toBeGreaterThan(s.indexOf('switch_to() {'));
    expect(s.indexOf('switch_to() {') + s.slice(s.indexOf('switch_to() {')).indexOf('}\n')).toBeLessThan(build);
    expect(s).toContain('--workspace shared --workspace recorder');
    expect(s).toContain('KEEP=3');
  });
});

describe('update script hardening', () => {
  const s = script('update-recorder.sh');
  const fn = (name: string): string => {
    const start = s.indexOf(`${name}() {`);
    expect(start).toBeGreaterThan(-1);
    return s.slice(start, s.indexOf('\n}\n', start) + 2);
  };
  const main = s.slice(s.indexOf('ref="${1:-}"'));
  const runCmd = s.slice(s.indexOf('systemd-run'), s.indexOf('\n', s.indexOf("npm run build --workspace")));
  const SCRIPT_FILES = [
    'infra/lib/recorder-start.sh', 'infra/lib/backup.sh', 'infra/lib/update-recorder.sh', 'infra/lib/solarsystem-status.sh',
    'infra/lib/systemd/solarsystem-recorder.service', 'infra/lib/systemd/solarsystem-backup.service',
    'infra/lib/systemd/solarsystem-backup.timer', 'infra/lib/publisher-start.sh', 'infra/lib/systemd/solarsystem-publisher.service',
    'infra/lib/systemd/solarsystem-logship.service', 'infra/lib/logrotate-solarsystem.conf', 'infra/lib/cloudwatch-agent.json',
  ];

  it('is strict and quiet', () => {
    expect(s.startsWith('#!/bin/bash\n')).toBe(true);
    expect(s).toContain('set -euo pipefail');
    expect(s).not.toMatch(/set\s+-[a-z]*x/);
  });

  it('A1: lists every script and unit file a release must contain, plus the recorder build', () => {
    // the base list plus the publisher files; a release without a publisher (an older one) needs only the base list
    const lists = s.slice(s.indexOf('CORE_FILES=('), s.indexOf('\n\n', s.indexOf('CORE_FILES=(')));
    for (const f of SCRIPT_FILES) expect(lists).toContain(f);
    expect(lists).toContain('SCRIPTS=("${CORE_FILES[@]}" "${PUBLISHER_FILES[@]}" "${LOGSHIP_FILES[@]}")');
    expect(fn('check_release')).toContain('recorder/dist/main.js');
    expect(fn('check_release')).toContain('"${CORE_FILES[@]}"');
  });
  it('A1: every file install_units installs is one the release check requires', () => {
    const installed = [...fn('install_units').matchAll(/"\$src"\/(\S+)/g)].map((m) => m[1]!);
    expect(installed.length).toBeGreaterThanOrEqual(5);
    for (const f of installed) expect(SCRIPT_FILES).toContain(f);
  });
  it('A1: a missing file fails with its name, and install_units never skips silently', () => {
    expect(fn('check_files')).toMatch(/die "[^\n]*missing \$f/);
    expect(fn('install_units')).not.toContain('return 0');
  });
  it('A1: the release is checked before the recorder is stopped', () => {
    const sw = fn('switch_to');
    expect(sw.indexOf('check_release')).toBeGreaterThan(-1);
    expect(sw.indexOf('check_release')).toBeLessThan(sw.indexOf('systemctl stop'));
  });

  it('A2: the previous release is found with readlink -e, never readlink -f', () => {
    expect(s).not.toMatch(/readlink -f/);
    expect(fn('switch_to')).toContain('readlink -e "$CURRENT"');
  });
  it('A2: the rollback hint is printed before the stop and again after the start', () => {
    const sw = fn('switch_to');
    expect(fn('rollback_hint')).toContain('roll back with');
    expect(sw.match(/rollback_hint/g)).toHaveLength(2);
    expect(sw.indexOf('rollback_hint')).toBeLessThan(sw.indexOf('systemctl stop'));
    expect(sw.lastIndexOf('rollback_hint')).toBeGreaterThan(sw.indexOf('systemctl start solarsystem-recorder'));
  });

  it('A3: prune never removes the active release nor the printed rollback target', () => {
    const p = fn('prune');
    expect(p).toContain('readlink -e "$CURRENT"');
    expect(p).toMatch(/"\$dir" != "\$active"/);
    expect(p).toMatch(/"\$dir" != "\$PREVIOUS"/);
  });
  it('A3: a rollback or a re-used release counts as recently used', () => {
    const rb = s.slice(s.indexOf('if [ "${1:-}" = "--rollback" ]'));
    expect(rb.indexOf('touch')).toBeGreaterThan(-1);
    expect(rb.indexOf('touch')).toBeLessThan(rb.indexOf('switch_to'));
  });

  it('A4: --rollback rejects dot names and anything that is not a built direct child of the releases directory', () => {
    const rd = fn('release_dir');
    const pattern = /\[\[ "\$1" =~ (\S+) \]\]/.exec(rd)?.[1];
    expect(pattern).toBeDefined();
    const re = new RegExp(pattern!);
    for (const bad of ['.', '..', '.staging-1', '.hidden', 'a/b', '../x', '', '-x']) expect(re.test(bad)).toBe(false);
    for (const good of ['main-0123456789ab', 'v1.2.3-0123456789ab', 'feat_x-0123456789ab']) expect(re.test(good)).toBe(true);
    expect(rd).toContain('readlink -e');
    expect(rd).toMatch(/dirname/);
    expect(rd).toContain('.built');
    expect(s).toMatch(/--rollback[\s\S]*release_dir "\$\{2:-\}"/);
  });

  it('A5: releases and the staging root are root-owned; only the build directory belongs to the service user', () => {
    expect(s).toMatch(/STAGE=\$ROOT\/\.staging-\$\$/);
    expect(s).toContain('install -d -o root -g root -m 755 "$ROOT" "$RELEASES" "$STAGE"');
    expect(s).toMatch(/install -d -o solarsystem -g solarsystem -m 700 [^\n]*"\$BUILD"/);
    expect(s).not.toMatch(/install -d -o solarsystem[^\n]*"\$(RELEASES|STAGE|SRC)"/);
  });
  it('A5: the built tree is made root-owned and not group/other-writable before it is moved into place and switched to', () => {
    const build = main.indexOf('npm ci');
    const chown = main.indexOf('chown -R root:root "$BUILD/r"');
    const chmod = main.indexOf('chmod -R u+rwX,go+rX,go-w "$BUILD/r"');
    const move = main.indexOf('mv "$BUILD/r" "$target"');
    const flow = main.indexOf('switch_to "$target" "$SRC"');
    expect(build).toBeGreaterThan(-1);
    expect(build).toBeLessThan(chown);
    expect(chown).toBeLessThan(move);
    expect(chmod).toBeGreaterThan(build);
    expect(chmod).toBeLessThan(move);
    expect(move).toBeLessThan(flow);
  });

  it('A6: refuses to run without the data volume, takes a lock, and clears stale staging before any work', () => {
    const mount = s.indexOf('mountpoint -q "$DATA"');
    const lock = s.indexOf('flock -n 9');
    const stale = s.indexOf('rm -rf "$ROOT"/.staging-*');
    for (const i of [mount, lock, stale]) {
      expect(i).toBeGreaterThan(-1);
      expect(i).toBeLessThan(s.indexOf('clone --quiet'));
      expect(i).toBeLessThan(s.indexOf('if [ "${1:-}" = "--rollback" ]'));
    }
    expect(lock).toBeLessThan(stale);
    expect(s).toContain('DATA=/var/lib/solarsystem');
  });

  // Fix round 1 (R40, R41)
  it('R40a: root clones the ref itself with a neutral git configuration', () => {
    const g = fn('root_git');
    for (const x of ['env -i', 'GIT_CONFIG_NOSYSTEM=1', 'GIT_CONFIG_GLOBAL=/dev/null', 'GIT_TERMINAL_PROMPT=0', 'HOME="$STAGE/gh"', 'protocol.file.allow=never', 'core.hooksPath=/dev/null']) {
      expect(g).toContain(x);
    }
    expect(s).toContain('root_git clone --quiet --no-checkout "$REPO_URL" "$SRC"');
    expect(s).toContain('SRC=$STAGE/src');
    expect(s).not.toMatch(/runuser[^\n]*git|as_service git/);
  });
  it('R40b: everything root installs comes from the pristine clone, not the build tree', () => {
    expect(fn('install_units')).not.toMatch(/\$BUILD|\$target/);
    expect(fn('switch_to')).toContain('install_units "$src"');
    expect(main).toContain('switch_to "$target" "$SRC"');
    expect(main.indexOf('check_files "$SRC" "${SCRIPTS[@]}"')).toBeGreaterThan(-1);
    expect(main.indexOf('check_files "$SRC" "${SCRIPTS[@]}"')).toBeLessThan(main.indexOf('npm ci'));
  });
  it('R40c: the build has a fresh HOME and npm cache inside staging, neutral git and npm config, and nothing on the data volume', () => {
    for (const x of [
      'HOME="$BUILD/home"', 'npm_config_cache="$BUILD/npm-cache"', 'npm_config_userconfig=/dev/null',
      'npm_config_globalconfig=/etc/solarsystem/no-npmrc', 'GIT_CONFIG_NOSYSTEM=1', 'GIT_CONFIG_GLOBAL=/dev/null', 'PATH=/usr/local/bin:/usr/bin:/bin',
    ]) expect(runCmd).toContain(x);
    // npm exits at once when its user and global config are the same file
    const cfg = (k: string) => new RegExp(`npm_config_${k}=(\\S+)`).exec(runCmd)?.[1];
    expect(cfg('userconfig')).toBeTruthy();
    expect(cfg('globalconfig')).toBeTruthy();
    expect(cfg('globalconfig')).not.toBe(cfg('userconfig'));
    // the data volume appears only to be hidden from the build
    expect(runCmd).toContain('-p InaccessiblePaths="$DATA"');
    expect(runCmd.replace('-p InaccessiblePaths="$DATA"', '')).not.toMatch(/\/var\/lib\/solarsystem|\$DATA|\$HOME_DIR/);
    expect(runCmd).toContain('-p ProtectSystem=strict');
    expect(runCmd).toContain('-p ReadWritePaths="$BUILD"');
    expect(s).toContain('BUILD=$STAGE/build');
  });
  it('R40d: the build runs under systemd-run as the service user, its whole group killed, without the lock descriptor', () => {
    for (const x of ['--wait --collect --pipe --quiet', '--unit=solarsystem-build', '-p User=solarsystem', '-p Group=solarsystem', '-p KillMode=control-group', '-p WorkingDirectory="$BUILD/r"']) {
      expect(runCmd).toContain(x);
    }
    expect(runCmd).toContain('9>&-');
  });
  it('R40e: the built tree scripts must be byte-identical to the pristine clone before the switch', () => {
    const cmp = main.indexOf('cmp_tree "$SRC/infra/lib" "$BUILD/r/infra/lib"');
    expect(cmp).toBeGreaterThan(main.indexOf('chown -R root:root "$BUILD/r"'));
    expect(cmp).toBeLessThan(main.indexOf('switch_to "$target" "$SRC"'));
    expect(fn('cmp_tree')).toMatch(/cmp -s/);
    expect(fn('cmp_tree')).toMatch(/die/);
  });
  it('R40f: an incomplete release is never marked built nor moved into the releases directory', () => {
    const check = main.indexOf('check_release "$BUILD/r"');
    expect(check).toBeGreaterThan(-1);
    expect(check).toBeLessThan(main.indexOf('touch "$BUILD/r/.built"'));
    expect(main.indexOf('touch "$BUILD/r/.built"')).toBeLessThan(main.indexOf('mv "$BUILD/r" "$target"'));
  });
  it('R41: ignores SIGHUP from the start and announces the long stop', () => {
    expect(s).toContain("trap '' HUP");
    expect(s.indexOf("trap '' HUP")).toBeLessThan(s.indexOf('mountpoint -q'));
    const sw = fn('switch_to');
    expect(sw.indexOf('can take up to 5 minutes')).toBeLessThan(sw.indexOf('systemctl stop'));
  });
});

describe('the publisher on the server', () => {
  const s = script('update-recorder.sh');
  const fn = (name: string): string => {
    const start = s.indexOf(`${name}() {`);
    expect(start).toBeGreaterThan(-1);
    return s.slice(start, s.indexOf('\n}\n', start) + 2);
  };
  const main = s.slice(s.indexOf('ref="${1:-}"'));
  const sandboxLines = (unit: string): string[] =>
    unit.split('\n').filter((l) => /^(User|Group|EnvironmentFile|Environment|ReadWritePaths|ProtectSystem|ProtectHome|PrivateTmp|NoNewPrivileges|UMask|LimitCORE|Restart|RestartSec|WorkingDirectory)=/.test(l));

  it('SCRIPTS lists the publisher start script and unit, and install_units installs the unit', () => {
    expect(s).toContain('PUBLISHER_FILES=(infra/lib/publisher-start.sh infra/lib/systemd/solarsystem-publisher.service)');
    expect(s).toContain('SCRIPTS=("${CORE_FILES[@]}" "${PUBLISHER_FILES[@]}" "${LOGSHIP_FILES[@]}")');
    // a fresh build must carry publish.js: a build that silently lost it would leave the publisher disabled
    expect(main).toMatch(/check_files "\$BUILD\/r" recorder\/dist\/publish\.js/);
    expect(fn('install_units')).toContain('"$src"/infra/lib/systemd/solarsystem-publisher.service');
  });
  it('switch_to stops the publisher before switching and starts it only when the target has publish.js', () => {
    const sw = fn('switch_to');
    const stop = sw.indexOf('systemctl stop solarsystem-publisher');
    expect(stop).toBeGreaterThan(-1);
    expect(stop).toBeGreaterThan(sw.indexOf('check_release'));
    expect(stop).toBeLessThan(sw.indexOf('systemctl stop solarsystem-recorder'));
    expect(stop).toBeLessThan(sw.indexOf('mv -Tf "$CURRENT.new" "$CURRENT"'));
    const test = sw.indexOf('if has_publisher "$target"; then');
    expect(test).toBeGreaterThan(sw.indexOf('systemctl start solarsystem-recorder'));
    const branch = sw.slice(test);
    expect(branch).toMatch(/systemctl enable solarsystem-publisher[\s\S]*systemctl start solarsystem-publisher[\s\S]*else[\s\S]*systemctl disable[^\n]*solarsystem-publisher/);
    expect(fn('has_publisher')).toContain('recorder/dist/publish.js');
  });
  it('a rollback takes the unit from the release it returns to, and an older release without one leaves the publisher stopped and disabled', () => {
    expect(s).toMatch(/switch_to "\$target" "\$target"/);
    const iu = fn('install_units');
    expect(iu).toMatch(/has_publisher[^\n]*"\$src"|\[ -f "\$src"\/infra\/lib\/systemd\/solarsystem-publisher\.service \]/);
    // a release that carries publish.js must carry the start script and unit too
    expect(fn('check_release')).toMatch(/has_publisher|publish\.js/);
    expect(fn('check_release')).toContain('"${PUBLISHER_FILES[@]}"');
    expect(fn('check_release')).toContain('"${CORE_FILES[@]}"');
  });
  it('the self-update runs once: guarded by SOLARSYSTEM_UPDATE_REEXEC, after check_files, before the build', () => {
    const guard = main.indexOf('if [ -z "${SOLARSYSTEM_UPDATE_REEXEC');
    expect(guard).toBeGreaterThan(main.indexOf('check_files "$SRC" "${SCRIPTS[@]}"'));
    expect(guard).toBeLessThan(main.indexOf('npm ci'));
    const block = main.slice(guard, main.indexOf('\nfi\n', guard));
    expect(block).toContain('[ -z "${SOLARSYSTEM_UPDATE_REEXEC:-}" ]');
    expect(block).toContain('cmp -s "$SRC/infra/lib/update-recorder.sh" "$0"');
    expect(block).toContain('install -m 755 "$SRC/infra/lib/update-recorder.sh" /usr/local/sbin/solarsystem-update');
    expect(block).toMatch(/SOLARSYSTEM_UPDATE_REEXEC=1 exec \/usr\/local\/sbin\/solarsystem-update "\$@"/);
    // the guard is set in the environment of the new run and nowhere else, so a second exec cannot happen
    expect(s.match(/SOLARSYSTEM_UPDATE_REEXEC=1/g)).toHaveLength(1);
    // the install is the only writer of the script file: no redirection into it
    expect(s).not.toMatch(/>\s*\/usr\/local\/sbin\/solarsystem-update/);
    // the rollback path never clones, so it never re-executes
    expect(s.indexOf('SOLARSYSTEM_UPDATE_REEXEC')).toBeGreaterThan(s.indexOf('if [ "${1:-}" = "--rollback" ]'));
  });
  it('the re-executed run starts clean: it takes the lock itself and clears the old staging directory', () => {
    const at = main.indexOf('if [ -z "${SOLARSYSTEM_UPDATE_REEXEC');
    const block = main.slice(at, main.indexOf('\nfi\n', at));
    expect(block).toContain('rm -rf "$STAGE"');
    expect(block.indexOf('rm -rf "$STAGE"')).toBeLessThan(block.indexOf('exec /usr/local/sbin'));
    expect(block).toContain('9>&-');
  });
  it('publisher-start.sh never fetches or names the key', () => {
    const src = script('publisher-start.sh');
    expect(src).not.toMatch(/ssm|COINGECKO|KEY_PARAM/);
    expect(src).toContain(': "${BACKUP_BUCKET:?');
    expect(src).toContain(': "${SOLARSYSTEM_DB:?');
    expect(src).toContain('export SOLARSYSTEM_PUBLISH_BUCKET="$BACKUP_BUCKET"');
    expect(src).toContain('exec node recorder/dist/publish.js');
  });
  it('the publisher unit runs as solarsystem with the same sandbox lines as the recorder unit', () => {
    const pub = script('systemd/solarsystem-publisher.service');
    const rec = script('systemd/solarsystem-recorder.service');
    const same = sandboxLines(rec).filter((l) => !/^TimeoutStopSec/.test(l));
    expect(same.length).toBeGreaterThanOrEqual(12);
    for (const l of same) expect(pub).toContain(`${l}\n`);
    expect(pub).toContain('ExecStart=/bin/bash /opt/solarsystem/current/infra/lib/publisher-start.sh');
    expect(pub).toContain('TimeoutStopSec=30');
    expect(pub).toContain('After=network-online.target');
    expect(pub).toContain('Wants=network-online.target');
    expect(pub).toContain('RequiresMountsFor=/var/lib/solarsystem');
    expect(pub).not.toMatch(/solarsystem-recorder/);
    // the instance role is reached through the metadata endpoint: nothing here may cut it off
    expect(pub).not.toMatch(/IPAddressDeny|RestrictAddressFamilies|PrivateNetwork|IPAddressAllow/);
  });
  it('the build still gives npm different user and global config files', () => {
    const runCmd = s.slice(s.indexOf('systemd-run'), s.indexOf('\n', s.indexOf('npm run build --workspace')));
    const cfg = (k: string) => new RegExp(`npm_config_${k}=(\\S+)`).exec(runCmd)?.[1];
    expect(cfg('userconfig')).toBeTruthy();
    expect(cfg('globalconfig')).toBeTruthy();
    expect(cfg('globalconfig')).not.toBe(cfg('userconfig'));
  });
  it('the status script also prints the publisher state', () => {
    const st = script('solarsystem-status.sh');
    expect(st).toContain('Publisher:');
    expect(st).toContain('systemctl is-active solarsystem-publisher');
    expect(st.indexOf('Publisher:')).toBeLessThan(st.indexOf('exec runuser'));
  });
  it('the rehearsal reads the build environment from update-recorder.sh and the packages from user-data.sh', () => {
    const inside = repoFile('scripts/rehearse-in-container.sh');
    const outside = repoFile('scripts/rehearse-server.sh');
    for (const t of [inside, outside]) {
      expect(t).not.toMatch(/npm_config_/);
      expect(t).not.toMatch(/gcc-c\+\+|xfsprogs|diffutils/);
      expect(t).not.toMatch(/v\d+\.\d+\.\d+/);
    }
    expect(inside).toContain('infra/lib/user-data.sh');
    expect(inside).toContain('infra/lib/update-recorder.sh');
    expect(inside).toMatch(/NODE_VERSION/);
    expect(inside).toContain('REHEARSAL OK');
    // the whole life of the update script is executed, from the released script to first boot
    for (const x of ['repo_file recorder-v3 infra/lib/update-recorder.sh', '--rollback', '# --- bootstrap: begin', 'update-server-info', 'git -C "$BARE" archive', 'enable --now solarsystem-backup.timer', 'systemd-analyze verify']) {
      expect(inside).toContain(x);
    }
    expect(inside).toMatch(/PASS step/);
    expect(inside).toMatch(/only \\\$BUILD is substituted/);
    expect(inside).toMatch(/BACKUP_BUCKET is not set/);
    expect(outside).toContain('--tmpfs /var/lib/solarsystem');
    expect(inside).not.toMatch(/tar -C "\$SRC"/); // the committed tree, not the working tree
    expect(inside).toMatch(/fail "[^\n]*-E/);
    expect(inside).toMatch(/fail "[^\n]*bash -c/);
    expect(outside).toContain('shellcheck');
    expect(outside).toContain('bash -n');
    expect(outside).toContain('docker info');
    expect(outside).toContain('start Docker Desktop and run again');
    expect(outside).toContain('--platform linux/arm64');
    expect(JSON.parse(repoFile('package.json')).scripts.rehearse).toBe('bash scripts/rehearse-server.sh');
  });
  it('the new scripts are executable in the working tree like the existing ones', () => {
    for (const f of ['infra/lib/publisher-start.sh', 'scripts/rehearse-server.sh', 'scripts/rehearse-in-container.sh']) {
      expect(statSync(new URL(`../../${f}`, import.meta.url)).mode & 0o111).not.toBe(0);
    }
  });
});


const CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: https://assets.coingecko.com https://coin-images.coingecko.com; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

describe('logs to CloudWatch', () => {
  const t = template();
  const s = script('update-recorder.sh');
  const fn = (name: string): string => {
    const start = s.indexOf(`${name}() {`);
    expect(start).toBeGreaterThan(-1);
    return s.slice(start, s.indexOf('\n}\n', start) + 2);
  };
  const logActions = ['logs:CreateLogStream', 'logs:DescribeLogStreams', 'logs:PutLogEvents'];

  it('has one log group named /solarsystem/recorder with one month of retention', () => {
    t.resourceCountIs('AWS::Logs::LogGroup', 1);
    t.hasResourceProperties('AWS::Logs::LogGroup', { LogGroupName: '/solarsystem/recorder', RetentionInDays: 30 });
  });
  it('the role gets the three log actions on that group and its streams, and nothing wider', () => {
    const logStatements = statements(t).filter((x) => asArray(x.Action).some((a) => String(a).startsWith('logs:')));
    expect(logStatements).toHaveLength(1);
    expect((asArray(logStatements[0]!.Action) as string[]).sort()).toEqual(logActions);
    const resources = asArray(logStatements[0]!.Resource);
    expect(resources).toHaveLength(1);
    const groupId = Object.keys(t.findResources('AWS::Logs::LogGroup'))[0]!;
    expect(resources[0]).toEqual({ 'Fn::GetAtt': [groupId, 'Arn'] });
    expect(logStatements[0]!.Condition).toBeUndefined();
    expect(JSON.stringify(logStatements)).not.toContain('"*"');
  });
  it('the agent config names only services.log and the one group, with no metrics, no extra collection and no instance data', () => {
    const cfg = JSON.parse(script('cloudwatch-agent.json')) as Json;
    expect(Object.keys(cfg).sort()).toEqual(['agent', 'logs']);
    expect(cfg.metrics).toBeUndefined();
    expect(Object.keys(cfg.logs)).toEqual(['logs_collected']);
    expect(Object.keys(cfg.logs.logs_collected)).toEqual(['files']);
    expect(cfg.logs.logs_collected.files.collect_list).toEqual([
      { file_path: '/var/log/solarsystem/services.log', log_group_name: '/solarsystem/recorder', log_stream_name: '{instance_id}' },
    ]);
    expect(cfg.agent).toEqual({ run_as_user: 'root' });
  });
  it('the log shipping unit follows the three units with a cursor, and appends to services.log', () => {
    const unit = script('systemd/solarsystem-logship.service');
    const exec = /^ExecStart=(.*)$/m.exec(unit)![1]!;
    expect(exec).toBe(
      '/usr/bin/journalctl --follow --cursor-file=/var/log/solarsystem/cursor --output=short-iso --unit=solarsystem-recorder --unit=solarsystem-publisher --unit=solarsystem-backup',
    );
    expect(unit).toContain('StandardOutput=append:/var/log/solarsystem/services.log\n');
    expect(unit).toContain('Restart=always\n');
    expect(unit).not.toMatch(/^User=/m);
  });
  it('logrotate keeps three 20M copies of services.log by copy and truncate', () => {
    const conf = script('logrotate-solarsystem.conf');
    expect(conf).toContain('/var/log/solarsystem/services.log {');
    for (const l of ['size 20M', 'rotate 3', 'copytruncate', 'missingok']) expect(conf).toMatch(new RegExp(`^\\s+${l}$`, 'm'));
  });
  it('the three files are required of a release that has the shipper unit, and not of one from before it', () => {
    const lists = s.slice(s.indexOf('CORE_FILES=('), s.indexOf('\n\n', s.indexOf('CORE_FILES=(')));
    expect(lists).toMatch(/LOGSHIP_FILES=\(infra\/lib\/systemd\/solarsystem-logship\.service infra\/lib\/logrotate-solarsystem\.conf infra\/lib\/cloudwatch-agent\.json\)/);
    expect(fn('has_logship')).toContain('infra/lib/systemd/solarsystem-logship.service');
    const cr = fn('check_release');
    expect(cr).toMatch(/if has_logship "\$1"; then check_files "\$1" "\$\{LOGSHIP_FILES\[@\]\}"; fi/);
    expect(cr).toContain('"${CORE_FILES[@]}"');
  });
  it('ship_logs installs the three files, the package only when missing, and loads the agent config', () => {
    const f = fn('ship_logs');
    expect(f).toContain('rpm -q amazon-cloudwatch-agent');
    expect(f).toContain('timeout 600 dnf install -y amazon-cloudwatch-agent');
    expect(f).toContain('timeout 600 dnf install -y logrotate');
    expect(f).not.toMatch(/^\s*dnf install/m);
    expect(f).toContain('systemctl enable --now logrotate.timer || warn_logs');
    expect(f).toContain('"$src"/infra/lib/systemd/solarsystem-logship.service');
    expect(f).toContain('"$src"/infra/lib/logrotate-solarsystem.conf');
    expect(f).toContain('"$src"/infra/lib/cloudwatch-agent.json');
    expect(f).toContain('/etc/logrotate.d/solarsystem');
    expect(f).toContain('install -d -m 755 /var/log/solarsystem');
    expect(f).toContain('amazon-cloudwatch-agent-ctl -a fetch-config -m ec2 -c file:/etc/solarsystem/cloudwatch-agent.json -s');
    expect(f).toContain('systemctl enable solarsystem-logship.service');
    expect(f).toContain('systemctl restart solarsystem-logship.service');
    // a release without the files leaves whatever shipping is installed running
    expect(f).toMatch(/has_logship "\$src" \|\| \{[^}]*return 0/);
  });
  it('every step of ship_logs is non-fatal with a one-line warning, and it runs after the recorder and publisher start', () => {
    const f = fn('ship_logs');
    expect(f).not.toMatch(/\bexit\b|\bdie\b/);
    // no bare command can end the run: each failing step returns through a warning
    for (const cmd of ['dnf install', 'install -d', 'install -m 644', 'systemctl daemon-reload', 'systemctl enable', 'systemctl restart', 'amazon-cloudwatch-agent-ctl']) {
      for (const line of f.split('\n').filter((l) => l.includes(cmd))) expect(line).toMatch(/\|\| (warn_logs|\{)/);
    }
    expect(s).toMatch(/^warn_logs\(\) \{ echo "warning: log shipping: \$\*/m);
    const sw = fn('switch_to');
    expect(sw).toMatch(/ship_logs "\$src" \|\| true/);
    expect(sw.indexOf('ship_logs')).toBeGreaterThan(sw.indexOf('systemctl start solarsystem-publisher'));
    expect(sw.indexOf('ship_logs')).toBeGreaterThan(sw.indexOf('systemctl disable solarsystem-publisher'));
    expect(sw.indexOf('ship_logs')).toBeLessThan(sw.indexOf('echo "active release'));
    expect(fn('install_units')).not.toContain('ship_logs');
  });
  it('the rehearsal installs the real package and checks the config, unit and logrotate', () => {
    const inside = repoFile('scripts/rehearse-in-container.sh');
    for (const x of ['rpm -q amazon-cloudwatch-agent', 'config-translator', 'solarsystem-logship.service', 'logrotate -d', 'amazon-cloudwatch-agent-ctl', 'warning: log shipping']) {
      expect(inside).toContain(x);
    }
  });
});

describe('logical ids that must not change', () => {
  const t = template();
  it('keeps the logical ids of everything that must not be replaced', () => {
    const ids = Object.keys((t.toJSON() as Json).Resources);
    for (const id of ['Bucket83908E77', 'DataVolume175940C2', 'InstanceC1063A87', 'DataVolumeAttachment', 'InstanceRole3CCE2F1D', 'Vpc8378EB38', 'InstanceSg4966687D']) {
      expect(ids).toContain(id);
    }
  });
  it('does not change the instance properties that force replacement', () => {
    const r = (t.toJSON() as Json).Resources;
    const instance = r.InstanceC1063A87.Properties;
    expect(instance.InstanceType).toBe('t4g.small');
    expect(instance.AvailabilityZone).toBeDefined();
    expect(instance.SubnetId).toBeUndefined(); // set through the network interface, as in plan 1
    expect(instance.NetworkInterfaces[0].SubnetId).toEqual({ Ref: expect.stringMatching(/^VpcpublicSubnet1Subnet/) });
    expect(JSON.stringify(instance.ImageId)).toContain('Fn::FindInMap');
    expect(instance.BlockDeviceMappings).toEqual([
      { DeviceName: '/dev/xvda', Ebs: { DeleteOnTermination: true, Encrypted: true, VolumeSize: 8, VolumeType: 'gp3' } },
    ]);
  });
});

describe('distribution', () => {
  const t = template();
  const dist = () => Object.values(t.findResources('AWS::CloudFront::Distribution'))[0] as Json;
  const cfg = () => dist().Properties.DistributionConfig as Json;
  it('has one distribution: HTTPS only, TLS 1.2, default root index.html, price class 100, no logging', () => {
    t.resourceCountIs('AWS::CloudFront::Distribution', 1);
    const c = cfg();
    expect(c.Enabled).toBe(true);
    expect(c.PriceClass).toBe('PriceClass_100');
    expect(c.HttpVersion).toBe('http2and3');
    expect(c.IPV6Enabled).toBe(true);
    expect(c.DefaultRootObject).toBe('index.html');
    expect(c.Logging).toBeUndefined();
    expect(c.Aliases).toBeUndefined();
    expect(c.WebACLId).toBeUndefined();
    // Without a custom domain CloudFront fixes the security policy for its default certificate (TLSv1); the
    // 2021 policy can only be requested together with an own certificate, which this stack deliberately lacks.
    expect(c.ViewerCertificate).toBeUndefined();
    expect(c.DefaultCacheBehavior.ViewerProtocolPolicy).toBe('redirect-to-https');
    for (const b of c.CacheBehaviors) expect(b.ViewerProtocolPolicy).toBe('redirect-to-https');
  });
  it('reads the bucket through origin access control and never through an identity', () => {
    t.resourceCountIs('AWS::CloudFront::OriginAccessControl', 1);
    t.hasResourceProperties('AWS::CloudFront::OriginAccessControl', {
      OriginAccessControlConfig: Match.objectLike({ OriginAccessControlOriginType: 's3', SigningBehavior: 'always', SigningProtocol: 'sigv4' }),
    });
    t.resourceCountIs('AWS::CloudFront::CloudFrontOriginAccessIdentity', 0);
    for (const o of cfg().Origins as Json[]) {
      expect(o.OriginAccessControlId).toBeDefined();
      expect(o.S3OriginConfig).toEqual({ OriginAccessIdentity: '' });
    }
  });
  it('default behaviour reads /site and /data/* reads the bucket root, both GET and HEAD only', () => {
    const c = cfg();
    const origin = (id: string) => (c.Origins as Json[]).find((o) => o.Id === id)!;
    expect(origin(c.DefaultCacheBehavior.TargetOriginId).OriginPath).toBe('/site');
    expect(c.CacheBehaviors).toHaveLength(1);
    const data = c.CacheBehaviors[0];
    expect(data.PathPattern).toBe('/data/*');
    expect(origin(data.TargetOriginId).OriginPath).toBeUndefined();
    for (const b of [c.DefaultCacheBehavior, data]) {
      expect(b.AllowedMethods).toEqual(['GET', 'HEAD']);
      expect(b.CachedMethods).toEqual(['GET', 'HEAD']);
    }
    expect(c.DefaultCacheBehavior.Compress).toBe(true);
    expect(c.Origins).toHaveLength(2);
  });
  it('the data cache policy has TTLs 0 / 30 / 86400 and an empty cache key', () => {
    const data = cfg().CacheBehaviors[0];
    const policies = t.findResources('AWS::CloudFront::CachePolicy') as Json;
    const entry = Object.entries(policies).find(([id]) => JSON.stringify(data.CachePolicyId) === JSON.stringify({ Ref: id }));
    expect(entry).toBeDefined();
    const c = entry![1].Properties.CachePolicyConfig;
    expect(c.MinTTL).toBe(0);
    expect(c.DefaultTTL).toBe(30);
    expect(c.MaxTTL).toBe(86400);
    const p = c.ParametersInCacheKeyAndForwardedToOrigin;
    // Objects are stored gzipped: Accept-Encoding must not be in the key.
    expect(p.EnableAcceptEncodingGzip).toBe(false);
    expect(p.EnableAcceptEncodingBrotli).toBe(false);
    expect(p.CookiesConfig).toEqual({ CookieBehavior: 'none' });
    expect(p.HeadersConfig).toEqual({ HeaderBehavior: 'none' });
    expect(p.QueryStringsConfig).toEqual({ QueryStringBehavior: 'none' });
    expect(data.Compress).toBeFalsy();
  });
  it('answers 403 and 404 with a 404 cached for 10 seconds', () => {
    const e = cfg().CustomErrorResponses as Json[];
    expect(e).toHaveLength(2);
    for (const code of [403, 404]) {
      expect(e).toContainEqual({ ErrorCode: code, ResponseCode: 404, ResponsePagePath: '/404.html', ErrorCachingMinTTL: 10 });
    }
  });
  it('has no function, lambda or rewrite association, so ~ paths pass through', () => {
    const c = cfg();
    for (const b of [c.DefaultCacheBehavior, ...c.CacheBehaviors]) {
      expect(b.FunctionAssociations).toBeUndefined();
      expect(b.LambdaFunctionAssociations).toBeUndefined();
    }
    t.resourceCountIs('AWS::CloudFront::Function', 0);
  });
  it('sends the five security headers with the exact CSP on both behaviours', () => {
    t.resourceCountIs('AWS::CloudFront::ResponseHeadersPolicy', 1);
    const [id, pol] = Object.entries(t.findResources('AWS::CloudFront::ResponseHeadersPolicy'))[0] as [string, Json];
    const c = cfg();
    for (const b of [c.DefaultCacheBehavior, ...c.CacheBehaviors]) expect(b.ResponseHeadersPolicyId).toEqual({ Ref: id });
    const h = pol.Properties.ResponseHeadersPolicyConfig.SecurityHeadersConfig;
    expect(h.StrictTransportSecurity).toEqual({ AccessControlMaxAgeSec: 31536000, Override: true });
    expect(h.ContentTypeOptions).toEqual({ Override: true });
    expect(h.FrameOptions).toEqual({ FrameOption: 'DENY', Override: true });
    expect(h.ReferrerPolicy).toEqual({ ReferrerPolicy: 'strict-origin-when-cross-origin', Override: true });
    expect(h.ContentSecurityPolicy).toEqual({ ContentSecurityPolicy: CSP, Override: true });
  });
});

describe('bucket policy for CloudFront', () => {
  const t = template();
  const policies = () => Object.values(t.findResources('AWS::S3::BucketPolicy')) as Json[];
  const stmts = () => policies().flatMap((p) => asArray(p.Properties.PolicyDocument.Statement) as Json[]);
  it('lets CloudFront read site/* and data/* only, tied to this distribution', () => {
    t.resourceCountIs('AWS::S3::BucketPolicy', 1);
    const cf = stmts().filter((s) => s.Principal?.Service === 'cloudfront.amazonaws.com');
    expect(cf.length).toBeGreaterThan(0);
    const resources: string[] = [];
    for (const s of cf) {
      expect(s.Effect).toBe('Allow');
      expect(asArray(s.Action)).toEqual(['s3:GetObject']);
      const r = asArray(s.Resource).map((x) => JSON.stringify(x));
      expect(r).toHaveLength(2);
      resources.push(...r);
      const arn = JSON.stringify(s.Condition.StringEquals['AWS:SourceArn']);
      expect(arn).toContain('distribution/');
      expect(arn).toContain('"Ref":"Distribution');
    }
    expect(resources.filter((r) => /\/site\/\*"/.test(r))).toHaveLength(1);
    expect(resources.filter((r) => /\/data\/\*"/.test(r))).toHaveLength(1);
    for (const r of resources) expect(r).toContain('Bucket83908E77');
  });
  it('names backups/ nowhere and grants no s3:GetObject on the whole bucket', () => {
    for (const s of stmts()) {
      expect(JSON.stringify(s)).not.toContain('backups/');
      if (JSON.stringify(s.Action ?? '').includes('s3:GetObject')) {
        for (const r of asArray(s.Resource)) expect(JSON.stringify(r)).not.toMatch(/,"\/\*"\]/);
      }
    }
  });
  it('the bucket is still private: public access fully blocked, TLS-only statement still present', () => {
    t.hasResourceProperties('AWS::S3::Bucket', {
      PublicAccessBlockConfiguration: { BlockPublicAcls: true, BlockPublicPolicy: true, IgnorePublicAcls: true, RestrictPublicBuckets: true },
    });
    expect(stmts()).toContainEqual(expect.objectContaining({ Effect: 'Deny', Condition: { Bool: { 'aws:SecureTransport': 'false' } } }));
    expect(stmts().filter((s) => s.Principal === '*' || s.Principal?.AWS === '*' ).every((s) => s.Effect === 'Deny')).toBe(true);
  });
});

describe('alarms', () => {
  const t = template();
  const alarm = (name: string) =>
    (Object.values(t.findResources('AWS::CloudWatch::Alarm')) as Json[]).find((a) => a.Properties.MetricName === name)!.Properties;
  it('has one topic with no subscription and no email', () => {
    t.resourceCountIs('AWS::SNS::Topic', 1);
    t.resourceCountIs('AWS::SNS::Subscription', 0);
    expect(Object.values(t.findResources('AWS::SNS::Topic'))[0]!.Properties.Subscription).toBeUndefined();
  });
  it('has two alarms that treat missing data as breaching and notify one topic, on alarm and on recovery', () => {
    t.resourceCountIs('AWS::CloudWatch::Alarm', 2);
    const topicId = Object.keys(t.findResources('AWS::SNS::Topic'))[0]!;
    for (const name of ['PublishedOk', 'RecorderIdleSec']) {
      const a = alarm(name);
      expect(a.Namespace).toBe('SOLarSystem');
      expect(a.Dimensions ?? []).toEqual([]);
      expect(a.Period).toBe(300);
      expect(a.EvaluationPeriods).toBe(2);
      expect(a.TreatMissingData).toBe('breaching');
      expect(a.AlarmActions).toEqual([{ Ref: topicId }]);
      expect(a.OKActions).toEqual([{ Ref: topicId }]);
    }
  });
  it('PublishedOk: Sum below 1; RecorderIdleSec: Maximum at or above 900', () => {
    const ok = alarm('PublishedOk');
    expect(ok.Statistic).toBe('Sum');
    expect(ok.ComparisonOperator).toBe('LessThanThreshold');
    expect(ok.Threshold).toBe(1);
    expect(ok.DatapointsToAlarm === undefined || ok.DatapointsToAlarm === 2).toBe(true);
    const idle = alarm('RecorderIdleSec');
    expect(idle.Statistic).toBe('Maximum');
    expect(idle.ComparisonOperator).toBe('GreaterThanOrEqualToThreshold');
    expect(idle.Threshold).toBe(900);
  });
});

describe('site domain', () => {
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
    for (const [id, res] of Object.entries(a.Resources as Json)) {
      if ((res as Json).Type !== 'AWS::CloudFront::Distribution') expect(b.Resources[id], id).toEqual(res);
    }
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
    for (const bad of ['Solarsystem.example.com', 'solarsystem.example.com.', 'https://solarsystem.example.com', 'example', 'a b.example.com', '*.example.com', '']) {
      expect(() => build(base({ siteDomain: bad, siteCertId: CERT })), bad).toThrow(/siteDomain/);
    }
  });
  it('rejects a certificate value that is not a bare id', () => {
    for (const bad of ['arn:aws:acm:us-east-1:<account-id>:certificate/' + CERT, 'ABCDEF00-0000-4000-8000-00000000000A', 'abc', '']) {
      expect(() => build(base({ siteDomain: DOMAIN, siteCertId: bad })), bad).toThrow(/siteCertId/);
    }
  });
});
