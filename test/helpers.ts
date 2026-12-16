import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const REPO = path.resolve(import.meta.dirname, '..');
// A throwaway copy of an example project (default: examples/tobs), so tests can mutate it freely.
export function tmpProject(example = 'tobs') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-test-'));
  fs.cpSync(path.join(REPO, 'examples', example), dir, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
  return dir;
}

/** A complete 0.x definition for exercising package metadata before conversion. */
export const legacyComponent = {
  code: 'export default class extends HTMLElement { renderAt(t, props) { this.textContent = props.label; } }',
  schema: { properties: { label: { type: 'string', default: 'Hello' } } },
};
