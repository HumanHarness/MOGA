// Public links to cloud projects (docs/decisions/hub.md#public-shares) as the Studio's share dialog and view bar use
// them: a link read, made, changed, renewed and stopped, a link opened view-only or copied into one's own cloud, and a
// piece of feedback shared with the MOGA team. The inputs the operation registry and the Studio's Hono client share,
// and what each answers.
import type { OpenResult } from './cloud-rpc.ts';
import type { ProjectEntry, ShareView } from './project-info.ts';

/** ops/package-format.ts's SHARE_PARTS: what a link may show besides the work (test/share-rpc.types.ts keeps the two
 * the same). */
export const SHARE_PARTS = ['chats', 'history', 'documents', 'feedback'] as const;
export type SharePart = (typeof SHARE_PARTS)[number];

const ID = { type: 'string', description: "A cloud project's id (cloud_projects), instead of this project's" } as const;
const PARTS = {
  type: 'array',
  items: { type: 'string', enum: SHARE_PARTS },
  description:
    "What the link shows besides the work (compositions, assets, media, components, locales, taste, library filing), which it always shows: chats, history (the version history), documents (documents brought in), feedback (the library's feedback and judgements). Left out unless named. Renders (out/), golden frames, hidden files and the paths of this computer in moga.json are never shown.",
} as const;

export const shareInputs = {
  cloud_share_info: { type: 'object', properties: { id: ID } },
  cloud_share: {
    type: 'object',
    properties: {
      include: PARTS,
      allow_copy: { type: 'boolean', description: 'Whether a signed-in visitor may copy it into their own cloud (default true)' },
      allow_download: {
        type: 'boolean',
        description: 'Whether a visitor may download the whole project, all its media included, as one .moga file (default false)',
      },
      start: { type: ['string', 'null'], description: 'The composition the link opens on (default: the first)' },
      id: ID,
    },
  },
  cloud_unshare: { type: 'object', properties: { id: ID } },
  cloud_share_reset: { type: 'object', properties: { id: ID } },
  share_open: {
    type: 'object',
    required: ['link'],
    properties: {
      link: { type: 'string', description: 'The public link or its token (sh_…)' },
      name: { type: 'string', maxLength: 80 },
      later: { type: 'boolean', description: 'Open it before its large media files are in, and bring them with fetch_media' },
    },
  },
  copy_shared: {
    type: 'object',
    required: ['link'],
    properties: {
      link: { type: 'string', description: 'The public link or its token (sh_…)' },
      name: { type: 'string', maxLength: 80 },
      space: { type: 'string', description: 'An organization (org_…) to copy it into' },
      later: { type: 'boolean', description: 'Open it before its large media files are in, and bring them with fetch_media' },
    },
  },
  share_feedback: {
    type: 'object',
    required: ['id'],
    properties: { id: { type: 'string' }, session: { type: 'boolean' }, screenshot: { type: 'boolean' } },
  },
} as const;

/** ops/cloud-share.ts's ShareInfo: a project's link as its owner sees it. allowed says whether its space may share now,
 * and reason why not (plan or policy); taken_down is MOGA's reason when it took the link down. */
export type ShareInfo = {
  project: string;
  shared: boolean;
  allowed: boolean;
  by?: 'members' | 'admins';
  reason?: 'plan' | 'policy';
  error?: string;
  token?: string;
  path?: string;
  url?: string;
  include?: SharePart[];
  allow_copy?: boolean;
  allow_download?: boolean;
  start?: string | null;
  state?: 'live' | 'paused' | 'taken_down';
  taken_down?: string;
  views?: number;
  days?: { day: string; opens: number; visitors: number }[];
  created?: string;
  updated?: string;
};
/** What copy_shared answers: the copy, opened, the cloud project it became, and the one it was copied from (from). */
export type CopiedShare = Omit<ProjectEntry, 'from'> & { cloud: string; from: string; include: SharePart[]; size: number; later?: number };
/** What share_feedback answers: the piece kept (path), or null while sharing is off. */
export type SharedFeedback = { path: string; bytes: number; session: number; screenshot: boolean } | null;

export type ShareResults = {
  cloud_share_info: ShareInfo;
  cloud_share: ShareInfo;
  cloud_unshare: ShareInfo;
  cloud_share_reset: ShareInfo;
  share_open: OpenResult & { view: ShareView };
  copy_shared: CopiedShare;
  share_feedback: SharedFeedback;
};
