import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { App } from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { WARRIOR_RESOURCES } from '../lib/warrior-resources';
import { WarriorStack, WarriorStackProps, validateRulePackMetadata, validateRulePackZip } from '../lib/warrior-stack';

function writeStoredZip(zipPath: string, entries: Record<string, string>): void {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const [name, text] of Object.entries(entries)) {
    const nameBuf = Buffer.from(name, 'utf8');
    const dataBuf = Buffer.from(text, 'utf8');

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(0, 8); // stored
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(0, 14);
    localHeader.writeUInt32LE(dataBuf.length, 18);
    localHeader.writeUInt32LE(dataBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);
    localParts.push(localHeader, nameBuf, dataBuf);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(0, 16);
    centralHeader.writeUInt32LE(dataBuf.length, 20);
    centralHeader.writeUInt32LE(dataBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);
    centralParts.push(centralHeader, nameBuf);

    offset += localHeader.length + nameBuf.length + dataBuf.length;
  }

  const centralSize = centralParts.reduce((sum, b) => sum + b.length, 0);
  const count = Object.keys(entries).length;
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(count, 8);
  eocd.writeUInt16LE(count, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  writeFileSync(zipPath, Buffer.concat([...localParts, ...centralParts, eocd]));
}

const VALID_SAMPLE_META = {
  title: 'SQS Queue Basic',
  difficulty: 'beginner',
  marks: 20,
  estimated_minutes: 15,
  setup_seconds_estimate: 1,
  check_seconds_estimate: 1,
  check_fail_seconds_estimate: 1,
  cleanup_seconds_estimate: 66,
};

function writeValidSampleZip(zipPath: string): void {
  writeStoredZip(zipPath, {
    'conftest.py': '# fixture\n',
    'tests/sample/001_sqs_basic/challenge.md': '# SQS Challenge\nCreate the SQS queue.\n',
    'tests/sample/001_sqs_basic/instruction.md': '# SQS Guide\nStep-by-step instructions.\n',
    'tests/sample/001_sqs_basic/session.json': JSON.stringify({ queue_name: 'q-{{random_name()}}' }),
    'tests/sample/001_sqs_basic/metadata.json': JSON.stringify(VALID_SAMPLE_META),
  });
}

function verifyReferences(template: Template) {
  const json = template.toJSON();
  const edges = new Map<string, Set<string>>();
  for (const [id, resource] of Object.entries(json.Resources)) {
    const dependencies = new Set<string>();
    const reference = (name: string) => {
      if (name.startsWith('AWS::') || json.Parameters?.[name]) return;
      assert.ok(json.Resources[name], `${id} references missing resource ${name}`);
      dependencies.add(name);
    };
    const visit = (value: unknown) => {
      if (Array.isArray(value)) { value.forEach(visit); return; }
      if (value === null || typeof value !== 'object') return;
      const node = value as Record<string, unknown>;
      if (typeof node.Ref === 'string') reference(node.Ref);
      if (Array.isArray(node['Fn::GetAtt'])) reference(String(node['Fn::GetAtt'][0]));
      if (node['Fn::Sub']) {
        const [text, bindings] = typeof node['Fn::Sub'] === 'string'
          ? [node['Fn::Sub'], {}]
          : node['Fn::Sub'] as [string, Record<string, unknown>];
        for (const match of text.matchAll(/\$\{([^!}][^}]*)\}/g)) {
          if (!(match[1] in bindings)) reference(match[1].split('.')[0]);
        }
      }
      Object.values(node).forEach(visit);
    };
    visit(resource);
    const explicit = (resource as { DependsOn?: string | string[] }).DependsOn ?? [];
    for (const dependency of typeof explicit === 'string' ? [explicit] : explicit) reference(dependency);
    edges.set(id, dependencies);
  }
  const complete = new Set<string>();
  const check = (id: string, path: Set<string>) => {
    assert.ok(!path.has(id), `Circular dependency: ${[...path, id].join(' -> ')}`);
    if (complete.has(id)) return;
    for (const next of edges.get(id) ?? []) check(next, new Set([...path, id]));
    complete.add(id);
  };
  for (const id of edges.keys()) check(id, new Set());
}

