import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import {
  CfnDeletionPolicy, CfnOutput, CfnParameter, CfnResource, Duration, Fn,
  RemovalPolicy, Stack, StackProps,
  aws_apigateway as apigateway, aws_apigatewayv2 as apigatewayv2,
  aws_apigatewayv2_integrations as apigatewayv2Integrations,
  aws_bedrock as bedrock,
  aws_cloudfront as cloudfront,
  aws_cloudfront_origins as origins,
  aws_cognito as cognito,
  aws_dynamodb as dynamodb,
  aws_events as events, aws_events_targets as targets,
  aws_iam as iam, aws_lambda as lambda, aws_logs as logs, aws_s3 as s3,
  aws_s3_assets as assets, aws_s3_deployment as deployment,
  aws_secretsmanager as secretsmanager,
  custom_resources as cr,
} from 'aws-cdk-lib';
import { Construct } from 'constructs';
import { WARRIOR_RESOURCES, WarriorResourceDefinition as Resource } from './warrior-resources';

interface FunctionDefinition {
  Handler: string;
  Timeout?: number;
  Environment?: { Variables: Record<string, string | { Ref: string }> };
  Policies?: {
    Statement?: Record<string, unknown>[];
    DynamoDBCrudPolicy?: { TableName: { Ref: string } };
    S3CrudPolicy?: { BucketName: { Ref: string } };
  }[];
  Events?: Record<string, {
    Properties: {
      Path: string;
      Method: string;
      RestApiId: { Ref: string };
      Auth?: { ApiKeyRequired?: boolean; CognitoRequired?: boolean };
    };
  }>;
}

export interface WarriorStackProps extends StackProps {
  readonly examMode?: boolean;
  readonly voiceEnabled?: boolean;
  readonly multiplayerEnabled?: boolean;
  readonly deploySampleRules?: boolean;
  readonly sampleRulePackRoot?: string;
  readonly enableFaultInjection?: boolean;
  readonly assetRoot?: string;
  readonly mpAllowedRooms?: string;
  readonly mpMaxActiveMicrovms?: number;
  readonly mpMaxIdleSeconds?: number;
  readonly mpSuspendedSeconds?: number;
  readonly mpMaxDurationSeconds?: number;
  readonly mpActiveHours?: string;
  readonly mpShutdownCron?: string;
  readonly mpAfkTimeoutSeconds?: number;
  readonly mpMinMemoryMiB?: number;
  readonly mpNameGuardrail?: boolean;
  readonly mpNameBlocklist?: string;
  readonly mpNameMaxChangesPerDay?: number;
  readonly cognitoDomainPrefix?: string;
  readonly emailOtp?: boolean;
  readonly enableApplicationInsights?: boolean;
  readonly sesDomain?: string;
  readonly sesFromEmail?: string;
  readonly sesFromName?: string;
  readonly sesReplyToEmail?: string;
  readonly sesConfigurationSet?: string;
  readonly allowLocalhostCallback?: boolean;
}

const RESERVED_COGNITO_WORDS = ['aws', 'amazon', 'cognito'] as const;

export function buildCognitoDomainPrefix(
  stackName: string,
  account: string,
  override?: string,
): string {
  if (override && override.trim()) {
    const cleaned = override.trim().toLowerCase();
    if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(cleaned)) {
      throw new Error(`Invalid cognitoDomainPrefix '${override}': must match lowercase [a-z0-9-] (1-63 chars).`);
    }
    for (const word of RESERVED_COGNITO_WORDS) {
      if (cleaned.includes(word)) {
        throw new Error(`Invalid cognitoDomainPrefix '${override}': Cognito forbids reserved word '${word}'.`);
      }
    }
    return cleaned;
  }
  let slug = stackName.toLowerCase();
  for (const word of RESERVED_COGNITO_WORDS) {
    slug = slug.split(word).join('');
  }
  slug = slug.replace(/[^a-z0-9-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 24);
  const hash = createHash('sha256').update(stackName.toLowerCase()).digest('hex').slice(0, 6);
  const base = slug ? `warrior-${slug}-${hash}` : `warrior-${hash}`;
  return `${base}-${account}`;
}

const REQUIRED_TIMING_KEYS = [
  'setup_seconds_estimate',
  'check_seconds_estimate',
  'check_fail_seconds_estimate',
  'cleanup_seconds_estimate',
] as const;

const STRICT_INT_KEYS = [
  'estimated_minutes',
  'marks',
  ...REQUIRED_TIMING_KEYS,
] as const;

const GAME_ID_RE = /^[A-Za-z0-9_-]+$/;

function isIgnoredTaskDir(name: string): boolean {
  return name.startsWith('.') || name.startsWith('__') || name === '99_test_template';
}

function hasDecimalLiteralForKey(rawJson: string, key: string): boolean {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`"${escaped}"\\s*:\\s*-?\\d+(?:\\.\\d*|[eE][+-]?\\d+)`).test(rawJson);
}

function validateTaskFiles(files: {
  challenge?: string | null;
  instruction?: string | null;
  session?: string | null;
  metadata?: string | null;
}): string[] {
  const taskErrors: string[] = [];

  if (files.challenge === undefined || files.challenge === null) {
    taskErrors.push('missing challenge.md');
  } else if (!files.challenge.trim()) {
    taskErrors.push('challenge.md must be non-empty');
  }

  if (files.instruction !== undefined && files.instruction !== null && !files.instruction.trim()) {
    taskErrors.push('instruction.md must be non-empty');
  }

  if (files.session !== undefined && files.session !== null) {
    try {
      const parsedSession = JSON.parse(files.session);
      if (!parsedSession || typeof parsedSession !== 'object' || Array.isArray(parsedSession)) {
        taskErrors.push('session.json must be a JSON object');
      }
    } catch (error) {
      taskErrors.push(`invalid session.json (${error instanceof Error ? error.message : String(error)})`);
    }
  }

  if (files.metadata === undefined || files.metadata === null) {
    taskErrors.push('missing metadata.json');
  } else {
    let parsed: unknown;
    let parseFailed = false;
    try {
      parsed = JSON.parse(files.metadata);
    } catch (error) {
      parseFailed = true;
      taskErrors.push(`invalid metadata.json (${error instanceof Error ? error.message : String(error)})`);
    }
    if (!parseFailed) {
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        taskErrors.push('metadata.json must be a JSON object');
      } else {
        const data = parsed as Record<string, unknown>;
        if (typeof data.title !== 'string' || !data.title.trim()) {
          taskErrors.push('title must be a non-empty string');
        }
        if (typeof data.difficulty !== 'string' || !data.difficulty.trim()) {
          taskErrors.push('difficulty must be a non-empty string');
        }
        const estMin = data.estimated_minutes;
        if (
          typeof estMin !== 'number' ||
          !Number.isInteger(estMin) ||
          estMin < 1 ||
          hasDecimalLiteralForKey(files.metadata, 'estimated_minutes')
        ) {
          taskErrors.push('estimated_minutes must be an integer >= 1');
        }
        const marks = data.marks;
        if (
          typeof marks !== 'number' ||
          !Number.isInteger(marks) ||
          marks < 2 ||
          marks % 2 !== 0 ||
          hasDecimalLiteralForKey(files.metadata, 'marks')
        ) {
          taskErrors.push('marks must be an even integer >= 2');
        }
        for (const key of REQUIRED_TIMING_KEYS) {
          const value = data[key];
          if (
            typeof value !== 'number' ||
            !Number.isInteger(value) ||
            value < 0 ||
            hasDecimalLiteralForKey(files.metadata, key)
          ) {
            taskErrors.push(`${key} must be an integer >= 0`);
          }
        }
        void STRICT_INT_KEYS;
      }
    }
  }

  return taskErrors;
}

function readZipTextEntries(zipPath: string): Map<string, string> {
  const buf = readFileSync(zipPath);
  // Locate End of Central Directory record (signature 0x06054b50).
  const minOffset = Math.max(0, buf.length - 65557);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= minOffset; i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error(`Invalid ZIP archive (missing EOCD): ${zipPath}`);
  }
  const entryCount = buf.readUInt16LE(eocdOffset + 10);
  let cdOffset = buf.readUInt32LE(eocdOffset + 16);
  const entries = new Map<string, string>();
  for (let i = 0; i < entryCount; i += 1) {
    if (cdOffset + 46 > buf.length || buf.readUInt32LE(cdOffset) !== 0x02014b50) {
      throw new Error(`Invalid ZIP central directory entry in ${zipPath}`);
    }
    const method = buf.readUInt16LE(cdOffset + 10);
    const compressedSize = buf.readUInt32LE(cdOffset + 20);
    const nameLen = buf.readUInt16LE(cdOffset + 28);
    const extraLen = buf.readUInt16LE(cdOffset + 30);
    const commentLen = buf.readUInt16LE(cdOffset + 32);
    const localHeaderOffset = buf.readUInt32LE(cdOffset + 42);
    const name = buf.subarray(cdOffset + 46, cdOffset + 46 + nameLen).toString('utf8');
    cdOffset += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue;

    if (localHeaderOffset + 30 > buf.length || buf.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw new Error(`Invalid ZIP local file header for '${name}' in ${zipPath}`);
    }
    const localNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const raw = buf.subarray(dataStart, dataStart + compressedSize);
    if (method === 0) {
      entries.set(name, raw.toString('utf8'));
    } else if (method === 8) {
      entries.set(name, inflateRawSync(raw).toString('utf8'));
    }
  }
  return entries;
}

export function validateRulePackZip(zipPath: string, game = 'sample'): string[] {
  if (!GAME_ID_RE.test(game)) {
    throw new Error(`Invalid game identifier '${game}'`);
  }
  if (!existsSync(zipPath) || !statSync(zipPath).isFile()) {
    throw new Error(`Rule pack zip validation failed: missing archive ${zipPath}`);
  }
  const entries = readZipTextEntries(zipPath);
  const prefix = `tests/${game}/`;
  const taskFiles = new Map<string, {
    challenge?: string; instruction?: string; session?: string; metadata?: string;
  }>();

  for (const [entryName, content] of entries.entries()) {
    if (!entryName.startsWith(prefix)) continue;
    const rest = entryName.slice(prefix.length);
    const slashIdx = rest.indexOf('/');
    if (slashIdx <= 0) continue;
    const taskId = rest.slice(0, slashIdx);
    if (isIgnoredTaskDir(taskId)) continue;
    const relFile = rest.slice(slashIdx + 1);
    if (relFile.includes('/')) continue;
    const bucket = taskFiles.get(taskId) ?? {};
    if (relFile === 'challenge.md') bucket.challenge = content;
    else if (relFile === 'instruction.md') bucket.instruction = content;
    else if (relFile === 'session.json') bucket.session = content;
    else if (relFile === 'metadata.json') bucket.metadata = content;
    taskFiles.set(taskId, bucket);
  }

  const taskIds = [...taskFiles.keys()].sort();
  if (taskIds.length === 0) {
    throw new Error(`Rule pack metadata validation failed: no task directories found under ${prefix} in ${zipPath}`);
  }

  const failures: string[] = [];
  const validated: string[] = [];
  for (const taskId of taskIds) {
    const taskErrors = validateTaskFiles(taskFiles.get(taskId) ?? {});
    if (taskErrors.length > 0) {
      failures.push(`${taskId}: ${taskErrors.join('; ')}`);
    } else {
      validated.push(taskId);
    }
  }

  if (failures.length > 0) {
    throw new Error(
      `Rule pack metadata validation failed for '${game}' (${failures.length} task(s)):\n- ${failures.join('\n- ')}`,
    );
  }
  return validated;
}

