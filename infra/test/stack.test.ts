import { readFileSync } from 'node:fs';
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
const SCRIPTS = ['user-data.sh', 'recorder-start.sh', 'backup.sh'];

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
  it('has the four lifecycle rules', () => {
    const b = Object.values(t.findResources('AWS::S3::Bucket'))[0] as Json;
    const rules = b.Properties.LifecycleConfiguration.Rules as Json[];
    expect(rules).toHaveLength(4);
    expect(rules).toContainEqual(expect.objectContaining({ Prefix: 'backups/', ExpirationInDays: 14, Status: 'Enabled' }));
    expect(rules).toContainEqual(expect.objectContaining({ NoncurrentVersionExpiration: { NoncurrentDays: 14 } }));
    expect(rules).toContainEqual(expect.objectContaining({ ExpiredObjectDeleteMarker: true }));
    expect(rules).toContainEqual(expect.objectContaining({ AbortIncompleteMultipartUpload: { DaysAfterInitiation: 1 } }));
    // data/ never expires: the only rule with ExpirationInDays is the backups/ one.
    expect(rules.filter((r) => r.ExpirationInDays !== undefined)).toHaveLength(1);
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
  it('allows exactly the agent actions, ssm:GetParameter, kms:Decrypt and s3:PutObject', () => {
    expect(allActions().sort()).toEqual([...AGENT_ACTIONS, 'kms:Decrypt', 's3:PutObject', 'ssm:GetParameter'].sort());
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
  it('outputs BucketName and InstanceId', () => {
    const outputs = t.toJSON().Outputs as Json;
    expect(Object.keys(outputs).sort()).toEqual(['BucketName', 'InstanceId']);
  });
  it('is deterministic: two syntheses with the same context are identical', () => {
    expect(JSON.stringify(template().toJSON())).toBe(JSON.stringify(template().toJSON()));
  });
  it('carries the validated ref and url, and the update script, into the user data', () => {
    const text = userDataText(t);
    expect(text).toContain("RECORDER_REF='main'");
    expect(text).toContain('github.com/NimoDreams/SOLarSystem.git');
    expect(text).toContain('/usr/local/sbin/solarsystem-update');
    expect(text).toContain('SOLARSYSTEM_UPDATE_EOF');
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
  it('first boot installs through the update script', () => {
    expect(script('user-data.sh')).toContain('/usr/local/sbin/solarsystem-update "$RECORDER_REF"');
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
    expect(s).toContain('recorder/dist/status.js');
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
    const clone = s.indexOf('git clone');
    const build = s.indexOf('npm ci');
    const flow = s.indexOf('switch_to "$target"\nprune');
    expect(validate).toBeLessThan(clone);
    expect(clone).toBeLessThan(build);
    expect(build).toBeLessThan(flow);
    // The service is stopped only inside switch_to, which the main flow calls after the build.
    expect(s.match(/systemctl stop/g)).toHaveLength(1);
    expect(s.indexOf('systemctl stop')).toBeLessThan(build);
    expect(s.indexOf('systemctl stop')).toBeGreaterThan(s.indexOf('switch_to() {'));
    expect(s.indexOf('switch_to() {') + s.slice(s.indexOf('switch_to() {')).indexOf('}\n')).toBeLessThan(build);
    expect(s).toContain('--workspace shared --workspace recorder');
    expect(s).toContain('npm_config_cache="$HOME_DIR/.npm"');
    expect(s).toContain('KEEP=3');
  });
});
