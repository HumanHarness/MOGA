// What shows the preview. On a desktop, always MOGA's engine drawn natively (features/native-stage.tsx, #1499), with no
// web view: a composition in TSX as written, one still in JSON converted as it loads, and a reference video. In the web
// version and the phone app, everything is drawn by the engine's page (runtime/engine-stage.html) in a web view, which
// asks the Studio for the project's files (#2236, docs/decisions/web.md row 18): a project in JSON is converted to TSX as
// it opens (convertOnOpen), and what is still in JSON as it is asked for (ops/json-as-tsx.ts).
import { untracked } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { note } from '../log';
import { here, perScope, scoped, scopedComputed } from '../scope';
import { activeTab, info, notice, previewRevision, tell, tsxOpen, type Notice } from '../store';
import { supportsNativePreview } from './preview-quality';
import { base, inAppStage, WEB } from '../api';
import { refusedDomain } from '../../core/page-domains.ts';

/** The file of the composition in TSX in front (studio/features/tsx-open.ts), which the preview loads; null otherwise. */
export const tsxShown = scopedComputed(() => (activeTab()?.kind === 'tsx' ? (tsxOpen()?.path ?? null) : null));
/** What the preview loads again on: the project's revision, and the TSX file's own, which goes up once it is written. */
export const loadRevision = scopedComputed(() => {
  const o = activeTab()?.kind === 'tsx' ? tsxOpen() : null;
  return `${previewRevision()}|${o ? `${o.path}@${o.revision}` : ''}`;
});

/** A write updates the tree before its promise resolves. The reload may already
 * have started by then. Only a frame with that revision or a newer one can take
 * over its drawing. A failed load also releases the overlay. */
export const stageLoads = perScope(() => {
  let revision = '';
  let loading = 0;
  let finished = 0;
  let waiting: { seq: number; done: () => void }[] = [];
  return {
    start(seq: number) {
      loading = seq;
      revision = untracked(loadRevision);
    },
    afterWrite(done: () => void) {
      const seq = revision === untracked(loadRevision) ? loading : loading + 1;
      if (finished >= seq) return done();
      waiting.push({ seq, done });
    },
    finish(seq: number) {
      finished = seq;
      if (!waiting.length) return;
      const all = waiting;
      waiting = all.filter((w) => w.seq > seq);
      for (const w of all) if (w.seq <= seq) w.done();
    },
  };
});

/** What a load names, past a reference: the composition in front, by its file. */
export const loadWhat = (): Record<string, string> | null => {
  const file = tsxShown();
  return file ? { tsx: file } : null;
};

/** The engine drawn natively, in place of any page: on a desktop, which fetches what it draws itself. */
export const nativeStageShown = () => supportsNativePreview;

export const stageAddress = scopedComputed(() => `${base()}/runtime/engine-stage.html`);
const fetchedStage = scoped<{ url: string; html: string } | null>(null);
// Never mount another project's page under the new base URL.
export const stageHtml = scopedComputed(() => {
  const fetched = fetchedStage();
  return fetched && fetched.url === stageAddress() ? fetched.html : '';
});

export function remountStage() {
  const w = here();
  const fetched = untracked(fetchedStage);
  fetchedStage.set(null);
  queueMicrotask(() =>
    w.run(() => {
      if (!untracked(fetchedStage)) fetchedStage.set(fetched);
    }),
  );
}

/** NSH puts its message bridge into the page. Only the current request may supply that page. */
export function fetchStageHtml(onStart: () => void) {
  const url = stageAddress();
  let active = true;
  const set = (html: string) => {
    if (!active || untracked(stageAddress) !== url) return;
    onStart();
    fetchedStage.set({ url, html });
  };
  const w = here();
  // MOGA in the phone app: the stage opens as a page of the engine's site (stageSrc), not as this HTML
  if (inAppStage(base())) {
    set('in-app');
    return;
  }
  // a desktop draws natively (stage-view.tsx), with no page to fetch
  if (nativeStageShown()) {
    set('native');
    return;
  }
  fetch(url)
    .then((r) => r.text())
    .then((html) => w.run(() => set(html)))
    .catch(() => w.run(() => set('')));
  // After A → B → A even the address matches the first request again.
  return () => {
    active = false;
  };
}

/** What opens the project's settings: their dialog says (project-settings.tsx), which itself reaches the stage. */
let openSettings = () => {};
export const settingsOpenedBy = (open: () => void) => {
  openSettings = open;
};

/** The engine page's `unplayable`: a clip its browser cannot decode (HEVC where the system has no decoder), or an
 * `<Html>` page where it has no HTML-in-Canvas (`html`, web.md section 7a), is drawn without it, so the user is told
 * which and where it plays, until it is drawn after all (`playable`) or another composition is shown (`letGoUnplayable`).
 * False for any other message. */
export function unplayable(m: { type?: string; src?: string; message?: string; html?: boolean; failed?: boolean; missing?: string[] }): boolean {
  if (m.type === 'playable') {
    if (left().src === m.src) letGoUnplayable();
    return true;
  }
  if (m.type !== 'unplayable') return false;
  note('warn', 'stage.unplayable', { data: { src: m.src ?? null, message: m.message ?? null, html: !!m.html, failed: !!m.failed } });
  // an <Html> page that could not be drawn here, or the page server that draws them (#1548): what went wrong, said
  const file = (m.src ?? '').split('/').pop() ?? '';
  const domain = m.failed ? refusedDomain(m.message ?? '') : undefined;
  if (domain) {
    // where the domain is added, unless the project is a view of a public link, which nothing changes
    const settings = untracked(info)?.view ? undefined : { label: tr('projects.settings_title'), run: () => openSettings() };
    leftOut(m.src, tr('preview.html_domain', { domain }), settings);
    return true;
  }
  const text = m.missing?.length
    ? tr('preview.html_missing', { page: file, files: m.missing.join(', ') })
    : m.failed
      ? WEB && m.message === 'page capture unsupported'
        ? tr('preview.html_web', { file })
        : tr('preview.html_failed', { error: m.message ?? '' })
      : m.html
        ? tr('preview.no_html')
        : tr('preview.unplayable', { file });
  leftOut(m.src, text);
  return true;
}
/** The notice up about what the preview leaves out, and the file it is about. */
const left = perScope((): { notice: Notice | null; src: string | undefined } => ({ notice: null, src: undefined }));
function leftOut(src: string | undefined, text: string, action?: Notice['action']) {
  tell(text, action, true);
  Object.assign(left(), { notice: untracked(notice), src });
}
/** Takes that notice away; one said since stays. */
export function letGoUnplayable() {
  const own = left();
  if (own.notice && untracked(notice) === own.notice) notice.set(null);
  Object.assign(own, { notice: null, src: undefined });
}

/** Where the whole frame is in the stage, which is only the part of it inside the preview's canvas (preview-zoom.tsx). */
/** Where the whole frame is in a stage that draws only part of it (the Studio's canvas, preview-view.ts): its top left
 * and size in the stage's viewport, whose size the Studio measured them in. */
export type PreviewFrame = { x: number; y: number; width: number; height: number; viewportWidth: number; viewportHeight: number };
export const stageFrame = scoped<(() => PreviewFrame) | null>(null);

/** Keep subpixel layout noise out of the message used to detect a changed view. */
export function viewMessage(f: PreviewFrame) {
  const q = (n: number) => Math.round(n * 1000) / 1000;
  return JSON.stringify({
    type: 'view',
    x: q(f.x),
    y: q(f.y),
    width: q(f.width),
    height: q(f.height),
    viewportWidth: f.viewportWidth,
    viewportHeight: f.viewportHeight,
  });
}
