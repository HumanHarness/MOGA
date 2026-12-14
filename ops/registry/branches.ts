import { rpcOperation, type Operation } from '../operation.ts';
import { adoptBranch, forkBranch, listBranches, readBranch, setBranchAttr } from './branch-store.ts';

const exact = { type: 'object', additionalProperties: false } as const;
const branch = { type: 'string', pattern: '^\\S(?:.*\\S)?$', maxLength: 120, description: 'Local project branch name, e.g. Warm.' };
const path = { type: 'string', description: 'Tracked composition in this version, e.g. compositions/intro.tsx.' };
const version = { type: 'string', minLength: 1, description: 'Full version retained on this branch. Defaults to its head.' };

export const BRANCH_OPERATIONS: Operation[] = [
  rpcOperation('list_branches', {
    fr: 'FR6.2',
    description:
      'List local project branches with base, head and changed TSX paths. Give a composition name to see branches that change it or one of its tracked imports. Use branch and the exact head as version in show_in_studio.',
    positional: ['composition'],
    run: ({ project }, i) => listBranches(project, i.composition),
  }),
  rpcOperation('adopt_branch', {
    fr: 'FR6.2',
    mutates: true,
    description:
      'In Studio, use the reviewed TSX version from one project branch in a single undoable edit. Requires its exact head, one changed file and unchanged project sources since the base. Keeps every branch.',
    positional: ['branch', 'expected', 'composition'],
    run: (ctx, i) => {
      if (ctx.surface !== 'http' || ctx.by || ctx.client) throw new Error('Only a person in Studio can adopt a project branch');
      return adoptBranch(ctx.project, i.branch, i.expected, i.composition);
    },
  }),
  {
    name: 'fork_branch',
    fr: 'FR6.2',
    writes: true,
    description:
      'Start an independent local project branch at a recorded project commit. Returns branch, base and head. Repeat with another name to try a different edit from the same base. Leaves the open project and undo history alone.',
    input: {
      ...exact,
      required: ['branch', 'base'],
      properties: { branch, base: { type: 'string', minLength: 1, description: 'Full project commit from history or snapshot.' } },
    },
    positional: ['branch', 'base'],
    run: ({ project }, i) => forkBranch(project, i.branch, i.base),
  },
  {
    name: 'read_branch',
    fr: 'FR6.2',
    description:
      'Read a local project branch at its head or a retained version. Returns base, head and versions with tracked composition paths. Supply path for its exact TSX source and imported TSX files from the same version.',
    input: { ...exact, required: ['branch'], properties: { branch, version, path } },
    positional: ['branch', 'path'],
    run: ({ project }, i) => readBranch(project, i.branch, i.version, i.path),
  },
  {
    name: 'set_branch_attr',
    fr: 'FR6.2',
    writes: true,
    description:
      'Set or remove one attribute on a local project branch as in set_tsx_attr. Returns the new head. Refuses stale writes. Changes only this branch, including when editing a nested composition.',
    input: {
      ...exact,
      required: ['branch', 'expected', 'path', 'element', 'attr', 'value'],
      properties: {
        branch,
        expected: { ...version, description: 'Current head returned by fork_branch or read_branch.' },
        path,
        element: { type: 'string', description: 'Element id or slash-separated ids from the root.' },
        attr: { type: 'string', description: 'Attribute name.' },
        value: { type: ['string', 'null'], description: 'TSX attribute source, e.g. {120} or "hello". null removes it.' },
      },
    },
    positional: ['branch', 'expected', 'path', 'element', 'attr'],
    run: ({ project }, i) => setBranchAttr(project, i.branch, i.expected, { path: i.path, element: i.element, attr: i.attr, value: i.value }),
  },
];
