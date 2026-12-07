// What MOGA needs beyond its npm packages, and getting it (FR4: rendering needs Chromium, encoding and footage need
// ffmpeg): `doctor` checks each need and says the command that meets it, so a person or their agent can set MOGA up
// from what it prints; with fix, it downloads Chromium itself. Part of the operation registry (DP6): ops/registry.ts
// lists these in OPERATIONS at their place.
import fs from 'node:fs';
import path from 'node:path';
import { chromiumInstall, chromiumStatus, installChromium } from '../chromium.ts';
import { ffmpegStatus } from '../ffmpeg.ts';
import type { Operation } from '../operation.ts';
import { REPO } from '../project.ts';

export type Check = { id: 'node' | 'chromium' | 'ffmpeg'; ok: boolean; detail: string; need: string; fix?: string; fixable?: boolean; fixed?: boolean };

/** The Node.js MOGA asks for (package.json "engines"), as [major, minor]. */
function nodeNeeded(): [number, number] {
  try {
    const range = (JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8')) as { engines?: { node?: string } }).engines?.node ?? '';
    const m = /(\d+)\.(\d+)/.exec(range);
    if (m) return [+m[1], +m[2]];
  } catch {}
  return [26, 0];
}

/** Whether this Node.js is one MOGA runs on (a browser tab, the web version, runs MOGA without one). An older one
 * runs most of MOGA but not all of it right: on Linux, Node 22's recursive fs.watch stops hearing a file once a rename
 * replaced it (undo, redo, an atomic write), so a Studio on `moga serve` stops redrawing what changes in it. */
export function nodeCheck(): Check {
  const [maj, min] = nodeNeeded();
  const node = process.versions?.node;
  const [a, b] = (node ?? '').split('.').map(Number);
  const ok = !node || a > maj || (a === maj && b >= min);
  return {
    id: 'node',
    ok,
    detail: node ? `Node.js ${node}` : 'this browser tab runs MOGA itself',
    need: `Node.js ${maj}.${min} or newer runs MOGA`,
    ...(ok ? {} : { fix: 'Install the current Node.js LTS from https://nodejs.org (or with nvm, fnm, brew or winget) and start MOGA again' }),
  };
}

/** Every need, checked now. */
export async function checks(): Promise<Check[]> {
  const node = nodeCheck();
  const chrome = await chromiumStatus();
  const ff = ffmpegStatus();
  return [
    node,
    {
      id: 'chromium',
      ok: chrome.ok,
      detail: chrome.ok && chrome.path ? `${chrome.detail} (${chrome.path})` : chrome.detail,
      need: "Playwright's Chromium renders every frame (stills, previews, MP4s, lint's layout rules)",
      ...(chrome.ok ? {} : { fix: chromiumInstall(), fixable: true }),
    },
    {
      id: 'ffmpeg',
      ok: ff.ok,
      detail: ff.detail,
      need: 'ffmpeg and ffprobe encode MP4s, read video footage and compare against references',
      ...(ff.ok ? {} : { fix: ff.install }),
    },
  ];
}

export const SETUP_OPERATIONS: Operation[] = [
  {
    name: 'doctor',
    fr: 'FR4',
    description:
      "Checks what MOGA needs beyond its npm packages: Node.js, Playwright's Chromium (renders every frame) and ffmpeg with ffprobe (MP4s, footage). Each check says whether it is met, what it found and, when not, `fix`: the command that meets it on this computer. fix=true downloads Chromium itself (a few minutes, about 150 MB); ffmpeg's command may need an administrator, so run it yourself. Run it first when a render fails, or right after installing MOGA.",
    input: {
      type: 'object',
      properties: { fix: { type: 'boolean', default: false, description: 'Download Chromium when it is missing' } },
    },
    writes: true,
    idempotent: true,
    openWorld: true,
    run: async (ctx, i) => {
      let list = await checks();
      if (i.fix && list.some((c) => c.id === 'chromium' && !c.ok)) {
        await installChromium((message) => ctx.progress?.({ done: 0, total: null, message }));
        list = (await checks()).map((c) => (c.id === 'chromium' && c.ok ? { ...c, fixed: true } : c));
      }
      const missing = list.filter((c) => !c.ok);
      return {
        ok: !missing.length,
        summary: missing.length ? `Missing: ${missing.map((c) => c.id).join(', ')}. Run each fix, then doctor again.` : 'MOGA has everything it needs.',
        checks: list,
      };
    },
  },
];
