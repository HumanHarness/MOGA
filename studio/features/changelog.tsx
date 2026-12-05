// What changed: on opening, when this is a newer version than the one the person last saw, a dialog lists every
// version since (desktop and web alike); Settings › 通用 › 更新日志 opens the whole list, and both link to the
// website's /changelog (an anchor per version, #v0.1.0). Each change is written in Chinese and English, and from 0.2.0 on
// in every Studio language; the Studio's language picks one, else English. The versions are studio/changelog.json; the running version is studio/nsh.json's.
import { openUrl, Scroll, signal, Storage, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Dialog } from 'nsh/base';
import { Button } from '../ui/button';
import { Icon } from '../ui/icon';
import { dialogBox } from '../ui/dialog';
import app from '../nsh.json';
import log from '../changelog.json';
import { splashDone } from './splash';
import { releasesSince, whatsNew, type Release, type Text as Words } from '../changelog';
import { uiLocale } from '../store';
import { inApp } from '../in-app';
import { GuideLayer } from './guide';

export const VERSION: string = app.version;
export const CHANGELOG_URL = 'https://trymoga.app/changelog';
/** The changelog's text in the Studio's language, else in English (each change is written in zh and en, and may be in more). */
const said = (t: Words): string => t[uiLocale() as keyof Words] ?? t.en;
/** The website's changelog in the Studio's language: Chinese at /changelog, the rest under /<lang>/ (zh-hant, pt). */
const webUrl = (version: string) => {
  const l = uiLocale();
  return `${l === 'zh' ? CHANGELOG_URL : CHANGELOG_URL.replace('/changelog', `/${l.toLowerCase()}/changelog`)}#v${version}`;
};
const RELEASES = log.versions as Release[];
const SEEN_KEY = 'moga.seen-version';
// set once the onboarding has been offered: someone who has it but no seen version used MOGA before versions were kept
const ONBOARDED_KEY = 'moga.onboarded';

/** The versions the dialog lists, newest first; null while it is closed. `fresh` is true when it opened by itself. */
const shown = signal<{ releases: Release[]; fresh: boolean } | null>(null);

/** Whether the dialog is showing (other first-launch dialogs wait for it). */
export const whatsNewOpen = () => !!shown();

/** Every version up to this one (Settings' 更新日志). */
export function openChangelog() {
  shown.set({ releases: releasesSince(RELEASES, null, VERSION), fresh: false });
}

/** Called once the app is in: shows what is new since the version last seen, and remembers this one. */
export async function showWhatsNew() {
  // not on the phone app: the notes so far are the desktop app's (its own Node and ffmpeg, moga serve, Chromium);
  // Settings › 更新日志 still opens them
  if (inApp()) return;
  // over the app, not over the launch: wait for its zoom to end (a few seconds at most)
  for (let k = 0; k < 60 && !splashDone(); k++) await new Promise((r) => setTimeout(r, 100));
  const [seen, onboarded] = await Promise.all([Storage.getItem(SEEN_KEY).catch(() => null), Storage.getItem(ONBOARDED_KEY).catch(() => null)]);
  const releases = whatsNew(RELEASES, seen || null, VERSION, !!onboarded);
  void Storage.setItem(SEEN_KEY, VERSION);
  if (releases.length) shown.set({ releases, fresh: true });
}

function ReleaseBlock(props: { r: Release; latest: boolean }) {
  return (
    <View class="gap-(--space-2)" testID={`changelog-${props.r.version}`}>
      <View class="flex-row items-center gap-(--space-2)">
        <Text class="text-(length:--type-title-medium) leading-(--type-title-medium-line) font-semibold text-foreground">{props.r.version}</Text>
        {props.latest ? (
          <View class="rounded-(--radius-full) bg-tertiary-container px-(--space-2)">
            <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-medium text-on-tertiary-container">
              {tr('changelog.current')}
            </Text>
          </View>
        ) : null}
        <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground">{props.r.date}</Text>
      </View>
      <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{said(props.r.summary)}</Text>
      <View class="gap-(--space-2)">
        {props.r.changes.map((c) => (
          <View class="flex-row gap-(--space-3)">
            <View class="h-5 w-5 items-center justify-center">
              <View class="h-1.5 w-1.5 rounded-(--radius-full) bg-primary" />
            </View>
            <Text class="flex-1 text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">{said(c)}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

export function ChangelogDialog() {
  const s = () => shown();
  return (
    <Dialog
      open={!!shown()}
      onOpenChange={({ open }) => !open && shown.set(null)}
      accessibilityLabel={tr('changelog.title')}
      style={dialogBox(560)}
      class="m-auto gap-(--space-4) rounded-(--radius-xl) bg-surface-container-high p-(--space-6) shadow-lg"
      backdropClass="absolute inset-0 bg-scrim/40"
      testID="changelog-dialog"
    >
      <View class="flex-row items-center gap-(--space-3)">
        <View class="h-10 w-10 items-center justify-center rounded-(--radius-full) bg-primary-container">
          <Icon name="sparkles" size={20} tone="on-primary-container" />
        </View>
        <Text class="flex-1 text-(length:--type-title-large) leading-(--type-title-large-line) text-foreground">
          {s()?.fresh ? tr('changelog.new_title', { version: VERSION }) : tr('changelog.title')}
        </Text>
      </View>
      <Scroll class="shrink" contentClass="gap-(--space-6) pb-(--space-2)" testID="changelog-list">
        {(s()?.releases ?? []).map((r) => (
          <ReleaseBlock r={r} latest={r.version === VERSION} />
        ))}
      </Scroll>
      <View class="flex-row justify-end gap-(--space-2)">
        <Button
          label={tr('changelog.on_web')}
          variant="text"
          onPress={() => void openUrl(webUrl(s()?.releases[0]?.version ?? VERSION)).catch(() => {})}
          testID="changelog-web"
        />
        <Button label={tr('changelog.done')} onPress={() => shown.set(null)} testID="changelog-close" />
      </View>
      {/* the onboarding draws over the dialog while it is open */}
      <GuideLayer />
    </Dialog>
  );
}

/** Settings' row: the version that runs, and the changelog. */
export function ChangelogRow() {
  return (
    <View class="flex-row items-center gap-(--space-3)" testID="settings-changelog">
      <Text class="flex-1 text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">MOGA {VERSION}</Text>
      <Button
        label={tr('changelog.on_web')}
        variant="text"
        size="sm"
        onPress={() => void openUrl(webUrl(VERSION)).catch(() => {})}
        testID="settings-changelog-web"
      />
      <Button label={tr('changelog.open')} icon="sparkles" variant="tonal" size="sm" onPress={openChangelog} testID="settings-changelog-open" />
    </View>
  );
}
