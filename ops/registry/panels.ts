// The panels and views of extensions, open in the Studio (ops/panel/host.ts, ops/panel/view.ts). Part of the operation registry (DP6). The Studio draws
// the description and sends what the person does; the panel's code never calls these.
import type { Context } from '../context.ts';
import { rpcOperation, type Operation } from '../operation.ts';
import { openPanel, openPanels, panelOf } from '../panel/host.ts';
import { findView, openView, viewOf } from '../panel/view.ts';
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
  rpcOperation('open_view', {
    writes: true,
    fr: 'FR6.4',
    description:
      'Open a view an extension draws itself, when the extension is on in this project, and answer the code the Studio runs for it. The code runs in the Studio, in a sandbox of its own, and may ask for nothing until view_event says it is ready.',
    positional: ['extension', 'view'],
    run: (ctx, i) => (personOnly(ctx), openView(ctx, i.extension, i.view)),
  }),
  rpcOperation('view_event', {
    writes: true,
    fr: 'FR6.4',
    description:
      'What the Studio says of a version of a view it was handed: it drew itself, or it did not start. A saved version is installed once it is ready; one that fails leaves the version before it running.',
    run: (ctx, i) => (personOnly(ctx), viewOf(i.session, ctx).event(i.n, i.kind, i.detail)),
  }),
  rpcOperation('view_call', {
    writes: true,
    fr: 'FR6.4',
    description:
      'An operation the code of an open view asks for. It runs as the extension’s, held to what the person let it do, and each edit has its own undo.',
    run: (ctx, i) => (personOnly(ctx), viewOf(i.session, ctx).call(ctx, i.n, i.operation, i.input)),
  }),
  rpcOperation('close_view', {
    writes: true,
    idempotent: true,
    fr: 'FR6.4',
    description: 'Close an open view of an extension. What it asks for from now on is refused.',
    run: (ctx, i) => {
      const v = findView(i.session, ctx);
      v?.close();
      return { closed: !!v };
    },
  }),
];
