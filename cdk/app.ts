import { App } from 'aws-cdk-lib';
import { WarriorStack } from './lib/warrior-stack';

const app = new App();
const mode = app.node.tryGetContext('mode') ?? 'prod';
if (mode !== 'prod' && mode !== 'exam') {
  throw new Error('mode must be prod or exam');
}
const voice = app.node.tryGetContext('voice') ?? 'false';
if (voice !== 'true' && voice !== 'false') {
  throw new Error('voice must be true or false');
}
const stateful = app.node.tryGetContext('stateful') ?? 'true';
if (stateful !== 'true' && stateful !== 'false') {
  throw new Error('stateful must be true or false');
}
const deploySample = app.node.tryGetContext('deploySample') ?? stateful;
if (deploySample !== 'true' && deploySample !== 'false') {
  throw new Error('deploySample must be true or false');
}
const enableFaultInjection = app.node.tryGetContext('enableFaultInjection') ?? 'false';
if (enableFaultInjection !== 'true' && enableFaultInjection !== 'false') {
  throw new Error('enableFaultInjection must be true or false');
}
const stackName = app.node.tryGetContext('stackName') ??
  (mode === 'exam' ? 'CloudProjectMarkerCdkExam' : 'CloudProjectMarkerCdk');

new WarriorStack(app, stackName, {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.AWS_REGION ?? process.env.CDK_DEFAULT_REGION ?? 'us-east-1',
  },
  examMode: mode === 'exam',
  voiceEnabled: voice === 'true',
  statefulGraderEnabled: stateful === 'true',
  deploySampleRules: stateful === 'true' && deploySample === 'true',
  enableFaultInjection: enableFaultInjection === 'true',
});
