// A MOGA Hub account, for publishing: browsing and importing need none. Signing in is a code confirmed in the browser
// (Google or GitHub, through WorkOS: hub_sign_in, then hub_sign_in_check until it is confirmed); the session is kept in
// the MOGA home, so the command line and agents are signed in too. Publishing (a component, a folder, the whole project)
// asks to sign in first (requireSignIn), then shows its dialog (publish.tsx). The
// name and picture shown on a person's packages are theirs to change in Settings → 账号 (AccountPage, hub_profile),
// where they also manage what they published (hub_mine): publish a next version from this project (hub_update), take a
// package off the Hub and put it back (hub_unlist, hub_relist), or delete it (hub_delete, after a confirmation).
import { Clipboard, Image, openUrl, Picker, signal, Text, View, type JSX } from 'nsh';
import { Dialog } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Button, IconButton } from '../ui/button';
import { Chip } from '../ui/chip';
import { ListCard, ListRow } from '../ui/list';
import { Empty, Picture } from '../ui/surface';
import { scopeEffect } from '../scope';
import { TextField } from '../ui/field';
import { Icon } from '../ui/icon';
import { dialogBox } from '../ui/dialog';
import { op, rpc } from '../api';
import { here, type Win } from '../scope';
import type { HubUser, SignIn } from '../../core/account-rpc.ts';
import { ask as cachedAsk } from '../query';
import { mode, tell, tellError } from '../store';
import { Identity } from './identity';
import { Creator } from './creator';
import { avatarInitials, safeDisplayName } from './home-account';

export type { HubUser };

/** Who is signed in (null: nobody; undefined: not asked yet). */
export const account = signal<HubUser | null | undefined>(undefined);
let loadingAccount: Promise<HubUser | null> | null = null;
export const loadAccount = () =>
  (loadingAccount ??= rpc('hub_me', {}, here())
    .then(
      (r) => (account.set(r.user), r.user),
      () => (account.set(null), null),
    )
    .finally(() => {
      loadingAccount = null;
    }));

const signInOpen = signal(false);
const code = signal<SignIn | null>(null);
const signInError = signal('');
/** Whether the person opened the confirmation page for this code yet: the code comes first, the browser only on their press. */
const opened = signal(false);
let then: (() => void) | null = null;
let attempt = 0;

/** Runs next once someone is signed in: at once, or after the sign-in dialog. */
export function requireSignIn(next: () => void) {
  if (account()) return next();
  then = next;
  code.set(null);
  opened.set(false);
  signInError.set('');
  signInOpen.set(true);
}

/** Opens WorkOS's confirmation page for the code shown, only when the person asks: they read the code first. */
function openConfirmPage() {
  const s = code();
  if (!s) return;
  opened.set(true);
  void openUrl(s.verification_uri_complete).catch(() => {});
}

async function beginSignIn() {
  // the dialog's window asks every time, whichever window has the focus by the time the code is confirmed
  const w = here();
  const mine = ++attempt;
  signInError.set('');
  try {
    const s = await rpc('hub_sign_in', {}, w);
    opened.set(false);
    code.set(s);
    let every = Math.max(1, s.interval || 5) * 1000;
    const until = Date.now() + (s.expires_in || 300) * 1000;
    while (mine === attempt && signInOpen() && Date.now() < until) {
      await new Promise((r) => setTimeout(r, every));
      if (mine !== attempt || !signInOpen()) return;
      const r = await rpc('hub_sign_in_check', { device_code: s.device_code }, w);
      if ('user' in r) {
        const user = r.user;
        account.set(user);
        signInOpen.set(false);
        const next = then;
        then = null;
        w.run(() => {
          tell(tr('account.signed_in', { name: safeDisplayName(user) ?? tr('launcher.account') }));
          next?.();
        });
        return;
      }
      if (r.slow) every += 5000;
    }
    if (mine === attempt && signInOpen()) {
      code.set(null);
      signInError.set(tr('account.code_expired'));
    }
  } catch (e) {
    if (mine === attempt) signInError.set((e as Error).message);
  }
}

export async function signOut() {
  const w = here();
  account.set(null);
  await rpc('hub_sign_out', {}, w).catch(() => {});
  w.run(() => tell(tr('account.signed_out')));
}

