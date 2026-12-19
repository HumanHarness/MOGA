// Extensions on this computer (ops/extensions.ts): installed from a folder, then enabled by the person for one project with
// the operations it asks for. Part of the operation registry (DP6). Deciding what code may do is the person's: no
// agent is offered these, and no extension can be granted them (core/extension-manifest.ts GRANTABLE).
import type { Context } from '../context.ts';
import { disableExtension, enableExtension, installExtension, listExtensions, uninstallExtension } from '../extensions.ts';
import * as history from '../history.ts';
import { rpcOperation, type Operation } from '../operation.ts';
import { PANEL_OPERATIONS } from './panels.ts';
import { BRING_MEDIA } from './bring-media.ts';

function personOnly(ctx: Context) {
  if (ctx.surface === 'mcp' || ctx.by) throw new Error('only the person can install an extension or say what it may do');
}
/** A write let through just before access ended holds the project's lock: once the lock is free, none is left to land. */
const landed = (ctx: Context) => history.exclusive(ctx.project, () => undefined);

export const EXTENSION_OPERATIONS: Operation[] = [
  BRING_MEDIA,
  rpcOperation('extensions', {
    fr: 'FR6.4',
    description:
      'The extensions installed on this computer and how each stands in this project: its version, the folder it came from, its panels, the operations it asks for, and its state: off, on, waiting (an update asks for other operations, so the version the person accepted goes on until they accept the new list) or incompatible (why says what it needs). Read-only.',
    run: (ctx) => ({ extensions: listExtensions(ctx.project.dir) }),
  }),
  rpcOperation('install_extension', {
    writes: true,
    idempotent: true,
    fr: 'FR6.4',
    description:
      "Install an extension from a folder with extension.json, or update it from the same folder. Its files are copied into the MOGA home; none of its code runs and it may do nothing until enable_extension. Refused whole for an unknown field, a path or link out of the folder, an operation no extension may have, or an id already installed from another folder. A folder's extension is named @local/<name>. An update that asks for the same operations keeps what the person accepted; one that asks for others waits.",
    positional: ['path'],
    run: (ctx, i) => (personOnly(ctx), installExtension(i.path, ctx.project.dir)),
  }),
  rpcOperation('enable_extension', {
    writes: true,
    idempotent: true,
    fr: 'FR6.4',
    description:
      'Let an installed extension run the operations it asks for and reach the sites it names, in every project but those it was turned off in, and turn it on in this one. operations and hosts repeat the lists the person read, and are refused when the installed version asks for others. Kept on this computer: never synced, and never in a package.',
    positional: ['id'],
    run: (ctx, i) => (personOnly(ctx), enableExtension(i.id, i.operations, i.hosts ?? [], ctx.project.dir)),
  }),
  rpcOperation('disable_extension', {
    writes: true,
    idempotent: true,
    fr: 'FR6.4',
    description:
      'Turn an extension off in this project, or with everywhere take back what it may do in all of them. What it is doing is refused from now on, and once this answers no edit of its can land. Edits it already made stay, each with its undo.',
    positional: ['id'],
    run: async (ctx, i) => {
      personOnly(ctx);
      const r = disableExtension(i.id, i.everywhere ?? false, ctx.project.dir);
      await landed(ctx);
      return r;
    },
  }),
  rpcOperation('uninstall_extension', {
    writes: true,
    destructive: true,
    fr: 'FR6.4',
    description:
      'Remove an extension from this computer, with what it was allowed in every project. The folder it came from and the compositions it was used on stay as they are.',
    positional: ['id'],
    run: async (ctx, i) => {
      personOnly(ctx);
      const r = uninstallExtension(i.id);
      await landed(ctx);
      return r;
    },
  }),
  ...PANEL_OPERATIONS,
];
