// Public links in the Studio (ops/cloud-share.ts, docs/decisions/hub.md#public-shares). The owner's dialog says what
// the link shows, as a list to tick (the work always; conversations, version history, documents and feedback only when
// ticked) and what is never shared, then makes, changes, renews or stops the link. Opened from a link
// (app.trymoga.app/s/<token>), the project is a view: a bar over the window says whose it is and what the link shows,
// shows the latest again, and copies it into one's own cloud after saying what comes along, what it takes and that the
// copy no longer follows the original.
import { Clipboard, Scroll, signal, Text, View } from 'nsh';
import { Button as Press, Dialog } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Button } from '../ui/button';
import { Icon, type IconName } from '../ui/icon';
import { Switch } from '../ui/switch';
import { dialogBox } from '../ui/dialog';
import { op, type ProjectEntry, type ShareView } from '../api';
import { info, tell, tellError } from '../store';
import { here } from '../scope';
import { requireSignIn } from './account';
import { size as bytes } from './imports';

/** What a link may show besides the work, in the order the dialog lists them (ops/package-format.ts SHARE_PARTS). */
export const PARTS = ['chats', 'history', 'documents', 'feedback'] as const;
type Part = (typeof PARTS)[number];
/** A key built from a part's name. */
type Key = Parameters<typeof tr>[0];
const ICON: Record<Part | 'work', IconName> = {
  work: 'layers',
  chats: 'message-square',
  history: 'rotate-ccw-clock',
  documents: 'file-text',
  feedback: 'thumbs-up',
};
type Info = {
  shared: boolean;
  url?: string;
  include: Part[];
  allow_copy: boolean;
  allow_download?: boolean;
  state?: 'live' | 'paused' | 'taken_down';
  reason?: string | null;
  views?: number;
  allowed: boolean;
  why?: 'plan' | 'policy';
};

/** The dialog, open: for cloud project `id` (from the start screen's menus), or the open project ({}). */
export const sharing = signal<{ id?: string } | null>(null);
const now = signal<Info | null>(null);
const picked = signal<Part[]>([]);
const allowCopy = signal(true);
const allowDownload = signal(false);
const busy = signal(false);
const problem = signal('');

/** Opens the dialog for cloud project `id`, or the open project. */
export function sharePublicly(id?: string) {
  now.set(null);
  problem.set('');
  sharing.set(id ? { id } : {});
  void op<Info>('cloud_share_info', id ? { id } : {}).then(
    (r) => {
      now.set(r);
      picked.set(r.include ?? []);
      allowCopy.set(r.allow_copy ?? true);
      allowDownload.set(!!r.allow_download);
    },
    (e: Error) => problem.set(/save it first|cloud_save/.test(e.message) ? tr('public.save_first') : e.message),
  );
}

/** The names of what a link shows, the work first, as one line. */
export const partsLine = (include: readonly string[]) =>
  ['work', ...PARTS.filter((p) => include.includes(p))].map((p) => tr(`public.part.${p}` as Key)).join(tr('common.list_sep'));

async function act(name: string, input: Record<string, unknown> = {}) {
  const w = here();
  busy.set(true);
  problem.set('');
  try {
    const id = sharing()?.id;
    const r = await op<Info>(name, { ...input, ...(id ? { id } : {}) }, w);
    w.run(() => {
      now.set(r);
      if (name === 'cloud_unshare') sharing.set(null);
    });
  } catch (e) {
    w.run(() => problem.set((e as Error).message));
  } finally {
    w.run(() => busy.set(false));
  }
}

function copyLink(url: string) {
  void Clipboard.writeText(url).then((r) => r !== 'failed' && tell(tr('public.copied')));
}

/** One thing the link may show: a box ticked or not, its name and what it holds. The work's is ticked for good. */
function PartRow(props: { part: Part | 'work' }) {
  const fixed = props.part === 'work';
  const on = () => fixed || picked().includes(props.part as Part);
  const flip = () => !fixed && picked.set(on() ? picked().filter((p) => p !== props.part) : [...picked(), props.part as Part]);
  return (
    <Press
      class="flex-row items-start gap-(--space-3) rounded-(--radius-sm) p-(--space-2) hover:bg-accent disabled:hover:bg-transparent"
      disabled={fixed || busy()}
      onPress={flip}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on(), disabled: fixed }}
      accessibilityLabel={tr(`public.part.${props.part}` as Key)}
      testID={`public-part-${props.part}`}
    >
      <Icon name={on() ? 'square-check' : 'square'} size={20} tone={on() ? (fixed ? 'muted-foreground' : 'primary') : 'muted-foreground'} />
      <Icon name={ICON[props.part]} size={18} tone="muted-foreground" />
      <View class="flex-1 gap-(--space-1)">
        <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{tr(`public.part.${props.part}` as Key)}</Text>
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
          {tr(`public.part.${props.part}_body` as Key)}
        </Text>
      </View>
    </Press>
  );
}

