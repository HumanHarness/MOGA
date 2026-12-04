// motion/inertia: a shape that takes over a moving element leaves the way that element was going.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MG } from '../ops/project.ts';
import { lintDoc } from '../core/lint.ts';

const lin = (dur: number) => ({ bezier: [0.42, 0, 0.58, 1], dur }) as never;

/** A progress bar (in its own composition) whose head runs right; at 1 s a shape covers the head and flies off by dx. */
const issues = (dx: number) => {
  const bar = {
    version: 2,
    meta: { width: 1920, height: 1080, fps: 30, duration: 3 },
    elements: [
      { id: 'rail', type: 'shape', props: { x: 960, y: 540, w: 1200, h: 10, fill: '#ccc' } },
      {
        id: 'head',
        type: 'shape',
        props: { x: 360, y: 540, w: 8, h: 44, fill: '#333', opacity: 1 },
        anim: [
          { prop: 'x', from: 360, to: 1560, at: 0, dur: 3, ease: 'linear' },
          { prop: 'opacity', from: 1, to: 0, at: 1.1, dur: 0.05, ease: 'linear' },
        ],
      },
    ],
  };
  const d = {
    version: 2,
    meta: { width: 1920, height: 1080, fps: 30, duration: 3 },
    elements: [
      { id: 'shot', type: 'composition', props: { composition: 'bar', x: 960, y: 540, w: 1920, h: 1080 } },
      {
        id: 'shape',
        type: 'shape',
        props: { x: 760, y: 540, w: 40, h: 40, fill: '#4a55a8', opacity: 0 },
        anim: [
          { prop: 'opacity', from: 0, to: 1, at: 1, dur: 0.1, ease: 'linear' },
          { prop: 'x', from: 760, to: 760 + dx, at: 1.1, dur: 1, ease: lin(1) },
        ],
      },
    ],
    precomps: { bar },
  };
  return lintDoc(MG.compile(d as any, {})).filter((i) => i.rule === 'motion/inertia');
};

test('a shape that takes over a moving playhead and leaves backwards is flagged; carrying on is not', () => {
  const back = issues(-600);
  assert.equal(back.length, 1);
  assert.match(back[0]!.message, /180° away from "shot\/head"/);
  assert.equal(issues(600).length, 0);
});

test('a move whose speed jumps in one frame is a jolt; the same distance eased is not', () => {
  const run = (jump: boolean) => {
    const d = {
      version: 2,
      meta: { width: 1920, height: 1080, fps: 60, duration: 2 },
      elements: [
        {
          id: 'dot',
          type: 'shape',
          props: { x: 100, y: 540, w: 40, h: 40, fill: '#333' },
          anim: jump
            ? [
                { prop: 'x', from: 100, to: 200, at: 0, dur: 1, ease: 'linear' },
                { prop: 'x', from: 200, to: 1800, at: 1, dur: 1 / 60, ease: 'linear' },
              ]
            : [{ prop: 'x', from: 100, to: 1800, at: 0, dur: 1.5, ease: lin(1.5) }],
        },
      ],
    };
    return lintDoc(MG.compile(d as any, {})).filter((i) => i.rule === 'motion/jolt');
  };
  assert.equal(run(true).length, 1);
  assert.equal(run(false).length, 0);
});

test('lint: the element the camera follows going out of the frame is a lost subject', () => {
  const run = (to: number) => {
    const d = {
      version: 2,
      meta: { width: 1920, height: 1080, fps: 30, duration: 2 },
      camera: { props: { lens: 1600, aperture: 5, focus: '@dot' } },
      elements: [
        { id: 'card', type: 'shape', props: { x: 960, y: 540, w: 1200, h: 700, fill: '#eee' } },
        { id: 'dot', type: 'shape', props: { x: 960, y: 540, w: 40, h: 40, fill: '#333' }, anim: [{ prop: 'x', to, at: 0.5, dur: 0.5, ease: lin(0.5) }] },
      ],
    };
    return lintDoc(MG.compile(d as any, {})).filter((i) => i.rule === 'depth/subject-lost');
  };
  assert.equal(run(1400).length, 0);
  assert.equal(run(4000).length, 1);
});
