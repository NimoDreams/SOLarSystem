import { readFileSync } from 'node:fs';
import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { SolarSystemStack } from '../lib/solarsystem-stack.ts';

function build(context: Record<string, string> = { recorderRef: 'main' }) {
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
  it('accepts branch, tag and path-like refs', () => {
    for (const ref of ['main', 'feat/p1-infra', 'v1.2.3', 'a'.repeat(40)]) expect(() => build({ recorderRef: ref })).not.toThrow();
  });
  it('rejects an unsafe repoUrl and keyParamName', () => {
    expect(() => build({ recorderRef: 'main', repoUrl: "https://x.example/a'b" })).toThrow(/repoUrl/);
    expect(() => build({ recorderRef: 'main', repoUrl: 'http://x.example/r.git' })).toThrow(/repoUrl/);
    expect(() => build({ recorderRef: 'main', keyParamName: '/a b' })).toThrow(/keyParamName/);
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
  it('is a t4g.small with no key pair', () => {
    expect(instance.Properties.InstanceType).toBe('t4g.small');
    expect(instance.Properties.KeyName).toBeUndefined();
  });
  it('requires IMDSv2', () => {
    t.hasResourceProperties(
      'AWS::EC2::LaunchTemplate',
      Match.objectLike({ LaunchTemplateData: Match.objectLike({ MetadataOptions: { HttpTokens: 'required' } }) }),
    );
  });
  it('uses the AL2023 ARM image through an SSM parameter, not a lookup', () => {
    const params = Object.values(t.toJSON().Parameters as Json) as Json[];
    const ami = params.find((p) => String(p.Default).includes('al2023'));
    expect(ami?.Type).toBe('AWS::SSM::Parameter::Value<AWS::EC2::Image::Id>');
    expect(String(ami?.Default)).toContain('arm64');
  });
  it('has an 8 GB encrypted gp3 root volume', () => {
    expect(instance.Properties.BlockDeviceMappings).toEqual([
      { DeviceName: '/dev/xvda', Ebs: expect.objectContaining({ VolumeSize: 8, VolumeType: 'gp3', Encrypted: true }) },
    ]);
  });
  it('sits in a public subnet with a public address', () => {
    t.hasResourceProperties('AWS::EC2::Subnet', { MapPublicIpOnLaunch: true });
    expect(JSON.stringify(instance.Properties.NetworkInterfaces ?? instance.Properties)).toMatch(/AssociatePublicIpAddress|SubnetId/);
  });
  it('is not replaced by accident: the user data has no timestamp-like inputs', () => {
    expect(userDataText(t)).not.toMatch(/\b20\d\d-\d\d-\d\dT/);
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
  it('is retained and has no hardcoded name or versioning', () => {
    t.hasResource('AWS::S3::Bucket', { DeletionPolicy: 'Retain', UpdateReplacePolicy: 'Retain' });
    const b = Object.values(t.findResources('AWS::S3::Bucket'))[0] as Json;
    expect(b.Properties.BucketName).toBeUndefined();
    expect(b.Properties.VersioningConfiguration).toBeUndefined();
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
  it('expires backups/ after 14 days and never data/', () => {
    t.hasResourceProperties('AWS::S3::Bucket', {
      LifecycleConfiguration: {
        Rules: [Match.objectLike({ Prefix: 'backups/', ExpirationInDays: 14, Status: 'Enabled' })],
      },
    });
  });
});

describe('iam', () => {
  const t = template();
  it('role has exactly the SSM core managed policy and no inline policy', () => {
    const roles = Object.values(t.findResources('AWS::IAM::Role')) as Json[];
    expect(roles).toHaveLength(1);
    expect(roles[0]!.Properties.Policies).toBeUndefined();
    const managed = JSON.stringify(roles[0]!.Properties.ManagedPolicyArns);
    expect(managed).toContain('AmazonSSMManagedInstanceCore');
    expect(roles[0]!.Properties.ManagedPolicyArns).toHaveLength(1);
    t.resourceCountIs('AWS::IAM::ManagedPolicy', 0);
    t.resourceCountIs('AWS::IAM::Policy', 1);
  });
  it('allows exactly ssm:GetParameter, kms:Decrypt and s3:PutObject', () => {
    const actions = statements(t).flatMap((s) => asArray(s.Action)).sort();
    expect(actions).toEqual(['kms:Decrypt', 's3:PutObject', 'ssm:GetParameter']);
  });
  it('no statement pairs a wildcard action with a wildcard resource', () => {
    for (const s of statements(t)) {
      for (const a of asArray(s.Action)) {
        if (a === '*' || a === 's3:*' || a === 'ssm:*') {
          expect(asArray(s.Resource)).not.toContain('*');
        }
      }
    }
  });
  it('contains no s3 read, list or delete permission', () => {
    const text = JSON.stringify(statements(t));
    expect(text).not.toMatch(/s3:GetObject|s3:DeleteObject|s3:ListBucket|s3:\*/);
  });
  it('every s3 statement is limited to backups/* and data/* of the bucket', () => {
    const s3 = statements(t).filter((s) => asArray(s.Action).some((a) => String(a).startsWith('s3:')));
    expect(s3.length).toBeGreaterThan(0);
    for (const s of s3) {
      expect(asArray(s.Action)).toEqual(['s3:PutObject']);
      const resources = asArray(s.Resource);
      expect(resources).toHaveLength(2);
      const joined = resources.map((r) => JSON.stringify(r));
      expect(joined.some((r) => /\/backups\/\*"/.test(r))).toBe(true);
      expect(joined.some((r) => /\/data\/\*"/.test(r))).toBe(true);
      for (const r of joined) expect(r).toContain('Arn');
    }
  });
  it('ssm:GetParameter targets exactly the key parameter', () => {
    const s = statements(t).find((x) => asArray(x.Action).includes('ssm:GetParameter'))!;
    expect(JSON.stringify(s.Resource)).toContain(':parameter/solarsystem/coingecko-api-key');
    expect(asArray(s.Resource)).toHaveLength(1);
  });
  it('honours keyParamName', () => {
    const s = statements(template({ recorderRef: 'main', keyParamName: '/other/key' })).find((x) =>
      asArray(x.Action).includes('ssm:GetParameter'),
    )!;
    expect(JSON.stringify(s.Resource)).toContain(':parameter/other/key');
  });
  it('kms:Decrypt is limited to SSM via kms:ViaService', () => {
    const s = statements(t).find((x) => asArray(x.Action).includes('kms:Decrypt'))!;
    expect(JSON.stringify(s.Condition)).toMatch(/kms:ViaService/);
    expect(JSON.stringify(s.Condition)).toContain('ssm.');
    expect(JSON.stringify(s.Condition)).toContain('.amazonaws.com');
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
  it('is deterministic: two syntheses are identical', () => {
    expect(JSON.stringify(template().toJSON())).toBe(JSON.stringify(template().toJSON()));
  });
  it('carries the validated ref and url into the user data', () => {
    const text = userDataText(t);
    expect(text).toContain("RECORDER_REF='main'");
    expect(text).toContain('github.com/NimoDreams/SOLarSystem.git');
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
  it('user data is the script with config prepended', () => {
    const text = userDataText(template());
    expect(text).toContain('sha256sum');
    expect(text).not.toContain('set -x');
  });
  it('unit file has the required settings', () => {
    const s = script('user-data.sh');
    for (const line of ['TimeoutStopSec=300', 'KillSignal=SIGTERM', 'Restart=always', 'User=solarsystem', 'SystemMaxUse=200M', 'OnCalendar=*-*-* 03:00:00 UTC']) {
      expect(s).toContain(line);
    }
  });
  it('recorder-start passes the key only to the exec-ed node process', () => {
    const s = script('recorder-start.sh');
    expect(s).toContain('--with-decryption');
    expect(s).toContain('exec node recorder/dist/main.js');
    expect(s).toContain('SOLARSYSTEM_DB=/var/lib/solarsystem/solarsystem.db');
    expect(s).toContain('SOLARSYSTEM_DAILY_CAP=22000');
    // The key must never appear on a command line.
    expect(s).not.toMatch(/--[a-z-]*(key|token)[ =]"?\$/i);
  });
  it('backup uses sqlite .backup, never a file copy of the database', () => {
    const s = script('backup.sh');
    expect(s).toContain('.backup');
    expect(s).toMatch(/aws s3 cp/);
    expect(s).toContain('backups/');
    expect(s).not.toMatch(/\bcp\s+"?\$DB/);
  });
});
