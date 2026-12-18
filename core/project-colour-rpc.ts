// The project's colour configuration as operations (ops/registry/colour-config.ts runs them; the Studio's project
// settings call them): docs/decisions/colour.md#project-colour.
import type { ProjectColour } from './project-colour.ts';

const CONFIG = {
  type: 'string',
  description: 'The config: a .ocio file, or a folder holding config.ocio; a path in the project or an absolute one',
} as const;

export const projectColourInputs = {
  project_colour: { type: 'object', properties: {} },
  set_project_colour: {
    type: 'object',
    properties: {
      config: CONFIG,
      working: {
        type: 'string',
        description: 'The working space: a scene-linear colour space of the config, by name, alias or role (e.g. ACEScg, scene_linear)',
      },
      files: {
        type: 'array',
        minItems: 1,
        maxItems: 1024,
        description:
          "Instead of config, a config's folder sent whole (where MOGA cannot read the picker's folder, as in a browser): each file by its path in the folder and its bytes in base64; the config is config.ocio, else the only .ocio at the top",
        items: {
          type: 'object',
          required: ['path', 'data'],
          properties: { path: { type: 'string', minLength: 1 }, data: { type: 'string' } },
        },
      },
      name: { type: 'string', maxLength: 80, description: "With files: the folder's name, which its copy under media/colour/ takes" },
    },
  },
  reset_project_colour: { type: 'object', properties: {} },
} as const;

export type ProjectColourResults = {
  project_colour: ProjectColour;
  set_project_colour: ProjectColour;
  reset_project_colour: ProjectColour;
};
