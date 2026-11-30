import path from 'node:path';
import { Project, findProject } from './project.ts';
import { Renderer } from './render.ts';

// Everything an operation needs. One per process; the renderer starts Chromium lazily.
export type Surface = 'cli' | 'mcp' | 'http';
export type Context = { project: Project; renderer: Renderer; outDir: string; surface?: Surface; onChange?: (e: { op: string; input: unknown }) => void };

export function createContext(dir?: string, { baseUrl }: { baseUrl?: string } = {}): Context {
  const root = dir ? path.resolve(dir) : findProject();
  if (!root) throw new Error('no moga.json found here or above; pass --project <dir>');
  const project = new Project(root);
  return { project, renderer: new Renderer(project, { baseUrl }), outDir: path.join(project.dir, 'out') };
}