/** Why the link does not open now, when it does not. */
function stateLine(i: Info): string {
  if (i.state === 'taken_down') return tr('public.taken_down', { reason: i.reason ?? '' });
  if (i.state === 'paused' || (!i.allowed && !i.shared)) return tr(i.why === 'policy' ? 'public.paused_policy' : 'public.paused_plan');
  return '';
}

/** The owner's dialog: what the link shows, ticked, and the link itself once it is made. */
export function PublicShareDialog() {
  const i = () => now();
  return (
    <Dialog
      open={!!sharing()}
      onOpenChange={({ open }) => !open && sharing.set(null)}
      accessibilityLabel={tr('public.title')}
      style={dialogBox(520)}
      class="m-auto gap-(--space-4) rounded-(--radius-xl) bg-surface-container-high p-(--space-6) shadow-lg"
      backdropClass="absolute inset-0 bg-scrim/40"
      testID="public-share-dialog"
    >
      <View class="flex-row items-center gap-(--space-3)">
        <View class="h-10 w-10 items-center justify-center rounded-(--radius-full) bg-primary-container">
          <Icon name="globe" size={20} tone="on-primary-container" />
        </View>
        <Text class="flex-1 text-(length:--type-title-large) leading-(--type-title-large-line) text-foreground">{tr('public.title')}</Text>
      </View>
      <Scroll class="shrink" contentClass="gap-(--space-4)" testID="public-share-body">
        <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">{tr('public.body')}</Text>
        {i()?.shared && i()?.url ? (
          <View class="flex-row items-center gap-(--space-2) rounded-(--radius-lg) bg-surface-container-highest p-(--space-3)" testID="public-share-link">
            <Icon name="link" size={18} tone="muted-foreground" />
            <Text class="flex-1 truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{i()!.url}</Text>
            <Button label={tr('public.copy_link')} icon="copy" variant="tonal" size="sm" onPress={() => copyLink(i()!.url!)} testID="public-share-copy" />
          </View>
        ) : null}
        {i() && stateLine(i()!) ? (
          <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive" testID="public-share-state">
            {stateLine(i()!)}
          </Text>
        ) : null}
        <View class="gap-(--space-1)">
          <Text class="text-(length:--type-title-small) leading-(--type-title-small-line) text-foreground">{tr('public.shows')}</Text>
          <PartRow part="work" />
          {PARTS.map((p) => (
            <PartRow part={p} />
          ))}
          <Text class="px-(--space-2) text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('public.never')}</Text>
        </View>
        <View class="flex-row items-start gap-(--space-3) px-(--space-2)">
          <Icon name="copy-plus" size={18} tone="muted-foreground" />
          <View class="flex-1 gap-(--space-1)">
            <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{tr('public.allow_copy')}</Text>
            <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('public.allow_copy_body')}</Text>
          </View>
          <Switch
            checked={allowCopy()}
            disabled={busy()}
            label={tr('public.allow_copy')}
            onChange={(on) => allowCopy.set(on)}
            testID="public-share-allow-copy"
          />
        </View>
        <View class="flex-row items-start gap-(--space-3) px-(--space-2)">
          <Icon name="download" size={18} tone="muted-foreground" />
          <View class="flex-1 gap-(--space-1)">
            <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{tr('public.allow_download')}</Text>
            <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('public.allow_download_body')}</Text>
          </View>
          <Switch
            checked={allowDownload()}
            disabled={busy()}
            label={tr('public.allow_download')}
            onChange={(on) => allowDownload.set(on)}
            testID="public-share-allow-download"
          />
        </View>
        {i()?.shared && typeof i()?.views === 'number' ? (
          <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) tabular-nums text-muted-foreground">
            {tr('public.views', { n: i()!.views! })}
          </Text>
        ) : null}
      </Scroll>
      {problem() ? (
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive" testID="public-share-problem">
          {problem()}
        </Text>
      ) : null}
      <View class="flex-row items-center gap-(--space-2)">
        {i()?.shared ? (
          <>
            <Button label={tr('public.stop')} variant="text" disabled={busy()} onPress={() => void act('cloud_unshare')} testID="public-share-stop" />
            <Button label={tr('public.reset')} variant="text" disabled={busy()} onPress={() => void act('cloud_share_reset')} testID="public-share-reset" />
          </>
        ) : null}
        <View class="flex-1" />
        <Button label={tr('common.cancel')} variant="text" onPress={() => sharing.set(null)} />
        <Button
          label={tr(i()?.shared ? 'public.update' : 'public.create')}
          icon={i()?.shared ? undefined : 'globe'}
          disabled={busy() || !i() || !i()!.allowed}
          onPress={() =>
            void act('cloud_share', {
              include: picked(),
              allow_copy: allowCopy(),
              allow_download: allowDownload(),
            })
          }
          testID="public-share-go"
        />
      </View>
    </Dialog>
  );
}

