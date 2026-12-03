// A MOGA Hub account, for publishing: browsing and importing need none. Signing in is a code confirmed in the browser
// (Google or GitHub, through WorkOS: hub_sign_in, then hub_sign_in_check until it is confirmed); the session is kept in
// the MOGA home, so the command line and agents are signed in too. A project component is published from its
// right-click menu (startPublish): without an account the sign-in dialog comes first, then the publish dialog. The
// name and picture shown on a person's packages are theirs to change in Settings → 账号 (AccountPage, hub_profile),
// where they also manage what they published (hub_mine): publish a next version from this project (hub_update), take a
// package off the Hub and put it back (hub_unlist, hub_relist), or delete it (hub_delete, after a confirmation).
import { Clipboard, Image, openUrl, Picker, signal, Text, View, type JSX } from 'nsh';
import { Dialog } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Button, IconButton } from '../ui/button';
import { Chip } from '../ui/chip';
import { ListCard, ListRow } from '../ui/list';
import { Empty } from '../ui/surface';
import { scopeEffect } from '../scope';
import { TextField } from '../ui/field';
import { Icon } from '../ui/icon';
import { dialogBox } from '../ui/dialog';
import { op } from '../api';
import { mode, refresh, tell } from '../store';
import { FADE_MS, placeholderUrl } from '../ui/placeholder';

export type HubUser = { id: string; name: string; email?: string; avatar?: string };
type SignIn = { device_code: string; user_code: string; verification_uri_complete: string; interval: number; expires_in: number };

/** Who is signed in (null: nobody; undefined: not asked yet). */
export const account = signal<HubUser | null | undefined>(undefined);
export const loadAccount = () =>
  op<{ user: HubUser | null }>('hub_me').then(
    (r) => (account.set(r.user), r.user),
    () => account.set(null),
  );

const signInOpen = signal(false);
const code = signal<SignIn | null>(null);
const signInError = signal('');
let then: (() => void) | null = null;
let attempt = 0;

/** Runs next once someone is signed in: at once, or after the sign-in dialog. */
export function requireSignIn(next: () => void) {
  if (account()) return next();
  then = next;
  code.set(null);
  signInError.set('');
  signInOpen.set(true);
}