export function validateRulePackMetadata(packRoot: string, game = 'sample'): string[] {
  if (!GAME_ID_RE.test(game)) {
    throw new Error(`Invalid game identifier '${game}'`);
  }
  const testsRoot = join(packRoot, 'tests', game);
  if (!existsSync(testsRoot) || !statSync(testsRoot).isDirectory()) {
    throw new Error(`Rule pack metadata validation failed: missing tests/${game} directory in ${packRoot}`);
  }
  const taskDirs = readdirSync(testsRoot)
    .filter(name => !isIgnoredTaskDir(name))
    .filter(name => {
      try {
        return statSync(join(testsRoot, name)).isDirectory();
      } catch {
        return false;
      }
    })
    .sort();
  if (taskDirs.length === 0) {
    throw new Error(`Rule pack metadata validation failed: no task directories found under ${testsRoot}`);
  }

  const readOptionalFile = (filePath: string): string | null => {
    try {
      if (!existsSync(filePath) || !statSync(filePath).isFile()) return null;
      return readFileSync(filePath, 'utf8');
    } catch {
      return null;
    }
  };

  const failures: string[] = [];
  const validated: string[] = [];
  for (const taskId of taskDirs) {
    const taskPath = join(testsRoot, taskId);
    const taskErrors = validateTaskFiles({
      challenge: readOptionalFile(join(taskPath, 'challenge.md')),
      instruction: readOptionalFile(join(taskPath, 'instruction.md')),
      session: readOptionalFile(join(taskPath, 'session.json')),
      metadata: readOptionalFile(join(taskPath, 'metadata.json')),
    });
    if (taskErrors.length > 0) {
      failures.push(`${taskId}: ${taskErrors.join('; ')}`);
    } else {
      validated.push(taskId);
    }
  }

  if (failures.length > 0) {
    throw new Error(
      `Rule pack metadata validation failed for '${game}' (${failures.length} task(s)):\n- ${failures.join('\n- ')}`,
    );
  }
  return validated;
}

const root = resolve(__dirname, '../..');

function logicalId(construct: Construct, id: string): void {
  (construct.node.defaultChild as CfnResource).overrideLogicalId(id);
}

function intrinsicTokens(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(intrinsicTokens);
  if (value === null || typeof value !== 'object') return value;
  const record = value as Record<string, unknown>;
  if (typeof record.Ref === 'string') return Fn.ref(record.Ref);
  if (Array.isArray(record['Fn::GetAtt'])) {
    const [resource, attribute] = record['Fn::GetAtt'] as string[];
    return Fn.getAtt(resource, attribute).toString();
  }
  if (typeof record['Fn::Sub'] === 'string') return Fn.sub(record['Fn::Sub']);
  return Object.fromEntries(Object.entries(record).map(([key, item]) => [key, intrinsicTokens(item)]));
}