/** A field with its name above it. */
export function Labeled(props: { label: string; children: JSX.Element }) {
  return (
    <View class="gap-(--space-1)">
      <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground">{props.label}</Text>
      {props.children}
    </View>
  );
}

/** A person's picture, or their initials in a circle (or a user icon when no safe name is available). */
export function Avatar(props: {
  user?: {
    name?: string | null;
    email?: string | null;
    avatar?: string | null;
  } | null;
  size?: number;
}) {
  const size = () => props.size ?? 24;
  // the user icon at half the circle, in the nearest size icons come in
  const iconSize = () => ([24, 20, 18, 16, 14] as const).find((s) => s <= size() * 0.5) ?? 12;
  const initials = () => {
    const raw = props.user?.name?.trim() ?? '';
    if (raw === '?') return '?';
    return avatarInitials(props.user);
  };
  return (
    <View class="items-center justify-center overflow-hidden rounded-(--radius-full) bg-primary-container" style={{ width: size(), height: size() }}>
      {props.user?.avatar ? (
        <Image src={props.user.avatar} class="h-full w-full object-cover" />
      ) : initials() ? (
        <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-on-primary-container">{initials()}</Text>
      ) : (
        <Icon name="user" size={iconSize()} tone="on-primary-container" />
      )}
    </View>
  );
}

