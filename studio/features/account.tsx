// A MOGA Hub account, for publishing: browsing and importing need none. Signing in is a code confirmed in the browser
// (Google or GitHub, through WorkOS: hub_sign_in, then hub_sign_in_check until it is confirmed); the session is kept in
// the MOGA home, so the command line and agents are signed in too. A project component is published from its
// right-click menu (startPublish): without an account the sign-in dialog comes first, then the publish dialog. The
// name and picture shown on a person's packages are theirs to change (hub_profile); 我的 lists what they published,
// with how often it was imported and by how many projects (hub_mine).
import { Image, openUrl, Picker, signal, Text, View, type JSX } from 'nsh';
import { Dialog } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Button } from '../ui/button';
import { TextField } from '../ui/field';
import { Icon } from '../ui/icon';
import { dialogBox } from '../ui/dialog';
import { op } from '../api';
import { refresh, tell } from '../store';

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

// ---- publishing a project component

const publishing = signal<{ tag: string; title: string } | null>(null);
const pubName = signal('');
const pubVersion = signal('1.0.0');
const pubDescription = signal('');
const pubBusy = signal(false);
const pubError = signal('');

/** From a project component's right-click menu: sign in if needed, then say how to publish it. */
export function startPublish(tag: string, title: string) {
  requireSignIn(() => {
    pubName.set(tag);
    pubVersion.set('1.0.0');
    pubDescription.set('');
    pubError.set('');
    publishing.set({ tag, title });
  });
}

async function publish() {
  const p = publishing();
  if (!p) return;
  pubBusy.set(true);
  pubError.set('');
  try {
    const r = await op<{ name: string; version: string; already?: boolean }>('hub_publish', {
      tag: p.tag,
      version: pubVersion().trim(),
      name: pubName().trim() || p.tag,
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
      <Labeled label={tr('account.package_name')}>
        <TextField value={pubName()} onChange={pubName.set} label={tr('account.package_name')} placeholder={publishing()?.tag} testID="publish-name" />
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
      <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('account.publish_note')}</Text>
      {pubError() ? <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive">{pubError()}</Text> : null}
      <View class="flex-row justify-end gap-(--space-2)">
        <Button label={tr('common.cancel')} variant="text" onPress={() => publishing.set(null)} />
        <Button
          label={pubBusy() ? tr('account.publishing') : tr('account.publish')}
          icon="upload"
          disabled={pubBusy() || !pubVersion().trim()}
          onPress={() => void publish()}
          testID="publish-go"
        />
      </View>
    </Dialog>
  );
}

// ---- the name and picture on a person's packages

const profileOpen = signal(false);
const profName = signal('');
const profPicture = signal<string | null>(null);
const profBusy = signal(false);
const profError = signal('');

export function editProfile() {
  profName.set(account()?.name ?? '');
  profPicture.set(null);
  profError.set('');
  profileOpen.set(true);
}

async function choosePicture() {
  const [img] = await Picker.pickImages({ maxDimension: 256, quality: 0.9 }).catch(() => []);
  if (!img?.file) return;
  const bytes = new Uint8Array(await img.file.arrayBuffer());
  let bin = '';
  for (let k = 0; k < bytes.length; k += 0x8000) bin += String.fromCharCode(...bytes.subarray(k, k + 0x8000));
  profPicture.set(btoa(bin));
}

async function saveProfile() {
  profBusy.set(true);
  profError.set('');
  try {
    const user = await op<HubUser>('hub_profile', {
      ...(profName().trim() !== account()?.name ? { name: profName().trim() } : {}),
      ...(profPicture() ? { avatar_data: profPicture() } : {}),
    });
    account.set(user);
    profileOpen.set(false);
  } catch (e) {
    profError.set((e as Error).message);
  } finally {
    profBusy.set(false);
  }
}

function ProfileDialog() {
  return (
    <Dialog
      open={profileOpen()}
      onOpenChange={({ open }) => !open && profileOpen.set(false)}
      accessibilityLabel={tr('account.profile_title')}
      style={dialogBox(420)}
      class="m-auto gap-(--space-4) rounded-(--radius-xl) bg-surface-container-high p-(--space-6) shadow-lg"
      backdropClass="absolute inset-0 bg-scrim/40"
      testID="profile-dialog"
    >
      <Text class="text-(length:--type-title-large) leading-(--type-title-large-line) text-foreground">{tr('account.profile_title')}</Text>
      <View class="flex-row items-center gap-(--space-4)">
        <Avatar
          user={{ name: profName() || account()?.name || '', avatar: profPicture() ? `data:image/jpeg;base64,${profPicture()}` : account()?.avatar }}
          size={64}
        />
        <Button label={tr('account.change_picture')} icon="image" variant="tonal" size="sm" onPress={() => void choosePicture()} testID="profile-picture" />
      </View>
      <Labeled label={tr('account.name')}>
        <TextField value={profName()} onChange={profName.set} label={tr('account.name')} placeholder={tr('account.name')} testID="profile-name" />
      </Labeled>
      <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('account.profile_note')}</Text>
      {profError() ? <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive">{profError()}</Text> : null}
      <View class="flex-row justify-end gap-(--space-2)">
        <Button label={tr('common.cancel')} variant="text" onPress={() => profileOpen.set(false)} testID="profile-cancel" />
        <Button label={tr('account.save')} icon="check" disabled={profBusy() || !profName().trim()} onPress={() => void saveProfile()} testID="profile-save" />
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
      <ProfileDialog />
    </>
  );
}
