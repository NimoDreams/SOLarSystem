import { readFileSync } from 'node:fs';
import { Arn, ArnFormat, Aws, CfnOutput, Duration, RemovalPolicy, Size, Stack, Tags } from 'aws-cdk-lib';
import type { StackProps } from 'aws-cdk-lib';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as acm from 'aws-cdk-lib/aws-certificatemanager';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as cwActions from 'aws-cdk-lib/aws-cloudwatch-actions';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as sns from 'aws-cdk-lib/aws-sns';
import type { Construct } from 'constructs';

const METRIC_NAMESPACE = 'SOLarSystem';
const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: https://assets.coingecko.com https://coin-images.coingecko.com",
  "font-src 'self'",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');
const DEFAULT_REPO_URL = 'https://github.com/NimoDreams/SOLarSystem.git';
const DEFAULT_KEY_PARAM = '/solarsystem/coingecko-api-key';

// These values end up inside a shell script, so they are checked against a
// strict allow-list at synth time. Nothing else can reach the script.
const REF_PATTERN = /^[A-Za-z0-9._/-]+$/;
const URL_PATTERN = /^https:\/\/[A-Za-z0-9.-]+\/[A-Za-z0-9._~/-]+$/;
const AMI_PATTERN = /^ami-[0-9a-f]{8,17}$/;
const PARAM_PATTERN = /^[A-Za-z0-9_.\-/]+$/;

const DOMAIN_PATTERN = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const CERT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const readScript = (name: string): string => readFileSync(new URL(`./${name}`, import.meta.url), 'utf8');

function context(stack: Stack, key: string): string | undefined {
  const v = stack.node.tryGetContext(key) as unknown;
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v !== 'string') throw new Error(`context value ${key} must be a string`);
  return v;
}

// The optional sub-domain: both values or neither. The certificate is named by its short id; the stack adds the
// partition and its own account, so no account id is ever typed on a command line. CloudFront reads certificates
// from us-east-1 only.
function siteDomainOf(stack: Stack): { domain: string; certArn: string } | null {
  const domain = context(stack, 'siteDomain');
  const certId = context(stack, 'siteCertId');
  if (domain === undefined && certId === undefined) return null;
  if (domain === undefined) throw new Error('Missing context value siteDomain: siteCertId was given, so pass -c siteDomain=solarsystem.<domain> as well');
  if (certId === undefined) throw new Error('Missing context value siteCertId: siteDomain was given, so pass -c siteCertId=<certificate id> as well');
  if (!DOMAIN_PATTERN.test(domain)) {
    throw new Error('Invalid siteDomain: expected a plain lower-case host name like solarsystem.example.com, with no scheme, no trailing dot and no wildcard');
  }
  if (!CERT_ID_PATTERN.test(certId)) {
    throw new Error('Invalid siteCertId: expected the certificate\'s short id (36 characters, the part after certificate/), not the full ARN');
  }
  const certArn = stack.formatArn({ service: 'acm', region: 'us-east-1', resource: 'certificate', resourceName: certId, arnFormat: ArnFormat.SLASH_RESOURCE_NAME });
  return { domain, certArn };
}

