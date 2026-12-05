// The lint findings about flights through a depth space: what the camera follows leaving the frame, a layer sweeping
// past the lens, a jolt in a move's speed, a hand-off against the motion it takes over, and stretches with no focus.
import { focusIssues, lensSweeps, subjectLost } from './depth.ts';
import { inertiaIssues, joltIssues } from './inertia.ts';
import type { Compiled } from './types.ts';

export type FlightFinding = { rule: string; layer: string; t: number; message: string; fix: string };

const span = (f: { from: number; to: number }) => `${f.from.toFixed(2)}–${f.to.toFixed(2)} s`;

export function flightIssues(c: Compiled): FlightFinding[] {
  return [
    ...subjectLost(c).map((f) => ({
      rule: 'depth/subject-lost',
      layer: f.layer,
      t: f.from,
      message: `${span(f)}: what the camera follows is out of the frame`,
      fix: 'Aim the follow a little ahead of it, or keep the camera further back.',
    })),
    ...lensSweeps(c).map((f) => ({
      rule: 'depth/lens-sweep',
      layer: f.layer,
      t: f.from,
      message: `${span(f)}: it passes right by the camera while it fills the frame`,
      fix: 'Fade it out (or move it aside) before the camera reaches it.',
    })),
    ...joltIssues(c).map((f) => ({
      rule: 'motion/jolt',
      layer: f.layer,
      t: f.t,
      message: `${f.t.toFixed(2)} s: its speed jumps from ${f.from} to ${f.to} px/s in one frame`,
      fix: 'Ease the move; if a path is lifted or clamped, do it before the speed is laid along it.',
    })),
    ...inertiaIssues(c).map((f) => ({
      rule: 'motion/inertia',
      layer: f.layer,
      t: f.t,
      message: `${f.t.toFixed(2)} s: leaves at ${f.speed} px/s, ${f.turn}° away from "${f.from}", which was moving at ${f.carried} px/s`,
      fix: 'Start it off the way the old one was going (carry its speed), then turn on an arc toward where it lands.',
    })),
    ...focusIssues(c).map((f) => ({
      rule: 'depth/out-of-focus',
      layer: '@camera',
      t: f.from,
      message: `${span(f)}: nothing on screen is in focus (focus at z ${Math.round(f.focus)})`,
      fix: 'Keep the focus on what the shot is about: name that element ("@id") or give its z at those times, or lower the aperture.',
    })),
  ];
}

/**
 * How the checks above run when a whole lint asks for them (ops/verify.ts). They sample every frame of the film, which
 * is seconds of work on a long one: where operations share the thread with the Studio (the web version, DP9) that
 * would freeze it, so the web version runs them in a worker (web/src/flight.ts) and gets the same findings.
 */
let runner: (c: Compiled) => Promise<FlightFinding[]> = async (c) => flightIssues(c);
export const runFlight = (c: Compiled): Promise<FlightFinding[]> => runner(c);
export function setFlightRunner(run: (c: Compiled) => Promise<FlightFinding[]>) {
  runner = run;
}