async function beginSignIn() {
  const mine = ++attempt;
  signInError.set('');
  try {
    const s = await op<SignIn>('hub_sign_in');
    code.set(s);
    void openUrl(s.verification_uri_complete).catch(() => {});
    let every = Math.max(1, s.interval || 5) * 1000;
    const until = Date.now() + (s.expires_in || 300) * 1000;
    while (mine === attempt && signInOpen() && Date.now() < until) {
      await new Promise((r) => setTimeout(r, every));
      if (mine !== attempt || !signInOpen()) return;
      const r = await op<{ pending?: boolean; slow?: boolean; user?: HubUser }>('hub_sign_in_check', { device_code: s.device_code });
      if (r.user) {
        account.set(r.user);
        signInOpen.set(false);
        tell(tr('account.signed_in', { name: r.user.name }));
        const next = then;
        then = null;
        next?.();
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
  account.set(null);
  await op('hub_sign_out').catch(() => {});
  tell(tr('account.signed_out'));
}

/** A field with its name above it. */
function Labeled(props: { label: string; children: JSX.Element }) {
  return (
    <View class="gap-(--space-1)">
      <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground">{props.label}</Text>
      {props.children}
    </View>
  );
}

/** A person's picture, or the first letter of their name in a circle. */
export function Avatar(props: { user?: { name: string; avatar?: string } | null; size?: number }) {
  const size = props.size ?? 24;
  const u = props.user;
  return (
    <View class="items-center justify-center overflow-hidden rounded-(--radius-full) bg-primary-container" style={{ width: size, height: size }}>
      {u?.avatar ? (
        <Image src={u.avatar} class="h-full w-full object-cover" />
      ) : (
        <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-on-primary-container">
          {(u?.name ?? '?').slice(0, 1).toUpperCase()}
        </Text>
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
          <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">{tr('account.confirm_code')}</Text>
          <View class="items-center rounded-(--radius-lg) bg-surface-container-highest py-(--space-4)">
            <Text class="tabular-nums text-(length:--type-title-large) leading-(--type-title-large-line) font-medium text-foreground" testID="sign-in-code">
              {code()!.user_code}
            </Text>
          </View>
          <View class="flex-row items-center gap-(--space-2)">
            <Icon name="refresh-cw" size={16} tone="muted-foreground" />
            <Text class="flex-1 text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('account.waiting')}</Text>
          </View>
        </View>
      ) : (
        <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">{tr('account.sign_in_body')}</Text>
      )}
      {signInError() ? <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive">{signInError()}</Text> : null}
      <View class="flex-row justify-end gap-(--space-2)">
        <Button label={tr('common.cancel')} variant="text" onPress={() => signInOpen.set(false)} testID="sign-in-cancel" />
        {code() ? (
          <Button
            label={tr('account.open_again')}
            icon="external-link"
            variant="tonal"
            onPress={() => void openUrl(code()!.verification_uri_complete).catch(() => {})}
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
  /** the current cover's blurred stand-in (a ThumbHash), shown until it has loaded */
  placeholder?: string;
  auto: string;
  onChoose: (c: ChosenCover) => void;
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
    const [img] = await Picker.pickImages({ maxDimension: 1920, quality: 0.9 }).catch(() => []);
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
            return void op<{ data: string }>('read_picture', { path: p }).then(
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
          <Image
            src={shown()}
            placeholder={props.chosen ? undefined : placeholderUrl(props.placeholder)}
            fadeDuration={FADE_MS}
            class="absolute inset-0 h-full w-full object-cover"
            testID={`${props.testID}-image`}
          />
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

// ---- publishing a project component

/** What is being published: a component (tag) or a library folder as a bundle (folder). */
const publishing = signal<{ tag?: string; folder?: string; title: string } | null>(null);
type BundleItem = { kind: 'component' | 'skill' | 'rule'; name: string };
/** A folder's bundle as it would be packed: what goes in and what is left out, with why. */
const bundled = signal<{ items: BundleItem[]; skipped: { kind: string; name: string; why: string }[] } | null>(null);
const pubName = signal('');
const pubVersion = signal('1.0.0');
const pubDescription = signal('');
const pubBusy = signal(false);
const pubCover = signal<ChosenCover | null>(null);
const pubError = signal('');

/** From a project component's right-click menu: sign in if needed, then say how to publish it. */
export function startPublish(tag: string, title: string) {
  requireSignIn(() => {
    pubName.set(tag);
    pubCover.set(null);
    pubVersion.set('1.0.0');
    pubDescription.set('');
    pubError.set('');
    publishing.set({ tag, title });
  });
}

/** From a library folder's right-click menu: publish what it holds (components, skills, rules) as one bundle. */
export function startPublishFolder(folder: string, title: string) {
  requireSignIn(() => {
    pubName.set(/^[a-z0-9][a-z0-9-]*$/.test(title) ? title : '');
    pubCover.set(null);
    pubVersion.set('1.0.0');
    pubDescription.set('');
    pubError.set('');
    bundled.set(null);
    publishing.set({ folder, title });
    op<{ items: BundleItem[]; skipped: { kind: string; name: string; why: string }[] }>('folder_bundle', { folder }).then(bundled.set, (e) =>
      pubError.set((e as Error).message),
    );
  });
}

/** "3 组件 · 2 技能 · 1 规则": what a bundle holds, counted by kind. */
export function contentsLine(c: Record<string, number> | undefined): string {
  return (['component', 'skill', 'rule'] as const)
    .filter((k) => c?.[k])
    .map((k) => tr(`account.count_${k}`, { n: c![k] }))
    .join(' · ');
}
const countOf = (items: BundleItem[]) => items.reduce<Record<string, number>>((n, i) => ({ ...n, [i.kind]: (n[i.kind] ?? 0) + 1 }), {});

async function publish() {
  const p = publishing();
  if (!p) return;
  pubBusy.set(true);
  pubError.set('');
  try {
    const r = await op<{ name: string; version: string; already?: boolean }>('hub_publish', {
      ...(p.folder ? { folder: p.folder } : { tag: p.tag }),
      version: pubVersion().trim(),
      ...(pubName().trim() || p.tag ? { name: pubName().trim() || p.tag } : {}),
      ...(pubCover() ? { cover_data: pubCover()!.data } : {}),
      ...(pubDescription().trim() ? { description: pubDescription().trim() } : {}),
    });
    publishing.set(null);
    tell(tr('account.published', { name: r.name, version: r.version }));
    void refresh();
  } catch (e) {
    pubError.set((e as Error).message);
  } finally {
    pubBusy.set(false);
  }
}

function PublishDialog() {
  return (
    <Dialog
      open={!!publishing()}
      onOpenChange={({ open }) => !open && publishing.set(null)}
      accessibilityLabel={tr('account.publish_title')}
      style={dialogBox(480)}
      class="m-auto gap-(--space-4) rounded-(--radius-xl) bg-surface-container-high p-(--space-6) shadow-lg"
      backdropClass="absolute inset-0 bg-scrim/40"
      testID="publish-dialog"
    >
      <Text class="text-(length:--type-title-large) leading-(--type-title-large-line) text-foreground">
        {tr('account.publish_title_of', { title: publishing()?.title ?? '' })}
      </Text>
      <View class="flex-row items-center gap-(--space-2)">
        <Avatar user={account()} size={24} />
        <Text class="flex-1 text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">
          {tr('account.publish_as', { name: account()?.name ?? '' })}
        </Text>
      </View>
      {publishing()?.folder ? (
        <View class="gap-(--space-2) rounded-(--radius-lg) bg-surface-container-highest p-(--space-3)" testID="publish-bundle">
          <View class="flex-row items-center gap-(--space-2)">
            <Icon name="folder" size={16} tone="primary" />
            <Text class="flex-1 text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">
              {bundled() ? contentsLine(countOf(bundled()!.items)) || tr('account.bundle_empty') : tr('account.bundle_reading')}
            </Text>
          </View>
          <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
            {(bundled()?.items ?? []).map((i) => (i.kind === 'skill' ? '/' + i.name : i.name)).join(', ')}
          </Text>
          {bundled()?.skipped.length ? (
            <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID="publish-skipped">
              {tr('account.bundle_skipped', {
                items: bundled()!
                  .skipped.map((x) => x.name)
                  .join(', '),
              })}
            </Text>
          ) : null}
          <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('account.bundle_limits')}</Text>
        </View>
      ) : null}
      <Labeled label={tr('account.package_name')}>
        <TextField
          value={pubName()}
          onChange={pubName.set}
          label={tr('account.package_name')}
          placeholder={publishing()?.tag ?? 'my-kit'}
          testID="publish-name"
        />
      </Labeled>
      <Labeled label={tr('account.version')}>
        <TextField value={pubVersion()} onChange={pubVersion.set} label={tr('account.version')} placeholder="1.0.0" testID="publish-version" />
      </Labeled>
      <Labeled label={tr('account.description')}>
        <TextField
          value={pubDescription()}
          onChange={pubDescription.set}
          label={tr('account.description')}
          placeholder={tr('account.description_hint')}
          multiline
          testID="publish-description"
        />
      </Labeled>
      <Labeled label={tr('account.cover')}>
        <CoverPicker chosen={pubCover()} auto={tr('account.cover_auto')} onChoose={pubCover.set} testID="publish-cover" />
      </Labeled>
      <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('account.publish_note')}</Text>
      {pubError() ? <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive">{pubError()}</Text> : null}
      <View class="flex-row justify-end gap-(--space-2)">
        <Button label={tr('common.cancel')} variant="text" onPress={() => publishing.set(null)} />
        <Button
          label={pubBusy() ? tr('account.publishing') : tr('account.publish')}
          icon="upload"
          disabled={pubBusy() || !pubVersion().trim() || (!!publishing()?.folder && (!pubName().trim() || !bundled()?.items.length))}
          onPress={() => void publish()}
          testID="publish-go"
        />
      </View>
    </Dialog>
  );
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
    tell(tr(reset ? 'account.cover_reset_done' : 'account.cover_saved', { name: c.name }));
    await loadMine();
  } catch (e) {
    coverError.set((e as Error).message);
  } finally {
    coverBusy.set(false);
  }
}

export const loadMine = () =>
  op<{ packages: MyPackage[] }>('hub_mine').then(
    (r) => (myError.set(''), myPackages.set(r.packages)),
    (e) => (myPackages.set([]), myError.set((e as Error).message)),
  );

async function choosePicture() {
  const [img] = await Picker.pickImages({ maxDimension: 256, quality: 0.9 }).catch(() => []);
  if (!img?.file) return;
  const bytes = new Uint8Array(await img.file.arrayBuffer());
  let bin = '';
  for (let k = 0; k < bytes.length; k += 0x8000) bin += String.fromCharCode(...bytes.subarray(k, k + 0x8000));
  profPicture.set(btoa(bin));
}

const profileChanged = () => (!!profName().trim() && profName().trim() !== account()?.name) || profPicture() !== undefined;

async function saveProfile() {
  profBusy.set(true);
  profError.set('');
  try {
    const user = await op<HubUser>('hub_profile', {
      ...(profName().trim() !== account()?.name ? { name: profName().trim() } : {}),
      ...(profPicture() ? { avatar_data: profPicture() } : profPicture() === null ? { avatar: '' } : {}),
    });
    account.set(user);
    profPicture.set(undefined);
    tell(tr('account.profile_saved'));
  } catch (e) {
    profError.set((e as Error).message);
  } finally {
    profBusy.set(false);
  }
}

/** One of the package actions, with a busy mark on its row and a line saying what happened. */
async function act(c: MyPackage, opName: string, said: (r: Record<string, unknown>) => string) {
  busy.set(c.name);
  try {
    const r = await op<Record<string, unknown>>(opName, { name: c.name });
    tell(said(r));
    await loadMine();
  } catch (e) {
    tell((e as Error).message);
  } finally {
    busy.set('');
  }
}

function PackageRow(props: { c: MyPackage; index: number; count: number }) {
  const c = props.c;
  const off = c.listed === false;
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
        off || !c.local ? (
          <View class="flex-row flex-wrap items-center gap-(--space-2)">
            {off ? <Chip label={tr('account.unlisted')} icon="eye-off" testID={`my-unlisted-${c.name}`} /> : null}
            {c.local ? null : (
              <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
                {tr('account.no_local', { tag: c.kind === 'bundle' ? (c.folder ?? c.name) : c.tag })}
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
              onPress={() => void act(c, 'hub_update', (r) => tr('account.updated', { name: c.name, version: String(r.version) }))}
              testID={`my-update-${c.name}`}
            />
          ) : null}
          <IconButton
            icon={off ? 'eye' : 'eye-off'}
            label={off ? tr('account.relist') : tr('account.unlist')}
            size="sm"
            disabled={!!busy()}
            onPress={() => void act(c, off ? 'hub_relist' : 'hub_unlist', () => tr(off ? 'account.relisted_now' : 'account.unlisted_now', { name: c.name }))}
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
export function AccountPage(props: { Row: (p: { title: string; body?: string; children?: JSX.Element }) => JSX.Element }) {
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
              <Button label={tr('account.sign_out')} icon="log-out" variant="text" size="sm" onPress={() => void signOut()} testID="account-page-sign-out" />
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
        placeholder={c()?.placeholders?.[mode()] ?? c()?.placeholders?.light}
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
      accessibilityLabel={tr('account.delete_title', { name: deleting()?.name ?? '' })}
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
            if (c) void act(c, 'hub_delete', () => tr('account.deleted_now', { name: c.name }));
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
      <PublishDialog />
      <DeleteDialog />
      <CoverDialog />
    </>
  );
}
