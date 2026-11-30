import path from 'node:path';
import { Project, findProject } from './project.mjs';
import { Renderer } from './render.mjs';

// Everything an operation needs. One per process; the renderer starts Chromium lazily.
export function createContext(dir, { baseUrl } = {}) {
  const root = dir ? path.resolve(dir) : findProject();
  if (!root) throw new Error('no moga.json found here or above; pass --project <dir>');
  const project = new Project(root);
  return { project, renderer: new Renderer(project, { baseUrl }), outDir: path.join(project.dir, 'out') };
}
