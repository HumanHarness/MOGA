import { fileURLToPath } from 'node:url';
import { check } from '../tlc.mjs';

check(fileURLToPath(new URL('.', import.meta.url)), 'ShaderSteps', {
  Valid: 'pass',
  Forward: 'Earlier violated',
  PerStepOnly: 'Bounded violated',
  Stale: 'NoDangling violated',
  RequireStep: 'Legacy violated',
});
