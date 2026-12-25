// What shows the preview. On a desktop, always MOGA's engine drawn natively (features/native-stage.tsx, #1499), with no
// web view: a composition in TSX as written, one still in JSON converted as it loads, and a reference video. In the web
// version, everything is drawn by the engine's page (runtime/engine-stage.html) in a web view, which asks the Studio for
// the project's files (#2236, docs/decisions/web.md row 18): a project in JSON is converted to TSX as it opens
// (convertOnOpen), and what is still in JSON as it is asked for (ops/json-as-tsx.ts). In the phone app, the DOM stage
// (runtime/stage.html) or the engine's page, a beta turned on in Settings (docs/decisions/gpu-engine.md, "The Studio's preview through the engine").
import { untracked } from 'nsh';
import type { PreviewFrame } from '../../runtime/protocol.ts';
import { t as tr } from 'nsh/i18n';
import { note } from '../log';
import { here, perScope, scoped, scopedComputed } from '../scope';
import { activeTab, asset, composition, info, previewRevision, reference, tell, tsxOpen } from '../store';
import { enginePreview, MOTION_LEVELS, previewMotion, supportsNativePreview, type MotionLevel } from './preview-quality';
import { handsDoc } from './stage-asks';
import { base, inAppStage, WEB } from '../api';
import { refusedDomain } from '../../core/page-domains.ts';

/** The file of the composition in TSX in front (studio/features/tsx-open.ts), which the preview loads; null otherwise. */
export const tsxShown = scopedComputed(() => (activeTab()?.kind === 'tsx' ? (tsxOpen()?.path ?? null) : null));
/** The file of the composition shown by name (a layer's tab, a tab opened by name) when it is one in TSX. */
export const namedTsx = scopedComputed(() => {
  const name = composition();
  const item = name ? info()?.compositions.find((c) => c.name === name) : undefined;
  return item && 'format' in item && item.format === 'tsx' ? `compositions/${name}.tsx` : null;
});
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

/** What a load names, past a reference: the composition, the asset, or the composition in TSX in front. */
export const loadWhat = (): Record<string, string> | null =>
  namedTsx()
    ? { tsx: namedTsx()! }
    : composition()
      ? { composition: composition()! }
      : asset()
        ? { asset: asset()! }
        : tsxShown()
          ? { tsx: tsxShown()! }
          : null;

/** The composition whose engine page refused it, and why: it is shown on the DOM stage until another opens. */
export const engineRefused = scoped<{ composition: string; reason: string } | null>(null);

/** The engine drawn natively, in place of any page: on a desktop, which fetches what it draws itself (the web version
 * and the phone app hand their stage its document). */
export const nativeStageShown = () => supportsNativePreview && !handsDoc();

/** The engine page for a composition in TSX (the web version's page asks the Studio for its files), or when its beta
 * is on and a composition is open that the page can fetch itself (not in the phone app, where the app hands the stage
 * its document), unless the engine refused it; the DOM stage otherwise. Always the engine on a desktop, drawn natively
 * (`nativeStageShown`). */
export const stagePage = scopedComputed(() =>
  nativeStageShown() ||
  WEB ||
  // a TSX tab, from the moment it is in front: its page starts while the file is still read, rather than the DOM
  // stage's starting first only to be left for this one once the tree is in
  ((activeTab()?.kind === 'tsx' || !!namedTsx()) && !handsDoc()) ||
  (enginePreview() && !handsDoc() && !!composition() && !reference() && !asset() && engineRefused()?.composition !== composition())
    ? 'engine-stage'
    : 'stage',
);

/** The motion blur choices of the stage shown. The engine blurs a large layer as cheaply as a small one, so it has no
 * `fast`: it draws the blur whole, as an export does, or leaves it out. */
export const motionLevels = (): readonly MotionLevel[] => (stagePage() === 'engine-stage' ? ['full', 'off'] : MOTION_LEVELS);
export const shownMotion = (): MotionLevel => (motionLevels().includes(previewMotion()) ? previewMotion() : 'full');

/** Whether the stage's page fetches what it draws, asking the Studio where it cannot reach MOGA (the engine's page,
 * runtime/engine-stage.ts, the web version's too), rather than being handed its document. */
export const asksItself = () => untracked(stagePage) === 'engine-stage';

export const stageAddress = scopedComputed(() => `${base()}/runtime/${stagePage()}.html`);
const fetchedStage = scoped<{ url: string; html: string } | null>(null);
// A TSX tab can mount before its engine page arrives. Never mount the previous page under the new base URL.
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

/** A load's `error` from the engine page (no WebGPU in the web view, something the converter cannot draw exactly) is
 * no failure: the composition goes back to the DOM stage, whose page is fetched again. False for the DOM stage's own,
 * for the native engine's, and on the web, none of which has a page to fall back to: its error is shown. */
export function refusedByEngine(reason: string): boolean {
  const open = untracked(composition);
  if (WEB || untracked(nativeStageShown) || untracked(stagePage) !== 'engine-stage' || !open) return false;
  note('warn', 'stage.engine-refused', { data: { reason } });
  engineRefused.set({ composition: open, reason });
  return true;
}

/** What opens the project's settings: their dialog says (project-settings.tsx), which itself reaches the stage. */
let openSettings = () => {};
export const settingsOpenedBy = (open: () => void) => {
  openSettings = open;
};

/** The engine page's `unplayable`: a clip its browser cannot decode (HEVC where the system has no decoder), or an
 * `<Html>` page where it has no HTML-in-Canvas (`html`, web.md section 7a), is drawn without it, so the user is told
 * which and where it plays. False for any other message. */
export function unplayable(m: { type?: string; src?: string; message?: string; html?: boolean; failed?: boolean; missing?: string[] }): boolean {
  if (m.type !== 'unplayable') return false;
  note('warn', 'stage.unplayable', { data: { src: m.src ?? null, message: m.message ?? null, html: !!m.html, failed: !!m.failed } });
  // an <Html> page that could not be drawn here, or the page server that draws them (#1548): what went wrong, said
  const file = (m.src ?? '').split('/').pop() ?? '';
  const domain = m.failed ? refusedDomain(m.message ?? '') : undefined;
  if (domain) {
    // where the domain is added, unless the project is a view of a public link, which nothing changes
    const settings = untracked(info)?.view ? undefined : { label: tr('projects.settings_title'), run: () => openSettings() };
    tell(tr('preview.html_domain', { domain }), settings, true);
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
  tell(text, undefined, true);
  return true;
}

/** Where the whole frame is in the stage, which is only the part of it inside the preview's canvas (preview-zoom.tsx). */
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
