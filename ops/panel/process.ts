// The process one extension panel's code runs in, started by ops/panel/guest.ts with no right to write files, start
// programs or use the network. Inside it the code is in QuickJS, with a limit on its memory, its stack and the CPU time of
// each call, and no bridge to this process but text in and text out. In a package it is dist/panel-guest.js
// (scripts/npm-package.ts, scripts/engine-build.ts).
import variant from '@jitl/quickjs-singlefile-mjs-release-sync';
import { newQuickJSWASMModuleFromVariant, type QuickJSContext, type QuickJSHandle } from 'quickjs-emscripten-core';
import { panelBudget } from './budget.ts';

export type GuestAsk = { n: number } & ({ load: string } | { render: string } | { call: [snapshot: string, id: string, name: string, event: string] });
export type GuestSays = { n: number } & ({ out: string } | { failed: 'slow' | 'threw'; text: string });

/** CPU milliseconds the code has to load, and for each event: longer than a frame's share and the stage would wait. */
const LOAD_MS = 200;
const CALL_MS = 4;
const HEAP = 8 << 20;
const STACK = 256 << 10;
const MAX_OUT = 64 << 10;

// the time this thread ran, not the clock: a busy computer must not stop code that did nothing wrong
const cpu = () => {
  const t = process.threadCpuUsage();
  return (t.user + t.system) / 1000;
};

const module = await newQuickJSWASMModuleFromVariant(variant);
const vm: QuickJSContext = module.newContext();
const budget = panelBudget(cpu, process.platform === 'win32' ? () => performance.now() : undefined);
vm.runtime.setMemoryLimit(HEAP);
vm.runtime.setMaxStackSize(STACK);
vm.runtime.setInterruptHandler(budget.interrupt);

function within(ms: number, n: number, run: () => ReturnType<QuickJSContext['evalCode']>): GuestSays {
  budget.start(ms);
  const r = run();
  if (r.error) {
    const e = r.error.consume((h) => vm.dump(h) as { name?: string; message?: string; stack?: string } | string);
    const text =
      typeof e === 'object' && e ? [`${e.name ?? 'Error'}: ${e.message ?? ''}`, e.stack?.split('\n')[0]?.trim()].filter(Boolean).join(' ') : String(e);
    return { n, failed: budget.interrupted() ? 'slow' : 'threw', text: text.slice(0, 300) };
  }
  return r.value.consume((h) => {
    if (vm.typeof(h) !== 'string') return { n, out: '' };
    const size = vm.getProp(h, 'length').consume((l) => vm.getNumber(l));
    return size > MAX_OUT ? { n, failed: 'threw', text: 'its answer is too long' } : { n, out: vm.getString(h) };
  });
}

let panel: QuickJSHandle | undefined;
function ask(m: GuestAsk): GuestSays {
  if ('load' in m) {
    const r = within(LOAD_MS, m.n, () => vm.evalCode(`"use strict";${m.load}`, 'panel.js', { type: 'global' }));
    if ('out' in r) panel = vm.getProp(vm.global, 'mogaPanel');
    return r;
  }
  if (!panel) return { n: m.n, failed: 'threw', text: 'the panel is not loaded' };
  const [name, args, ms] = 'call' in m ? ['call', m.call, CALL_MS] : ['render', [m.render], LOAD_MS];
  const f = vm.getProp(panel, name as string);
  const given = (args as string[]).map((a) => vm.newString(a));
  try {
    return within(ms as number, m.n, () => vm.callFunction(f, vm.undefined, ...given));
  } finally {
    for (const h of [f, ...given]) h.dispose();
  }
}

process.once('disconnect', () => process.exit()); // MOGA is gone
process.on('message', (m: GuestAsk) => process.send!(ask(m)));
process.send!({ n: 0, out: '' } satisfies GuestSays);
