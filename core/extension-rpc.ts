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
  /** The operations the installed version asks for. */
  asks: Grantable[];
  state: 'off' | 'on' | 'waiting' | 'incompatible';
  /** What the person accepted for this project, and the version that runs with it. */
  granted?: { operations: Grantable[]; version: string };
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
    },
  },
  disable_extension: { type: 'object', required: ['id'], properties: { id } },
  uninstall_extension: { type: 'object', required: ['id'], properties: { id } },
} as const;
