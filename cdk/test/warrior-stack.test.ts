import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { App } from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { WARRIOR_RESOURCES } from '../lib/warrior-resources';
import { WarriorStack, validateRulePackMetadata } from '../lib/warrior-stack';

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

function synth(exam: boolean, voice: boolean, deploySample = true) {
  const directory = mkdtempSync(join(tmpdir(), 'warrior-cdk-'));
  try {
    for (const asset of [
      'website', 'voice', 'voice-agent',
      'stateful-grader', 'stateful-grader-layer', 'stateful-sample-assets',
    ]) {
      mkdirSync(join(directory, asset));
      writeFileSync(join(directory, asset, asset === 'stateful-sample-assets' ? 'sample.zip' : 'fixture.txt'), 'test asset');
    }
    writeFileSync(join(directory, 'manifest.json'), JSON.stringify({ exam, voice, deploySample }));
    const app = new App({ outdir: join(directory, 'out') });
    const stack = new WarriorStack(app, 'TestWarrior', {
      env: { account: '111111111111', region: 'us-east-1' },
      examMode: exam, voiceEnabled: voice,
      deploySampleRules: deploySample, assetRoot: directory,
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
  template.resourceCountIs('AWS::DynamoDB::Table', 10);
  template.hasResourceProperties('Custom::CDKBucketDeployment', {
    DestinationBucketName: { Ref: 'WebAppS3Bucket' },
    DistributionId: { Ref: 'CloudFrontDistribution' },
    DistributionPaths: ['/*'],
  });
  const behaviors = json.Resources.CloudFrontDistribution.Properties.DistributionConfig.CacheBehaviors as {
    PathPattern: string;
  }[];
  assert.deepEqual(behaviors.map(b => b.PathPattern), ['Prod/*', 'ws']);
  assert.ok(!JSON.stringify(json.Outputs).includes('SecretHash'));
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
  template.resourceCountIs('AWS::DynamoDB::Table', 10);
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
  assert.deepEqual(behaviors.map(b => b.PathPattern), ['Prod/*', 'ws']);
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
      writeFileSync(join(dir, asset, asset === 'stateful-sample-assets' ? 'sample.zip' : 'fixture.txt'), 'test asset');
    }
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ exam: false, voice: false, deploySample: true }));

    const packRoot = join(dir, 'sample-pack');
    const task1 = join(packRoot, 'tests', 'sample', '001_sqs_basic');
    const task2 = join(packRoot, 'tests', 'sample', '002_lambda_debug');
    mkdirSync(task1, { recursive: true });
    mkdirSync(task2, { recursive: true });
    mkdirSync(join(packRoot, 'tests', 'sample', '__pycache__'), { recursive: true });

    const validMeta = {
      title: 'SQS Queue Basic',
      difficulty: 'beginner',
      marks: 20,
      estimated_minutes: 15,
      setup_seconds_estimate: 1,
      check_seconds_estimate: 1,
      check_fail_seconds_estimate: 1,
      cleanup_seconds_estimate: 66,
    };
    writeFileSync(join(task1, 'metadata.json'), JSON.stringify(validMeta));
    writeFileSync(join(task1, 'challenge.md'), '# SQS Challenge\nCreate the SQS queue.\n');

    // 1. Missing metadata.json and challenge.md fail fast both directly and during WarriorStack synth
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
    assert.throws(
      () => validateRulePackMetadata(packRoot, 'sample'),
      /challenge\.md must be non-empty.*marks must be an even integer >= 2.*check_fail_seconds_estimate must be an integer >= 0/,
    );

    // 3. Valid metadata with missing challenge.md still fails WarriorStack synth
    writeFileSync(join(task2, 'metadata.json'), JSON.stringify({ ...missingTiming, marks: 20, check_fail_seconds_estimate: 2 }));
    rmSync(join(task2, 'challenge.md'));
    assert.throws(() => new WarriorStack(new App({ outdir: join(dir, 'out-bad-2') }), 'BadSample2', {
      env: { account: '111111111111', region: 'us-east-1' },
      examMode: false, voiceEnabled: false, deploySampleRules: true,
      assetRoot: dir, sampleRulePackRoot: packRoot,
    }), /002_lambda_debug: missing challenge\.md/);

    // 4. Valid metadata + non-empty challenge.md on all tasks passes validation and WarriorStack synth
    writeFileSync(join(task2, 'challenge.md'), '# Lambda Debug Challenge\nFix the Lambda writer.\n');
    assert.deepEqual(validateRulePackMetadata(packRoot, 'sample'), ['001_sqs_basic', '002_lambda_debug']);
    const app = new App({ outdir: join(dir, 'out-ok') });
    const stack = new WarriorStack(app, 'GoodSample', {
      env: { account: '111111111111', region: 'us-east-1' },
      examMode: false, voiceEnabled: false, deploySampleRules: true,
      assetRoot: dir, sampleRulePackRoot: packRoot,
    });
    assert.ok(Template.fromStack(stack));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
