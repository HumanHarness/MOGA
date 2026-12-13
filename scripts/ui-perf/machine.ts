// Which ceilings in bench/ui-perf.json a machine can be held to. Counts (operations asked for, elements drawn, memory,
// crashes, page errors) mean the same on any machine, so they always fail a run. Times (ms a frame took, frames a
// second, how far a drag lagged) are ceilings for the machines they were set on: a GitHub runner (`CI`) and a
// developer's computer with a real GPU. A machine whose browser draws through a software GPU (SwiftShader, llvmpipe:
// the cloud sandboxes agents push from) and that is not CI is slower than both by a margin that moves from run to run,
// so there a time past its ceiling is reported as slow and does not fail the run.
//   MOGA_PERF_TIMES=strict    hold times to their ceilings on any machine
//   MOGA_PERF_TIMES=advisory  report times past their ceilings, never fail on them
import type { Page } from 'playwright';
import type { Launched } from './studio.ts';

export type Machine = {
  /** the browser's WebGL renderer, as it names it ('' when it has no WebGL) */
  renderer: string;
  /** whether that renderer is a software rasteriser */
  softwareGpu: boolean;
  /** whether times past their ceilings fail the run */
  strictTimes: boolean;
  /** why, for the report */
  why: string;
};

const SOFTWARE = /swiftshader|llvmpipe|softpipe|lavapipe|software|basic render driver/i;

/** The renderer a page's WebGL draws with. */
export async function rendererOf(page: Page): Promise<string> {
  return page
    .evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl');
      if (!gl) return '';
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
    })
    .catch(() => '');
}

/** What the machine is and whether its times are held to their ceilings (`env` for tests). */
export function machineOf(renderer: string, env: NodeJS.ProcessEnv = process.env): Machine {
  const softwareGpu = !renderer || SOFTWARE.test(renderer);
  const named = env.MOGA_PERF_TIMES;
  if (named === 'strict' || named === 'advisory') return { renderer, softwareGpu, strictTimes: named === 'strict', why: `MOGA_PERF_TIMES=${named}` };
  if (env.CI) return { renderer, softwareGpu, strictTimes: true, why: 'CI: the ceilings were set on its runners' };
  if (softwareGpu)
    return { renderer, softwareGpu, strictTimes: false, why: `software GPU (${renderer || 'no WebGL'}) and not CI: times are reported, not held` };
  return { renderer, softwareGpu, strictTimes: true, why: `hardware GPU (${renderer})` };
}

/** The machine a browser runs on, asked in a blank page of its own (so the measured pages create no extra WebGL
 * context), and printed once. */
export async function machine(browser: Launched): Promise<Machine> {
  const ctx = await browser.newContext({});
  const page = await ctx.newPage();
  const renderer = await rendererOf(page);
  await ctx.close().catch(() => {});
  const m = machineOf(renderer);
  console.log(`machine: ${m.strictTimes ? 'times held to their ceilings' : 'times advisory'} (${m.why})`);
  return m;
}

/** Whether a measure is a time, which only a machine like the one its ceiling was set on is held to. */
export const isTime = (name: string) => /(?:Ms|^ms|PerSecond|Fps|^lag)$/.test(name) && name !== 'domPerSecond';

export type Limit = { max?: number | null; min?: number | null };
/** A measure against its ceiling or floor: within it, past it (fails the run), or a time past it on a machine whose
 * times are not held (`slow`: reported, not failed). `bound` says the limit, for the report. */
export function judge(name: string, v: number, l: Limit, m: Machine | undefined): { verdict: 'ok' | 'fail' | 'slow'; bound: string } {
  const bound = l.max != null ? `≤ ${l.max}` : `≥ ${l.min}`;
  const past = (l.max != null && v > l.max) || (l.min != null && v < l.min);
  if (!past) return { verdict: 'ok', bound };
  return { verdict: isTime(name) && m?.strictTimes === false ? 'slow' : 'fail', bound };
}