export class SolarSystemStack extends Stack {
  constructor(scope: Construct, id: string, props: StackProps = {}) {
    super(scope, id, props);

    const siteDomain = siteDomainOf(this);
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
        // Published files are rewritten every minute: earlier versions are not worth keeping.
        { id: 'expire-noncurrent-published', prefix: 'data/', noncurrentVersionExpiration: Duration.days(1) },
        // Table chunks live under a versioned path; old versions are not referenced after two days.
        { id: 'expire-table-chunks', prefix: 'data/v1/tables/', expiration: Duration.days(2) },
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

    // The publisher reports two heartbeat metrics; PutMetricData has no resource-level control, so the namespace is pinned.
    role.addToPolicy(
      new iam.PolicyStatement({
        actions: ['cloudwatch:PutMetricData'],
        resources: ['*'],
        conditions: { StringEquals: { 'cloudwatch:namespace': METRIC_NAMESPACE } },
      }),
    );

    // The services' journal lines, shipped by the CloudWatch agent. The name is fixed on both sides (the
    // agent config on the server names the same group). The agent only writes to a group that already
    // exists, so the role gets stream and event actions on this group's ARN and nothing else.
    const logGroup = new logs.LogGroup(this, 'LogGroup', {
      logGroupName: '/solarsystem/recorder',
      retention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: RemovalPolicy.DESTROY,
    });
    role.addToPolicy(
      new iam.PolicyStatement({
        actions: ['logs:CreateLogStream', 'logs:PutLogEvents', 'logs:DescribeLogStreams'],
        resources: [logGroup.logGroupArn],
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

    // User data: validated settings, then the first-boot script, which fetches the update script
    // from the repository. Nothing time-dependent, so the instance is not replaced by an unrelated deploy.
    const [shebang, ...rest] = readScript('user-data.sh').split('\n');
    const config = [
      `REPO_URL='${repoUrl}'`,
      `RECORDER_REF='${recorderRef}'`,
      `KEY_PARAM_NAME='${keyParamName}'`,
      `BACKUP_BUCKET='${bucket.bucketName}'`,
      `DATA_VOLUME_ID='${dataVolume.volumeId}'`,
      `AWS_REGION_NAME='${Aws.REGION}'`,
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

    // Public side: CloudFront reads site/ and data/ from the private bucket. Nothing else is reachable.
    const securityHeaders = new cloudfront.ResponseHeadersPolicy(this, 'SecurityHeaders', {
      securityHeadersBehavior: {
        strictTransportSecurity: { accessControlMaxAge: Duration.seconds(31536000), override: true },
        contentTypeOptions: { override: true },
        frameOptions: { frameOption: cloudfront.HeadersFrameOption.DENY, override: true },
        referrerPolicy: { referrerPolicy: cloudfront.HeadersReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN, override: true },
        contentSecurityPolicy: { contentSecurityPolicy: CONTENT_SECURITY_POLICY, override: true },
      },
    });
    // Published objects are stored gzipped with their own Cache-Control: honour it, and keep Accept-Encoding out of the key.
    const dataCachePolicy = new cloudfront.CachePolicy(this, 'DataCachePolicy', {
      minTtl: Duration.seconds(0),
      defaultTtl: Duration.seconds(30),
      maxTtl: Duration.seconds(86400),
      cookieBehavior: cloudfront.CacheCookieBehavior.none(),
      headerBehavior: cloudfront.CacheHeaderBehavior.none(),
      queryStringBehavior: cloudfront.CacheQueryStringBehavior.none(),
      enableAcceptEncodingGzip: false,
      enableAcceptEncodingBrotli: false,
    });
    const originAccessControl = new cloudfront.S3OriginAccessControl(this, 'OriginAccessControl', {
      signing: cloudfront.Signing.SIGV4_ALWAYS,
    });
    const distribution = new cloudfront.Distribution(this, 'Distribution', {
      priceClass: cloudfront.PriceClass.PRICE_CLASS_100,
      httpVersion: cloudfront.HttpVersion.HTTP2_AND_3,
      enableIpv6: true,
      defaultRootObject: 'index.html',
      // Without a sub-domain and certificate (context values siteDomain and siteCertId) the default CloudFront
      // certificate is used; it fixes the security policy at TLSv1, because TLS 1.2 (2021) cannot be requested without
      // an own certificate. With both, the distribution answers to the sub-domain, with the certificate from
      // us-east-1, TLS 1.2 (2021) as the minimum and SNI only. Viewers are HTTPS only either way.
      ...(siteDomain
        ? {
            domainNames: [siteDomain.domain],
            certificate: acm.Certificate.fromCertificateArn(this, 'SiteCertificate', siteDomain.certArn),
            minimumProtocolVersion: cloudfront.SecurityPolicyProtocol.TLS_V1_2_2021,
            sslSupportMethod: cloudfront.SSLMethod.SNI,
          }
        : {}),
      enableLogging: false,
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withBucketDefaults(bucket, { originPath: '/site' }),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        allowedMethods: cloudfront.AllowedMethods.ALLOW_GET_HEAD,
        cachedMethods: cloudfront.CachedMethods.CACHE_GET_HEAD,
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
        responseHeadersPolicy: securityHeaders,
        compress: true,
      },
      additionalBehaviors: {
        '/data/*': {
          origin: origins.S3BucketOrigin.withBucketDefaults(bucket),
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          allowedMethods: cloudfront.AllowedMethods.ALLOW_GET_HEAD,
          cachedMethods: cloudfront.CachedMethods.CACHE_GET_HEAD,
          cachePolicy: dataCachePolicy,
          responseHeadersPolicy: securityHeaders,
          compress: false,
        },
      },
      errorResponses: [403, 404].map((httpStatus) => ({
        httpStatus,
        responseHttpStatus: 404,
        // CloudFormation requires a page path with a response code; it is read through the default behaviour, from site/.
        responsePagePath: '/404.html',
        ttl: Duration.seconds(10),
      })),
    });
    // The CDK helper for origin access control would grant s3:GetObject on the whole bucket, which would expose
    // backups/. The origins above carry no access setting; attach the control here and write the narrow grant by hand.
    const cfnDistribution = distribution.node.defaultChild as cloudfront.CfnDistribution;
    cfnDistribution.addPropertyOverride('DistributionConfig.Origins.0.OriginAccessControlId', originAccessControl.originAccessControlId);
    cfnDistribution.addPropertyOverride('DistributionConfig.Origins.1.OriginAccessControlId', originAccessControl.originAccessControlId);
    cfnDistribution.addPropertyOverride('DistributionConfig.Origins.0.S3OriginConfig.OriginAccessIdentity', '');
    cfnDistribution.addPropertyOverride('DistributionConfig.Origins.1.S3OriginConfig.OriginAccessIdentity', '');
    // Formatted from the distribution id (not the distribution itself) so the bucket policy and distribution do not form a cycle.
    const distributionArn = this.formatArn({
      service: 'cloudfront',
      region: '',
      resource: 'distribution',
      resourceName: distribution.distributionId,
      arnFormat: ArnFormat.SLASH_RESOURCE_NAME,
    });
    bucket.addToResourcePolicy(
      new iam.PolicyStatement({
        principals: [new iam.ServicePrincipal('cloudfront.amazonaws.com')],
        actions: ['s3:GetObject'],
        resources: [bucket.arnForObjects('site/*'), bucket.arnForObjects('data/*')],
        conditions: { StringEquals: { 'AWS:SourceArn': distributionArn } },
      }),
    );

    // Alarms: a silent publisher sends no data at all, so missing data must count as breaching.
    // The topic has no subscription; the owner subscribes by hand.
    const alarmTopic = new sns.Topic(this, 'AlarmTopic');
    const notify = new cwActions.SnsAction(alarmTopic);
    const heartbeatAlarm = (id: string, metricName: string, unit: cloudwatch.Unit, statistic: string, comparison: cloudwatch.ComparisonOperator, threshold: number) => {
      const alarm = new cloudwatch.Alarm(this, id, {
        metric: new cloudwatch.Metric({ namespace: METRIC_NAMESPACE, metricName, unit, statistic, period: Duration.seconds(300) }),
        threshold,
        evaluationPeriods: 2,
        comparisonOperator: comparison,
        treatMissingData: cloudwatch.TreatMissingData.BREACHING,
      });
      alarm.addAlarmAction(notify);
      alarm.addOkAction(notify);
    };
    heartbeatAlarm('PublishedOkAlarm', 'PublishedOk', cloudwatch.Unit.COUNT, 'Sum', cloudwatch.ComparisonOperator.LESS_THAN_THRESHOLD, 1);
    heartbeatAlarm('RecorderIdleAlarm', 'RecorderIdleSec', cloudwatch.Unit.SECONDS, 'Maximum', cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD, 900);

    new CfnOutput(this, 'BucketName', { value: bucket.bucketName });
    new CfnOutput(this, 'InstanceId', { value: instance.instanceId });
    new CfnOutput(this, 'SiteUrl', { value: `https://${distribution.distributionDomainName}` });
    if (siteDomain) new CfnOutput(this, 'SiteDomainUrl', { value: `https://${siteDomain.domain}` });
    new CfnOutput(this, 'DistributionId', { value: distribution.distributionId });
    new CfnOutput(this, 'AlarmTopicArn', { value: alarmTopic.topicArn });
  }
}
