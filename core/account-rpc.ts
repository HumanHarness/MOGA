// A MOGA Hub account, as Settings › 账号 and the web version's sign-in use it: signing in and out, who is signed in,
// the name and picture shown on one's packages, publishing this project's copy of one again, and reading a picture
// dropped on the desktop; one's own packages: listed, given a cover, taken off and back, deleted, asked to be listed,
// and becoming a Marketplace creator. The inputs the operation registry and the Studio's Hono client share, and what each answers.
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
  hub_mine: { type: 'object', properties: { space: { type: 'string', description: 'An organization of yours (org_...)' } } },
  hub_cover: {
    type: 'object',
    required: ['name'],
    properties: {
      name: { type: 'string' },
      image: { type: 'string', description: 'A picture file' },
      image_data: {
        type: 'string',
        description: 'The picture itself, base64',
      },
      reset: { type: 'boolean', default: false },
      as: AS_INPUT,
    },
  },
  hub_unlist: {
    type: 'object',
    required: ['name'],
    properties: { name: { type: 'string' }, as: AS_INPUT },
  },
  hub_relist: {
    type: 'object',
    required: ['name'],
    properties: { name: { type: 'string' }, as: AS_INPUT },
  },
  hub_delete: {
    type: 'object',
    required: ['name'],
    properties: { name: { type: 'string' }, as: AS_INPUT },
  },
  hub_request_public: { type: 'object', required: ['name'], properties: { name: { type: 'string' } } },
  hub_creator: {
    type: 'object',
    properties: {
      code: { type: 'string', description: 'The invite code; none: the one this computer was unlocked with' },
      email: { type: 'string', description: 'The email the code is redeemed with; default the account’s' },
    },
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

/** ops/hub.ts's HubCard: a package as the Hub lists it (test/operation-rpc.types.ts keeps the two the same). */
export type HubCard = {
  name: string;
  tag: string;
  kind: string;
  title: string;
  description: string;
  license: string;
  /** What the Marketplace finds it by (ops/tags.ts); an older Hub sends none. */
  tags?: string[];
  /** A component package: what it shows, as describe said it where it was packed. */
  described?: string;
  version: string;
  hash: string;
  size: number;
  /** downloads of all time: its package file or a shadcn item, once per IP a day */
  imports: number;
  /** loads of its components as ES modules (/m/), counted apart from downloads and read by no ranking */
  module_loads?: number;
  /** how many projects imported it */
  projects?: number;
  /** how many people keep it as a favorite */
  favorites?: number;
  /** downloads in the last 7 days (on the hot and rising rankings) */
  recent?: number;
  /** true when the publisher chose the cover (previews then show it in both themes) */
  cover?: boolean;
  /** a bundle's library folder, where it was packed from */
  folder?: string;
  /** what a bundle holds, by kind (component, skill, rule); a project's compositions, components and media */
  contents?: Record<string, number>;
  /** a project's compositions by name, the one its cover shows first */
  compositions?: string[];
  /** false once its publisher took it off the Hub (hub_unlist) */
  listed?: boolean;
  /** private: in no list, reachable by its URLs; public once MOGA approves a request (hub_request_public) */
  visibility?: 'public' | 'private';
  /** the request to make it public: pending, approved or rejected (with review_reason, shown to its owner) */
  review?: 'pending' | 'approved' | 'rejected';
  review_reason?: string;
  publisher?: { name: string; avatar?: string };
  updated: string;
  /** light and dark covers (the settled last frame), when the package has them */
  previews: Record<string, string>;
  /** each cover's blurred stand-in by theme (a ThumbHash in base64, ops/placeholder.ts), shown until it loads */
  placeholders?: Record<string, string>;
  /** the same covers 640 pixels wide as WebP (ops/thumb.ts), for a card; none for one published before them */
  thumbs?: { light?: string; dark?: string };
};
/** One of one's own packages (hub_mine), with whether this project has what publishes its next version (local). */
export type MyPackage = HubCard & { local: boolean };

export type AccountResults = {
  hub_sign_in: SignIn | BrowserSignIn | { user: HubUser };
  hub_sign_in_check: SignInCheck;
  hub_sign_out: { signedOut: boolean };
  hub_me: { user: HubUser | null; as?: 'moga' };
  hub_profile: HubUser;
  hub_update: HubUpdated;
  read_picture: { type: 'png' | 'jpeg' | 'webp'; size: number; data: string };
  hub_mine: { packages: MyPackage[] };
  hub_cover: { name: string; cover: string | null };
  hub_unlist: { name: string; listed: boolean };
  hub_relist: { name: string; listed: boolean };
  hub_delete: { name: string; deleted: boolean; versions: number };
  hub_request_public: { name: string; visibility: 'public' | 'private'; review?: string; request?: number };
  hub_creator: { creator: true; since: string };
};