/** The view a project window shows, when its project was opened from a link. */
const viewOf = () => info()?.view ?? null;
const copying = signal<ShareView | null>(null);
const copyBusy = signal(false);

/** Opens what a link shows (share_open) and returns the project: the same folder again when it was opened before. */
export const openShare = (link: string) => op<ProjectEntry & { view: ShareView }>('share_open', { link });

/** Over a project window opened from a link: whose it is, what the link shows, the latest again, a download and a copy
 * (each when its owner allows it). */
export function ViewBanner(props: { onRefresh: (link: string) => void; onDownload: () => void }) {
  const v = () => viewOf();
  // drawn once: what it shows follows the project's summary
  return (
    <>
      {v() ? (
        <View
          class="flex-row items-center gap-(--space-3) rounded-(--radius-lg) bg-secondary-container px-(--space-4) py-(--space-2)"
          testID="share-view-banner"
        >
          <Icon name="eye" size={18} tone="secondary-foreground" />
          <View class="flex-1 gap-(--space-1)">
            <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) text-secondary-foreground">
              {tr('public.view_title', {
                name: v()!.name,
                who: v()!.publisher ?? 'MOGA',
              })}
            </Text>
            <Text class="truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-secondary-foreground/80">
              {tr('public.view_has', { parts: partsLine(v()!.include) })}
            </Text>
          </View>
          <Button
            label={tr('public.refresh')}
            icon="refresh-cw"
            variant="text"
            size="sm"
            onPress={() => props.onRefresh(v()!.token)}
            testID="share-view-refresh"
          />
          {v()!.allow_download ? (
            <Button label={tr('public.download')} icon="download" variant="text" size="sm" onPress={props.onDownload} testID="share-view-download" />
          ) : null}
          {v()!.allow_copy ? (
            <Button label={tr('public.copy_mine')} icon="copy-plus" variant="tonal" size="sm" onPress={() => copying.set(v())} testID="share-view-copy" />
          ) : null}
        </View>
      ) : null}
    </>
  );
}

/** Before a copy: what comes along, what it takes of one's space, and that it no longer follows the original. */
export function CopySharedDialog(props: { onCopied: (p: ProjectEntry) => void }) {
  const go = () => {
    const v = copying();
    if (!v) return;
    const w = here();
    requireSignIn(async () => {
      copyBusy.set(true);
      try {
        const p = await op<ProjectEntry>('copy_shared', { link: v.token }, w);
        w.run(() => {
          copying.set(null);
          tell(tr('public.copied_done', { name: p.name }));
          props.onCopied(p);
        });
      } catch (e) {
        w.run(() => tellError((e as Error).message, e));
      } finally {
        w.run(() => copyBusy.set(false));
      }
    });
  };
  return (
    <Dialog
      open={!!copying()}
      onOpenChange={({ open }) => !open && copying.set(null)}
      accessibilityLabel={tr('public.copy_title')}
      style={dialogBox(480)}
      class="m-auto gap-(--space-4) rounded-(--radius-xl) bg-surface-container-high p-(--space-6) shadow-lg"
      backdropClass="absolute inset-0 bg-scrim/40"
      testID="share-copy-dialog"
    >
      <Text class="text-(length:--type-title-large) leading-(--type-title-large-line) text-foreground">{tr('public.copy_title')}</Text>
      <Scroll class="shrink" contentClass="gap-(--space-3)" testID="share-copy-body">
        <View class="flex-row items-start gap-(--space-3)">
          <Icon name="square-check" size={18} tone="muted-foreground" />
          <Text class="flex-1 text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">
            {tr('public.copy_what', {
              parts: partsLine(copying()?.include ?? []),
            })}
          </Text>
        </View>
        <View class="flex-row items-start gap-(--space-3)">
          <Icon name="cloud" size={18} tone="muted-foreground" />
          <Text class="flex-1 text-(length:--type-body-medium) leading-(--type-body-medium-line) tabular-nums text-foreground">
            {tr('public.copy_size', { size: bytes(copying()?.size ?? 0) })}
          </Text>
        </View>
        <View class="flex-row items-start gap-(--space-3)">
          <Icon name="git-compare" size={18} tone="muted-foreground" />
          <Text class="flex-1 text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{tr('public.copy_after')}</Text>
        </View>
      </Scroll>
      <View class="flex-row justify-end gap-(--space-2)">
        <Button label={tr('common.cancel')} variant="text" onPress={() => copying.set(null)} />
        <Button label={tr('public.copy_go')} icon="copy-plus" disabled={copyBusy()} onPress={go} testID="share-copy-go" />
      </View>
    </Dialog>
  );
}

/** A link's token in an address (app.trymoga.app/s/<token>), or null. */
export function linkedShare(href: string): string | null {
  return /^\/s\/(sh_[a-z2-7]{22})\/?$/.exec(new URL(href).pathname)?.[1] ?? null;
}
