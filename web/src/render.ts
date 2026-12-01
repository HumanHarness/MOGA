// ops/render.ts in the browser (DP9): stills come from the stage page in the tab instead of headless Chromium. Videos
// are made by the exporter (export.ts) from the Studio, not as a background job, so the job operations say so.
import { EventEmitter } from 'events';
import fs from 'node:fs';
import path from 'node:path';
import { Buffer } from 'buffer';
import type { Project, Target } from '../../ops/project.ts';
import { StagePage, canvasPng, type Theme } from './stage.ts';

export type { Theme };
export type Still = { frame: number; t: number; file: string };
export type Progress = (done: number, total: number) => void;
export type VideoResult = { out: string; fromFrame: number; toFrame: number; frames: number; rendered: number; cached: number; seconds: number };
export type JobStatus = 'running' | 'done' | 'failed' | 'cancelled';
export type Job = { id: string; status: JobStatus };
export class RenderError extends Error {}

const desktopOnly = (what: string) => new Error(`${what} runs in the MOGA desktop app; on the web, use Export in the Studio`);

export class Renderer extends EventEmitter {
  readonly project: Project;
  readonly baseUrl = '';
  constructor(project: Project, _o: { baseUrl?: string } = {}) {
    super();
    this.project = project;
  }
  page(target: Target, theme?: Theme, o: { scale?: number } = {}): Promise<StagePage> {
    return StagePage.open(this.project, target, theme, o);
  }
  async stills(target: Target, frames: number[], o: { theme?: Theme; outDir: string; scale?: number }): Promise<Still[]> {
    const p = await this.page(target, o.theme, { scale: o.scale ?? 0.5 });
    try {
      fs.mkdirSync(o.outDir, { recursive: true });
      const out: Still[] = [];
      for (const n of frames) {
        const png = await canvasPng(await p.capture(n));
        const file = path.join(o.outDir, `f${String(n).padStart(5, '0')}${o.theme ? '-' + o.theme : ''}.png`);
        fs.writeFileSync(file, Buffer.from(png));
        out.push({ frame: n, t: n / p.meta.fps, file });
      }
      return out;
    } finally {
      await p.close();
    }
  }
  run(): Promise<never> {
    return Promise.reject(desktopOnly('Rendering video'));
  }
  previewE(): never {
    throw desktopOnly('A ranged preview video');
  }
  videosE(): never {
    throw desktopOnly('Rendering video');
  }
  start(): never {
    throw desktopOnly('Rendering video');
  }
  describe(id: string): Job {
    throw new Error(`no job ${id}`);
  }
  list(): Job[] {
    return [];
  }
  wait(id: string): Promise<Job> {
    return Promise.reject(new Error(`no job ${id}`));
  }
  cancel(id: string): Promise<Job> {
    return Promise.reject(new Error(`no job ${id}`));
  }
  async close(): Promise<void> {}
}

export function contactSheet(): string {
  throw desktopOnly('A contact sheet');
}