function synth(
  exam: boolean,
  voice: boolean,
  deploySample = true,
  multiplayer = false,
  extraProps: Partial<WarriorStackProps> = {},
) {
  const directory = mkdtempSync(join(tmpdir(), 'warrior-cdk-'));
  try {
    const assetDirs = [
      'website', 'voice', 'voice-agent',
      'stateful-grader', 'stateful-grader-layer', 'stateful-sample-assets',
    ];
    if (multiplayer) assetDirs.push('mp-room-server');
    for (const asset of assetDirs) {
      mkdirSync(join(directory, asset));
      if (asset === 'stateful-sample-assets') {
        writeValidSampleZip(join(directory, asset, 'sample.zip'));
      } else if (asset === 'mp-room-server') {
        writeStoredZip(join(directory, asset, 'room-server.zip'), {
          Dockerfile: 'FROM public.ecr.aws/docker/library/node:22-alpine\n',
        });
      } else {
        writeFileSync(join(directory, asset, 'fixture.txt'), 'test asset');
      }
    }
    writeFileSync(join(directory, 'manifest.json'), JSON.stringify({ exam, voice, multiplayer, deploySample }));
    const app = new App({ outdir: join(directory, 'out') });
    const stack = new WarriorStack(app, 'TestWarrior', {
      env: { account: '111111111111', region: 'us-east-1' },
      examMode: exam, voiceEnabled: voice, multiplayerEnabled: multiplayer,
      deploySampleRules: deploySample, assetRoot: directory,
      ...extraProps,
    });
    const template = Template.fromStack(stack);
    app.synth();
    verifyReferences(template);
    return template;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test('deploys native Python backend and website together without SAM, .NET, or endpoint parameters', () => {
  const template = synth(false, false);
  const json = template.toJSON();
  assert.equal(json.Transform, undefined);
  assert.equal(json.Parameters.SecretHash.NoEcho, true);
  assert.equal(json.Parameters.SecretHash.Default, undefined);
  assert.equal(json.Parameters.WebApiEndpoint, undefined);
  assert.ok(!JSON.stringify(json).includes('dotnet8'));
  template.resourceCountIs('AWS::StepFunctions::StateMachine', 0);
  template.resourceCountIs('AWS::Scheduler::Schedule', 0);
  template.resourceCountIs('AWS::ApiGateway::Account', 0);
  template.resourceCountIs('AWS::DynamoDB::Table', 11);
  template.hasResourceProperties('Custom::CDKBucketDeployment', {
    DestinationBucketName: { Ref: 'WebAppS3Bucket' },
    DistributionId: { Ref: 'CloudFrontDistribution' },
    DistributionPaths: ['/*'],
  });
  const behaviors = json.Resources.CloudFrontDistribution.Properties.DistributionConfig.CacheBehaviors as {
    PathPattern: string;
  }[];
  assert.deepEqual(behaviors.map(b => b.PathPattern), ['Prod/*', 'ws', 'Admin/*']);
  assert.ok(!JSON.stringify(json.Outputs).includes('SecretHash'));
  assert.ok(!JSON.stringify(json.Outputs).includes('AdminPassword'));
});

test('retains the route contracts, API-key requirements and function environment', () => {
  const template = synth(true, false);
  const methods = Object.values(template.findResources('AWS::ApiGateway::Method')) as {
    Properties: { HttpMethod: string; ApiKeyRequired?: boolean; RestApiId: unknown;
      ResourceId: { Ref?: string }; Integration: unknown };
  }[];
  const json = template.toJSON();
  const routePath = (resourceId: { Ref?: string }): string => {
    if (!resourceId.Ref) return '';
    const resource = json.Resources[resourceId.Ref].Properties;
    return `${routePath(resource.ParentId)}/${resource.PathPart}`;
  };
  for (const [id, resource] of Object.entries(WARRIOR_RESOURCES) as [string, {
    Type: string; Condition?: string; Properties: {
      Handler: string; Environment: unknown; Events?: Record<string, {
        Properties: { Path: string; Method: string; RestApiId: { Ref: string }; Auth?: { ApiKeyRequired: boolean } };
      }>;
    };
  }][]) {
    if (resource.Type !== 'AWS::Serverless::Function' || resource.Condition) continue;
    const fn = template.toJSON().Resources[id];
    assert.equal(fn.Properties.Runtime, 'python3.14');
    assert.equal(fn.Properties.Handler, resource.Properties.Handler);
    if (id === 'ResetMarksFunction') {
      assert.ok(fn.Properties.Environment.Variables.TASK_STATE_TABLE);
    } else if (id === 'GetPassedTestFunction' || id === 'GetTheLastFailedTestFunction') {
      assert.ok(fn.Properties.Environment.Variables.TEST_RESULT_BUCKET);
      const { TEST_RESULT_BUCKET: _ignored, ...restVars } = fn.Properties.Environment.Variables;
      assert.deepEqual({ Variables: restVars }, resource.Properties.Environment);
    } else if (id === 'KeyTestFunction') {
      assert.ok(fn.Properties.Environment.Variables.GAME_SESSION_TABLE);
      const { GAME_SESSION_TABLE: _ignored, ...restVars } = fn.Properties.Environment.Variables;
      assert.deepEqual({ Variables: restVars }, resource.Properties.Environment);
    } else {
      assert.deepEqual(fn.Properties.Environment, resource.Properties.Environment);
    }
    for (const event of Object.values(resource.Properties.Events ?? {})) {
      if (event.Properties.Method.toUpperCase() === 'OPTIONS') continue;
      const expectedKey = event.Properties.Auth?.ApiKeyRequired ??
        event.Properties.RestApiId.Ref === 'ApiGatewayApi';
      assert.ok(methods.some(method =>
        method.Properties.HttpMethod === event.Properties.Method.toUpperCase() &&
        routePath(method.Properties.ResourceId) === event.Properties.Path &&
        JSON.stringify(method.Properties.RestApiId) === JSON.stringify(event.Properties.RestApiId) &&
        method.Properties.ApiKeyRequired === expectedKey &&
        JSON.stringify(method.Properties.Integration).includes(id)));
    }
  }
    for (const table of Object.values(template.findResources('AWS::DynamoDB::Table')) as {
    DeletionPolicy: string; UpdateReplacePolicy: string; Properties?: { TimeToLiveSpecification?: unknown };
  }[]) {
    if (table.Properties?.TimeToLiveSpecification) continue;
    assert.equal(table.DeletionPolicy, 'Retain');
    assert.equal(table.UpdateReplacePolicy, 'Retain');
  }
});

test('voice deployment uses CDK assets and preserves encryption, async failures and public pairing routes', () => {
  const template = synth(false, true);
  const json = template.toJSON();
  assert.equal(json.Parameters.VoiceAgentCodeBucket, undefined);
  assert.equal(json.Parameters.VoiceAgentCodeKey, undefined);
  template.resourceCountIs('AWS::BedrockAgentCore::Runtime', 1);
  template.hasResourceProperties('AWS::Lambda::EventInvokeConfig', {
    FunctionName: { Ref: 'VoicePracticeFunction' },
    MaximumRetryAttempts: 1,
    DestinationConfig: { OnFailure: { Destination: { 'Fn::GetAtt': ['VoiceFailureQueue', 'Arn'] } } },
  });
  assert.deepEqual(json.Resources.VoicePracticeFunction.DependsOn, ['VoiceAgentLogGroup']);
  template.resourceCountIs('AWS::KMS::Key', 0);
  for (const name of ['VoicePracticeLogGroup', 'VoiceLogConfiguratorLogGroup', 'VoiceAgentLogGroup']) {
    assert.equal(json.Resources[name].Properties.KmsKeyId, undefined);
  }
  assert.ok(!JSON.stringify(json).includes('kms:'));
  const methods = Object.values(template.findResources('AWS::ApiGateway::Method')) as {
    Properties: { HttpMethod: string; ApiKeyRequired: boolean; Integration?: { Uri?: unknown } };
  }[];
  assert.equal(methods.filter(method => method.Properties.ApiKeyRequired === false &&
    method.Properties.HttpMethod !== 'OPTIONS' &&
    JSON.stringify(method.Properties.Integration).includes('VoicePracticeFunction')).length, 2);
  assert.ok(!JSON.stringify(json).includes('voice-agent-not-configured'));
  template.hasResourceProperties('AWS::IAM::Policy', {
    PolicyName: 'VoicePracticeSelfInvoke',
    Roles: [{ Ref: 'VoicePracticeRole' }],
    PolicyDocument: {
      Statement: [{
        Effect: 'Allow',
        Action: 'lambda:InvokeFunction',
        Resource: { 'Fn::GetAtt': ['VoicePracticeFunction', 'Arn'] },
      }],
    },
  });
  assert.ok(!JSON.stringify(json.Resources.VoicePracticeRole).includes('VoicePracticeFunction-*'));
  template.hasResourceProperties('AWS::IAM::Policy', {
    PolicyName: 'VoiceLogConfiguratorLogs',
    Roles: [{ Ref: 'VoiceLogConfiguratorRole' }],
    PolicyDocument: {
      Statement: [{
        Effect: 'Allow',
        Action: ['logs:CreateLogGroup', 'logs:CreateLogStream', 'logs:PutLogEvents'],
        Resource: { 'Fn::Sub': 'arn:${AWS::Partition}:logs:${AWS::Region}:${AWS::AccountId}:log-group:/aws/lambda/${VoiceLogConfigurator}:*' },
      }],
    },
  });
  assert.ok(!JSON.stringify(json.Resources.VoiceLogConfiguratorRole).includes('VoiceLogConfigurator-*'));
  assert.deepEqual(
    json.Resources.StatefulGameCommandFunction.Properties.Environment.Variables.VOICE_TABLE,
    { Ref: 'VoicePracticeTable' },
  );
});

test('rejects assets built for a different deployment mode', () => {
  const directory = mkdtempSync(join(tmpdir(), 'warrior-cdk-mode-'));
  try {
    writeFileSync(join(directory, 'manifest.json'), JSON.stringify({ exam: false, voice: true, deploySample: true }));
    assert.throws(() => new WarriorStack(new App(), 'WrongMode', {
      assetRoot: directory, examMode: true, voiceEnabled: false,
    }), /Asset build does not match/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('deploys Python stateful WebSocket grader, DynamoDB tables, and CloudFront ws route', () => {
  const template = synth(false, false, true);
  const json = template.toJSON();
  template.resourceCountIs('AWS::DynamoDB::Table', 11);
  template.resourceCountIs('AWS::ApiGatewayV2::Api', 1);
  template.hasResourceProperties('AWS::ApiGatewayV2::Api', {
    ProtocolType: 'WEBSOCKET',
    RouteSelectionExpression: '$request.body.action',
  });
  template.hasResourceProperties('AWS::ApiGatewayV2::Stage', {
    StageName: 'ws',
    AutoDeploy: true,
  });
  template.hasResourceProperties('AWS::Lambda::Function', {
    Handler: 'game_command_handler.app.lambda_handler',
    Runtime: 'python3.14',
    Timeout: 900,
    DurableConfig: { ExecutionTimeout: 3600 },
  });
  template.hasResourceProperties('AWS::Lambda::Function', {
    Handler: 'game_ws_handler.app.lambda_handler',
    Runtime: 'python3.14',
    Timeout: 29,
  });
  template.hasResourceProperties('AWS::Lambda::Function', {
    Handler: 'grader_config_handler.app.lambda_handler',
    Runtime: 'python3.14',
    Timeout: 29,
  });
  template.hasResourceProperties('AWS::Lambda::LayerVersion', {
    CompatibleRuntimes: ['python3.14'],
    Description: 'Python dependencies for AWS Warrior stateful WebSocket grader and platform APIs',
  });
  template.resourceCountIs('AWS::Lambda::Alias', 1);
  const behaviors = json.Resources.CloudFrontDistribution.Properties.DistributionConfig.CacheBehaviors as {
    PathPattern: string;
  }[];
  assert.deepEqual(behaviors.map(b => b.PathPattern), ['Prod/*', 'ws', 'Admin/*']);
  assert.ok(json.Resources.GameSourceBucket);
  assert.ok(json.Resources.GraderConfigTable);
  assert.ok(JSON.stringify(json).includes('execute-api:ManageConnections'));
  assert.ok(json.Outputs.GameWebSocketUrl);
  assert.ok(json.Outputs.GameSourceBucketName);
  assert.ok(json.Outputs.GraderConfigTableName);
  assert.ok(json.Outputs.GraderOptionsEndpoint);
  assert.ok(json.Outputs.AdminGraderConfigEndpoint);
  template.hasResourceProperties('Custom::CDKBucketDeployment', {
    DestinationBucketName: { Ref: 'GameSourceBucket' },
    DestinationBucketKeyPrefix: 'sources',
    Prune: false,
  });
  template.resourceCountIs('Custom::AWS', 3);
});

test('omits sample rule deployment and sample seeders while keeping python backend seed when deploySample=false', () => {
  const template = synth(false, false, false);
  const deployments = Object.values(template.findResources('Custom::CDKBucketDeployment')) as {
    Properties: { DestinationBucketName?: { Ref?: string } };
  }[];
  assert.equal(
    deployments.filter(d => d.Properties.DestinationBucketName?.Ref === 'GameSourceBucket').length,
    0,
  );
  template.resourceCountIs('Custom::AWS', 1);
});

test('validateRulePackMetadata and WarriorStack enforce mandatory metadata.json with all 4 timing keys', () => {
  const dir = mkdtempSync(join(tmpdir(), 'warrior-sample-meta-'));
  try {
    for (const asset of [
      'website', 'voice', 'voice-agent',
      'stateful-grader', 'stateful-grader-layer', 'stateful-sample-assets',
    ]) {
      mkdirSync(join(dir, asset));
      if (asset === 'stateful-sample-assets') {
        writeValidSampleZip(join(dir, asset, 'sample.zip'));
      } else {
        writeFileSync(join(dir, asset, 'fixture.txt'), 'test asset');
      }
    }
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ exam: false, voice: false, deploySample: true }));

    const packRoot = join(dir, 'sample-pack');
    const task1 = join(packRoot, 'tests', 'sample', '001_sqs_basic');
    const task2 = join(packRoot, 'tests', 'sample', '002_lambda_debug');
    mkdirSync(task1, { recursive: true });
    mkdirSync(task2, { recursive: true });
    mkdirSync(join(packRoot, 'tests', 'sample', '__pycache__'), { recursive: true });
    // Broken symlink in tests/sample must not crash directory discovery
    symlinkSync(join(dir, 'does-not-exist'), join(packRoot, 'tests', 'sample', 'broken_link'));

    writeFileSync(join(task1, 'metadata.json'), JSON.stringify(VALID_SAMPLE_META));
    writeFileSync(join(task1, 'challenge.md'), '# SQS Challenge\nCreate the SQS queue.\n');
    writeFileSync(join(task1, 'instruction.md'), '# SQS Guide\nDetailed instructions.\n');
    writeFileSync(join(task1, 'session.json'), JSON.stringify({ queue_name: 'q-1' }));

    // 1. Missing required task files fail fast both directly and during WarriorStack synth
    assert.throws(
      () => validateRulePackMetadata(packRoot, 'sample'),
      /002_lambda_debug:.*missing challenge\.md.*missing metadata\.json/,
    );
    assert.throws(() => new WarriorStack(new App({ outdir: join(dir, 'out-bad-1') }), 'BadSample1', {
      env: { account: '111111111111', region: 'us-east-1' },
      examMode: false, voiceEnabled: false, deploySampleRules: true,
      assetRoot: dir, sampleRulePackRoot: packRoot,
    }), /002_lambda_debug:.*missing challenge\.md.*missing metadata\.json/);

    // 2. Missing timing key, empty challenge.md, or invalid/odd marks fails fast
    const missingTiming = {
      title: 'Lambda Debug',
      difficulty: 'beginner',
      marks: 15,
      estimated_minutes: 20,
      setup_seconds_estimate: 34,
      check_seconds_estimate: 2,
      cleanup_seconds_estimate: 19,
    };
    writeFileSync(join(task2, 'metadata.json'), JSON.stringify(missingTiming));
    writeFileSync(join(task2, 'challenge.md'), '   \n');
    writeFileSync(join(task2, 'instruction.md'), '# Guide\n');
    writeFileSync(join(task2, 'session.json'), JSON.stringify({ fn_name: 'fn-1' }));
    assert.throws(
      () => validateRulePackMetadata(packRoot, 'sample'),
      /challenge\.md must be non-empty.*marks must be an even integer >= 2.*check_fail_seconds_estimate must be an integer >= 0/,
    );

    // 2b. Decimal float literals like 20.0 must be rejected just like Python strict int checks
    writeFileSync(join(task2, 'challenge.md'), '# Lambda Debug Challenge\n');
    writeFileSync(
      join(task2, 'metadata.json'),
      '{"title":"Lambda Debug","difficulty":"beginner","marks":20.0,"estimated_minutes":20,' +
      '"setup_seconds_estimate":34,"check_seconds_estimate":2,"check_fail_seconds_estimate":2,"cleanup_seconds_estimate":19}',
    );
    assert.throws(
      () => validateRulePackMetadata(packRoot, 'sample'),
      /marks must be an even integer >= 2/,
    );

    // 3. Valid metadata with missing challenge.md still fails WarriorStack synth
    writeFileSync(join(task2, 'metadata.json'), JSON.stringify({ ...missingTiming, marks: 20, check_fail_seconds_estimate: 2 }));
    rmSync(join(task2, 'challenge.md'));
    assert.throws(() => new WarriorStack(new App({ outdir: join(dir, 'out-bad-2') }), 'BadSample2', {
      env: { account: '111111111111', region: 'us-east-1' },
      examMode: false, voiceEnabled: false, deploySampleRules: true,
      assetRoot: dir, sampleRulePackRoot: packRoot,
    }), /002_lambda_debug: missing challenge\.md/);

    // 3b. Single-underscore task dir (which runtime get_tasks() discovers) must NOT be silently skipped
    writeFileSync(join(task2, 'challenge.md'), '# Lambda Debug Challenge\nFix the Lambda writer.\n');
    const hiddenUnderscore = join(packRoot, 'tests', 'sample', '_sneaky_task');
    mkdirSync(hiddenUnderscore, { recursive: true });
    assert.throws(
      () => validateRulePackMetadata(packRoot, 'sample'),
      /_sneaky_task:.*missing challenge\.md/,
    );
    rmSync(hiddenUnderscore, { recursive: true, force: true });

    // 4. Valid metadata + non-empty challenge.md/instruction.md/session.json passes validation and WarriorStack synth
    assert.deepEqual(validateRulePackMetadata(packRoot, 'sample'), ['001_sqs_basic', '002_lambda_debug']);
    const app = new App({ outdir: join(dir, 'out-ok') });
    const stack = new WarriorStack(app, 'GoodSample', {
      env: { account: '111111111111', region: 'us-east-1' },
      examMode: false, voiceEnabled: false, deploySampleRules: true,
      assetRoot: dir, sampleRulePackRoot: packRoot,
    });
    assert.ok(Template.fromStack(stack));

    // 5. Gate 2 runs on sample.zip even when sampleRulePackRoot is omitted (GitHub download build path)
    const badZipPath = join(dir, 'stateful-sample-assets', 'sample.zip');
    writeStoredZip(badZipPath, {
      'conftest.py': '# fixture\n',
      'tests/sample/001_bad/instruction.md': '# Guide\n',
      'tests/sample/001_bad/session.json': '{}',
      'tests/sample/001_bad/metadata.json': JSON.stringify(VALID_SAMPLE_META),
    });
    assert.throws(
      () => validateRulePackZip(badZipPath, 'sample'),
      /001_bad: missing challenge\.md/,
    );
    assert.throws(() => new WarriorStack(new App({ outdir: join(dir, 'out-bad-zip') }), 'BadSampleZip', {
      env: { account: '111111111111', region: 'us-east-1' },
      examMode: false, voiceEnabled: false, deploySampleRules: true,
      assetRoot: dir,
    }), /001_bad: missing challenge\.md/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('enforces least-privilege IAM, scoped SecretHash, POST /awsaccount, API throttling, CloudFront headers, and report expiry', () => {
  const template = synth(false, false, true);
  const json = template.toJSON();

  // 1. SecretHash env var is ONLY on KeyGenFunction and GraderConfigFunction
  for (const fnId of ['KeyTestFunction', 'AwsAccountFunction', 'GetPassedTestFunction', 'GetTheLastFailedTestFunction']) {
    const vars = json.Resources[fnId].Properties.Environment?.Variables ?? {};
    assert.equal(vars.SECRET_HASH, undefined, `${fnId} must not receive SECRET_HASH`);
    assert.equal(vars.SecretHash, undefined, `${fnId} must not receive SecretHash`);
  }
  assert.ok(json.Resources.KeyGenFunction.Properties.Environment.Variables.SECRET_HASH);
  assert.ok(json.Resources.GraderConfigFunction.Properties.Environment.Variables.SecretHash);

  // 2. Read-only marks Lambdas must NOT access AwsAccountTable or have write actions on Passed/Failed tables
  for (const fnId of ['GetPassedTestFunction', 'GetTheLastFailedTestFunction']) {
    const vars = json.Resources[fnId].Properties.Environment?.Variables ?? {};
    assert.equal(vars.AWS_ACCOUNT_TABLE, undefined, `${fnId} must not reference AWS_ACCOUNT_TABLE`);
    const policyEntry = Object.entries(json.Resources).find(([id]) => id.startsWith(`${fnId}ServiceRoleDefaultPolicy`));
    assert.ok(policyEntry, `Expected service role policy for ${fnId}`);
    const policyText = JSON.stringify(policyEntry[1]);
    assert.ok(!policyText.includes('AwsAccountTable'), `${fnId} IAM policy must not grant access to AwsAccountTable`);
    assert.ok(!policyText.includes('dynamodb:Scan'), `${fnId} IAM policy must not grant dynamodb:Scan`);
    assert.ok(!policyText.includes('dynamodb:DeleteItem'), `${fnId} IAM policy must not grant dynamodb:DeleteItem`);
  }

  // 3. Zero account-wide usageplans/* wildcards or hardcoded arn:aws:apigateway:
  const allPoliciesText = JSON.stringify(template.findResources('AWS::IAM::Policy'));
  assert.ok(!allPoliciesText.includes('/usageplans/*/keys'), 'IAM policies must scope usage plan keys to ${APIUsagePlan}');
  assert.ok(!allPoliciesText.includes('arn:aws:apigateway:'), 'API Gateway ARNs must use ${AWS::Partition}');
  assert.ok(allPoliciesText.includes('/usageplans/${APIUsagePlan}/keys'), 'KeyGenFunction must scope to ${APIUsagePlan}');

  // 4. POST /awsaccount and GET /awsaccount both exist with ApiKeyRequired=true; POST /keygen exists on KeyGenApiGatewayApi
  const methods = Object.values(template.findResources('AWS::ApiGateway::Method')) as {
    Properties: { HttpMethod: string; ApiKeyRequired?: boolean; RestApiId: { Ref?: string }; ResourceId: { Ref?: string } };
  }[];
  const routePath = (resourceId?: { Ref?: string }): string => {
    if (!resourceId?.Ref) return '';
    const resource = json.Resources[resourceId.Ref].Properties;
    return `${routePath(resource.ParentId)}/${resource.PathPart}`;
  };
  for (const httpMethod of ['GET', 'POST']) {
    assert.ok(
      methods.some(m =>
        m.Properties.RestApiId?.Ref === 'ApiGatewayApi' &&
        routePath(m.Properties.ResourceId) === '/awsaccount' &&
        m.Properties.HttpMethod === httpMethod &&
        m.Properties.ApiKeyRequired === true),
      `Expected ${httpMethod} /awsaccount with ApiKeyRequired=true`,
    );
    assert.ok(
      methods.some(m =>
        m.Properties.RestApiId?.Ref === 'KeyGenApiGatewayApi' &&
        routePath(m.Properties.ResourceId) === '/keygen' &&
        m.Properties.HttpMethod === httpMethod),
      `Expected ${httpMethod} /keygen on KeyGenApiGatewayApi`,
    );
  }

  // 5. Stage throttling configured on ApiGatewayApi, KeyGenApiGatewayApi, and GameWebSocketStage
  template.hasResourceProperties('AWS::ApiGateway::Stage', {
    RestApiId: { Ref: 'ApiGatewayApi' },
    StageName: 'Prod',
    MethodSettings: [{
      HttpMethod: '*',
      ResourcePath: '/*',
      ThrottlingRateLimit: 100,
      ThrottlingBurstLimit: 200,
    }],
  });
  template.hasResourceProperties('AWS::ApiGateway::Stage', {
    RestApiId: { Ref: 'KeyGenApiGatewayApi' },
    StageName: 'Prod',
    MethodSettings: [{
      HttpMethod: '*',
      ResourcePath: '/*',
      ThrottlingRateLimit: 5,
      ThrottlingBurstLimit: 10,
    }],
  });
  template.hasResourceProperties('AWS::ApiGatewayV2::Stage', {
    StageName: 'ws',
    DefaultRouteSettings: {
      ThrottlingRateLimit: 50,
      ThrottlingBurstLimit: 100,
    },
  });

  // 6. CloudFront attaches SecurityHeadersPolicy and TestResultBucket has lifecycle expiration
  template.resourceCountIs('AWS::CloudFront::ResponseHeadersPolicy', 1);
  assert.ok(
    json.Resources.CloudFrontDistribution.Properties.DistributionConfig.DefaultCacheBehavior.ResponseHeadersPolicyId,
    'CloudFront default behavior must attach SecurityHeadersPolicy',
  );
  template.hasResourceProperties('AWS::S3::Bucket', {
    LifecycleConfiguration: {
      Rules: [{
        Id: 'ExpireOldReports',
        Status: 'Enabled',
        ExpirationInDays: 180,
        AbortIncompleteMultipartUpload: { DaysAfterInitiation: 7 },
      }],
    },
  });
});

test('upload_game_source.py rejects symlinks/invalid game ids and emits byte-reproducible zips', () => {
  const repoRoot = resolve(__dirname, '../..');
  const pythonBin = process.env.PYTHON_BIN || 'python3';
  const script = `
import hashlib, json, os, shutil, sys, tempfile, time
from pathlib import Path

sys.path.insert(0, sys.argv[1])
from scripts.upload_game_source import build_game_source_zip, validate_pack_metadata

with tempfile.TemporaryDirectory() as td:
    td = Path(td)
    repo = td / "repo"
    task = repo / "tests" / "sample" / "001_demo"
    task.mkdir(parents=True)
    (repo / "conftest.py").write_text("# conftest\\n")
    (task / "challenge.md").write_text("# Challenge\\n")
    (task / "instruction.md").write_text("# Instruction\\n")
    (task / "session.json").write_text('{"stack_name": "s1"}')
    (task / "metadata.json").write_text(json.dumps({
        "title": "Demo", "difficulty": "beginner", "estimated_minutes": 10, "marks": 20,
        "setup_seconds_estimate": 1, "check_seconds_estimate": 1,
        "check_fail_seconds_estimate": 1, "cleanup_seconds_estimate": 1,
    }))

    # 1. Deterministic zip bytes across different mtimes
    z1, z2 = td / "a.zip", td / "b.zip"
    build_game_source_zip(repo, z1, game="sample")
    repo2 = td / "repo2"
    shutil.copytree(repo, repo2)
    for p in repo2.rglob("*"):
        if p.is_file():
            os.utime(p, (time.time() + 120, time.time() + 120))
    build_game_source_zip(repo2, z2, game="sample")
    assert hashlib.sha256(z1.read_bytes()).hexdigest() == hashlib.sha256(z2.read_bytes()).hexdigest(), "zip not deterministic"

    # 2. Reject invalid game id traversal
    try:
        build_game_source_zip(repo, td / "bad.zip", game="../escape")
        raise AssertionError("Expected traversal game id to fail")
    except ValueError:
        pass

    # 3. Reject symlinks inside source_repo
    secret = td / "outside.txt"
    secret.write_text("secret")
    os.symlink(secret, task / "leak.txt")
    try:
        build_game_source_zip(repo, td / "sym.zip", game="sample")
        raise AssertionError("Expected symlink to fail")
    except ValueError:
        pass
    (task / "leak.txt").unlink()

    # 4. Single-underscore task dir is validated (not silently ignored)
    bad_dir = repo / "tests" / "sample" / "_hidden"
    bad_dir.mkdir()
    try:
        validate_pack_metadata(repo, game="sample")
        raise AssertionError("Expected _hidden without metadata to fail")
    except ValueError:
        pass
`;
  execFileSync(pythonBin, ['-c', script, join(repoRoot, 'src/StatefulGrader')], { stdio: 'inherit' });
});

test('detaches StatefulGraderLayer from lightweight platform REST Lambdas and bumps memory to 512 MB', () => {
  const template = synth(false, true, true);
  const json = template.toJSON();
  const lightweightIds = [
    'GetPassedTestFunction',
    'GetTheLastFailedTestFunction',
    'GraderConfigFunction',
    'AwsAccountFunction',
    'KeyTestFunction',
    'ResetMarksFunction',
  ];
  for (const id of lightweightIds) {
    const fn = json.Resources[id];
    assert.ok(fn, `Missing resource ${id}`);
    assert.equal(fn.Properties.MemorySize, 512, `${id} should have 512 MB memory for faster CPU/cold start`);
    assert.equal(fn.Properties.Layers, undefined, `${id} must not mount heavy StatefulGraderLayer`);
  }

  for (const id of ['KeyGenFunction', 'StatefulGameWebSocketHandlerFunction', 'StatefulGameCommandFunction']) {
    const fn = json.Resources[id];
    assert.ok(fn, `Missing resource ${id}`);
    assert.ok(Array.isArray(fn.Properties.Layers) && fn.Properties.Layers.length >= 1, `${id} must retain StatefulGraderLayer`);
  }
});

test('synthesizes Lambda MicroVMs multiplayer control plane with strict IAM boundary and rejects exam mode', () => {
  const template = synth(false, true, true, true);
  const json = template.toJSON();

  template.resourceCountIs('AWS::Lambda::MicrovmImage', 1);
  template.hasResourceProperties('AWS::Lambda::MicrovmImage', {
    CpuConfigurations: [{ Architecture: 'ARM_64' }],
    Resources: [{ MinimumMemoryInMiB: 1024 }],
    Hooks: {
      Port: 9000,
      MicrovmImageHooks: { Ready: 'ENABLED', ReadyTimeoutInSeconds: 60 },
      MicrovmHooks: {
        Run: 'ENABLED',
        RunTimeoutInSeconds: 15,
        Suspend: 'ENABLED',
        SuspendTimeoutInSeconds: 10,
        Resume: 'ENABLED',
        ResumeTimeoutInSeconds: 15,
        Terminate: 'ENABLED',
        TerminateTimeoutInSeconds: 10,
      },
    },
  });

  const roomTable = json.Resources.MultiplayerRoomTable;
  assert.ok(roomTable, 'Missing MultiplayerRoomTable');
  assert.equal(roomTable.Properties.TimeToLiveSpecification?.AttributeName, 'expiresAt');

  const mpFn = json.Resources.MultiplayerControlFunction;
  assert.ok(mpFn, 'Missing MultiplayerControlFunction');
  assert.equal(mpFn.Properties.Runtime, 'python3.14');
  assert.equal(mpFn.Properties.Handler, 'multiplayer_handler.app.lambda_handler');
  assert.equal(mpFn.Properties.Environment?.Variables?.MP_ENABLED, 'true');
  assert.equal(mpFn.Properties.Environment?.Variables?.MP_ALLOWED_ROOMS, 'cloudlands');
  assert.equal(mpFn.Properties.Environment?.Variables?.MP_MAX_ACTIVE_MICROVMS, '1');
  assert.equal(mpFn.Properties.Environment?.Variables?.MP_MAX_IDLE_SECONDS, '600');
  assert.equal(mpFn.Properties.Environment?.Variables?.MP_SUSPENDED_SECONDS, '1800');
  assert.equal(mpFn.Properties.Environment?.Variables?.MP_MAX_DURATION_SECONDS, '14400');
  assert.equal(mpFn.Properties.Environment?.Variables?.MP_ACTIVE_HOURS, '');
  assert.deepEqual(
    mpFn.Properties.Environment?.Variables?.GAME_SESSION_TABLE,
    { Ref: 'WebSocketThrottleTable' },
  );
  assert.deepEqual(
    json.Resources.KeyTestFunction.Properties.Environment?.Variables?.GAME_SESSION_TABLE,
    { Ref: 'WebSocketThrottleTable' },
  );
  template.resourceCountIs('AWS::Events::Rule', 0);
  template.hasResourceProperties('AWS::Lambda::MicrovmImage', {
    EnvironmentVariables: [
      { Key: 'PORT', Value: '8080' },
      { Key: 'HOOKS_PORT', Value: '9000' },
      { Key: 'MP_AFK_TIMEOUT_MS', Value: '900000' },
    ],
  });

  // Verify API Gateway /mp/join (POST), /mp/status (GET), and /game-session (POST) with apiKeyRequired.
  const routePath = (resourceId: { Ref?: string }): string => {
    if (!resourceId?.Ref || !json.Resources[resourceId.Ref]) return '';
    const res = json.Resources[resourceId.Ref].Properties;
    return `${routePath(res.ParentId)}/${res.PathPart}`;
  };
  const mpMethods = Object.values(template.findResources('AWS::ApiGateway::Method'))
    .map(m => m.Properties as { HttpMethod: string; ApiKeyRequired?: boolean; ResourceId: { Ref?: string } })
    .filter(m => routePath(m.ResourceId).startsWith('/mp/') && m.HttpMethod !== 'OPTIONS');
  assert.deepEqual(
    mpMethods.map(m => `${m.HttpMethod}:${routePath(m.ResourceId)}:${Boolean(m.ApiKeyRequired)}`).sort(),
    ['GET:/mp/status:true', 'POST:/mp/join:true'],
  );
  const gameSessionMethods = Object.values(template.findResources('AWS::ApiGateway::Method'))
    .map(m => m.Properties as { HttpMethod: string; ApiKeyRequired?: boolean; ResourceId: { Ref?: string } })
    .filter(m => routePath(m.ResourceId) === '/game-session' && m.HttpMethod !== 'OPTIONS');
  assert.deepEqual(
    gameSessionMethods.map(m => `${m.HttpMethod}:${routePath(m.ResourceId)}:${Boolean(m.ApiKeyRequired)}`),
    ['POST:/game-session:true'],
  );

  // Verify IAM isolation for MultiplayerControlFunction and MultiplayerMicrovmExecRole.
  const policies = Object.entries(template.findResources('AWS::IAM::Policy'));
  const controlPolicyEntry = policies.find(([id]) => id.startsWith('MultiplayerControlFunction'));
  assert.ok(controlPolicyEntry, 'Missing IAM policy for MultiplayerControlFunction');
  const controlPolicyStr = JSON.stringify(controlPolicyEntry[1]);
  assert.match(controlPolicyStr, /lambda:RunMicrovm/);
  assert.match(controlPolicyStr, /lambda:CreateMicrovmAuthToken/);
  assert.match(controlPolicyStr, /lambda:PassNetworkConnector/);
  assert.match(controlPolicyStr, /iam:PassRole/);
  assert.match(controlPolicyStr, /MultiplayerRoomTable/);
  assert.match(controlPolicyStr, /ApiKeyLookupTable/);
  assert.ok(!controlPolicyStr.includes('AwsAccountTable'), 'Control function must not access AwsAccountTable');
  assert.ok(!controlPolicyStr.includes('PassedTestTable'), 'Control function must not access PassedTestTable');

  const execPolicyEntry = policies.find(([id]) => id.startsWith('MultiplayerMicrovmExecRole'));
  assert.ok(execPolicyEntry, 'Missing IAM policy for MultiplayerMicrovmExecRole');
  const execPolicyStr = JSON.stringify(execPolicyEntry[1]);
  assert.match(execPolicyStr, /logs:PutLogEvents/);
  assert.ok(!execPolicyStr.includes('dynamodb:'), 'MicroVM exec role must not touch DynamoDB');
  assert.ok(!execPolicyStr.includes('s3:'), 'MicroVM exec role must not touch S3');

  for (const outName of ['MultiplayerRoomTableName', 'MultiplayerMicrovmImageArn', 'MultiplayerJoinEndpoint']) {
    assert.ok(json.Outputs?.[outName], `Missing output ${outName}`);
  }

  // Reject multiplayer in exam mode.
  const dir = mkdtempSync(join(tmpdir(), 'warrior-cdk-exam-mp-'));
  try {
    for (const asset of ['website', 'stateful-grader', 'stateful-grader-layer', 'mp-room-server']) {
      mkdirSync(join(dir, asset));
      writeFileSync(join(dir, asset, asset === 'mp-room-server' ? 'room-server.zip' : 'fixture.txt'), 'test');
    }
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ exam: true, voice: false, multiplayer: true }));
    assert.throws(
      () => new WarriorStack(new App(), 'ExamMpReject', {
        assetRoot: dir, examMode: true, voiceEnabled: false, multiplayerEnabled: true, deploySampleRules: false,
      }),
      /Multiplayer cannot be enabled in exam mode/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  // Custom multi-room picker, active hours, AFK timeout, and scheduled shutdown cron.
  const customTpl = synth(false, true, true, true, {
    mpAllowedRooms: 'cloudlands,section-a,section-b',
    mpMaxIdleSeconds: 180,
    mpSuspendedSeconds: 600,
    mpMaxDurationSeconds: 7200,
    mpActiveHours: '08:00-22:00+08:00',
    mpShutdownCron: 'cron(0 15 * * ? *)',
    mpAfkTimeoutSeconds: 450,
  });
  const customJson = customTpl.toJSON();
  const customEnv = customJson.Resources.MultiplayerControlFunction.Properties.Environment?.Variables;
  assert.equal(customEnv?.MP_ALLOWED_ROOMS, 'cloudlands,section-a,section-b');
  assert.equal(customEnv?.MP_MAX_ACTIVE_MICROVMS, '3');
  assert.equal(customEnv?.MP_MAX_IDLE_SECONDS, '180');
  assert.equal(customEnv?.MP_SUSPENDED_SECONDS, '600');
  assert.equal(customEnv?.MP_MAX_DURATION_SECONDS, '7200');
  assert.equal(customEnv?.MP_ACTIVE_HOURS, '08:00-22:00+08:00');
  customTpl.resourceCountIs('AWS::Events::Rule', 1);
  customTpl.hasResourceProperties('AWS::Lambda::MicrovmImage', {
    EnvironmentVariables: [
      { Key: 'PORT', Value: '8080' },
      { Key: 'HOOKS_PORT', Value: '9000' },
      { Key: 'MP_AFK_TIMEOUT_MS', Value: '450000' },
    ],
  });

  // 512 MiB economy tier synthesizes cleanly; invalid tiers fail fast.
  const ecoTpl = synth(false, false, false, true, { mpMinMemoryMiB: 512 });
  ecoTpl.hasResourceProperties('AWS::Lambda::MicrovmImage', {
    Resources: [{ MinimumMemoryInMiB: 512 }],
  });
  assert.throws(
    () => synth(false, false, false, true, { mpMinMemoryMiB: 768 }),
    /mpMinMemoryMiB must be one of/,
  );

  // Amazon Bedrock Guardrail + immutable GuardrailVersion + scoped ApplyGuardrail + custom blocklist.
  template.resourceCountIs('AWS::Bedrock::Guardrail', 1);
  template.resourceCountIs('AWS::Bedrock::GuardrailVersion', 1);
  assert.ok(json.Outputs?.MultiplayerNameGuardrailId);
  assert.ok(json.Outputs?.MultiplayerNameGuardrailVersion);
  assert.match(controlPolicyStr, /bedrock:ApplyGuardrail/);
  assert.notEqual(
    JSON.stringify(mpFn.Properties.Environment?.Variables?.MP_NAME_GUARDRAIL_VERSION),
    '"DRAFT"',
  );
  assert.equal(mpFn.Properties.Environment?.Variables?.MP_NAME_MAX_CHANGES_PER_DAY, '5');

  const grTpl = synth(false, true, true, true, {
    mpNameBlocklist: 'BadWord1, exact:mod2, BadWord2',
    mpNameMaxChangesPerDay: 8,
  });
  const grJson = grTpl.toJSON();
  const grRes = Object.values(grTpl.findResources('AWS::Bedrock::Guardrail'))[0] as {
    Properties: { WordPolicyConfig?: { WordsConfig?: { Text: string }[] } };
  };
  assert.deepEqual(
    grRes.Properties.WordPolicyConfig?.WordsConfig,
    [{ Text: 'badword1' }, { Text: 'badword2' }],
  );
  assert.equal(
    grJson.Resources.MultiplayerControlFunction.Properties.Environment?.Variables?.MP_NAME_BLOCKLIST,
    'badword1,exact:mod2,badword2',
  );
  assert.equal(
    grJson.Resources.MultiplayerControlFunction.Properties.Environment?.Variables?.MP_NAME_MAX_CHANGES_PER_DAY,
    '8',
  );

  // Opt-out via mpNameGuardrail=false omits Bedrock Guardrail cleanly.
  const noGrTpl = synth(false, false, false, true, { mpNameGuardrail: false });
  noGrTpl.resourceCountIs('AWS::Bedrock::Guardrail', 0);
  noGrTpl.resourceCountIs('AWS::Bedrock::GuardrailVersion', 0);
});

test('provisions Teacher Admin API, AdminAuditTable, AdminPassword parameter, and CloudFront Admin/* route', () => {
  const template = synth(false, true, true, true);
  const json = template.toJSON();
  assert.equal(json.Parameters.AdminPassword.NoEcho, true);
  assert.equal(json.Parameters.AdminPassword.Default, '');
  assert.ok(!JSON.stringify(json.Outputs).includes('AdminPassword'));

  const auditTbl = json.Resources.AdminAuditTable;
  assert.ok(auditTbl, 'Missing AdminAuditTable');
  assert.equal(auditTbl.Properties.TimeToLiveSpecification?.AttributeName, 'expiresAt');
  assert.equal(auditTbl.DeletionPolicy, 'Retain');

  const adminFn = json.Resources.TeacherAdminFunction;
  assert.ok(adminFn, 'Missing TeacherAdminFunction');
  assert.equal(adminFn.Properties.Runtime, 'python3.14');
  assert.equal(adminFn.Properties.Handler, 'teacher_admin.app.lambda_handler');
  assert.deepEqual(adminFn.Properties.Environment?.Variables?.ADMIN_PASSWORD, { Ref: 'AdminPassword' });
  assert.deepEqual(adminFn.Properties.Environment?.Variables?.SECRET_HASH, { Ref: 'SecretHash' });

  template.hasResourceProperties('AWS::ApiGateway::RestApi', {
    Name: 'TestWarrior-teacher-admin-api',
    BinaryMediaTypes: [
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ],
  });

  template.hasResourceProperties('AWS::ApiGateway::Stage', {
    RestApiId: { Ref: 'TeacherAdminApi' },
    StageName: 'Admin',
    MethodSettings: [{
      HttpMethod: '*',
      ResourcePath: '/*',
      ThrottlingRateLimit: 20,
      ThrottlingBurstLimit: 40,
    }],
  });

  // AwsAccountTable grant on TeacherAdminFunction must be read-only (no PutItem/UpdateItem/DeleteItem)
  const adminPolicyEntry = Object.entries(template.findResources('AWS::IAM::Policy'))
    .find(([id]) => id.startsWith('TeacherAdminFunctionServiceRole'));
  assert.ok(adminPolicyEntry, 'Missing TeacherAdminFunction IAM policy');
  const adminStmts = (adminPolicyEntry[1] as {
    Properties: { PolicyDocument: { Statement: { Action: string[]; Resource: unknown }[] } };
  }).Properties.PolicyDocument.Statement;
  for (const stmt of adminStmts) {
    if (JSON.stringify(stmt.Resource).includes('AwsAccountTable')) {
      const actions = Array.isArray(stmt.Action) ? stmt.Action : [stmt.Action];
      for (const act of actions) {
        assert.ok(!/PutItem|UpdateItem|DeleteItem|BatchWriteItem/.test(act), `TeacherAdmin AwsAccountTable must be read-only, found ${act}`);
      }
    }
  }

  for (const outName of ['AdminAuditTableName', 'TeacherAdminApiEndpoint', 'TeacherAdminUrl']) {
    assert.ok(json.Outputs?.[outName], `Missing output ${outName}`);
  }
});