function SignInDialog() {
  return (
    <Dialog
      open={signInOpen()}
      onOpenChange={({ open }) => {
        if (open) return;
        signInOpen.set(false);
        attempt++;
        then = null;
      }}
      accessibilityLabel={tr('account.sign_in_title')}
      style={dialogBox(440)}
      class="m-auto gap-(--space-4) rounded-(--radius-xl) bg-surface-container-high p-(--space-6) shadow-lg"
      backdropClass="absolute inset-0 bg-scrim/40"
      testID="sign-in-dialog"
    >
      <View class="flex-row items-center gap-(--space-3)">
        <View class="h-10 w-10 items-center justify-center rounded-(--radius-full) bg-primary-container">
          <Icon name="globe" size={20} tone="on-primary-container" />
        </View>
        <Text class="flex-1 text-(length:--type-title-large) leading-(--type-title-large-line) text-foreground">{tr('account.sign_in_title')}</Text>
      </View>
      {code() ? (
        <View class="gap-(--space-3)">
          <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">
            {tr(opened() ? 'account.confirm_code' : 'account.check_code')}
          </Text>
          <View class="items-center rounded-(--radius-lg) bg-surface-container-highest py-(--space-4)">
            <Text class="tabular-nums text-(length:--type-title-large) leading-(--type-title-large-line) font-medium text-foreground" testID="sign-in-code">
              {code()!.user_code}
            </Text>
          </View>
          {opened() ? (
            <View class="flex-row items-center gap-(--space-2)">
              <Icon name="refresh-cw" size={16} tone="muted-foreground" />
              <Text class="flex-1 text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('account.waiting')}</Text>
            </View>
          ) : null}
        </View>
      ) : (
        <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">{tr('account.sign_in_body')}</Text>
      )}
      {signInError() ? <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive">{signInError()}</Text> : null}
      <View class="flex-row justify-end gap-(--space-2)">
        <Button label={tr('common.cancel')} variant="text" onPress={() => signInOpen.set(false)} testID="sign-in-cancel" />
        {code() ? (
          <Button
            label={tr(opened() ? 'account.open_again' : 'account.open_page')}
            icon="external-link"
            variant={opened() ? 'tonal' : 'filled'}
            onPress={openConfirmPage}
            testID="sign-in-open"
          />
        ) : (
          <Button label={tr('account.sign_in')} icon="log-in" onPress={() => void beginSignIn()} testID="sign-in-go" />
        )}
      </View>
    </Dialog>
  );
}

// ---- a cover the publisher chooses: picked, pasted or dropped; 16:9 fills the card

/** A picture someone chose for a cover: its bytes (base64) and a URL to show it. */
export type ChosenCover = { data: string; url: string };
const MAX_COVER = 2 * 1024 * 1024;

const b64 = (bytes: Uint8Array) => {
  let bin = '';
  for (let k = 0; k < bytes.length; k += 0x8000) bin += String.fromCharCode(...bytes.subarray(k, k + 0x8000));
  return btoa(bin);
};
/** PNG, JPEG or WebP, from the first bytes; '' for anything else. */
const pictureType = (b: Uint8Array) =>
  b[0] === 0x89 && b[1] === 0x50
    ? 'png'
    : b[0] === 0xff && b[1] === 0xd8
      ? 'jpeg'
      : b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50
        ? 'webp'
        : '';

/** Bytes to a cover, or the reason they are not one. */
function toCover(bytes: Uint8Array): ChosenCover | string {
  const type = pictureType(bytes);
  if (!type) return tr('account.cover_not_picture');
  if (bytes.length > MAX_COVER) return tr('account.cover_too_big');
  const data = b64(bytes);
  return { data, url: `data:image/${type};base64,${data}` };
}

/** The 16:9 cover area: the picture as the card will show it, and three ways to give one (drop it here, paste it,
 * choose a file). `current` is what the card shows now (a chosen or packed cover), `auto` says what it is when none is. */
export function CoverPicker(props: {
  chosen: ChosenCover | null;
  current?: string;
  /** the current cover's blurred placeholder (a ThumbHash) */
  blur?: string;
  auto: string;
  onChoose(c: ChosenCover): void;
  testID: string;
}) {
  const over = signal(false);
  const problem = signal('');
  const take = (bytes: Uint8Array | null) => {
    if (!bytes) return problem.set(tr('account.cover_too_big'));
    const c = toCover(bytes);
    if (typeof c === 'string') return problem.set(c);
    problem.set('');
    props.onChoose(c);
  };
  const choose = async () => {
    const [img] = await Picker.pickImages({
      maxDimension: 1920,
      quality: 0.9,
    }).catch(() => []);
    if (img?.file) take(new Uint8Array(await img.file.arrayBuffer()));
  };
  const pasteClipboard = async () => {
    try {
      const img = await Clipboard.readImage();
      if (!img) return problem.set(tr('account.cover_clipboard_empty'));
      take(new Uint8Array(await (await fetch(img.url)).arrayBuffer()));
    } catch (e) {
      problem.set((e as Error).message);
    }
  };
  const shown = () => props.chosen?.url ?? props.current ?? '';
  return (
    <View class="gap-(--space-2)" testID={props.testID}>
      <View
        class={`items-center justify-center overflow-hidden rounded-(--radius-lg) ${over() ? 'bg-primary-container' : 'bg-surface-container-highest'}`}
        style={{ aspectRatio: 16 / 9 }}
        onFileDragEnter={() => over.set(true)}
        onFileDragLeave={() => over.set(false)}
        onFileDrop={(e) => {
          over.set(false);
          const f = e.files[0];
          const uri = e.uris[0];
          if (!f && uri) {
            // dropped from this computer on the desktop: a path, which MOGA reads
            const p = decodeURIComponent(uri.replace(/^file:\/\//, ''));
            return void rpc('read_picture', { path: p }, here()).then(
              (r) => take(Uint8Array.from(atob(r.data), (ch) => ch.charCodeAt(0))),
              (e: Error) => problem.set(tr(/2 MB/.test(e.message) ? 'account.cover_too_big' : 'account.cover_not_picture')),
            );
          }
          if (!f) return problem.set(tr('account.cover_not_picture'));
          if (!f.file) return problem.set(tr('account.cover_too_big'));
          void f.file.arrayBuffer().then((b) => take(new Uint8Array(b)));
        }}
        testID={`${props.testID}-drop`}
      >
        {shown() && !over() ? (
          <Picture src={shown()} placeholder={props.blur} class="absolute inset-0 h-full w-full object-cover" testID={`${props.testID}-image`} />
        ) : (
          <View class="items-center gap-(--space-2) px-(--space-4)">
            <Icon name="image" size={24} tone={over() ? 'on-primary-container' : 'muted-foreground'} />
            <Text class="text-center text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
              {over() ? tr('account.cover_drop_now') : tr('account.cover_drop')}
            </Text>
          </View>
        )}
      </View>
      <View class="flex-row flex-wrap items-center gap-(--space-2)">
        <Button label={tr('account.cover_choose')} icon="image" variant="tonal" size="sm" onPress={() => void choose()} testID={`${props.testID}-choose`} />
        <Button
          label={tr('account.cover_paste')}
          icon="clipboard-paste"
          variant="tonal"
          size="sm"
          onPress={() => void pasteClipboard()}
          testID={`${props.testID}-paste`}
        />
        <View class="min-w-40 flex-1">
          <TextField
            value=""
            onChange={() => {}}
            label={tr('account.cover_paste_here')}
            placeholder={tr('account.cover_paste_here')}
            pasteReport
            onPaste={(e) => {
              if (e.files[0]) void e.files[0].arrayBuffer().then((b) => take(new Uint8Array(b)));
              else if (e.tooLarge.length) problem.set(tr('account.cover_too_big'));
              else problem.set(tr('account.cover_clipboard_empty'));
            }}
            testID={`${props.testID}-paste-field`}
          />
        </View>
      </View>
      <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
        {props.chosen || props.current ? tr('account.cover_hint') : `${props.auto} ${tr('account.cover_hint')}`}
      </Text>
      {problem() ? (
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive" testID={`${props.testID}-problem`}>
          {problem()}
        </Text>
      ) : null}
    </View>
  );
}

/** "3 组件 · 2 技能 · 1 规则": what a bundle (or a project package: its compositions, components and media) holds, counted by kind. */
export function contentsLine(c: Record<string, number> | undefined): string {
  return (['composition', 'component', 'skill', 'rule', 'lut', 'token', 'media'] as const)
    .filter((k) => c?.[k])
    .map((k) => tr(`account.count_${k}`, { n: c![k] }))
    .join(' · ');
}

// ---- Settings → 账号: who is signed in, their name and picture, and the packages they published

/** What 我的 lists, with whether this project has the component to publish a next version from (local). */
export type MyPackage = {
  name: string;
  tag: string;
  title: string;
  version: string | null;
  imports: number;
  projects?: number;
  listed?: boolean;
  local?: boolean;
  previews: Record<string, string>;
  placeholders?: Record<string, string>;
  kind?: string;
  contents?: Record<string, number>;
  folder?: string;
  /** the publisher chose the cover */
  cover?: boolean;
  /** private until MOGA approves a request to list it (hub_request_public) */
  visibility?: 'public' | 'private';
  review?: 'pending' | 'approved' | 'rejected';
  review_reason?: string;
};

const profName = signal('');
const profPicture = signal<string | null | undefined>(undefined);
const profBusy = signal(false);
const profError = signal('');
const myPackages = signal<MyPackage[] | null>(null);
const myError = signal('');
const busy = signal('');
const deleting = signal<MyPackage | null>(null);
/** The package whose cover is being changed, and the picture chosen for it. */
const covering = signal<MyPackage | null>(null);
const newCover = signal<ChosenCover | null>(null);
const coverBusy = signal(false);
const coverError = signal('');
const openCover = (c: MyPackage) => {
  newCover.set(null);
  coverError.set('');
  covering.set(c);
};
async function saveCover(reset: boolean) {
  const c = covering();
  if (!c) return;
  coverBusy.set(true);
  coverError.set('');
  try {
    await op('hub_cover', reset ? { name: c.name, reset: true } : { name: c.name, image_data: newCover()!.data });
    covering.set(null);
    tell(
      tr(reset ? 'account.cover_reset_done' : 'account.cover_saved', {
        name: c.name,
      }),
    );
    await loadMine();
  } catch (e) {
    coverError.set((e as Error).message);
  } finally {
    coverBusy.set(false);
  }
}

export const loadMine = () =>
  cachedAsk(['hub_mine', 'account'], () => op<{ packages: MyPackage[] }>('hub_mine')).then(
    (r) => (myError.set(''), myPackages.set(r.packages)),
    (e) => (myPackages.set([]), myError.set((e as Error).message)),
  );

async function choosePicture() {
  const [img] = await Picker.pickImages({
    maxDimension: 256,
    quality: 0.9,
  }).catch(() => []);
  if (!img?.file) return;
  const bytes = new Uint8Array(await img.file.arrayBuffer());
  let bin = '';
  for (let k = 0; k < bytes.length; k += 0x8000) bin += String.fromCharCode(...bytes.subarray(k, k + 0x8000));
  profPicture.set(btoa(bin));
}

const profileChanged = () => (!!profName().trim() && profName().trim() !== account()?.name) || profPicture() !== undefined;

async function saveProfile() {
  const w = here();
  profBusy.set(true);
  profError.set('');
  try {
    const user = await rpc(
      'hub_profile',
      {
        ...(profName().trim() !== account()?.name ? { name: profName().trim() } : {}),
        ...(profPicture() ? { avatar_data: profPicture()! } : profPicture() === null ? { avatar: '' } : {}),
      },
      w,
    );
    account.set(user);
    profPicture.set(undefined);
    w.run(() => tell(tr('account.profile_saved')));
  } catch (e) {
    profError.set((e as Error).message);
  } finally {
    profBusy.set(false);
  }
}

/** One of the package actions, with a busy mark on its row and a line saying what happened. */
async function act<R>(c: MyPackage, run: (w: Win) => Promise<R>, said: (r: R) => string) {
  const w = here();
  busy.set(c.name);
  try {
    const r = await run(w);
    w.run(() => tell(said(r)));
    await loadMine();
  } catch (e) {
    w.run(() => tellError((e as Error).message, e));
  } finally {
    busy.set('');
  }
}

function PackageRow(props: { c: MyPackage; index: number; count: number }) {
  const c = props.c;
  const off = c.listed === false;
  const hidden = c.visibility === 'private';
  // waiting for MOGA, turned down (with why), or only its owner's; a public package's update waits or is turned down the
  // same way while the version approved before stays listed
  const state = c.review === 'pending' ? 'pending' : c.review === 'rejected' ? 'rejected' : hidden ? 'private' : null;
  return (
    <ListRow
      index={props.index}
      count={props.count}
      icon={c.kind === 'bundle' ? 'folder' : 'component'}
      badge={off ? { box: 'bg-surface-container-highest', ink: 'muted-foreground' } : undefined}
      headline={c.kind === 'bundle' ? `${c.title} · ${contentsLine(c.contents)}` : c.title}
      supporting={`${c.name} · ${tr('account.stats', { version: c.version ?? '—', imports: c.imports, projects: c.projects ?? 0 })}`}
      dim={off}
      fill="highest"
      testID={`my-package-${c.name}`}
      chips={
        off || !c.local || state ? (
          <View class="flex-row flex-wrap items-center gap-(--space-2)">
            {off ? <Chip label={tr('account.unlisted')} icon="eye-off" testID={`my-unlisted-${c.name}`} /> : null}
            {state ? (
              <Chip
                label={tr(state === 'pending' ? 'account.review_pending' : state === 'rejected' ? 'account.review_rejected' : 'account.review_private')}
                icon={state === 'pending' ? 'clock' : state === 'rejected' ? 'circle-exclamation-point' : 'key-round'}
                testID={`my-review-${c.name}`}
              />
            ) : null}
            {state === 'rejected' && c.review_reason ? (
              <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive" testID={`my-review-reason-${c.name}`}>
                {tr('account.review_reason', { reason: c.review_reason })}
              </Text>
            ) : null}
            {c.local ? null : (
              <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
                {tr('account.no_local', {
                  tag: c.kind === 'bundle' ? (c.folder ?? c.name) : c.tag,
                })}
              </Text>
            )}
          </View>
        ) : undefined
      }
      trailing={
        <View class="flex-row items-center gap-(--space-1)">
          {c.local ? (
            <IconButton
              icon="upload"
              label={busy() === c.name ? tr('account.updating') : tr('account.update')}
              size="sm"
              disabled={!!busy()}
              onPress={() =>
                void act(
                  c,
                  (w) => rpc('hub_update', { name: c.name }, w),
                  (r) =>
                    tr('account.updated', {
                      name: c.name,
                      version: String(r.version),
                    }),
                )
              }
              testID={`my-update-${c.name}`}
            />
          ) : null}
          {hidden && state !== 'pending' && account()?.creator ? (
            <IconButton
              icon="send"
              label={tr('account.visibility_request')}
              size="sm"
              disabled={!!busy()}
              onPress={() =>
                void act(
                  c,
                  (w) => op<{ visibility?: string }>('hub_request_public', { name: c.name }, w),
                  (r) => tr(r.visibility === 'public' ? 'account.public_now' : 'account.requested_now', { name: c.name }),
                )
              }
              testID={`my-request-${c.name}`}
            />
          ) : null}
          <IconButton
            icon={off ? 'eye' : 'eye-off'}
            label={off ? tr('account.relist') : tr('account.unlist')}
            size="sm"
            disabled={!!busy()}
            onPress={() =>
              void act(
                c,
                (w) => op(off ? 'hub_relist' : 'hub_unlist', { name: c.name }, w),
                () =>
                  tr(off ? 'account.relisted_now' : 'account.unlisted_now', {
                    name: c.name,
                  }),
              )
            }
            testID={`my-${off ? 'relist' : 'unlist'}-${c.name}`}
          />
          <IconButton
            icon="image"
            label={tr('account.cover_change')}
            size="sm"
            disabled={!!busy()}
            onPress={() => openCover(c)}
            testID={`my-cover-${c.name}`}
          />
          <IconButton icon="trash" label={tr('account.delete')} size="sm" disabled={!!busy()} onPress={() => deleting.set(c)} testID={`my-delete-${c.name}`} />
        </View>
      }
    />
  );
}

/** Settings → 账号. */
export function AccountPage(props: { Row: (p: { title: string; body?: string; children?: JSX.Element }) => JSX.Element; go: (to: 'org' | 'billing') => void }) {
  const Row = props.Row;
  if (account() === undefined) void loadAccount();
  // the page follows signing in and out while it is open
  scopeEffect(() => {
    const a = account();
    profName.set(a?.name ?? '');
    profPicture.set(undefined);
    profError.set('');
    if (a) void loadMine();
    else myPackages.set(null);
  });
  return (
    <View class="gap-(--space-4)">
      <Row title={tr('account.page_title')} body={tr('account.page_body')}>
        {account() ? (
          <View class="gap-(--space-4)" testID="account-page">
            <View class="flex-row items-center gap-(--space-4)">
              <Avatar
                user={{
                  name: profName() || account()!.name,
                  avatar: profPicture() ? `data:image/jpeg;base64,${profPicture()}` : profPicture() === null ? undefined : account()!.avatar,
                }}
                size={64}
              />
              <View class="min-w-0 flex-1 gap-(--space-1)">
                <Text class="truncate text-(length:--type-title-medium) leading-(--type-title-medium-line) font-medium text-foreground">{account()!.name}</Text>
                {account()!.email ? (
                  <Text class="truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{account()!.email}</Text>
                ) : null}
              </View>
              <Button
                label={tr('account.sign_out')}
                icon="log-out"
                variant="danger-text"
                size="sm"
                onPress={() => void signOut()}
                testID="account-page-sign-out"
              />
            </View>
            <View class="flex-row flex-wrap items-center gap-(--space-2)">
              <Button
                label={tr('account.change_picture')}
                icon="image"
                variant="tonal"
                size="sm"
                onPress={() => void choosePicture()}
                testID="profile-picture"
              />
              {account()!.avatar || profPicture() ? (
                <Button label={tr('account.remove_picture')} variant="text" size="sm" onPress={() => profPicture.set(null)} testID="profile-picture-remove" />
              ) : null}
            </View>
            <Labeled label={tr('account.name')}>
              <TextField value={profName()} onChange={profName.set} label={tr('account.name')} placeholder={tr('account.name')} testID="profile-name" />
            </Labeled>
            <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('account.profile_note')}</Text>
            {profError() ? <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive">{profError()}</Text> : null}
            <View class="flex-row justify-end">
              <Button
                label={tr('account.save')}
                icon="check"
                disabled={profBusy() || !profileChanged()}
                onPress={() => void saveProfile()}
                testID="profile-save"
              />
            </View>
          </View>
        ) : (
          <View class="flex-row items-center gap-(--space-3)" testID="account-page">
            <Text class="flex-1 text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">{tr('account.why_sign_in')}</Text>
            <Button label={tr('account.sign_in')} icon="log-in" onPress={() => requireSignIn(() => {})} testID="account-page-sign-in" />
          </View>
        )}
      </Row>
      {account() ? <Identity Row={Row} plan={() => account()?.plan} go={props.go} /> : null}
      {account() ? <Creator Row={Row} Labeled={Labeled} creator={() => !!account()?.creator} reload={loadAccount} /> : null}
      {account() ? (
        <Row title={tr('account.manage_title')} body={tr('account.manage_body')}>
          {myError() ? (
            <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive">{myError()}</Text>
          ) : myPackages() && !myPackages()!.length ? (
            <Empty icon="upload" title={tr('account.mine_empty_title')} body={tr('account.mine_empty_body')} />
          ) : (
            <ListCard testID="my-packages">
              {(myPackages() ?? []).map((c, k, all) => (
                <PackageRow c={c} index={k} count={all.length} />
              ))}
            </ListCard>
          )}
        </Row>
      ) : null}
    </View>
  );
}

function CoverDialog() {
  const c = () => covering();
  return (
    <Dialog
      open={!!covering()}
      onOpenChange={({ open }) => !open && covering.set(null)}
      accessibilityLabel={tr('account.cover_title', { name: c()?.title ?? '' })}
      style={dialogBox(520)}
      class="m-auto gap-(--space-4) rounded-(--radius-xl) bg-surface-container-high p-(--space-6) shadow-lg"
      backdropClass="absolute inset-0 bg-scrim/40"
      testID="cover-dialog"
    >
      <Text class="text-(length:--type-title-large) leading-(--type-title-large-line) text-foreground">
        {tr('account.cover_title', { name: c()?.title ?? '' })}
      </Text>
      <CoverPicker
        chosen={newCover()}
        current={c()?.previews[mode()] ?? c()?.previews.light}
        blur={c()?.placeholders?.[mode()] ?? c()?.placeholders?.light}
        auto={tr('account.cover_auto')}
        onChoose={newCover.set}
        testID="cover"
      />
      {coverError() ? <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive">{coverError()}</Text> : null}
      <View class="flex-row flex-wrap items-center justify-end gap-(--space-2)">
        {c()?.cover ? (
          <Button label={tr('account.cover_reset')} variant="text" disabled={coverBusy()} onPress={() => void saveCover(true)} testID="cover-reset" />
        ) : null}
        <View class="flex-1" />
        <Button label={tr('common.cancel')} variant="text" onPress={() => covering.set(null)} testID="cover-cancel" />
        <Button label={tr('account.save')} icon="check" disabled={coverBusy() || !newCover()} onPress={() => void saveCover(false)} testID="cover-save" />
      </View>
    </Dialog>
  );
}

function DeleteDialog() {
  return (
    <Dialog
      open={!!deleting()}
      onOpenChange={({ open }) => !open && deleting.set(null)}
      accessibilityLabel={tr('account.delete_title', {
        name: deleting()?.name ?? '',
      })}
      style={dialogBox(440)}
      class="m-auto gap-(--space-4) rounded-(--radius-xl) bg-surface-container-high p-(--space-6) shadow-lg"
      backdropClass="absolute inset-0 bg-scrim/40"
      testID="delete-dialog"
    >
      <Text class="text-(length:--type-title-large) leading-(--type-title-large-line) text-foreground">
        {tr('account.delete_title', { name: deleting()?.name ?? '' })}
      </Text>
      <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">{tr('account.delete_body')}</Text>
      <View class="flex-row justify-end gap-(--space-2)">
        <Button label={tr('common.cancel')} variant="text" onPress={() => deleting.set(null)} testID="delete-cancel" />
        <Button
          label={tr('account.delete')}
          icon="trash"
          variant="danger"
          disabled={!!busy()}
          onPress={() => {
            const c = deleting();
            deleting.set(null);
            if (c)
              void act(
                c,
                (w) => op('hub_delete', { name: c.name }, w),
                () => tr('account.deleted_now', { name: c.name }),
              );
          }}
          testID="delete-go"
        />
      </View>
    </Dialog>
  );
}

/** Every dialog of the account, mounted once beside the app's others. */
export function AccountDialogs() {
  return (
    <>
      <SignInDialog />
      <DeleteDialog />
      <CoverDialog />
    </>
  );
}
