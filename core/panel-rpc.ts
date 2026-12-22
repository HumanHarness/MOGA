import type { BoundParam, Pick } from './panel-binding.ts';
import type { InputSample } from './panel-take.ts';
import type { PanelNode } from './panel-view.ts';

/** Something the person should know about the panel they see, said by the Studio in their language. `detail` is the author's:
 * the line of their code. */
export type PanelNotice = { code: 'broken' | 'failed' | 'slow' | 'stopped' | 'refused' | 'keyed' | 'waiting'; detail?: string };

/** An open panel as the Studio draws it. */
export type PanelShown = {
  session: string;
  extension: string;
  panel: string;
  title: string;
  version: string;
  /** Goes up with each change: an answer older than the one shown is dropped. */
  seq: number;
  /** stopped: its code was stopped for good, or its access ended. Opening it again starts anew. */
  state: 'ready' | 'holding' | 'writing' | 'stopped';
  view: PanelNode | null;
  /** What its parameters are on the selected element; null with nothing selected it can work on. */
  bound: { element: string; params: Record<string, BoundParam>; attrs: string[]; ready: boolean } | null;
  usesPlayhead: boolean;
  /** The last take written on this element is kept and can be mapped again. */
  take: boolean;
  notice: PanelNotice | null;
};

export type PanelEvent =
  | { kind: 'input'; control: string; first?: boolean; samples?: InputSample[]; value?: number; ms?: number }
  | { kind: 'end' | 'cancel' | 'press'; control: string }
  | { kind: 'bind'; path: string | null; element: string | null; picks?: Record<string, Pick> }
  | { kind: 'playhead'; t: number }
  | { kind: 'theme'; theme: 'light' | 'dark' }
  | { kind: 'remap' | 'forget' };
/** `preview`: what the stage shows in place of the document, by element and attribute; null when nothing is held.
 * `wrote`: this event changed the composition. */
export type PanelReply = { shown: PanelShown; preview: Record<string, Record<string, number>> | null; wrote: boolean };
export type PanelResults = { open_panel: PanelShown; panel_event: PanelReply; close_panel: { closed: boolean } };

const unit = { type: 'number', minimum: 0, maximum: 1 } as const;
const name = { type: 'string', maxLength: 80 } as const;
const session = { type: 'string', description: 'The open panel, as open_panel answered it' } as const;
const theme = { type: 'string', enum: ['light', 'dark'] } as const;
export const panelInputs = {
  open_panel: {
    type: 'object',
    required: ['extension', 'panel'],
    properties: {
      extension: { type: 'string', description: 'The extension, as extensions lists it: @local/wind' },
      panel: { type: 'string', description: 'The panel’s id in that extension' },
      theme,
    },
  },
  panel_event: {
    type: 'object',
    required: ['session', 'event'],
    properties: {
      session,
      event: {
        type: 'object',
        required: ['kind'],
        additionalProperties: false,
        properties: {
          kind: { type: 'string', enum: ['input', 'end', 'cancel', 'press', 'bind', 'playhead', 'theme', 'remap', 'forget'] },
          control: { ...name, description: 'input, end, cancel, press: the control’s id in the view' },
          first: { type: 'boolean', description: 'input: the gesture starts here' },
          samples: {
            type: 'array',
            maxItems: 512,
            description: 'input on a pad: every sample since the last event, in milliseconds from the press',
            items: {
              type: 'object',
              required: ['ms', 'x', 'y', 'shift', 'alt'],
              additionalProperties: false,
              properties: { ms: { type: 'integer', minimum: 0 }, x: unit, y: unit, shift: { type: 'boolean' }, alt: { type: 'boolean' } },
            },
          },
          value: { type: 'number', description: 'input on a slider' },
          ms: { type: 'integer', minimum: 0, description: 'input on a slider: milliseconds from the press' },
          path: { type: ['string', 'null'], description: 'bind: compositions/<name>.tsx, or null for none' },
          element: { type: ['string', 'null'], description: 'bind: the selected element, or null for none' },
          picks: {
            type: 'object',
            maxProperties: 6,
            description: 'bind: the attribute and range the person picked for each parameter',
            additionalProperties: {
              type: 'object',
              additionalProperties: false,
              properties: { attr: name, min: { type: 'number' }, max: { type: 'number' } },
            },
          },
          t: { type: 'number', description: 'playhead: seconds in the composition' },
          theme,
        },
      },
    },
  },
  close_panel: { type: 'object', required: ['session'], properties: { session } },
} as const;
