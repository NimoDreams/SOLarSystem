import { App } from 'aws-cdk-lib';
import { SolarSystemStack } from '../lib/solarsystem-stack.ts';

// Environment-agnostic on purpose: no account, no region, no lookups.
// The account and region come from whoever runs the deploy.
const app = new App();
new SolarSystemStack(app, 'SolarSystemStack');
