import { App } from 'aws-cdk-lib';
import { ResearchStack } from './lib/research-stack';

const app = new App();
const stackName = app.node.tryGetContext('stackName') ?? 'CloudProjectMarkerResearch';
new ResearchStack(app, stackName, {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.AWS_REGION ?? process.env.CDK_DEFAULT_REGION ?? 'us-east-1',
  },
});
