import fs from 'node:fs';
import os from 'node:os';
import { FORMAT } from '../core/format-version.ts';
import path from 'node:path';

export const REPO = path.resolve(import.meta.dirname, '..');
// A throwaway copy of an example project (default: examples/tobs), so tests can mutate it freely. The TSX a test writes
// in it is in today's format, which its moga.json says; the example's own compositions are still JSON.
export function tmpProject(example = 'tobs') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-test-'));
  fs.cpSync(path.join(REPO, 'examples', example), dir, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
  const file = path.join(dir, 'moga.json');
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), format: FORMAT }, null, 2) + '\n');
  return dir;
}

/** A throwaway copy of an example as it was in JSON (MOGA 0.x): its components, with the compositions and moga.json kept
 * in test/fixtures/json-projects. For what reads or converts an old project. */
export function jsonProject(example = 'tobs') {
  const dir = tmpProject(example);
  const kept = path.join(REPO, 'test/fixtures/json-projects', example);
  if (!fs.existsSync(kept)) return dir; // an example still in JSON
  for (const f of ['assets', 'compositions', 'packages', 'pages', 'golden', 'moga.json']) fs.rmSync(path.join(dir, f), { recursive: true, force: true });
  fs.cpSync(kept, dir, { recursive: true });
  return dir;
}

/** A throwaway copy of the test film (test/fixtures/film): one TSX composition, teaser, of four groups with named
 * elements. For a test that is about something other than what a film shows. */
export function filmProject() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-test-'));
  fs.cpSync(path.join(REPO, 'test/fixtures/film'), dir, { recursive: true });
  return dir;
}

/** A complete 0.x definition for exercising package metadata before conversion. */
export const legacyComponent = {
  code: 'export default class extends HTMLElement { renderAt(t, props) { this.textContent = props.label; } }',
  schema: { properties: { label: { type: 'string', default: 'Hello' } } },
};

/** Seed a 0.x project on disk before exercising a reader or converter. */
export function seedComponent(dir: string, { tag, code, schema, file = 'component.js' }: { tag: string; code: string; schema?: unknown; file?: string }) {
  const folder = path.join(dir, 'components', tag);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, file), code);
  if (schema) fs.writeFileSync(path.join(folder, 'schema.json'), JSON.stringify(schema));
}
