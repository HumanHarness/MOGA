// Settings › 关于: MOGA is open source, so it says where its code is (GitHub, with the star count) and what it is built
// on: every open-source project it depends on, with the version, the licence and a link to the code. The list is
// studio/licenses.json, written from the installed packages by scripts/studio-licenses.ts (`pnpm lint` keeps it current).
import { Image, openUrl, signal, Storage, Text, token, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Button } from '../ui/button';
import { Icon } from '../ui/icon';
import github from '../art/github.svg';
import licenses from '../licenses.json';
import { formatStars, isFresh, readStars, REPO, REPO_URL, STARS_API, STARS_KEY, validStars } from '../about';

type Credit = { name: string; version: string; license: string; url: string };
const CREDITS = licenses.credits as Credit[];

/** A licence by its SPDX name; one a package keeps in its own file ("SEE LICENSE IN README.md") is named as such. */
const licenseLabel = (l: string) => (/^SEE LICEN[CS]E/i.test(l) ? tr('settings.about.own_license') : l);

const open = (url: string) => void openUrl(url).catch(() => {});

/** The star count: the last one kept until GitHub answers; null when it never has. */
const stars = signal<number | null>(null);
let asked = false;
async function loadStars() {
  if (asked) return;
  asked = true;
  const kept = readStars(await Storage.getItem(STARS_KEY).catch(() => null));
  if (kept) stars.set(kept.n);
  if (isFresh(kept, Date.now())) return;
  try {
    const r = await fetch(STARS_API, { headers: { accept: 'application/vnd.github+json' } });
    const n = r.ok ? ((await r.json()) as { stargazers_count?: unknown }).stargazers_count : undefined;
    if (!validStars(n)) return;
    stars.set(n);
    void Storage.setItem(STARS_KEY, JSON.stringify({ n, at: Date.now() }));
  } catch {
    // offline, or GitHub's anonymous limit: keep what was shown; ask again the next time Settings opens
    asked = false;
  }
}

/** MOGA's repository: the mark, its name, the stars, and a button that opens it. */
export function GitHubRow() {
  void loadStars();
  return (
    <View class="flex-row items-center gap-(--space-3)" testID="about-github">
      <Image src={github} style={{ width: 24, height: 24, tintColor: token('foreground') }} />
      <View class="flex-1 gap-(--space-1)">
        <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{REPO}</Text>
        <View class="flex-row items-center gap-(--space-1)">
          <Icon name="star" size={16} tone="muted-foreground" />
          <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID="about-stars">
            {stars() === null ? tr('settings.about.stars_unknown') : formatStars(stars()!)}
          </Text>
        </View>
      </View>
      <Button
        label={tr('settings.about.open_github')}
        icon="external-link"
        variant="tonal"
        size="sm"
        onPress={() => open(REPO_URL)}
        testID="about-open-github"
      />
    </View>
  );
}

/** Every open-source project MOGA is built on: a row each, which opens its code (where its licence is). */
export function Credits() {
  return (
    <View class="gap-(--space-1)" testID="about-credits">
      {CREDITS.map((c) => (
        <Press
          onPress={() => open(c.url)}
          accessibilityLabel={tr('settings.about.credit', { name: c.name, license: licenseLabel(c.license) })}
          class="h-10 flex-row items-center gap-(--space-3) rounded-(--radius-sm) px-(--space-2) hover:bg-accent"
          testID={`credit-${c.name}`}
        >
          <Text class="min-w-0 flex-1 truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{c.name}</Text>
          {c.version ? (
            <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{c.version}</Text>
          ) : null}
          <View class="w-36 items-end">
            <Text class="truncate text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground">
              {licenseLabel(c.license)}
            </Text>
          </View>
          <Icon name="external-link" size={16} tone="muted-foreground" />
        </Press>
      ))}
    </View>
  );
}

export const CREDIT_COUNT = CREDITS.length;
