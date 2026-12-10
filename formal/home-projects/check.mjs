import { fileURLToPath } from 'node:url';
import { check } from '../tlc.mjs';

check(fileURLToPath(new URL('.', import.meta.url)), 'HomeProjects', {
  SeparateOwners: 'KeepsNewerList violated',
  RebuiltCards: 'KeepsMountedCovers violated',
  HomeProjects: 'pass',
});
