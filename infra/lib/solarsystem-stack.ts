import { readFileSync } from 'node:fs';
import { Arn, ArnFormat, Aws, CfnOutput, Duration, RemovalPolicy, Size, Stack, Tags } from 'aws-cdk-lib';
import type { StackProps } from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as s3 from 'aws-cdk-lib/aws-s3';
import type { Construct } from 'constructs';

const DEFAULT_REPO_URL = 'https://github.com/NimoDreams/SOLarSystem.git';
const DEFAULT_KEY_PARAM = '/solarsystem/coingecko-api-key';

// These values end up inside a shell script, so they are checked against a
// strict allow-list at synth time. Nothing else can reach the script.
const REF_PATTERN = /^[A-Za-z0-9._/-]+$/;
const URL_PATTERN = /^https:\/\/[A-Za-z0-9.-]+\/[A-Za-z0-9._~/-]+$/;
const AMI_PATTERN = /^ami-[0-9a-f]{8,17}$/;
const PARAM_PATTERN = /^[A-Za-z0-9_.\-/]+$/;

const readScript = (name: string): string => readFileSync(new URL(`./${name}`, import.meta.url), 'utf8');

function context(stack: Stack, key: string): string | undefined {
  const v = stack.node.tryGetContext(key) as unknown;
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v !== 'string') throw new Error(`context value ${key} must be a string`);
  return v;
}

export class SolarSystemStack extends Stack {
  constructor(scope: Construct, id: string, props: StackProps = {}) {
    super(scope, id, props);

    const recorderRef = context(this, 'recorderRef');
    if (!recorderRef) {
      throw new Error('Missing context value recorderRef: pass -c recorderRef=<git branch, tag or commit to run>');
    }
    if (!REF_PATTERN.test(recorderRef) || recorderRef.startsWith('-') || recorderRef.includes('..')) {
      throw new Error('Invalid recorderRef: only letters, digits, . _ / - are allowed, and it cannot start with - or contain ..');
    }
    const amiId = context(this, 'amiId');
    if (!amiId) {
      throw new Error(
        'Missing context value amiId: look up the current Amazon Linux 2023 arm64 image once ' +
          '(public parameter /aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-arm64 in us-east-1), ' +
          'then pass it with -c amiId=ami-... and keep it the same on every later deploy.',
      );
    }
    if (!AMI_PATTERN.test(amiId)) throw new Error('Invalid amiId: expected an image id like ami-0123456789abcdef0');
    const repoUrl = context(this, 'repoUrl') ?? DEFAULT_REPO_URL;
    if (!URL_PATTERN.test(repoUrl)) throw new Error('Invalid repoUrl: expected a plain https:// clone URL');
    const keyParamName = context(this, 'keyParamName') ?? DEFAULT_KEY_PARAM;
    if (!PARAM_PATTERN.test(keyParamName)) throw new Error('Invalid keyParamName: only letters, digits, . _ / - are allowed');

    // Storage: private, encrypted, TLS only, kept when the stack is deleted.
    const bucket = new s3.Bucket(this, 'Bucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      // Versioning protects the retained backups from being overwritten by a role that can only PutObject.
      versioned: true,
      removalPolicy: RemovalPolicy.RETAIN,
      lifecycleRules: [
        { id: 'expire-backups', prefix: 'backups/', expiration: Duration.days(14) },
        { id: 'expire-noncurrent', noncurrentVersionExpiration: Duration.days(14) },
        { id: 'remove-expired-delete-markers', expiredObjectDeleteMarker: true },
        { id: 'abort-incomplete-uploads', abortIncompleteMultipartUploadAfter: Duration.days(1) },
      ],
    });

    // Network: one public subnet, no NAT. Inbound is closed by the security group.
    const vpc = new ec2.Vpc(this, 'Vpc', {
      maxAzs: 1,
      natGateways: 0,
      subnetConfiguration: [{ name: 'public', subnetType: ec2.SubnetType.PUBLIC, cidrMask: 24, mapPublicIpOnLaunch: true }],
    });
    const sg = new ec2.SecurityGroup(this, 'InstanceSg', {
      vpc,
      description: 'Recorder: no inbound, outbound HTTPS only',
      allowAllOutbound: false,
    });
    sg.addEgressRule(ec2.Peer.anyIpv4(), ec2.Port.tcp(443), 'HTTPS to the API, nodejs.org and AWS endpoints');

