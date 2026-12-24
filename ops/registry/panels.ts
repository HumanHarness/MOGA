// The panels of extensions, open in the Studio (ops/panel/host.ts). Part of the operation registry (DP6). The Studio draws
// the description and sends what the person does; the panel's code never calls these.
import type { Context } from '../context.ts';
import { rpcOperation, type Operation } from '../operation.ts';
import { openPanel, openPanels, panelOf } from '../panel/host.ts';
import type { PanelEvent } from '../../core/panel-rpc.ts';

function personOnly(ctx: Context) {
  if (ctx.surface === 'mcp' || ctx.by) throw new Error('only the person works an extension’s panel');
}

export const PANEL_OPERATIONS: Operation[] = [
  rpcOperation('open_panel', {
    writes: true,
    fr: 'FR6.4',
    description:
      'Run a panel of an extension that is enabled in this project, and answer what it shows. Its code runs in a process of its own until close_panel, or until its access ends. For the Studio: the panel lives in the process that opened it.',
    positional: ['extension', 'panel'],
    run: (ctx, i) => (personOnly(ctx), openPanel(ctx, i.extension, i.panel, i.theme ?? 'light')),
  }),
  rpcOperation('panel_event', {
    writes: true,
    fr: 'FR6.4',
    description:
      'What the person did on an open panel: selected an element, moved, let go, pressed. Answers what the panel shows now and the values to preview, which are in no file. A gesture is written as one edit when the panel commits it, and only to the attributes bound to its parameters.',
    run: (ctx, i) => (personOnly(ctx), panelOf(i.session, ctx).event(ctx, i.event as PanelEvent)),
  }),
  rpcOperation('close_panel', {
    writes: true,
    idempotent: true,
    fr: 'FR6.4',
    description: 'Stop an open panel and its process. A gesture still held leaves no edit.',
    run: (ctx, i) => {
      const p = openPanels().find((x) => x.session === i.session && x.dir === ctx.project.dir);
      p?.close();
      return { closed: !!p };
    },
  }),
];
