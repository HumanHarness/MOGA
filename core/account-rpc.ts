// A MOGA Hub account, as Settings › 账号 and the web version's sign-in use it: signing in and out, who is signed in,
// the name and picture shown on one's packages, publishing this project's copy of one again, and reading a picture
// dropped on the desktop. The inputs the operation registry and the Studio's Hono client share, and what each answers.
import type { HubPlan } from './types.ts';

/** Who an action on the Hub goes as (ops/hub-session.ts HUB_AS; test/operation-rpc.types.ts keeps the two the same). */
export const HUB_AS = ['self', 'moga'] as const;
/** The `as` input of the operations that publish or take down (ops/registry/hub-manage.ts AS). */
export const AS_INPUT = {
  type: 'string',
  enum: [...HUB_AS],
  description:
    'self (default): as the person signed in. moga: as MOGA, for a person who runs the Hub (hub_me staff); the Hub records who did it. A name under @moga/ goes as MOGA when unsaid',
} as const;

export const accountInputs = {
  hub_sign_in: {
    type: 'object',
    properties: {
      redirect_uri: { type: 'string', description: 'Sign this browser in: the page the sign-in comes back to (registered for MOGA)' },
      state: { type: 'string', description: 'With redirect_uri: passed back to it unchanged' },
      wait: {
        type: 'boolean',
        default: false,
        description: 'Wait here until the code is confirmed (up to its expiry)',
      },
    },
  },
  hub_sign_in_check: {
    type: 'object',
    properties: {
      device_code: { type: 'string' },
      code: { type: 'string', description: 'The code the sign-in page came back with (hub_sign_in redirect_uri)' },
      code_verifier: { type: 'string', description: "With code: hub_sign_in's code_verifier" },
    },
  },
  hub_sign_out: { type: 'object', properties: {} },
  hub_me: { type: 'object', properties: {} },
  hub_profile: {
    type: 'object',
    properties: {
      name: { type: 'string' },
      avatar: {
        type: 'string',
        description: 'A picture file, or "" for none',
      },
      avatar_data: {
        type: 'string',
        description: 'The picture itself, base64 (instead of avatar)',
      },
    },
  },
  hub_update: {
    type: 'object',
    required: ['name'],
    properties: {
      name: {
        type: 'string',
        description: 'The package, e.g. @acme/price-ticker',
      },
      tag: {
        type: 'string',
        description: "The project component to publish (default the package's tag)",
      },
      folder: {
        type: 'string',
        description: "A bundle's library folder (default the one it was packed from)",
      },
      version: {
        type: 'string',
        description: 'Default: the patch after the newest',
      },
      preview: {
        type: 'boolean',
        default: true,
        description: 'New light and dark covers',
      },
      as: AS_INPUT,
    },
  },
  read_picture: {
    type: 'object',
    required: ['path'],
    properties: { path: { type: 'string', description: 'The picture file' } },
  },
} as const;

/** ops/hub-session.ts's HubUser, as the Studio reads it (test/operation-rpc.types.ts keeps the two the same). */
export type HubUser = { id: string; name: string; email?: string; avatar?: string; plan?: HubPlan; staff?: boolean; creator?: boolean };

/** The start of a sign-in with a code: the code, and the page to confirm it on (ops/hub.ts SignIn). */
export type SignIn = {
  device_code: string;
  user_code: string;
  verification_uri: string;
  verification_uri_complete: string;
  interval: number;
  expires_in: number;
};
/** A browser signing itself in: the sign-in page to send it to, and the verifier to finish with. */
export type BrowserSignIn = { url: string; code_verifier: string };
/** Whether a sign-in was confirmed yet. */
export type SignInCheck = { pending: true; slow?: boolean } | { user: HubUser };

/** A version sent to the Hub (ops/hub.ts Published). */
export type Published = { name: string; version: string; hash: string; latest?: string; already?: boolean; visibility?: 'public' | 'private'; review?: string };
/** What hub_publish answers for a component or a bundle, and hub_update with the version it followed. */
export type HubUpdated = Published & {
  file: string;
  cover?: string | null;
  item_covers?: number;
  warnings?: string[];
  skipped?: unknown[];
  previous: string;
};

export type AccountResults = {
  hub_sign_in: SignIn | BrowserSignIn | { user: HubUser };
  hub_sign_in_check: SignInCheck;
  hub_sign_out: { signedOut: boolean };
  hub_me: { user: HubUser | null; as?: 'moga' };
  hub_profile: HubUser;
  hub_update: HubUpdated;
  read_picture: { type: 'png' | 'jpeg' | 'webp'; size: number; data: string };
};