    // Role: exactly what the recorder and the backup need. The managed SSM core policy
    // is not used: it also grants ssm:GetParameter(s) on every parameter in the account.
    const role = new iam.Role(this, 'InstanceRole', { assumedBy: new iam.ServicePrincipal('ec2.amazonaws.com') });
    // What the SSM agent needs for instance registration and Session Manager; these services need Resource *.
    role.addToPolicy(
      new iam.PolicyStatement({
        actions: [
          'ssm:UpdateInstanceInformation',
          'ssm:ListAssociations',
          'ssm:ListInstanceAssociations',
          'ssm:DescribeAssociation',
          'ssm:UpdateAssociationStatus',
          'ssm:UpdateInstanceAssociationStatus',
          'ssm:GetDocument',
          'ssm:DescribeDocument',
          'ssm:GetManifest',
          'ssm:PutInventory',
          'ssm:PutComplianceItems',
          'ssm:PutConfigurePackageResult',
          'ssm:GetDeployablePatchSnapshotForInstance',
          'ssmmessages:CreateControlChannel',
          'ssmmessages:CreateDataChannel',
          'ssmmessages:OpenControlChannel',
          'ssmmessages:OpenDataChannel',
          'ec2messages:AcknowledgeMessage',
          'ec2messages:DeleteMessage',
          'ec2messages:FailMessage',
          'ec2messages:GetEndpoint',
          'ec2messages:GetMessages',
          'ec2messages:SendReply',
        ],
        resources: ['*'],
      }),
    );
    const keyParamArn = Arn.format(
      { service: 'ssm', resource: 'parameter', resourceName: keyParamName.replace(/^\/+/, ''), arnFormat: ArnFormat.SLASH_RESOURCE_NAME },
      this,
    );
    role.addToPolicy(new iam.PolicyStatement({ actions: ['ssm:GetParameter'], resources: [keyParamArn] }));
    // The parameter's own KMS key is not known here, so the key is open but only through SSM and only for this parameter.
    role.addToPolicy(
      new iam.PolicyStatement({
        actions: ['kms:Decrypt'],
        resources: ['*'],
        conditions: {
          StringEquals: {
            'kms:ViaService': `ssm.${Aws.REGION}.amazonaws.com`,
            'kms:EncryptionContext:PARAMETER_ARN': keyParamArn,
          },
        },
      }),
    );
    role.addToPolicy(
      new iam.PolicyStatement({
        actions: ['s3:PutObject'],
        resources: [bucket.arnForObjects('backups/*'), bucket.arnForObjects('data/*')],
      }),
    );

    // Data volume: separate, encrypted, retained, so replacing the instance keeps the history.
    const dataVolume = new ec2.Volume(this, 'DataVolume', {
      availabilityZone: vpc.publicSubnets[0]!.availabilityZone,
      size: Size.gibibytes(10),
      volumeType: ec2.EbsDeviceVolumeType.GP3,
      encrypted: true,
      removalPolicy: RemovalPolicy.RETAIN,
    });

    // User data: validated settings, then the script. Nothing time-dependent, so
    // the instance is not replaced by an unrelated deploy.
    const [shebang, ...rest] = readScript('user-data.sh').split('\n');
    const updateScript = readScript('update-recorder.sh').replace(/\n$/, '');
    const config = [
      `REPO_URL='${repoUrl}'`,
      `RECORDER_REF='${recorderRef}'`,
      `KEY_PARAM_NAME='${keyParamName}'`,
      `BACKUP_BUCKET='${bucket.bucketName}'`,
      `DATA_VOLUME_ID='${dataVolume.volumeId}'`,
      `AWS_REGION_NAME='${Aws.REGION}'`,
      // The update script is part of the user data so first boot and later updates share one code path.
      "cat > /usr/local/sbin/solarsystem-update <<'SOLARSYSTEM_UPDATE_EOF'",
      updateScript,
      'SOLARSYSTEM_UPDATE_EOF',
      'chmod 755 /usr/local/sbin/solarsystem-update',
    ];

    const instance = new ec2.Instance(this, 'Instance', {
      vpc,
      vpcSubnets: { subnetType: ec2.SubnetType.PUBLIC },
      availabilityZone: vpc.publicSubnets[0]!.availabilityZone,
      associatePublicIpAddress: true,
      instanceType: ec2.InstanceType.of(ec2.InstanceClass.T4G, ec2.InstanceSize.SMALL),
      // A fixed image id, passed at deploy time: a new AL2023 release must never replace the instance by accident.
      machineImage: ec2.MachineImage.genericLinux({ 'us-east-1': amiId }),
      creditSpecification: ec2.CpuCredits.STANDARD,
      securityGroup: sg,
      role,
      requireImdsv2: true,
      userData: ec2.UserData.custom([shebang, ...config, ...rest].join('\n')),
      blockDevices: [
        {
          deviceName: '/dev/xvda',
          volume: ec2.BlockDeviceVolume.ebs(8, { volumeType: ec2.EbsDeviceVolumeType.GP3, encrypted: true, deleteOnTermination: true }),
        },
      ],
    });
    new ec2.CfnVolumeAttachment(this, 'DataVolumeAttachment', {
      device: '/dev/sdf',
      instanceId: instance.instanceId,
      volumeId: dataVolume.volumeId,
    });

    Tags.of(this).add('project', 'solarsystem');

    new CfnOutput(this, 'BucketName', { value: bucket.bucketName });
    new CfnOutput(this, 'InstanceId', { value: instance.instanceId });
  }
}