// Native CDK stack emitting CloudFormation resources directly without SAM.
export class WarriorStack extends Stack {
  constructor(scope: Construct, id: string, props: WarriorStackProps = {}) {
    super(scope, id, props);
    if (props.examMode && props.multiplayerEnabled) {
      throw new Error('Multiplayer cannot be enabled in exam mode.');
    }
    const assetRoot = props.assetRoot ?? join(root, 'cdk/.build');
    const deploySampleRules = props.deploySampleRules ?? true;
    const manifest = JSON.parse(readFileSync(join(assetRoot, 'manifest.json'), 'utf8')) as {
      exam: boolean; voice: boolean; multiplayer?: boolean; deploySample?: boolean; sampleSourceRoot?: string;
    };
    if (
      manifest.exam !== Boolean(props.examMode) ||
      manifest.voice !== Boolean(props.voiceEnabled) ||
      (manifest.multiplayer !== undefined && manifest.multiplayer !== Boolean(props.multiplayerEnabled)) ||
      (manifest.deploySample !== undefined && manifest.deploySample !== deploySampleRules)
    ) {
      throw new Error('Asset build does not match mode/voice/multiplayer/deploySample context. Re-run npm run build with matching flags.');
    }
    const template = { Resources: WARRIOR_RESOURCES };
    const tables: Record<string, dynamodb.ITable> = {};
    for (const [name, definition] of Object.entries(template.Resources)) {
      if (definition.Type !== 'AWS::DynamoDB::Table' || definition.Condition) continue;
      const table = new CfnResource(this, name, { type: definition.Type, properties: definition.Properties });
      table.overrideLogicalId(name);
      table.cfnOptions.deletionPolicy = CfnDeletionPolicy.RETAIN;
      table.cfnOptions.updateReplacePolicy = CfnDeletionPolicy.RETAIN;
      tables[name] = dynamodb.Table.fromTableAttributes(this, `${name}Reference`, {
        tableName: table.ref,
        globalIndexes: name === 'AwsAccountTable' ? ['AwsAccountNumberIndex'] : undefined,
      });
    }

    const reports = new s3.Bucket(this, 'TestResultBucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED, enforceSSL: true,
      removalPolicy: RemovalPolicy.RETAIN,
      lifecycleRules: [{
        id: 'ExpireOldReports',
        expiration: Duration.days(180),
        abortIncompleteMultipartUploadAfter: Duration.days(7),
      }],
    });
    logicalId(reports, 'TestResultBucket');
    const website = new s3.Bucket(this, 'WebAppS3Bucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED, enforceSSL: true,
      removalPolicy: RemovalPolicy.DESTROY, autoDeleteObjects: true,
    });
    logicalId(website, 'WebAppS3Bucket');
    const statefulLayer = new lambda.LayerVersion(this, 'StatefulGraderLayer', {
      code: lambda.Code.fromAsset(join(assetRoot, 'stateful-grader-layer')),
      compatibleRuntimes: [lambda.Runtime.PYTHON_3_14],
      description: 'Python dependencies for AWS Warrior stateful WebSocket grader and platform APIs',
    });
    const statefulCode = lambda.Code.fromAsset(join(assetRoot, 'stateful-grader'));

    const domainPrefix = buildCognitoDomainPrefix(this.stackName, this.account, props.cognitoDomainPrefix);

    // Admin-provisioned accounts only (no public self-registration, no outbound emails).
    // Supports synthetic/non-routable logins (e.g. student01@example.org) + Passkeys (WebAuthn).
    const userPool = new cognito.UserPool(this, 'WarriorUserPool', {
      userPoolName: `${this.stackName}-users`,
      selfSignUpEnabled: false,
      signInAliases: { email: true },
      standardAttributes: {
        email: { required: true, mutable: true },
      },
      passwordPolicy: {
        minLength: 10,
        requireLowercase: true,
        requireUppercase: true,
        requireDigits: true,
        requireSymbols: false,
        tempPasswordValidity: Duration.days(90),
      },
      accountRecovery: cognito.AccountRecovery.NONE,
      removalPolicy: RemovalPolicy.RETAIN,
    });
    logicalId(userPool, 'WarriorUserPool');
    const cfnUserPool = userPool.node.defaultChild as cognito.CfnUserPool;
    cfnUserPool.userPoolTier = 'ESSENTIALS';
    cfnUserPool.webAuthnUserVerification = 'preferred';
    const sesFromEmail = props.sesFromEmail?.trim();
    const emailOtpEnabled = Boolean(props.emailOtp || sesFromEmail);
    const allowedFirstAuthFactors = emailOtpEnabled
      ? ['PASSWORD', 'WEB_AUTHN', 'EMAIL_OTP']
      : ['PASSWORD', 'WEB_AUTHN'];
    cfnUserPool.addPropertyOverride('Policies.SignInPolicy', {
      AllowedFirstAuthFactors: allowedFirstAuthFactors,
    });
    if (sesFromEmail) {
      const atIdx = sesFromEmail.lastIndexOf('@');
      const inferredDomain = atIdx > 0 ? sesFromEmail.slice(atIdx + 1).trim() : '';
      const sesIdentity = (props.sesDomain?.trim() || inferredDomain).toLowerCase();
      if (!inferredDomain || !sesIdentity) {
        throw new Error(`Invalid sesFromEmail '${sesFromEmail}': expected a valid email address.`);
      }
      const sesFromName = props.sesFromName?.trim();
      const sesReplyTo = props.sesReplyToEmail?.trim();
      const sesConfigSet = props.sesConfigurationSet?.trim();
      cfnUserPool.emailConfiguration = {
        emailSendingAccount: 'DEVELOPER',
        sourceArn: `arn:${this.partition}:ses:${this.region}:${this.account}:identity/${sesIdentity}`,
        from: sesFromName ? `${sesFromName} <${sesFromEmail}>` : sesFromEmail,
        ...(sesReplyTo ? { replyToEmailAddress: sesReplyTo } : {}),
        ...(sesConfigSet ? { configurationSet: sesConfigSet } : {}),
      };
    }
    cfnUserPool.addPropertyOverride('AccountRecoverySetting', {
      RecoveryMechanisms: [{ Name: 'admin_only', Priority: 1 }],
    });

    new cognito.CfnUserPoolGroup(this, 'CognitoTeachersGroup', {
      userPoolId: userPool.userPoolId,
      groupName: 'teachers',
      description: 'Course instructors with Teacher Admin Console access',
      precedence: 1,
    });
    new cognito.CfnUserPoolGroup(this, 'CognitoStudentsGroup', {
      userPoolId: userPool.userPoolId,
      groupName: 'students',
      description: 'Instructor-provisioned course participants',
      precedence: 10,
    });

    const userPoolDomain = userPool.addDomain('CognitoDomain', {
      cognitoDomain: { domainPrefix },
      managedLoginVersion: cognito.ManagedLoginVersion.NEWER_MANAGED_LOGIN,
    });
    const cognitoHostedBaseUrl = `https://${userPoolDomain.domainName}.auth.${this.region}.amazoncognito.com`;

    const api = new apigateway.RestApi(this, 'ApiGatewayApi', {
      restApiName: `${this.stackName}-api`,
      cloudWatchRole: false,
      deployOptions: {
        stageName: 'Prod',
        tracingEnabled: true,
        throttlingRateLimit: 100,
        throttlingBurstLimit: 200,
      },
      defaultCorsPreflightOptions: {
        allowOrigins: apigateway.Cors.ALL_ORIGINS,
        allowHeaders: [...apigateway.Cors.DEFAULT_HEADERS, 'Authorization'],
        allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
        maxAge: Duration.minutes(10),
      },
    });
    logicalId(api, 'ApiGatewayApi');
    const apiAuthorizer = new apigateway.CognitoUserPoolsAuthorizer(this, 'ApiCognitoAuthorizer', {
      cognitoUserPools: [userPool],
      identitySource: 'method.request.header.Authorization',
    });
    const cognitoMethodAuth: apigateway.MethodOptions = {
      authorizationType: apigateway.AuthorizationType.COGNITO,
      authorizer: apiAuthorizer,
    };
    for (const [name, type] of Object.entries({
      Default4xx: apigateway.ResponseType.DEFAULT_4XX,
      Default5xx: apigateway.ResponseType.DEFAULT_5XX,
      Unauthorized: apigateway.ResponseType.UNAUTHORIZED,
      MissingAuth: apigateway.ResponseType.MISSING_AUTHENTICATION_TOKEN,
      AccessDenied: apigateway.ResponseType.ACCESS_DENIED,
    })) {
      api.addGatewayResponse(name, {
        type,
        responseHeaders: {
          'Access-Control-Allow-Origin': "'*'",
          'Access-Control-Allow-Headers': "'Content-Type,X-Amz-Date,Authorization,X-Amz-Security-Token'",
          'Access-Control-Allow-Methods': "'GET,POST,PUT,DELETE,OPTIONS'",
        },
      });
    }
    const functions: Record<string, lambda.Function> = {};
    for (const [name, definition] of Object.entries(template.Resources)) {
      if (definition.Type !== 'AWS::Serverless::Function' || definition.Condition) continue;
      const config = definition.Properties as unknown as FunctionDefinition;
      const environment = Object.fromEntries(Object.entries(config.Environment?.Variables ?? {})
        .map(([key, value]) => [key, typeof value === 'string' ? value : Fn.ref(value.Ref)]));
      const fn = new lambda.Function(this, name, {
        code: statefulCode,
        handler: config.Handler,
        runtime: lambda.Runtime.PYTHON_3_14,
        architecture: lambda.Architecture.X86_64,
        memorySize: 512,
        timeout: Duration.seconds(config.Timeout ?? 29),
        tracing: lambda.Tracing.ACTIVE,
        logGroup: this.lambdaLogGroup(name),
        environment,
      });
      logicalId(fn, name);
      functions[name] = fn;
      for (const policy of config.Policies ?? []) {
        if (policy.DynamoDBCrudPolicy) {
          tables[policy.DynamoDBCrudPolicy.TableName.Ref].grantReadWriteData(fn);
        } else if (policy.S3CrudPolicy) {
          reports.grantReadWrite(fn);
        } else {
          for (const statement of policy.Statement ?? []) {
            fn.addToRolePolicy(iam.PolicyStatement.fromJson(intrinsicTokens(statement)));
          }
        }
      }
      for (const event of Object.values(config.Events ?? {})) {
        const route = event.Properties;
        if (route.Method.toUpperCase() === 'OPTIONS') continue;
        const requireCognito = route.Auth?.CognitoRequired ?? true;
        api.root.resourceForPath(route.Path).addMethod(route.Method.toUpperCase(),
          new apigateway.LambdaIntegration(fn),
          requireCognito ? cognitoMethodAuth : { authorizationType: apigateway.AuthorizationType.NONE });
      }
    }
    const sampleRulePackRoot = props.sampleRulePackRoot
      ?? (manifest.sampleSourceRoot && existsSync(manifest.sampleSourceRoot) ? manifest.sampleSourceRoot : undefined);
    const statefulResources = this.addStatefulGrader(
      assetRoot,
      statefulCode,
      statefulLayer,
      tables,
      reports,
      api,
      cognitoMethodAuth,
      functions,
      deploySampleRules,
      props.enableFaultInjection ?? false,
      Boolean(props.voiceEnabled),
      sampleRulePackRoot,
    );
    const statefulWsOrigin = statefulResources.wsOrigin;
    const securityHeadersPolicy = new cloudfront.ResponseHeadersPolicy(this, 'SecurityHeadersPolicy', {
      comment: 'Baseline browser security headers for AWS Warrior static web assets',
      securityHeadersBehavior: {
        contentTypeOptions: { override: true },
        frameOptions: {
          frameOption: cloudfront.HeadersFrameOption.SAMEORIGIN,
          override: true,
        },
        referrerPolicy: {
          referrerPolicy: cloudfront.HeadersReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN,
          override: true,
        },
        strictTransportSecurity: {
          accessControlMaxAge: Duration.days(365),
          includeSubdomains: true,
          override: true,
        },
        xssProtection: { protection: true, modeBlock: true, override: true },
      },
    });
    const distribution = new cloudfront.Distribution(this, 'CloudFrontDistribution', {
      defaultRootObject: 'index.html',
      errorResponses: [400, 403, 404, 405, 500, 502, 503, 504]
        .map(httpStatus => ({ httpStatus, ttl: Duration.seconds(0) })),
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(website),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        responseHeadersPolicy: securityHeadersPolicy,
        functionAssociations: [{
          eventType: cloudfront.FunctionEventType.VIEWER_REQUEST,
          function: new cloudfront.Function(this, 'SpaRoutes', {
            code: cloudfront.FunctionCode.fromInline(
              "function handler(event) { var r = event.request; if (r.uri.indexOf('.') === -1) r.uri = '/index.html'; return r; }"),
          }),
        }],
      },
      additionalBehaviors: {
        'Prod/*': {
          origin: new origins.HttpOrigin(`${api.restApiId}.execute-api.${this.region}.${this.urlSuffix}`),
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.HTTPS_ONLY,
          allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
          cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
          originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
        },
        ws: {
          origin: statefulWsOrigin,
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.HTTPS_ONLY,
          allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
          cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
          originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
        },
      },
    });
    logicalId(distribution, 'CloudFrontDistribution');

    const cloudFrontOrigin = `https://${distribution.distributionDomainName}`;
    const externalIdSecret = new secretsmanager.Secret(this, 'ExternalIdSecret', {
      description: 'High-entropy HMAC secret for per-student STS ExternalId derivation',
      generateSecretString: {
        passwordLength: 48,
        excludePunctuation: true,
      },
      removalPolicy: RemovalPolicy.RETAIN,
    });
    statefulResources.gameSourceBucket.addCorsRule({
      allowedMethods: [s3.HttpMethods.PUT],
      allowedOrigins: [cloudFrontOrigin],
      allowedHeaders: ['Content-Type', 'x-amz-*'],
      maxAge: 600,
    });
    for (const fn of [
      ...Object.values(functions),
      statefulResources.authSessionFn,
      statefulResources.configFn,
    ]) {
      fn.addEnvironment('ALLOWED_ORIGIN', cloudFrontOrigin);
    }
    externalIdSecret.grantRead(statefulResources.commandFn);
    statefulResources.commandFn.addEnvironment('EXTERNAL_ID_SECRET_ARN', externalIdSecret.secretArn);
    if (functions.AwsAccountFunction) {
      functions.AwsAccountFunction.addEnvironment('GRADER_ACCOUNT_ID', this.account);
      functions.AwsAccountFunction.addEnvironment('EXTERNAL_ID_SECRET_ARN', externalIdSecret.secretArn);
      externalIdSecret.grantRead(functions.AwsAccountFunction);
      functions.AwsAccountFunction.addEnvironment(
        'ACCOUNT_B_TEMPLATE_URL',
        `${cloudFrontOrigin}/resources/templates/account-b-role.cfn.yaml`,
      );
      functions.AwsAccountFunction.addToRolePolicy(new iam.PolicyStatement({
        actions: ['sts:AssumeRole'],
        resources: [`arn:${this.partition}:iam::*:role/AwsWarriorGraderRole*`],
        conditions: { StringNotEquals: { 'aws:ResourceAccount': this.account } },
      }));
    }
    const allowLocalhost = Boolean(props.allowLocalhostCallback);
    const userPoolClient = userPool.addClient('WarriorWebClient', {
      userPoolClientName: `${this.stackName}-web-spa`,
      generateSecret: false,
      authFlows: { userSrp: true },
      preventUserExistenceErrors: true,
      enableTokenRevocation: true,
      idTokenValidity: Duration.hours(1),
      accessTokenValidity: Duration.hours(1),
      refreshTokenValidity: Duration.days(7),
      supportedIdentityProviders: [cognito.UserPoolClientIdentityProvider.COGNITO],
      oAuth: {
        flows: { authorizationCodeGrant: true },
        scopes: [cognito.OAuthScope.OPENID, cognito.OAuthScope.EMAIL, cognito.OAuthScope.PROFILE],
        callbackUrls: [
          `${cloudFrontOrigin}/auth-callback.html`,
          ...(allowLocalhost ? ['http://localhost:8080/auth-callback.html'] : []),
        ],
        logoutUrls: [
          `${cloudFrontOrigin}/`,
          `${cloudFrontOrigin}/admin.html`,
          ...(allowLocalhost ? ['http://localhost:8080/', 'http://localhost:8080/admin.html'] : []),
        ],
      },
    });
    logicalId(userPoolClient, 'WarriorWebClient');
    const cfnUserPoolClient = userPoolClient.node.defaultChild as cognito.CfnUserPoolClient;
    // Enable ALLOW_USER_AUTH for Passkeys (WebAuthn) alongside ALLOW_USER_SRP_AUTH.
    // Omit ALLOW_REFRESH_TOKEN_AUTH (incompatible with refresh token rotation; SPA refreshes via /oauth2/token).
    cfnUserPoolClient.addPropertyOverride('ExplicitAuthFlows', ['ALLOW_USER_AUTH', 'ALLOW_USER_SRP_AUTH']);
    cfnUserPoolClient.addPropertyOverride('RefreshTokenRotation', {
      Feature: 'ENABLED',
      RetryGracePeriodSeconds: 10,
    });
    const managedBranding = new cognito.CfnManagedLoginBranding(this, 'WarriorManagedLoginBranding', {
      userPoolId: userPool.userPoolId,
      clientId: userPoolClient.userPoolClientId,
      useCognitoProvidedValues: true,
    });
    managedBranding.node.addDependency(userPoolDomain);

    statefulResources.wsFn.addEnvironment('COGNITO_USER_POOL_ID', userPool.userPoolId);
    statefulResources.wsFn.addEnvironment('COGNITO_CLIENT_ID', userPoolClient.userPoolClientId);

    if (props.voiceEnabled) {
      this.addVoice(
        template.Resources,
        assetRoot,
        api,
        cognitoMethodAuth,
        userPool.userPoolId,
        userPoolClient.userPoolClientId,
      );
    }
    const mpResources = (props.multiplayerEnabled && !props.examMode)
      ? this.addMultiplayer(assetRoot, statefulCode, statefulLayer, tables, api, cognitoMethodAuth, props, cloudFrontOrigin)
      : undefined;
    const auditTable = this.addTeacherAdmin({
      statefulCode,
      statefulLayer,
      tables,
      reports,
      api,
      distribution,
      userPool,
      userPoolClient,
      voiceEnabled: Boolean(props.voiceEnabled),
      statefulResources,
      mpResources,
    });
    if (functions.AwsAccountFunction) {
      functions.AwsAccountFunction.addEnvironment('ADMIN_AUDIT_TABLE', auditTable.tableName);
      auditTable.grantWriteData(functions.AwsAccountFunction);
    }
    // Opt-in only: Application Insights auto-creates dozens of CloudWatch alarms per stack
    // (CW:AlarmMonitorUsage ~$20-40/mo across stacks). Default OFF to avoid unexpected cost.
    if (props.enableApplicationInsights) {
      for (const name of ['ApplicationResourceGroup', 'ApplicationInsightsMonitoring']) {
        const definition = template.Resources[name];
        const resource = new CfnResource(this, name, {
          type: definition.Type,
          properties: name === 'ApplicationInsightsMonitoring'
            ? { ...definition.Properties, AutoConfigurationEnabled: true }
            : definition.Properties,
        });
        resource.overrideLogicalId(name);
      }
    }
    this.templateOptions.description = 'AWS Warrior V2: native CDK stack powered by Cognito User Pools and Python 3.14 Durable Stateful Grader.';
    const authConfigJs = [
      '// Generated at deploy time by AWS CDK WarriorStack.',
      'window.__AWS_WARRIOR_AUTH__ = {',
      `  region: "${this.region}",`,
      `  userPoolId: "${userPool.userPoolId}",`,
      `  clientId: "${userPoolClient.userPoolClientId}",`,
      `  domain: "${cognitoHostedBaseUrl}",`,
      '};',
      '',
    ].join('\n');
    const upload = new deployment.BucketDeployment(this, 'WebsiteAssets', {
      sources: [
        deployment.Source.asset(join(assetRoot, 'website')),
        deployment.Source.data('src/auth-config.js', authConfigJs),
      ],
      destinationBucket: website,
      distribution, distributionPaths: ['/*'],
      memoryLimit: 1024,
    });
    upload.node.addDependency(api.deploymentStage);
    const outputs = {
      WebApiEndpoint: `https://${api.restApiId}.execute-api.${this.region}.${this.urlSuffix}/`,
      CognitoUserPoolId: userPool.userPoolId,
      CognitoClientId: userPoolClient.userPoolClientId,
      CognitoDomain: cognitoHostedBaseUrl,
      TestResultBucket: reports.bucketName,
      PassedTestTable: tables.PassedTestTable.tableName,
      FailedTestTable: tables.FailedTestTable.tableName,
      WebAppDomain: distribution.distributionDomainName,
      CloudFrontDistributionId: distribution.distributionId,
      WebAppS3BucketName: website.bucketName,
      WebsiteUrl: `https://${distribution.distributionDomainName}`,
    };
    for (const [name, value] of Object.entries(outputs)) {
      new CfnOutput(this, `${name}Output`, { value }).overrideLogicalId(name);
    }
  }

  private addVoice(
    resources: Record<string, Resource>,
    assetRoot: string,
    api: apigateway.RestApi,
    cognitoMethodAuth: apigateway.MethodOptions,
    cognitoUserPoolId: string,
    cognitoClientId: string,
  ): void {
    const agent = new assets.Asset(this, 'VoiceAgentCode', { path: join(assetRoot, 'voice-agent') });
    const backend = new assets.Asset(this, 'VoiceBackendCode', { path: join(assetRoot, 'voice') });
    new CfnParameter(this, 'VoiceModelId', {
      type: 'String', default: 'us.amazon.nova-2-lite-v1:0',
      allowedPattern: '(?:(?:us|eu|ap|global)[.])?amazon[.][a-zA-Z0-9.:-]+',
    });
    const replacements: Record<string, string> = {
      VoiceAgentCodeBucket: agent.s3BucketName,
      VoiceAgentCodeKey: agent.s3ObjectKey,
    };
    const replace = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(replace);
      if (value === null || typeof value !== 'object') return value;
      const record = value as Record<string, unknown>;
      if (typeof record.Ref === 'string' && replacements[record.Ref]) return replacements[record.Ref];
      if (typeof record['Fn::Sub'] === 'string') {
        const text = record['Fn::Sub'];
        const bindings = Object.fromEntries(Object.entries(replacements)
          .filter(([name]) => text.includes(`\${${name}}`)));
        return { 'Fn::Sub': Object.keys(bindings).length ? [text, bindings] : text };
      }
      return Object.fromEntries(Object.entries(record).map(([key, item]) => [key, replace(item)]));
    };
    for (const [name, definition] of Object.entries(resources)) {
      if (definition.Condition !== 'VoicePracticeEnabled' || name === 'VoicePracticeFunction') continue;
      const resource = new CfnResource(this, name, {
        type: definition.Type,
        properties: replace(definition.Properties) as Record<string, unknown>,
      });
      resource.overrideLogicalId(name);
      resource.cfnOptions.deletionPolicy = definition.DeletionPolicy;
      resource.cfnOptions.updateReplacePolicy = definition.UpdateReplacePolicy;
      resource.cfnOptions.metadata = definition.Metadata;
      if (name === 'VoiceAgentLogGroup') {
        resource.addOverride('DependsOn', ['VoiceLogConfiguratorLogGroup', 'VoiceLogConfiguratorLogPolicy']);
      } else if (definition.DependsOn) {
        resource.addOverride('DependsOn', definition.DependsOn);
      }
    }
    const logPolicy = new CfnResource(this, 'VoiceLogConfiguratorLogPolicy', {
      type: 'AWS::IAM::Policy',
      properties: {
        PolicyName: 'VoiceLogConfiguratorLogs',
        Roles: [{ Ref: 'VoiceLogConfiguratorRole' }],
        PolicyDocument: {
          Version: '2012-10-17',
          Statement: [{
            Effect: 'Allow',
            Action: ['logs:CreateLogGroup', 'logs:CreateLogStream', 'logs:PutLogEvents'],
            Resource: { 'Fn::Sub': 'arn:${AWS::Partition}:logs:${AWS::Region}:${AWS::AccountId}:log-group:/aws/lambda/${VoiceLogConfigurator}:*' },
          }],
        },
      },
    });
    logPolicy.overrideLogicalId('VoiceLogConfiguratorLogPolicy');
    const config = resources.VoicePracticeFunction.Properties;
    const policies = config.Policies as { Statement: Record<string, unknown>[] }[];
    const role = new CfnResource(this, 'VoicePracticeRole', {
      type: 'AWS::IAM::Role',
      properties: {
        AssumeRolePolicyDocument: {
          Version: '2012-10-17', Statement: [{
            Effect: 'Allow', Principal: { Service: 'lambda.amazonaws.com' }, Action: 'sts:AssumeRole',
          }],
        },
        ManagedPolicyArns: [
          Fn.sub('arn:${AWS::Partition}:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole'),
          Fn.sub('arn:${AWS::Partition}:iam::aws:policy/AWSXRayDaemonWriteAccess'),
        ],
        Policies: [{
          PolicyName: 'VoicePractice',
          PolicyDocument: {
            Version: '2012-10-17',
            Statement: [
              ...policies.flatMap(policy => policy.Statement),
              { Effect: 'Allow', Action: 'sqs:SendMessage', Resource: { 'Fn::GetAtt': ['VoiceFailureQueue', 'Arn'] } },
            ],
          },
        }],
      },
    });
    role.overrideLogicalId('VoicePracticeRole');
    const voiceEnv = (config.Environment as { Variables: Record<string, unknown> })?.Variables ?? {};
    const fn = new CfnResource(this, 'VoicePracticeFunction', {
      type: 'AWS::Lambda::Function',
      properties: {
        Runtime: 'nodejs22.x', Handler: config.Handler,
        Code: { S3Bucket: backend.s3BucketName, S3Key: backend.s3ObjectKey },
        Role: role.getAtt('Arn'), Timeout: config.Timeout, MemorySize: config.MemorySize,
        ReservedConcurrentExecutions: config.ReservedConcurrentExecutions,
        Environment: {
          Variables: {
            ...voiceEnv,
            COGNITO_USER_POOL_ID: cognitoUserPoolId,
            COGNITO_CLIENT_ID: cognitoClientId,
          },
        },
        TracingConfig: { Mode: 'Active' },
      },
    });
    fn.overrideLogicalId('VoicePracticeFunction');
    fn.addOverride('DependsOn', ['VoiceAgentLogGroup']);
    const selfInvokePolicy = new CfnResource(this, 'VoicePracticeSelfInvokePolicy', {
      type: 'AWS::IAM::Policy',
      properties: {
        PolicyName: 'VoicePracticeSelfInvoke',
        Roles: [role.ref],
        PolicyDocument: {
          Version: '2012-10-17',
          Statement: [{
            Effect: 'Allow',
            Action: 'lambda:InvokeFunction',
            Resource: fn.getAtt('Arn'),
          }],
        },
      },
    });
    selfInvokePolicy.overrideLogicalId('VoicePracticeSelfInvokePolicy');
    new lambda.CfnEventInvokeConfig(this, 'VoiceAsyncConfig', {
      functionName: fn.ref, qualifier: '$LATEST',
      maximumEventAgeInSeconds: 300, maximumRetryAttempts: 1,
      destinationConfig: { onFailure: { destination: Fn.getAtt('VoiceFailureQueue', 'Arn').toString() } },
    });
    const imported = lambda.Function.fromFunctionAttributes(this, 'VoiceApiHandler', {
      functionArn: fn.getAtt('Arn').toString(), sameEnvironment: true,
    });
    const events = config.Events as FunctionDefinition['Events'];
    for (const event of Object.values(events ?? {})) {
      const route = event.Properties;
      const requireCognito = route.Auth?.CognitoRequired ?? true;
      api.root.resourceForPath(route.Path).addMethod(route.Method.toUpperCase(),
        new apigateway.LambdaIntegration(imported),
        requireCognito ? cognitoMethodAuth : { authorizationType: apigateway.AuthorizationType.NONE });
    }
    for (const [name, value] of Object.entries({
      VoicePracticeTableName: Fn.ref('VoicePracticeTable'),
      VoicePracticeRuntimeArn: Fn.getAtt('VoiceAgentRuntime', 'AgentRuntimeArn').toString(),
      VoicePracticeAudioBucketName: Fn.ref('VoiceAudioBucket'),
      VoicePracticeFunctionName: fn.ref,
    })) new CfnOutput(this, name, { value });
  }

  private addStatefulGrader(
    assetRoot: string,
    statefulCode: lambda.Code,
    statefulLayer: lambda.ILayerVersion,
    tables: Record<string, dynamodb.ITable>,
    reports: s3.IBucket,
    api: apigateway.RestApi,
    cognitoMethodAuth: apigateway.MethodOptions,
    functions: Record<string, lambda.Function>,
    deploySampleRules = true,
    enableFaultInjection = false,
    voiceEnabled = false,
    sampleRulePackRoot?: string,
  ): {
    wsOrigin: origins.HttpOrigin;
    wsFn: lambda.Function;
    commandFn: lambda.Function;
    authSessionFn: lambda.Function;
    configFn: lambda.Function;
    gameSourceBucket: s3.Bucket;
    graderConfigTable: dynamodb.Table;
    taskStateTable: dynamodb.Table;
    gameSourceTable: dynamodb.Table;
    throttleTable: dynamodb.Table;
    executionGuardTable: dynamodb.Table;
  } {
    const gameSourceBucket = new s3.Bucket(this, 'GameSourceBucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      versioned: true,
      removalPolicy: RemovalPolicy.RETAIN,
    });
    logicalId(gameSourceBucket, 'GameSourceBucket');

    const graderConfigTable = new dynamodb.Table(this, 'GraderConfigTable', {
      partitionKey: { name: 'kind', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'id', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: RemovalPolicy.RETAIN,
    });
    logicalId(graderConfigTable, 'GraderConfigTable');

    const taskStateTable = new dynamodb.Table(this, 'TaskStateTable', {
      partitionKey: { name: 'email', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'gameTask', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: RemovalPolicy.RETAIN,
    });
    taskStateTable.addGlobalSecondaryIndex({
      indexName: 'StatusIndex',
      partitionKey: { name: 'email', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'status', type: dynamodb.AttributeType.STRING },
      projectionType: dynamodb.ProjectionType.ALL,
    });
    logicalId(taskStateTable, 'TaskStateTable');
    const resetMarksFn = functions.ResetMarksFunction;
    if (resetMarksFn) {
      resetMarksFn.addEnvironment('TASK_STATE_TABLE', taskStateTable.tableName);
      taskStateTable.grantReadWriteData(resetMarksFn);
    }
    for (const reportFn of [functions.GetPassedTestFunction, functions.GetTheLastFailedTestFunction]) {
      if (reportFn) {
        reportFn.addEnvironment('TEST_RESULT_BUCKET', reports.bucketName);
        reports.grantRead(reportFn);
      }
    }

    const gameSourceTable = new dynamodb.Table(this, 'GameSourceTable', {
      partitionKey: { name: 'game', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: RemovalPolicy.RETAIN,
    });
    logicalId(gameSourceTable, 'GameSourceTable');

    const throttleTable = new dynamodb.Table(this, 'WebSocketThrottleTable', {
      partitionKey: { name: 'scope_key', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: 'expires_at',
      removalPolicy: RemovalPolicy.DESTROY,
    });
    logicalId(throttleTable, 'WebSocketThrottleTable');
    tables.WebSocketThrottleTable = throttleTable;

    const authSessionFn = new lambda.Function(this, 'AuthSessionFunction', {
      code: statefulCode,
      handler: 'platform_api.app.auth_session_handler',
      runtime: lambda.Runtime.PYTHON_3_14,
      architecture: lambda.Architecture.X86_64,
      memorySize: 512,
      timeout: Duration.seconds(29),
      tracing: lambda.Tracing.ACTIVE,
      logGroup: this.lambdaLogGroup('AuthSessionFunction'),
      environment: {
        GAME_SESSION_TABLE: throttleTable.tableName,
      },
    });
    logicalId(authSessionFn, 'AuthSessionFunction');
    throttleTable.grantReadWriteData(authSessionFn);
    const authSessionIntegration = new apigateway.LambdaIntegration(authSessionFn);
    api.root.resourceForPath('/auth/me').addMethod('GET', authSessionIntegration, cognitoMethodAuth);
    api.root.resourceForPath('/game-session').addMethod('POST', authSessionIntegration, cognitoMethodAuth);

    const executionGuardTable = new dynamodb.Table(this, 'WebSocketExecutionGuardTable', {
      partitionKey: { name: 'scope_key', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: 'expires_at',
      removalPolicy: RemovalPolicy.DESTROY,
    });
    logicalId(executionGuardTable, 'WebSocketExecutionGuardTable');

    const commandFn = new lambda.Function(this, 'StatefulGameCommandFunction', {
      code: statefulCode,
      handler: 'game_command_handler.app.lambda_handler',
      runtime: lambda.Runtime.PYTHON_3_14,
      architecture: lambda.Architecture.X86_64,
      memorySize: 1024,
      timeout: Duration.seconds(900),
      durableConfig: { executionTimeout: Duration.hours(1) },
      tracing: lambda.Tracing.ACTIVE,
      logGroup: this.lambdaLogGroup('StatefulGameCommandFunction'),
      layers: [statefulLayer],
      environment: {
        AwsAccountTable: tables.AwsAccountTable.tableName,
        PassedTestTable: tables.PassedTestTable.tableName,
        FailedTestTable: tables.FailedTestTable.tableName,
        TaskStateTable: taskStateTable.tableName,
        GameSourceTable: gameSourceTable.tableName,
        GraderConfigTable: graderConfigTable.tableName,
        WebSocketExecutionGuardTable: executionGuardTable.tableName,
        GameSourceBucket: gameSourceBucket.bucketName,
        TestResultBucket: reports.bucketName,
        DEFAULT_PHASE_MAX_ATTEMPTS: '3',
        ENABLE_FAULT_INJECTION: enableFaultInjection ? 'true' : 'false',
        ...(voiceEnabled ? { VOICE_TABLE: Fn.ref('VoicePracticeTable') } : {}),
      },
    });
    logicalId(commandFn, 'StatefulGameCommandFunction');
    if (voiceEnabled) {
      commandFn.addToRolePolicy(new iam.PolicyStatement({
        actions: ['dynamodb:GetItem', 'dynamodb:PutItem', 'dynamodb:UpdateItem'],
        resources: [Fn.getAtt('VoicePracticeTable', 'Arn').toString()],
      }));
    }
    commandFn.role?.addManagedPolicy(
      iam.ManagedPolicy.fromAwsManagedPolicyName('service-role/AWSLambdaBasicDurableExecutionRolePolicy'),
    );
    const commandLiveAlias = new lambda.Alias(this, 'StatefulGameCommandLiveAlias', {
      aliasName: 'live',
      version: commandFn.currentVersion,
    });

    const wsFn = new lambda.Function(this, 'StatefulGameWebSocketHandlerFunction', {
      code: statefulCode,
      handler: 'game_ws_handler.app.lambda_handler',
      runtime: lambda.Runtime.PYTHON_3_14,
      architecture: lambda.Architecture.X86_64,
      memorySize: 512,
      timeout: Duration.seconds(29),
      tracing: lambda.Tracing.ACTIVE,
      logGroup: this.lambdaLogGroup('StatefulGameWebSocketHandlerFunction'),
      layers: [statefulLayer],
      environment: {
        GraderConfigTable: graderConfigTable.tableName,
        WebSocketThrottleTable: throttleTable.tableName,
        WebSocketExecutionGuardTable: executionGuardTable.tableName,
        GameCommandFunctionArn: commandLiveAlias.functionArn,
        ENABLE_FAULT_INJECTION: enableFaultInjection ? 'true' : 'false',
      },
    });
    logicalId(wsFn, 'StatefulGameWebSocketHandlerFunction');

    const configFn = new lambda.Function(this, 'GraderConfigFunction', {
      code: statefulCode,
      handler: 'grader_config_handler.app.lambda_handler',
      runtime: lambda.Runtime.PYTHON_3_14,
      architecture: lambda.Architecture.X86_64,
      memorySize: 512,
      timeout: Duration.seconds(29),
      tracing: lambda.Tracing.ACTIVE,
      logGroup: this.lambdaLogGroup('GraderConfigFunction'),
      environment: {
        GraderConfigTable: graderConfigTable.tableName,
        GameSourceTable: gameSourceTable.tableName,
      },
    });
    logicalId(configFn, 'GraderConfigFunction');
    graderConfigTable.grantReadData(configFn);
    gameSourceTable.grantReadData(configFn);

    api.root.resourceForPath('/grader-options').addMethod(
      'GET',
      new apigateway.LambdaIntegration(configFn),
      cognitoMethodAuth,
    );

    const wsApi = new apigatewayv2.WebSocketApi(this, 'GameWebSocketApi', {
      apiName: `${this.stackName}-game-ws`,
      routeSelectionExpression: '$request.body.action',
      connectRouteOptions: {
        integration: new apigatewayv2Integrations.WebSocketLambdaIntegration('GameWsConnect', wsFn),
      },
      disconnectRouteOptions: {
        integration: new apigatewayv2Integrations.WebSocketLambdaIntegration('GameWsDisconnect', wsFn),
      },
      defaultRouteOptions: {
        integration: new apigatewayv2Integrations.WebSocketLambdaIntegration('GameWsDefault', wsFn),
      },
    });
    const wsStage = new apigatewayv2.WebSocketStage(this, 'GameWebSocketStage', {
      webSocketApi: wsApi,
      stageName: 'ws',
      autoDeploy: true,
      throttle: { rateLimit: 50, burstLimit: 100 },
    });

    const wsManagementEndpoint = `https://${wsApi.apiId}.execute-api.${this.region}.${this.urlSuffix}/ws`;
    commandFn.addEnvironment('WS_MANAGEMENT_ENDPOINT', wsManagementEndpoint);
    wsFn.addEnvironment('WS_MANAGEMENT_ENDPOINT', wsManagementEndpoint);

    graderConfigTable.grantReadData(wsFn);
    throttleTable.grantReadWriteData(wsFn);
    executionGuardTable.grantReadWriteData(wsFn);
    commandLiveAlias.grantInvoke(wsFn);
    wsApi.grantManageConnections(wsFn);

    tables.AwsAccountTable.grantReadData(commandFn);
    commandFn.addEnvironment('GRADER_ACCOUNT_ID', this.account);
    commandFn.addToRolePolicy(new iam.PolicyStatement({
      actions: ['sts:AssumeRole'],
      resources: [`arn:${this.partition}:iam::*:role/AwsWarriorGraderRole*`],
      conditions: { StringNotEquals: { 'aws:ResourceAccount': this.account } },
    }));
    gameSourceTable.grantReadData(commandFn);
    graderConfigTable.grantReadData(commandFn);
    gameSourceBucket.grantRead(commandFn);
    taskStateTable.grantReadWriteData(commandFn);
    tables.PassedTestTable.grantReadWriteData(commandFn);
    tables.FailedTestTable.grantReadWriteData(commandFn);
    executionGuardTable.grantReadWriteData(commandFn);
    reports.grantReadWrite(commandFn);
    wsApi.grantManageConnections(commandFn);

    const seedBackendConfigs: Array<{
      constructId: string;
      id: string;
      label: string;
      description: string;
      order: string;
    }> = [
      {
        constructId: 'SeedBackendPython',
        id: 'python',
        label: 'Stateful CloudFormation Lab (Python)',
        description: 'Multi-phase setup, solve, check, and auto-cleanup',
        order: '1',
      },
    ];
    for (const backend of seedBackendConfigs) {
      const seedBackendCall: cr.AwsSdkCall = {
        service: 'DynamoDB',
        action: 'putItem',
        parameters: {
          TableName: graderConfigTable.tableName,
          Item: {
            kind: { S: 'BACKEND' },
            id: { S: backend.id },
            enabled: { BOOL: true },
            label: { S: backend.label },
            description: { S: backend.description },
            order: { N: backend.order },
          },
          ConditionExpression: 'attribute_not_exists(kind)',
        },
        physicalResourceId: cr.PhysicalResourceId.of(backend.constructId),
        ignoreErrorCodesMatching: 'ConditionalCheckFailedException',
      };
      new cr.AwsCustomResource(this, backend.constructId, {
        onCreate: seedBackendCall,
        onUpdate: seedBackendCall,
        installLatestAwsSdk: false,
        policy: cr.AwsCustomResourcePolicy.fromSdkCalls({
          resources: [graderConfigTable.tableArn],
        }),
      });
    }

    if (deploySampleRules) {
      if (sampleRulePackRoot) {
        validateRulePackMetadata(sampleRulePackRoot, 'sample');
      } else {
        validateRulePackZip(join(assetRoot, 'stateful-sample-assets', 'sample.zip'), 'sample');
      }
      const sampleS3Uri = `s3://${gameSourceBucket.bucketName}/sources/sample.zip`;
      const sampleUpload = new deployment.BucketDeployment(this, 'StatefulSampleRulesDeployment', {
        sources: [deployment.Source.asset(join(assetRoot, 'stateful-sample-assets'))],
        destinationBucket: gameSourceBucket,
        destinationKeyPrefix: 'sources',
        prune: false,
      });

      const seedGameSourceCall: cr.AwsSdkCall = {
        service: 'DynamoDB',
        action: 'putItem',
        parameters: {
          TableName: gameSourceTable.tableName,
          Item: {
            game: { S: 'sample' },
            source: { S: sampleS3Uri },
          },
          ConditionExpression: 'attribute_not_exists(game)',
        },
        physicalResourceId: cr.PhysicalResourceId.of('SeedSampleGameSource'),
        ignoreErrorCodesMatching: 'ConditionalCheckFailedException',
      };
      const seedGameSource = new cr.AwsCustomResource(this, 'SeedSampleGameSource', {
        onCreate: seedGameSourceCall,
        onUpdate: seedGameSourceCall,
        installLatestAwsSdk: false,
        policy: cr.AwsCustomResourcePolicy.fromSdkCalls({
          resources: [gameSourceTable.tableArn],
        }),
      });
      seedGameSource.node.addDependency(sampleUpload);

      const seedGraderConfigCall: cr.AwsSdkCall = {
        service: 'DynamoDB',
        action: 'putItem',
        parameters: {
          TableName: graderConfigTable.tableName,
          Item: {
            kind: { S: 'PYTHON_SOURCE' },
            id: { S: 'sample' },
            enabled: { BOOL: true },
            source: { S: sampleS3Uri },
            label: { S: 'AWS Sample Pack' },
            description: { S: 'Built-in public stateful AWS sample tasks' },
            order: { N: '5' },
            startsAt: { S: '' },
            endsAt: { S: '' },
            allowedEmails: { L: [] },
          },
          ConditionExpression: 'attribute_not_exists(kind)',
        },
        physicalResourceId: cr.PhysicalResourceId.of('SeedSampleGraderConfig'),
        ignoreErrorCodesMatching: 'ConditionalCheckFailedException',
      };
      const seedGraderConfig = new cr.AwsCustomResource(this, 'SeedSampleGraderConfig', {
        onCreate: seedGraderConfigCall,
        onUpdate: seedGraderConfigCall,
        installLatestAwsSdk: false,
        policy: cr.AwsCustomResourcePolicy.fromSdkCalls({
          resources: [graderConfigTable.tableArn],
        }),
      });
      seedGraderConfig.node.addDependency(sampleUpload);
    }

    for (const [name, value] of Object.entries({
      GameWebSocketUrl: wsStage.url,
      GameSourceBucketName: gameSourceBucket.bucketName,
      TaskStateTableName: taskStateTable.tableName,
      GameSourceTableName: gameSourceTable.tableName,
      GraderConfigTableName: graderConfigTable.tableName,
      GraderOptionsEndpoint: `${api.url}grader-options`,
    })) {
      new CfnOutput(this, `${name}Output`, { value }).overrideLogicalId(name);
    }

    return {
      wsOrigin: new origins.HttpOrigin(`${wsApi.apiId}.execute-api.${this.region}.${this.urlSuffix}`),
      wsFn,
      commandFn,
      authSessionFn,
      configFn,
      gameSourceBucket,
      graderConfigTable,
      taskStateTable,
      gameSourceTable,
      throttleTable,
      executionGuardTable,
    };
  }

  private addMultiplayer(
    assetRoot: string,
    statefulCode: lambda.Code,
    statefulLayer: lambda.ILayerVersion,
    tables: Record<string, dynamodb.ITable>,
    api: apigateway.RestApi,
    cognitoMethodAuth: apigateway.MethodOptions,
    props: WarriorStackProps,
    allowedOrigin: string,
  ): {
    roomTable: dynamodb.Table;
    imageArn: string;
    guardrailId: string;
    guardrailVersion: string;
    guardrailArn: string;
    allowedRoomsEnv: string;
    blocklistEnv: string;
  } {
    const mpRoomTable = new dynamodb.Table(this, 'MultiplayerRoomTable', {
      partitionKey: { name: 'roomId', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: 'expiresAt',
      removalPolicy: RemovalPolicy.DESTROY,
    });
    logicalId(mpRoomTable, 'MultiplayerRoomTable');

    const imageSlug = `${this.stackName.toLowerCase()}-mp-room`;
    const mpImageLogGroup = new logs.LogGroup(this, 'MultiplayerImageLogGroup', {
      logGroupName: `/aws/lambda/microvms/${imageSlug}-build`,
      retention: logs.RetentionDays.TWO_WEEKS,
      removalPolicy: RemovalPolicy.DESTROY,
    });
    const mpRuntimeLogGroup = new logs.LogGroup(this, 'MultiplayerRuntimeLogGroup', {
      logGroupName: `/aws/lambda/microvms/${imageSlug}`,
      retention: logs.RetentionDays.TWO_WEEKS,
      removalPolicy: RemovalPolicy.DESTROY,
    });

    const mpAsset = new assets.Asset(this, 'MultiplayerRoomServerAsset', {
      path: join(assetRoot, 'mp-room-server/room-server.zip'),
    });

    const mpBuildRole = new iam.Role(this, 'MultiplayerMicrovmBuildRole', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
    });
    mpAsset.grantRead(mpBuildRole);
    mpImageLogGroup.grantWrite(mpBuildRole);
    mpBuildRole.addToPolicy(new iam.PolicyStatement({
      actions: ['logs:CreateLogGroup', 'logs:CreateLogStream', 'logs:PutLogEvents'],
      resources: [
        mpImageLogGroup.logGroupArn,
        `${mpImageLogGroup.logGroupArn}:*`,
        `arn:${this.partition}:logs:${this.region}:${this.account}:log-group:/aws/lambda/microvms/*`,
      ],
    }));

    // Room server only emits runtime logs; it never touches student DynamoDB tables or S3 buckets.
    const mpExecRole = new iam.Role(this, 'MultiplayerMicrovmExecRole', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
    });
    mpExecRole.addToPolicy(new iam.PolicyStatement({
      actions: ['logs:CreateLogGroup', 'logs:CreateLogStream', 'logs:PutLogEvents'],
      resources: [
        mpRuntimeLogGroup.logGroupArn,
        `${mpRuntimeLogGroup.logGroupArn}:*`,
        `arn:${this.partition}:logs:${this.region}:${this.account}:log-group:/aws/lambda/microvms/*`,
      ],
    }));

    const httpIngressArn = `arn:${this.partition}:lambda:${this.region}:aws:network-connector:aws-network-connector:HTTP_INGRESS`;
    const internetEgressArn = `arn:${this.partition}:lambda:${this.region}:aws:network-connector:aws-network-connector:INTERNET_EGRESS`;

    const allowedMemTiers = [512, 1024, 2048, 4096, 8192];
    const minMemMiB = props.mpMinMemoryMiB ?? 1024;
    if (!allowedMemTiers.includes(minMemMiB)) {
      throw new Error(`mpMinMemoryMiB must be one of ${allowedMemTiers.join(', ')}`);
    }

    const mpImage = new lambda.CfnMicrovmImage(this, 'MultiplayerMicrovmImage', {
      name: imageSlug,
      description: 'AWS Warrior V2 Co-op Multiplayer Room Server',
      baseImageArn: `arn:${this.partition}:lambda:${this.region}:aws:microvm-image:al2023-1`,
      baseImageVersion: '4',
      buildRoleArn: mpBuildRole.roleArn,
      codeArtifact: { uri: `s3://${mpAsset.s3BucketName}/${mpAsset.s3ObjectKey}` },
      cpuConfigurations: [{ architecture: 'ARM_64' }],
      resources: [{ minimumMemoryInMiB: minMemMiB }],
      additionalOsCapabilities: [],
      egressNetworkConnectors: [internetEgressArn],
      environmentVariables: [
        { key: 'PORT', value: '8080' },
        { key: 'HOOKS_PORT', value: '9000' },
        {
          key: 'MP_AFK_TIMEOUT_MS',
          value: String(Math.max(0, Math.round(props.mpAfkTimeoutSeconds ?? 900)) * 1000),
        },
      ],
      hooks: {
        port: 9000,
        microvmImageHooks: { ready: 'ENABLED', readyTimeoutInSeconds: 60 },
        microvmHooks: {
          run: 'ENABLED',
          runTimeoutInSeconds: 15,
          suspend: 'ENABLED',
          suspendTimeoutInSeconds: 10,
          resume: 'ENABLED',
          resumeTimeoutInSeconds: 15,
          terminate: 'ENABLED',
          terminateTimeoutInSeconds: 10,
        },
      },
      logging: { cloudWatch: { logGroup: mpImageLogGroup.logGroupName } },
    });
    mpImage.node.addDependency(mpBuildRole);
    const mpBuildPolicy = mpBuildRole.node.tryFindChild('DefaultPolicy');
    if (mpBuildPolicy) mpImage.node.addDependency(mpBuildPolicy);
    mpImage.node.addDependency(mpImageLogGroup);

    const allowedRoomsEnv = (props.mpAllowedRooms ?? 'cloudlands').trim() || 'cloudlands';
    const defaultMaxVms = allowedRoomsEnv === '*'
      ? 1
      : Math.max(1, allowedRoomsEnv.split(',').map((s: string) => s.trim()).filter(Boolean).length);
    const maxActiveVms = Math.max(1, Math.round(props.mpMaxActiveMicrovms ?? defaultMaxVms));
    const maxIdleSec = Math.max(60, Math.round(props.mpMaxIdleSeconds ?? 600));
    const suspendedSec = Math.max(0, Math.round(props.mpSuspendedSeconds ?? 1800));
    const maxDurationSec = Math.max(60, Math.min(28800, Math.round(props.mpMaxDurationSeconds ?? 14400)));
    const activeHours = (props.mpActiveHours ?? '').trim();
    const maxNameChanges = Math.max(1, Math.min(100, Math.round(props.mpNameMaxChangesPerDay ?? 5)));
    const mpBlocklistTerms: string[] = [];
    const seenBlocklistTerms = new Set<string>();
    for (const line of String(props.mpNameBlocklist ?? '').split(/\r?\n/)) {
      const cleanedLine = line.trim();
      if (!cleanedLine || cleanedLine.startsWith('#')) continue;
      for (const rawPart of cleanedLine.split(',')) {
        const normalized = rawPart.trim().replace(/\s+/g, ' ').toLowerCase();
        if (!normalized || normalized.length > 100 || seenBlocklistTerms.has(normalized)) continue;
        seenBlocklistTerms.add(normalized);
        mpBlocklistTerms.push(normalized);
      }
    }
    const mpNameBlocklistEnv = mpBlocklistTerms.join(',');

    let mpGuardrail: bedrock.CfnGuardrail | undefined;
    let mpGuardrailVersion: bedrock.CfnGuardrailVersion | undefined;
    if (props.mpNameGuardrail !== false) {
      const guardrailSlug = `${this.stackName.replace(/[^0-9A-Za-z-_]/g, '-')}-mp-name-guardrail`.slice(0, 50);
      const customGuardrailWords = mpBlocklistTerms
        .filter(term => !term.startsWith('exact:'))
        .slice(0, 1000)
        .map(text => ({ text }));
      const guardrailProps: bedrock.CfnGuardrailProps = {
        name: guardrailSlug,
        description: 'AWS Warrior V2 Co-op display-name moderation guardrail',
        blockedInputMessaging: 'That display name is not allowed. Please choose another name.',
        blockedOutputsMessaging: 'Blocked.',
        contentPolicyConfig: {
          filtersConfig: (['HATE', 'INSULTS', 'SEXUAL', 'VIOLENCE', 'MISCONDUCT'] as const).map(type => ({
            type,
            inputStrength: 'HIGH',
            outputStrength: 'NONE',
          })),
        },
        wordPolicyConfig: {
          managedWordListsConfig: [{ type: 'PROFANITY' }],
          ...(customGuardrailWords.length > 0 ? { wordsConfig: customGuardrailWords } : {}),
        },
        sensitiveInformationPolicyConfig: {
          piiEntitiesConfig: (
            ['EMAIL', 'PHONE', 'CREDIT_DEBIT_CARD_NUMBER', 'AWS_ACCESS_KEY', 'AWS_SECRET_KEY'] as const
          ).map(type => ({ type, action: 'BLOCK' })),
        },
      };
      mpGuardrail = new bedrock.CfnGuardrail(this, 'MultiplayerNameGuardrail', guardrailProps);
      const specHash = createHash('sha256').update(JSON.stringify(guardrailProps)).digest('hex').slice(0, 8);
      mpGuardrailVersion = new bedrock.CfnGuardrailVersion(this, 'MultiplayerNameGuardrailVersion', {
        guardrailIdentifier: mpGuardrail.attrGuardrailId,
        description: `Pinned immutable version (${specHash})`,
      });
      mpGuardrailVersion.addResourceDependency(mpGuardrail);
    }

    const mpControlFn = new lambda.Function(this, 'MultiplayerControlFunction', {
      code: statefulCode,
      handler: 'multiplayer_handler.app.lambda_handler',
      runtime: lambda.Runtime.PYTHON_3_14,
      architecture: lambda.Architecture.X86_64,
      memorySize: 512,
      timeout: Duration.seconds(29),
      tracing: lambda.Tracing.ACTIVE,
      logGroup: this.lambdaLogGroup('MultiplayerControlFunction'),
      layers: [statefulLayer],
      environment: {
        EXAM_MODE: 'false',
        MP_ENABLED: 'true',
        MP_ROOM_TABLE: mpRoomTable.tableName,
        MP_MICROVM_IMAGE_ARN: mpImage.attrImageArn,
        MP_MICROVM_IMAGE_VERSION: mpImage.attrLatestActiveImageVersion,
        MP_MICROVM_EXEC_ROLE_ARN: mpExecRole.roleArn,
        MP_HTTP_INGRESS_ARN: httpIngressArn,
        MP_INTERNET_EGRESS_ARN: internetEgressArn,
        MP_RUNTIME_LOG_GROUP: mpRuntimeLogGroup.logGroupName,
        MP_MICROVM_PORT: '8080',
        MP_ALLOWED_ROOMS: allowedRoomsEnv,
        MP_MAX_ACTIVE_MICROVMS: String(maxActiveVms),
        MP_MAX_IDLE_SECONDS: String(maxIdleSec),
        MP_SUSPENDED_SECONDS: String(suspendedSec),
        MP_MAX_DURATION_SECONDS: String(maxDurationSec),
        MP_ACTIVE_HOURS: activeHours,
        MP_NAME_GUARDRAIL_ID: mpGuardrail ? mpGuardrail.attrGuardrailId : '',
        MP_NAME_GUARDRAIL_VERSION: mpGuardrailVersion ? mpGuardrailVersion.attrVersion : '',
        MP_NAME_BLOCKLIST: mpNameBlocklistEnv,
        MP_NAME_MAX_CHANGES_PER_DAY: String(maxNameChanges),
        GAME_SESSION_TABLE: tables.WebSocketThrottleTable?.tableName ?? '',
        ALLOWED_ORIGIN: allowedOrigin,
      },
    });
    logicalId(mpControlFn, 'MultiplayerControlFunction');

    mpRoomTable.grantReadWriteData(mpControlFn);
    tables.WebSocketThrottleTable?.grantReadWriteData(mpControlFn);
    if (mpGuardrail) {
      mpControlFn.addToRolePolicy(new iam.PolicyStatement({
        actions: ['bedrock:ApplyGuardrail'],
        resources: [mpGuardrail.attrGuardrailArn],
      }));
    }
    mpControlFn.addToRolePolicy(new iam.PolicyStatement({
      actions: [
        'lambda:RunMicrovm',
        'lambda:GetMicrovm',
        'lambda:ResumeMicrovm',
        'lambda:SuspendMicrovm',
        'lambda:TerminateMicrovm',
        'lambda:CreateMicrovmAuthToken',
      ],
      resources: [
        mpImage.attrImageArn,
        `${mpImage.attrImageArn}:*`,
        `${mpImage.attrImageArn}/*`,
        `arn:${this.partition}:lambda:${this.region}:${this.account}:microvm:*`,
        `arn:${this.partition}:lambda:${this.region}:${this.account}:microvm/*`,
      ],
    }));
    mpControlFn.addToRolePolicy(new iam.PolicyStatement({
      actions: ['lambda:ListMicrovms'],
      resources: ['*'],
    }));
    mpControlFn.addToRolePolicy(new iam.PolicyStatement({
      actions: ['lambda:PassNetworkConnector'],
      resources: [httpIngressArn, internetEgressArn],
    }));
    mpControlFn.addToRolePolicy(new iam.PolicyStatement({
      actions: ['iam:PassRole'],
      resources: [mpExecRole.roleArn],
      conditions: { StringEquals: { 'iam:PassedToService': 'lambda.amazonaws.com' } },
    }));

    const mpIntegration = new apigateway.LambdaIntegration(mpControlFn);
    api.root.resourceForPath('/mp/join').addMethod('POST', mpIntegration, cognitoMethodAuth);
    api.root.resourceForPath('/mp/status').addMethod('GET', mpIntegration, cognitoMethodAuth);

    const shutdownCron = props.mpShutdownCron?.trim();
    if (shutdownCron) {
      new events.Rule(this, 'MultiplayerShutdownRule', {
        description: 'Terminate active Co-op Multiplayer MicroVMs on schedule to control lab hours',
        schedule: events.Schedule.expression(shutdownCron),
        targets: [
          new targets.LambdaFunction(mpControlFn, {
            event: events.RuleTargetInput.fromObject({ action: 'mp_sweep', forceTerminate: true }),
          }),
        ],
      });
    }

    for (const [name, value] of Object.entries({
      MultiplayerRoomTableName: mpRoomTable.tableName,
      MultiplayerMicrovmImageArn: mpImage.attrImageArn,
      MultiplayerJoinEndpoint: `${api.url}mp/join`,
      ...(mpGuardrail && mpGuardrailVersion
        ? {
            MultiplayerNameGuardrailId: mpGuardrail.attrGuardrailId,
            MultiplayerNameGuardrailVersion: mpGuardrailVersion.attrVersion,
          }
        : {}),
    })) {
      new CfnOutput(this, `${name}Output`, { value }).overrideLogicalId(name);
    }

    return {
      roomTable: mpRoomTable,
      imageArn: mpImage.attrImageArn,
      guardrailId: mpGuardrail ? mpGuardrail.attrGuardrailId : '',
      guardrailVersion: mpGuardrailVersion ? mpGuardrailVersion.attrVersion : '',
      guardrailArn: mpGuardrail ? mpGuardrail.attrGuardrailArn : '',
      allowedRoomsEnv,
      blocklistEnv: mpNameBlocklistEnv,
    };
  }

  private addTeacherAdmin(cfg: {
    statefulCode: lambda.Code;
    statefulLayer: lambda.ILayerVersion;
    tables: Record<string, dynamodb.ITable>;
    reports: s3.IBucket;
    api: apigateway.RestApi;
    distribution: cloudfront.Distribution;
    userPool: cognito.UserPool;
    userPoolClient: cognito.UserPoolClient;
    voiceEnabled: boolean;
    statefulResources: {
      gameSourceBucket: s3.Bucket;
      graderConfigTable: dynamodb.Table;
      taskStateTable: dynamodb.Table;
      gameSourceTable: dynamodb.Table;
      throttleTable: dynamodb.Table;
      executionGuardTable: dynamodb.Table;
    };
    mpResources?: {
      roomTable: dynamodb.Table;
      imageArn: string;
      guardrailId: string;
      guardrailVersion: string;
      guardrailArn: string;
      allowedRoomsEnv: string;
      blocklistEnv: string;
    };
  }): dynamodb.Table {
    const auditTable = new dynamodb.Table(this, 'AdminAuditTable', {
      partitionKey: { name: 'pk', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'sk', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: 'expiresAt',
      removalPolicy: RemovalPolicy.RETAIN,
    });
    logicalId(auditTable, 'AdminAuditTable');

    const { statefulResources, mpResources } = cfg;
    const adminFn = new lambda.Function(this, 'TeacherAdminFunction', {
      code: cfg.statefulCode,
      handler: 'teacher_admin.app.lambda_handler',
      runtime: lambda.Runtime.PYTHON_3_14,
      architecture: lambda.Architecture.X86_64,
      memorySize: 1024,
      timeout: Duration.seconds(29),
      tracing: lambda.Tracing.ACTIVE,
      logGroup: this.lambdaLogGroup('TeacherAdminFunction'),
      layers: [cfg.statefulLayer],
      environment: {
        STACK_NAME: this.stackName,
        REST_API_ID: cfg.api.restApiId,
        COGNITO_USER_POOL_ID: cfg.userPool.userPoolId,
        COGNITO_CLIENT_ID: cfg.userPoolClient.userPoolClientId,
        ADMIN_AUDIT_TABLE: auditTable.tableName,
        AWS_ACCOUNT_TABLE: cfg.tables.AwsAccountTable.tableName,
        PASSED_TEST_TABLE: cfg.tables.PassedTestTable.tableName,
        FAILED_TEST_TABLE: cfg.tables.FailedTestTable.tableName,
        TASK_STATE_TABLE: statefulResources.taskStateTable.tableName,
        GAME_SOURCE_TABLE: statefulResources.gameSourceTable.tableName,
        GAME_SOURCE_BUCKET: statefulResources.gameSourceBucket.bucketName,
        GRADER_CONFIG_TABLE: statefulResources.graderConfigTable.tableName,
        TEST_RESULT_BUCKET: cfg.reports.bucketName,
        GAME_SESSION_TABLE: statefulResources.throttleTable.tableName,
        EXECUTION_GUARD_TABLE: statefulResources.executionGuardTable.tableName,
        ...(cfg.voiceEnabled ? { VOICE_PRACTICE_TABLE: Fn.ref('VoicePracticeTable') } : {}),
        ...(mpResources ? {
          MP_ROOM_TABLE: mpResources.roomTable.tableName,
          MP_MICROVM_IMAGE_ARN: mpResources.imageArn,
          MP_NAME_GUARDRAIL_ID: mpResources.guardrailId,
          MP_NAME_GUARDRAIL_VERSION: mpResources.guardrailVersion,
          MP_ALLOWED_ROOMS: mpResources.allowedRoomsEnv,
          MP_NAME_BLOCKLIST: mpResources.blocklistEnv,
        } : {}),
      },
    });
    logicalId(adminFn, 'TeacherAdminFunction');

    // AwsAccountTable: IAM-enforced metadata-only reads (blocks AccessKeyId/SecretAccessKey/SessionToken) + DeleteItem solely for audited unbinding.
    adminFn.addToRolePolicy(new iam.PolicyStatement({
      actions: ['dynamodb:GetItem', 'dynamodb:BatchGetItem', 'dynamodb:Scan', 'dynamodb:Query'],
      resources: [
        cfg.tables.AwsAccountTable.tableArn,
        `${cfg.tables.AwsAccountTable.tableArn}/index/*`,
      ],
      conditions: {
        'ForAllValues:StringEquals': {
          'dynamodb:Attributes': ['User', 'Time', 'AwsAccountNumber', 'AuthMode', 'RoleArn', 'OwnerEmail'],
        },
        StringEqualsIfExists: {
          'dynamodb:Select': 'SPECIFIC_ATTRIBUTES',
        },
      },
    }));
    adminFn.addToRolePolicy(new iam.PolicyStatement({
      actions: ['dynamodb:DeleteItem'],
      resources: [cfg.tables.AwsAccountTable.tableArn],
    }));
    cfg.reports.grantRead(adminFn);
    auditTable.grantReadWriteData(adminFn);
    cfg.tables.PassedTestTable.grantReadWriteData(adminFn);
    cfg.tables.FailedTestTable.grantReadWriteData(adminFn);
    statefulResources.taskStateTable.grantReadWriteData(adminFn);
    statefulResources.gameSourceTable.grantReadWriteData(adminFn);
    statefulResources.graderConfigTable.grantReadWriteData(adminFn);
    statefulResources.throttleTable.grantReadWriteData(adminFn);
    statefulResources.executionGuardTable.grantReadWriteData(adminFn);
    statefulResources.gameSourceBucket.grantReadWrite(adminFn);

    adminFn.addToRolePolicy(new iam.PolicyStatement({
      actions: [
        'cognito-idp:ListUsers',
        'cognito-idp:ListUsersInGroup',
        'cognito-idp:AdminGetUser',
        'cognito-idp:AdminCreateUser',
        'cognito-idp:AdminSetUserPassword',
        'cognito-idp:AdminDisableUser',
        'cognito-idp:AdminEnableUser',
        'cognito-idp:AdminDeleteUser',
        'cognito-idp:AdminUserGlobalSignOut',
        'cognito-idp:AdminAddUserToGroup',
        'cognito-idp:AdminRemoveUserFromGroup',
        'cognito-idp:AdminListGroupsForUser',
      ],
      resources: [cfg.userPool.userPoolArn],
    }));

    if (cfg.voiceEnabled) {
      adminFn.addToRolePolicy(new iam.PolicyStatement({
        actions: [
          'dynamodb:GetItem',
          'dynamodb:PutItem',
          'dynamodb:UpdateItem',
          'dynamodb:DeleteItem',
          'dynamodb:Query',
          'dynamodb:Scan',
        ],
        resources: [Fn.getAtt('VoicePracticeTable', 'Arn').toString()],
      }));
    }

    if (mpResources) {
      mpResources.roomTable.grantReadWriteData(adminFn);
      adminFn.addToRolePolicy(new iam.PolicyStatement({
        actions: ['lambda:ListMicrovms'],
        resources: ['*'],
      }));
      adminFn.addToRolePolicy(new iam.PolicyStatement({
        actions: ['lambda:GetMicrovm', 'lambda:SuspendMicrovm', 'lambda:TerminateMicrovm'],
        resources: [
          mpResources.imageArn,
          `${mpResources.imageArn}:*`,
          `${mpResources.imageArn}/*`,
          `arn:${this.partition}:lambda:${this.region}:${this.account}:microvm:*`,
          `arn:${this.partition}:lambda:${this.region}:${this.account}:microvm/*`,
        ],
      }));
      if (mpResources.guardrailArn) {
        adminFn.addToRolePolicy(new iam.PolicyStatement({
          actions: ['bedrock:ApplyGuardrail'],
          resources: [mpResources.guardrailArn],
        }));
      }
    }

    const adminApi = new apigateway.RestApi(this, 'TeacherAdminApi', {
      restApiName: `${this.stackName}-teacher-admin-api`,
      cloudWatchRole: false,
      binaryMediaTypes: [
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      ],
      deployOptions: {
        stageName: 'Admin',
        tracingEnabled: true,
        throttlingRateLimit: 20,
        throttlingBurstLimit: 40,
      },
      defaultCorsPreflightOptions: {
        allowOrigins: apigateway.Cors.ALL_ORIGINS,
        allowHeaders: [...apigateway.Cors.DEFAULT_HEADERS, 'Authorization'],
        allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
        maxAge: Duration.minutes(10),
      },
    });
    logicalId(adminApi, 'TeacherAdminApi');
    for (const [name, type] of Object.entries({
      Default4xx: apigateway.ResponseType.DEFAULT_4XX,
      Default5xx: apigateway.ResponseType.DEFAULT_5XX,
      Unauthorized: apigateway.ResponseType.UNAUTHORIZED,
      AccessDenied: apigateway.ResponseType.ACCESS_DENIED,
    })) {
      adminApi.addGatewayResponse(name, {
        type,
        responseHeaders: {
          'Access-Control-Allow-Origin': "'*'",
          'Access-Control-Allow-Headers': "'Content-Type,X-Amz-Date,Authorization,X-Amz-Security-Token'",
          'Access-Control-Allow-Methods': "'GET,POST,PUT,DELETE,OPTIONS'",
        },
      });
    }
    const adminAuthorizer = new apigateway.CognitoUserPoolsAuthorizer(this, 'AdminCognitoAuthorizer', {
      cognitoUserPools: [cfg.userPool],
      identitySource: 'method.request.header.Authorization',
    });
    const adminMethodAuth: apigateway.MethodOptions = {
      authorizationType: apigateway.AuthorizationType.COGNITO,
      authorizer: adminAuthorizer,
    };

    const adminIntegration = new apigateway.LambdaIntegration(adminFn);
    adminApi.root.addMethod('ANY', adminIntegration, adminMethodAuth);
    adminApi.root.addResource('{proxy+}').addMethod('ANY', adminIntegration, adminMethodAuth);

    cfg.distribution.addBehavior(
      'Admin/*',
      new origins.HttpOrigin(`${adminApi.restApiId}.execute-api.${this.region}.${this.urlSuffix}`),
      {
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.HTTPS_ONLY,
        allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
        cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
        originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
      },
    );

    for (const [name, value] of Object.entries({
      AdminAuditTableName: auditTable.tableName,
      TeacherAdminApiEndpoint: adminApi.url,
      TeacherAdminUrl: `https://${cfg.distribution.distributionDomainName}/admin.html`,
    })) {
      new CfnOutput(this, `${name}Output`, { value }).overrideLogicalId(name);
    }
    return auditTable;
  }

  private lambdaLogGroup(id: string): logs.LogGroup {
    return new logs.LogGroup(this, `${id}LogGroup`, {
      retention: logs.RetentionDays.TWO_WEEKS,
      removalPolicy: RemovalPolicy.DESTROY,
    });
  }
}
