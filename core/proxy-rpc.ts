import type { Job } from './render-rpc.ts';

const src = { type: 'string', minLength: 1, description: 'A project video or a linked reference' } as const;
export const proxyInputs = {
  proxy_settings: {
    type: 'object',
    properties: {
      mode: { enum: ['auto', 'original', 'proxy'] },
      size: { enum: ['auto', 540, 720, 1080] },
      format: { enum: ['h264', 'prores', 'dnxhr'] },
    },
  },
  create_proxy: { type: 'object', required: ['src'], properties: { src } },
  proxy_demand: {
    type: 'object',
    required: ['window', 'playing', 'busy', 'late', 'clips'],
    properties: {
      window: { type: 'string', minLength: 1, maxLength: 128 },
      playing: { type: 'boolean' },
      busy: { type: 'boolean' },
      late: { type: 'boolean' },
      clips: {
        type: 'array',
        maxItems: 500,
        items: {
          type: 'object',
          required: ['src', 'at'],
          additionalProperties: false,
          properties: { src, at: { type: 'number', minimum: 0 }, missing: { type: 'boolean' } },
        },
      },
      width: { type: 'number', minimum: 0 },
      height: { type: 'number', minimum: 0 },
      fps: { type: 'number', minimum: 0 },
      decodeLateRate: { type: 'number', minimum: 0, maximum: 1 },
      sampleSeconds: { type: 'number', minimum: 0 },
    },
  },
} as const;

export type ProxyResults = {
  proxy_settings: {
    mode: 'auto' | 'original' | 'proxy';
    size: 'auto' | 540 | 720 | 1080;
    effectiveSize: 540 | 720 | 1080;
    format: 'h264' | 'prores' | 'dnxhr';
    formats: { h264: boolean; prores: boolean; dnxhr: boolean };
  };
  create_proxy: Job;
  proxy_demand: { effectiveSize: 540 | 720 | 1080 };
};
