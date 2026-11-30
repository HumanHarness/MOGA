import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
// A throwaway copy of the example project, so tests can mutate it freely.
export function tmpProject() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-test-'));
  fs.cpSync(path.join(REPO, 'examples/tobs'), dir, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
  const cfg = JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8'));
  cfg.tokens = path.join(REPO, 'tokens/tokens.json');
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify(cfg));
  return dir;
}
