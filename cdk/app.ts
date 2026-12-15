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
const deploySample = app.node.tryGetContext('deploySample') ?? 'true';
if (deploySample !== 'true' && deploySample !== 'false') {
  throw new Error('deploySample must be true or false');
}
const multiplayer = app.node.tryGetContext('multiplayer') ?? 'false';
if (multiplayer !== 'true' && multiplayer !== 'false') {
  throw new Error('multiplayer must be true or false');
}
const enableFaultInjection = app.node.tryGetContext('enableFaultInjection') ?? 'false';
if (enableFaultInjection !== 'true' && enableFaultInjection !== 'false') {
  throw new Error('enableFaultInjection must be true or false');
}
const mpNameGuardrail = app.node.tryGetContext('mpNameGuardrail') ?? 'true';
if (mpNameGuardrail !== 'true' && mpNameGuardrail !== 'false') {
  throw new Error('mpNameGuardrail must be true or false');
}
const authRegistrationMode = app.node.tryGetContext('authRegistrationMode') ?? 'hybrid';
if (!['hybrid', 'invite-only', 'domain-whitelist'].includes(authRegistrationMode)) {
  throw new Error('authRegistrationMode must be hybrid, invite-only, or domain-whitelist');
}
const authAutoTeacherDomains = app.node.tryGetContext('authAutoTeacherDomains') ?? 'false';
if (authAutoTeacherDomains !== 'true' && authAutoTeacherDomains !== 'false') {
  throw new Error('authAutoTeacherDomains must be true or false');
}
const stackName = app.node.tryGetContext('stackName') ??
  (mode === 'exam' ? 'AwsWarriorExam' : 'AwsWarrior');

const strCtx = (name: string): string | undefined => {
  const raw = app.node.tryGetContext(name);
  if (raw === undefined || raw === null) return undefined;
  const text = String(raw).trim();
  return text || undefined;
};

const intCtx = (name: string): number | undefined => {
  const raw = app.node.tryGetContext(name);
  if (raw === undefined || raw === null || String(raw).trim() === '') return undefined;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new Error(`${name} must be a non-negative integer`);
  }
  return parsed;
};

new WarriorStack(app, stackName, {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.AWS_REGION ?? process.env.CDK_DEFAULT_REGION ?? 'us-east-1',
  },
  examMode: mode === 'exam',
  voiceEnabled: voice === 'true',
  multiplayerEnabled: mode !== 'exam' && multiplayer === 'true',
  deploySampleRules: deploySample === 'true',
  enableFaultInjection: enableFaultInjection === 'true',
  mpAllowedRooms: strCtx('mpAllowedRooms'),
  mpMaxActiveMicrovms: intCtx('mpMaxActiveMicrovms'),
  mpMaxIdleSeconds: intCtx('mpMaxIdleSeconds'),
  mpSuspendedSeconds: intCtx('mpSuspendedSeconds'),
  mpMaxDurationSeconds: intCtx('mpMaxDurationSeconds'),
  mpActiveHours: strCtx('mpActiveHours'),
  mpShutdownCron: strCtx('mpShutdownCron'),
  mpAfkTimeoutSeconds: intCtx('mpAfkTimeoutSeconds'),
  mpMinMemoryMiB: intCtx('mpMinMemoryMiB'),
  mpNameGuardrail: mpNameGuardrail === 'true',
  mpNameBlocklist: strCtx('mpNameBlocklist'),
  mpNameMaxChangesPerDay: intCtx('mpNameMaxChangesPerDay'),
  authRegistrationMode,
  authStudentDomains: strCtx('authStudentDomains'),
  authTeacherDomains: strCtx('authTeacherDomains'),
  authBootstrapTeachers: strCtx('authBootstrapTeachers'),
  authAutoTeacherDomains: authAutoTeacherDomains === 'true',
  cognitoDomainPrefix: strCtx('cognitoDomainPrefix'),
});
