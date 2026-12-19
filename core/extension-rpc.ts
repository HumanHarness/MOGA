import { GRANTABLE, type Grantable } from './extension-manifest.ts';

/** How an installed extension stands in a project. `waiting`: an update asks for other operations than the person
 * accepted, so the version they accepted goes on. */
export type ExtensionState = {
  id: string;
  title: string;
  version: string;
  /** The folder it was installed from. */
  source: string;
  panels: { id: string; title: string }[];
  views: { id: string; title: string }[];
  /** The operations the installed version asks for. */
  asks: Grantable[];
  /** The sites the installed version asks to reach. */
  hosts: string[];
  state: 'off' | 'on' | 'waiting' | 'incompatible';
  /** What the person accepted, for every project but those it is off in, and the version that runs with it. */
  granted?: { operations: Grantable[]; hosts: string[]; version: string };
  /** incompatible: what it needs. */
  why?: string;
};
export type ExtensionResults = {
  extensions: { extensions: ExtensionState[] };
  install_extension: ExtensionState;
  enable_extension: ExtensionState;
  disable_extension: ExtensionState;
  uninstall_extension: { id: string };
};

const id = { type: 'string', description: 'The extension, as extensions lists it: @local/wind' } as const;
export const extensionInputs = {
  extensions: { type: 'object', properties: {} },
  install_extension: {
    type: 'object',
    required: ['path'],
    properties: { path: { type: 'string', description: 'The folder with extension.json, on this computer' } },
  },
  enable_extension: {
    type: 'object',
    required: ['id', 'operations'],
    properties: {
      id,
      operations: {
        type: 'array',
        items: { type: 'string', enum: GRANTABLE },
        description: 'The operations the person read and accepts. They must be the ones the installed version asks for.',
      },
      hosts: {
        type: 'array',
        items: { type: 'string', maxLength: 80 },
        description: 'The sites the person read and lets it reach, when it asks for any. They must be the ones the installed version asks for.',
      },
    },
  },
  disable_extension: {
    type: 'object',
    required: ['id'],
    properties: { id, everywhere: { type: 'boolean', description: 'In every project, and what was accepted is forgotten. Left out: in this project only' } },
  },
  uninstall_extension: { type: 'object', required: ['id'], properties: { id } },
} as const;
