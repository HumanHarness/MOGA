// What MOGA needs beyond its npm packages (FR4: encoding and footage need ffmpeg, drawing needs the engine and a
// graphics driver): `doctor` checks each need and says the command that meets it, so a person or their agent can set
// MOGA up from what it prints. Part of the operation registry (DP6): ops/registry.ts lists these in OPERATIONS at
// their place.
import fs from 'node:fs';
import path from 'node:path';
import { engineStatus } from '../engine-check.ts';
import { ffmpegStatus } from '../ffmpeg.ts';
import { rpcOperation, type Operation } from '../operation.ts';
import type { Check } from '../../core/diagnostics-rpc.ts';
import { REPO } from '../project.ts';

export type { Check };

/** The Node.js MOGA asks for (package.json "engines"), as [major, minor]. */
function nodeNeeded(): [number, number] {
  try {
    const range = (JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8')) as { engines?: { node?: string } }).engines?.node ?? '';
    const m = /(\d+)\.(\d+)/.exec(range);
    if (m) return [+m[1], +m[2]];
  } catch {}
  return [24, 22];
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
  // the web version draws in the tab, with the engine it brings
  const engine = process.versions?.node ? await engineStatus() : undefined;
  const ff = await ffmpegStatus();
  return [
    node,
    ...(engine
      ? [
          {
            id: 'engine' as const,
            ok: engine.ok,
            detail: engine.detail,
            need: "MOGA's engine draws every still and video",
            ...(engine.fix ? { fix: engine.fix } : {}),
          },
        ]
      : []),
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
  rpcOperation('doctor', {
    fr: 'FR4',
    description:
      'Checks what MOGA needs beyond its npm packages: Node.js, its engine drawing a frame (stills, videos), and ffmpeg with ffprobe (MP4s, footage). Each check says whether it is met, what it found and, when not, `fix`: the command that meets it on this computer, which may need an administrator, so run it yourself. Run it first when a render fails, or right after installing MOGA.',
    run: async () => {
      const list = await checks();
      const missing = list.filter((c) => !c.ok);
      return {
        ok: !missing.length,
        summary: missing.length ? `Missing: ${missing.map((c) => c.id).join(', ')}. Run each fix, then doctor again.` : 'MOGA has everything it needs.',
        checks: list,
      };
    },
  }),
];
