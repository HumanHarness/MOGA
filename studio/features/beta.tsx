// The beta lock (FR13): the released desktop app opens only for invited people (the web version at app.trymoga.app is
// open to anyone, unless built with VITE_MOGA_BETA=1). Until
// this computer holds a beta pass (`beta`), a screen over the whole window takes an invite code and an email
// (`beta_redeem`), asks a new member who they are when the code needs it, and lets anyone without a code join the
// waitlist from here (`beta_apply`). Settings › Beta shows the pass and the member's own invite codes to give on
// (`beta_invites`). A build from source (`nsh run`, `pnpm web`) never asks; its operations still work. The desktop
// app is the Studio only: while nothing answers at the server's address the lock shows how to start MOGA instead, and
// it stays locked (no answer is no pass).
import { cleanup, Clipboard, effect, openUrl, Scroll, signal, Storage, Text, View, type JSX } from 'nsh';
import { shellInfo } from 'nsh/updater';
import { t as tr } from 'nsh/i18n';
import { Button } from '../ui/button';
import { PlatformIcon } from '../ui/brand';
import { Chip } from '../ui/chip';
import { Combo } from '../ui/combo';
import { TextField } from '../ui/field';
import { Icon } from '../ui/icon';
import { LogoMark } from '../ui/logo';
import { LanguagePick } from './setup';
import { LinearProgress } from '../ui/progress';
import { op, server, WEB } from '../api';
import { uiLocale } from '../store';
import { VERSION } from './changelog';
import { engineProblem, engineSince, engineState, engineStep, ensureEngine } from './engine';

export type BetaStatus = {
  unlocked: boolean;
  member?: { email: string; name: string };
  reason?: 'none';
};
export type Invite = { code: string; link: string; state: 'available' | 'used'; usedBy: string | null; usedAt: number | null };

// web/src/boot.ts marks a web build that asks (VITE_MOGA_BETA=1); the desktop app's release has a version, a development run none
type Page = { mogaBeta?: boolean; top?: Page | null };
const page = ((globalThis as Page).top ?? globalThis) as Page;
/** This build asks for an invite code: the released desktop app, a web build made with VITE_MOGA_BETA=1, or a test that turned it on. */
export const betaBuild = signal(WEB ? !!page.mogaBeta : !!shellInfo()?.version);
const forced = Storage.getItem('moga.beta')
  .then((v) => void (v === 'on' && betaBuild.set(true)))
  .catch(() => {});

export const beta = signal<BetaStatus | null>(null);
/** MOGA answered: false while nothing answers at the server's address (the desktop app needs `moga serve` running). */
export const reachable = signal<boolean | null>(null);
/** Asks MOGA whether this computer may use the beta (checked on this computer only). */
export const loadBeta = () =>
  op<BetaStatus>('beta').then(
    (s) => (reachable.set(true), beta.set(s), s),
    () => (reachable.set(false), null),
  );
// checked once on launch: unlocking is once, so there is nothing to check again
// the released app carries MOGA and starts it when nothing answers (./engine.ts); the lock asks again as it comes up
const first = Promise.all([forced, loadBeta()]);
void ensureEngine().then((up) => void (up && !beta() && loadBeta()));

/** The lock shows in a build that asks until MOGA says this computer holds a valid pass: no answer locks too. */
export const locked = () => betaBuild() && !beta()?.unlocked;

/** Resolves once the lock is not showing (at once in a build that does not ask). While MOGA does not answer, asks
 * again every two seconds. True when MOGA answered only after the launch, so what the launch loaded is to load again. */
export async function untilUnlocked(): Promise<boolean> {
  await first;
  const late = betaBuild() && reachable() === false;
  for (let k = 1; locked(); k++) {
    if (!beta() && k % 7 === 0) await loadBeta();
    await new Promise((r) => setTimeout(r, 300));
  }
  return late;
}

/** A refusal in words: the code trymoga.app or MOGA gave, or the generic one. */
const ERRORS = ['invalid_code', 'used_code', 'expired_code', 'revoked', 'offline', 'invalid_email', 'captcha', 'slow_down'] as const;
const problemOf = (e: unknown) => {
  const code = (e as Error).message as (typeof ERRORS)[number];
  return ERRORS.includes(code) ? tr(`beta.error.${code}`) : tr('beta.error.other');
};
const mailLang = () => (uiLocale().startsWith('zh') ? 'zh' : 'en');

const SMALL = 'text-(length:--type-body-small) leading-(--type-body-small-line)';
const BODY = 'text-(length:--type-body-medium) leading-(--type-body-medium-line)';

// ---- the lock screen
const mode = signal<'code' | 'apply' | 'sent'>('code');
const form = {
  code: signal(''),
  email: signal(''),
  name: signal(''),
  contact: signal(''),
  contactType: signal<Contact | ''>(''),
  tags: signal<string[]>([]),
  platforms: signal<string[]>([]),
  about: signal(''),
  useCase: signal(''),
  links: signal(''),
};
const needProfile = signal(false);
const problem = signal('');
const busy = signal(false);

async function unlock() {
  const profile = needProfile() ? { name: form.name().trim(), about: form.about().trim(), useCase: form.useCase().trim() } : {};
  if (!form.code().trim() || !form.email().trim()) return problem.set(tr('beta.error.missing'));
  if (needProfile() && (!profile.name || !profile.about || !profile.useCase)) return problem.set(tr('beta.error.missing'));
  busy.set(true);
  problem.set('');
  try {
    beta.set(await op<BetaStatus>('beta_redeem', { code: form.code().trim(), email: form.email().trim(), ...profile, appVersion: VERSION }));
  } catch (e) {
    if ((e as Error).message === 'need_profile') needProfile.set(true);
    else problem.set(problemOf(e));
  } finally {
    busy.set(false);
  }
}

// ---- the waitlist form's picks, as on trymoga.app/join: who they are (tags people made, the most chosen first, with how
// many chose each), where they publish, and one other way to reach them with what to type there
type Tag = { id: string; label: string; seed: boolean; count: number };
/** The tags the site starts with, named in the reader's language by their id (the site's worker/beta/profile.ts). */
const SEEDS = [
  'youtuber',
  'vtuber',
  'streamer',
  'short_video',
  'editor',
  'designer',
  'educator',
  'developer',
  'marketer',
  'animator',
  'illustrator',
  'live2d',
  'artist_3d',
  'musician',
  'singer',
  'voice_actor',
  'asmr',
  'gamer',
  'game_dev',
  'podcaster',
  'photographer',
  'filmmaker',
  'vlogger',
  'clipper',
  'subtitler',
  'cosplayer',
  'dancer',
  'founder',
  'product_manager',
  'student',
  'ai_creator',
] as const;
type Seed = (typeof SEEDS)[number];
const isSeed = (id: string): id is Seed => (SEEDS as readonly string[]).includes(id);
const PLATFORMS = ['youtube', 'bilibili', 'douyin', 'tiktok', 'xiaohongshu', 'kuaishou', 'weibo', 'x', 'instagram', 'twitch', 'niconico', 'other'] as const;
const CONTACTS = ['x', 'discord', 'wechat', 'telegram', 'xiaohongshu', 'line', 'qq', 'other'] as const;
type Contact = (typeof CONTACTS)[number];
const TAG_MAX = 8;
const TAG_LEN = 24;
/** How many of the most chosen tags show as chips; the rest are found by typing. */
const TOP_TAGS = 12;
const tagList = signal<Tag[]>(SEEDS.slice(0, TOP_TAGS).map((id) => ({ id, label: id, seed: true, count: 0 })));
const loadTags = () =>
  op<{ tags: Tag[] }>('beta_tags').then(
    (r) => r.tags.length && tagList.set(r.tags),
    () => {},
  );
/** A tag's key, as the site keeps it: "VTuber " and "vtuber" are one. */
const tagKey = (label: string) => label.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
const tagName = (id: string) => {
  const t = tagList().find((x) => x.id === id);
  return isSeed(id) && (t?.seed ?? true) ? tr(`beta.tag.${id}`) : (t?.label ?? id);
};
/** A count as the site shows it: 12, 999, 1.2K, 21K, 3.4M. */
export function shortCount(n: number) {
  if (n < 1000) return String(n);
  const [d, unit] = n < 1e6 ? [1e3, 'K'] : [1e6, 'M'];
  const v = n / d;
  return `${v < 10 ? Math.floor(v * 10) / 10 : Math.floor(v)}${unit}`;
}
const toggle = (list: () => string[], set: (v: string[]) => void, id: string, max = Infinity) =>
  list().includes(id) ? set(list().filter((x) => x !== id)) : list().length < max && set([...list(), id]);
// a chosen tag brings the ones people who chose it also chose, right after it (five at most, none already showing), and
// each round of them a tint of its own, so what just came in stands apart from the round before
const related = signal<Record<string, string[]>>({});
const roundOf = signal<Record<string, number>>({});
let round = 0;
const ROUND_TONES = ['secondary', 'good', 'tertiary'] as const;
const topTags = () => tagList().slice(0, TOP_TAGS);
/** The chips in order: the most chosen, each chosen one followed by what came with it, then the rest picked or typed. */
const tagChips = () => {
  const top = new Set(topTags().map((t) => t.id));
  const order: string[] = [];
  const put = (id: string) => {
    if (order.includes(id)) return;
    order.push(id);
    for (const r of related()[id] ?? []) if (!top.has(r)) put(r);
  };
  for (const id of top) put(id);
  for (const id of form.tags()) put(id);
  return order;
};
async function suggest(id: string) {
  const r = await op<{ tags: Tag[] }>('beta_related_tags', { id, limit: 20 }).catch(() => ({ tags: [] as Tag[] }));
  if (!form.tags().includes(id)) return;
  const showing = new Set(tagChips());
  const fresh = r.tags.filter((t) => !showing.has(t.id)).slice(0, 5);
  if (!fresh.length) return;
  round += 1;
  const known = new Set(tagList().map((t) => t.id));
  tagList.set([...tagList(), ...fresh.filter((t) => !known.has(t.id))]);
  roundOf.set({ ...roundOf(), ...Object.fromEntries(fresh.map((t) => [t.id, round])) });
  related.set({ ...related(), [id]: fresh.map((t) => t.id) });
}
const pickTag = (id: string) => {
  toggle(form.tags, form.tags.set, id, TAG_MAX);
  if (form.tags().includes(id)) return void suggest(id);
  // unchosen, it takes back what it brought (those still chosen stay, after the rest)
  const { [id]: _gone, ...rest } = related();
  related.set(rest);
};
// a tag typed in: one already listed by that name is that one, otherwise it is new (kept by its words)
const addTag = (label: string) => {
  const words = label.trim().slice(0, TAG_LEN);
  if (!words) return;
  const key = tagKey(words);
  const known = tagList().find((t) => t.id === key || tagKey(tagName(t.id)) === key);
  const id = known?.id ?? words;
  if (!form.tags().includes(id)) pickTag(id);
};

async function apply() {
  const v = { email: form.email().trim(), name: form.name().trim(), about: form.about().trim(), useCase: form.useCase().trim() };
  if (!v.email || !v.name || !v.useCase) return problem.set(tr('beta.error.missing'));
  if (!form.tags().length) return problem.set(tr('beta.error.no_tags'));
  const contact = form.contactType() ? form.contact().trim() : '';
  busy.set(true);
  problem.set('');
  try {
    await op('beta_apply', {
      ...v,
      tags: form.tags(),
      platforms: form.platforms(),
      ...(contact ? { contact, contactType: form.contactType() } : {}),
      links: form.links().trim(),
      lang: mailLang(),
    });
    mode.set('sent');
  } catch (e) {
    problem.set(problemOf(e));
  } finally {
    busy.set(false);
  }
}

const go = (m: 'code' | 'apply') => {
  problem.set('');
  if (m === 'apply') void loadTags();
  mode.set(m);
};

function Field(props: {
  label: string;
  value: () => string;
  onChange: (v: string) => void;
  hint?: string;
  optional?: boolean;
  multiline?: boolean;
  testID: string;
}) {
  return (
    <View class="gap-(--space-2)">
      <Text class="text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-foreground">
        {props.optional ? `${props.label} · ${tr('beta.optional')}` : props.label}
      </Text>
      <TextField
        value={props.value()}
        onChange={props.onChange}
        label={props.label}
        placeholder={props.hint}
        multiline={props.multiline}
        testID={props.testID}
      />
    </View>
  );
}

function Problem() {
  return (
    <If when={problem()}>
      <View class="rounded-(--radius) bg-bad px-(--space-4) py-(--space-3)" testID="beta-problem">
        <Text class={`${BODY} text-bad-foreground`}>{problem()}</Text>
      </View>
    </If>
  );
}

function CodeForm() {
  return (
    <View class="gap-(--space-5)" testID="beta-code-form">
      <Field label={tr('beta.code')} value={form.code} onChange={form.code.set} hint="MOGA-XXXX-XXXX" testID="beta-code" />
      <Field label={tr('beta.email')} value={form.email} onChange={form.email.set} hint={tr('beta.email_hint')} testID="beta-email" />
      <If when={needProfile()}>
        <View class="gap-(--space-5) rounded-(--radius-xl) bg-surface-container p-(--space-5)" testID="beta-profile">
          <Text class={`${BODY} text-foreground`}>{tr('beta.need_profile')}</Text>
          <Field label={tr('beta.name')} value={form.name} onChange={form.name.set} testID="beta-name" />
          <Field label={tr('beta.about')} value={form.about} onChange={form.about.set} hint={tr('beta.about_hint')} multiline testID="beta-about" />
          <Field
            label={tr('beta.use_case')}
            value={form.useCase}
            onChange={form.useCase.set}
            hint={tr('beta.use_case_hint')}
            multiline
            testID="beta-use-case"
          />
        </View>
      </If>
      <Problem />
      <View class="flex-row flex-wrap items-center gap-(--space-3)">
        <Button label={busy() ? tr('beta.unlocking') : tr('beta.unlock')} icon="ticket" disabled={busy()} onPress={() => void unlock()} testID="beta-unlock" />
        <View class="flex-1" />
        <Text class={`${SMALL} text-muted-foreground`}>{tr('beta.no_code')}</Text>
        <Button label={tr('beta.join')} variant="tonal" onPress={() => go('apply')} testID="beta-to-apply" />
      </View>
    </View>
  );
}

/** A question above its choices, with how to answer it beside. */
function Ask(props: { label: string; hint: string; children: JSX.Element | JSX.Element[]; testID?: string }) {
  return (
    <View class="gap-(--space-2)" testID={props.testID}>
      <Text class="text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-foreground">
        {props.label}
        <Text class="font-normal text-muted-foreground">{`  ${props.hint}`}</Text>
      </Text>
      {props.children}
    </View>
  );
}

function TagPicker() {
  const countOf = (id: string) => tagList().find((t) => t.id === id)?.count ?? 0;
  return (
    <Ask label={tr('beta.tags')} hint={tr('beta.tags_hint')} testID="beta-apply-tags">
      <View class="flex-row flex-wrap gap-(--space-2)">
        {tagChips().map((id) => {
          const on = () => form.tags().includes(id);
          const r = roundOf()[id];
          return (
            <Chip
              label={tagName(id)}
              count={countOf(id) ? shortCount(countOf(id)) : undefined}
              icon={on() ? 'check' : undefined}
              tone={r ? ROUND_TONES[(r - 1) % ROUND_TONES.length] : undefined}
              selected={on()}
              onPress={() => pickTag(id)}
              testID={`beta-tag-${id}`}
            />
          );
        })}
      </View>
      <Combo
        items={tagList()
          .filter((t) => !form.tags().includes(t.id))
          .map((t) => ({ value: t.id, title: tagName(t.id), detail: shortCount(t.count) }))}
        value={null}
        onChange={(v) => (v.startsWith('new:') ? addTag(v.slice(4)) : pickTag(v))}
        create={(q) => ({ value: `new:${q}`, title: tr('beta.tag_add', { tag: q.slice(0, TAG_LEN) }) })}
        label={tr('beta.tag_search')}
        placeholder={tr('beta.tag_search')}
        empty={tr('beta.tag_none')}
        testID="beta-tag-search"
      />
    </Ask>
  );
}

function PlatformPicker() {
  return (
    <Ask label={tr('beta.platforms')} hint={tr('beta.platforms_hint')} testID="beta-apply-platforms">
      <View class="flex-row flex-wrap gap-(--space-2)">
        {PLATFORMS.map((id) => (
          <Chip
            label={tr(`beta.platform.${id}`)}
            mark={<PlatformIcon name={id} />}
            selected={form.platforms().includes(id)}
            onPress={() => toggle(form.platforms, form.platforms.set, id)}
            testID={`beta-platform-${id}`}
          />
        ))}
      </View>
    </Ask>
  );
}

function ContactPicker() {
  const type = () => form.contactType();
  const chosen = () => form.contactType() as Contact;
  return (
    <Ask label={tr('beta.reach')} hint={tr('beta.reach_hint')} testID="beta-apply-reach">
      <View class="flex-row flex-wrap gap-(--space-2)">
        <Chip
          label={tr('beta.reach_none')}
          icon={type() ? undefined : 'check'}
          selected={!type()}
          onPress={() => form.contactType.set('')}
          testID="beta-reach-none"
        />
        {CONTACTS.map((id) => (
          <Chip
            label={tr(`beta.reach.${id}`)}
            mark={<PlatformIcon name={id} />}
            selected={type() === id}
            onPress={() => form.contactType.set(id)}
            testID={`beta-reach-${id}`}
          />
        ))}
      </View>
      <If when={type()}>
        <View class="gap-(--space-1)">
          <TextField
            value={form.contact()}
            onChange={form.contact.set}
            label={tr(`beta.reach.${chosen()}`)}
            placeholder={tr(`beta.reach_placeholder.${chosen()}`)}
            testID="beta-apply-contact"
          />
          <Text class={`${SMALL} text-muted-foreground`}>{tr(`beta.reach_tip.${chosen()}`)}</Text>
        </View>
      </If>
    </Ask>
  );
}

function ApplyForm() {
  return (
    <View class="gap-(--space-5)" testID="beta-apply-form">
      <View class="flex-row gap-(--space-4)">
        <View class="flex-1">
          <Field label={tr('beta.name')} value={form.name} onChange={form.name.set} testID="beta-apply-name" />
        </View>
        <View class="flex-1">
          <Field label={tr('beta.email')} value={form.email} onChange={form.email.set} hint={tr('beta.email_hint')} testID="beta-apply-email" />
        </View>
      </View>
      <TagPicker />
      <PlatformPicker />
      <ContactPicker />
      <Field
        label={tr('beta.use_case')}
        value={form.useCase}
        onChange={form.useCase.set}
        hint={tr('beta.use_case_hint')}
        multiline
        testID="beta-apply-use-case"
      />
      <Field label={tr('beta.more')} value={form.about} onChange={form.about.set} hint={tr('beta.more_hint')} optional multiline testID="beta-apply-about" />
      <Field label={tr('beta.links')} value={form.links} onChange={form.links.set} hint={tr('beta.links_hint')} optional testID="beta-apply-links" />
      <Problem />
      <View class="flex-row items-center gap-(--space-3)">
        <Button label={busy() ? tr('beta.sending') : tr('beta.send')} icon="send" disabled={busy()} onPress={() => void apply()} testID="beta-apply-send" />
        <View class="flex-1" />
        <Button label={tr('beta.have_code')} variant="text" onPress={() => go('code')} testID="beta-to-code" />
      </View>
    </View>
  );
}

function Sent() {
  return (
    <View class="gap-(--space-4) rounded-(--radius-xl) bg-surface-container p-(--space-6)" testID="beta-sent">
      <View class="h-12 w-12 items-center justify-center rounded-(--radius-full) bg-primary-container">
        <Icon name="mail-check" size={24} tone="on-primary-container" />
      </View>
      <Text class="text-(length:--type-title-medium) leading-(--type-title-medium-line) font-medium text-foreground">{tr('beta.sent')}</Text>
      <Text class={`${BODY} text-muted-foreground`}>{tr('beta.sent_body', { email: form.email().trim() })}</Text>
      <View class="flex-row">
        <Button label={tr('beta.have_code')} variant="tonal" onPress={() => go('code')} testID="beta-sent-code" />
      </View>
    </View>
  );
}

/** Over the whole window while this build asks for a code and none is held. */
// ---- MOGA is not running: the desktop app is the Studio only, and works on what `moga serve` serves
export const SERVE_COMMAND = 'npx -y moga serve';
const commandCopied = signal(false);
async function copyCommand() {
  await Clipboard.writeText(SERVE_COMMAND).catch(() => {});
  commandCopied.set(true);
  setTimeout(() => commandCopied.set(false), 1600);
}
const openLink = (url: string) => void openUrl(url).catch(() => {});

/** The app's own MOGA is being unpacked or started: a moment, the first time a little longer. */
/** The wall clock, read off render (the starting card's timer ticks it). */
const wallClock = () => Date.now();
const engineBusy = () => engineState() === 'unpacking' || engineState() === 'starting';

function StartingMoga() {
  // the time it has taken, once it is long enough to wonder about
  const now = signal(0);
  const timer = setInterval(() => now.set(wallClock()), 1000);
  cleanup(() => clearInterval(timer));
  const seconds = () => (now() ? Math.max(0, Math.round((now() - engineSince()) / 1000)) : 0);
  const label = () => {
    const s = engineStep();
    if (!s.first) return tr('beta.engine_starting');
    return s.step === 'files' ? tr('beta.engine_step_files') : s.step === 'unpack' ? tr('beta.engine_step_unpack') : tr('beta.engine_step_boot');
  };
  return (
    <View class="gap-(--space-3) rounded-(--radius-xl) bg-surface-container p-(--space-5)" testID="beta-engine-starting">
      <View class="flex-row items-baseline gap-(--space-3)">
        <Text class={`${BODY} flex-1 font-medium text-foreground`} testID="beta-engine-step">
          {label()}
        </Text>
        <If when={engineSince() > 0 && seconds() >= 10}>
          <Text class={`${BODY} text-muted-foreground tabular-nums`} testID="beta-engine-elapsed">
            {tr('beta.engine_elapsed', { s: seconds() })}
          </Text>
        </If>
      </View>
      <LinearProgress value={() => engineStep().value} testID="beta-engine-progress" />
      <If when={engineStep().first}>
        <Text class={`${BODY} text-muted-foreground`}>{tr('beta.engine_unpacking')}</Text>
      </If>
    </View>
  );
}

function StartMoga() {
  return (
    <View class="gap-(--space-5)" testID="beta-start-moga">
      <If when={engineState() === 'failed'}>
        <View class="rounded-(--radius) bg-bad px-(--space-4) py-(--space-3)" testID="beta-engine-failed">
          <Text class={`${BODY} text-bad-foreground`}>{tr('beta.engine_failed', { why: engineProblem() })}</Text>
        </View>
      </If>
      <View class="gap-(--space-3) rounded-(--radius-xl) bg-surface-container p-(--space-5)">
        <Text class={`${BODY} text-foreground`}>{tr('beta.start_step')}</Text>
        <View class="flex-row items-center gap-(--space-3) rounded-(--radius) bg-surface-container-highest px-(--space-4) py-(--space-3)">
          <Icon name="server" size={16} tone="muted-foreground" />
          <Text class={`${BODY} flex-1 font-mono text-foreground`} testID="beta-start-command">
            {SERVE_COMMAND}
          </Text>
          <Button
            size="sm"
            variant="tonal"
            icon={commandCopied() ? 'check' : 'copy'}
            label={commandCopied() ? tr('beta.copied') : tr('beta.copy_command')}
            onPress={() => void copyCommand()}
            testID="beta-start-copy"
          />
        </View>
        <Text class={`${SMALL} text-muted-foreground`}>{tr('beta.start_node')}</Text>
      </View>
      <View class="flex-row items-center gap-(--space-3)">
        <Icon name="refresh-cw" size={16} tone="muted-foreground" />
        <Text class={`${SMALL} flex-1 text-muted-foreground`} testID="beta-start-waiting">
          {tr('beta.start_waiting', { server: server() })}
        </Text>
      </View>
      <View class="flex-row flex-wrap gap-(--space-3)">
        <Button variant="outlined" icon="download" label={tr('beta.start_get_node')} onPress={() => openLink('https://nodejs.org/en/download')} />
        <Button variant="text" icon="globe" label={tr('beta.start_web')} onPress={() => openLink('https://app.trymoga.app')} testID="beta-start-web" />
      </View>
    </View>
  );
}

export function BetaLock() {
  const starting = () => !beta() && reachable() === false;
  return (
    <If when={locked()}>
      <View class="absolute inset-0 bg-surface-container-low" testID="beta-lock">
        <Scroll class="flex-1" contentClass="flex-grow items-center justify-center px-(--space-6) py-(--space-10)">
          <View class="w-full max-w-xl gap-(--space-8)">
            <View class="flex-row items-center gap-(--space-4)">
              <View class="h-16 w-16 items-center justify-center rounded-(--radius-xl) bg-primary-container">
                <LogoMark size={40} playing={() => engineBusy() && !beta() && reachable() === false} tone="on-primary-container" />
              </View>
              <View class="flex-1 gap-(--space-1)">
                <Text class="text-(length:--type-title-large) leading-(--type-title-large-line) font-semibold text-foreground">
                  {engineBusy() && starting()
                    ? tr('beta.engine_title')
                    : starting()
                      ? tr('beta.start_title')
                      : mode() === 'code'
                        ? tr('beta.title')
                        : tr('beta.apply_title')}
                </Text>
                <Text class={`${BODY} text-muted-foreground`}>
                  {engineBusy() && starting()
                    ? tr('beta.engine_body')
                    : starting()
                      ? tr('beta.start_body')
                      : mode() === 'code'
                        ? tr('beta.body')
                        : tr('beta.apply_body')}
                </Text>
              </View>
              {/* the language, for anyone who cannot read this one: here before a code is even asked */}
              <LanguagePick testID="beta-lang" />
            </View>
            {starting() ? (
              engineBusy() ? (
                <StartingMoga />
              ) : (
                <StartMoga />
              )
            ) : !beta() ? null : mode() === 'code' ? (
              <CodeForm />
            ) : mode() === 'apply' ? (
              <ApplyForm />
            ) : (
              <Sent />
            )}
          </View>
        </Scroll>
      </View>
    </If>
  );
}

// ---- Settings › Beta
const invites = signal<{ quota: number; codes: Invite[] } | null>(null);
const pageProblem = signal('');
const copied = signal('');

function Card(props: { title: string; body: string; action?: JSX.Element; children?: JSX.Element; testID?: string }) {
  return (
    <View class="gap-(--space-3) rounded-(--radius-lg) bg-card p-(--space-5)" testID={props.testID}>
      <View class="flex-row items-start gap-(--space-3)">
        <View class="flex-1 gap-(--space-1)">
          <Text class="text-(length:--type-title-small) leading-(--type-title-small-line) font-medium text-foreground">{props.title}</Text>
          <Text class={`${SMALL} text-muted-foreground`}>{props.body}</Text>
        </View>
        {props.action}
      </View>
      {props.children}
    </View>
  );
}

async function copy(i: Invite) {
  await Clipboard.writeText(tr('beta.invite_message', { code: i.code, link: i.link })).catch(() => {});
  copied.set(i.code);
  setTimeout(() => copied() === i.code && copied.set(''), 1600);
}

function InviteRow(props: { invite: Invite }) {
  const i = () => props.invite;
  return (
    <View
      class="flex-row items-center gap-(--space-3) rounded-(--radius) bg-surface-container px-(--space-4) py-(--space-3)"
      testID={`beta-invite-${i().code}`}
    >
      <Text class="text-(length:--type-title-small) leading-(--type-title-small-line) font-mono font-medium text-foreground">{i().code}</Text>
      <View class="flex-1">
        <If when={i().state === 'used'}>
          <Text class={`${SMALL} text-muted-foreground`}>{tr('beta.used_by', { name: i().usedBy || '—' })}</Text>
        </If>
      </View>
      {i().state === 'used' ? (
        <Chip label={tr('beta.used')} tone="good" size="sm" />
      ) : (
        <Button
          label={copied() === i().code ? tr('beta.copied') : tr('beta.copy')}
          icon={copied() === i().code ? 'check' : 'copy'}
          variant="tonal"
          size="sm"
          onPress={() => void copy(i())}
          testID={`beta-copy-${i().code}`}
        />
      )}
    </View>
  );
}

export function BetaPage() {
  effect(() => {
    if (beta()?.unlocked) void op<{ quota: number; codes: Invite[] }>('beta_invites').then(invites.set, (e) => pageProblem.set(problemOf(e)));
  });
  void loadBeta();
  const left = () => invites()?.codes.filter((c) => c.state === 'available').length ?? 0;
  return (
    <>
      <If
        when={beta()?.unlocked}
        else={
          <Card
            title={tr('beta.locked_title')}
            body={betaBuild() ? tr('beta.locked_body') : WEB ? tr('beta.web_body') : tr('beta.source_body')}
            testID="beta-status-card"
          />
        }
      >
        <Card
          title={tr('beta.member', { name: beta()?.member?.name || beta()?.member?.email || '' })}
          body={tr('beta.member_body', { email: beta()?.member?.email ?? '' })}
          action={
            <Button
              label={tr('beta.sign_out')}
              icon="log-out"
              variant="text"
              size="sm"
              onPress={() => void op<BetaStatus>('beta_sign_out').then(beta.set)}
              testID="beta-sign-out"
            />
          }
          testID="beta-status-card"
        />
        <Card title={tr('beta.invites')} body={tr('beta.invites_body', { n: left() })} testID="beta-invites-card">
          <If when={pageProblem()}>
            <Text class={`${SMALL} text-destructive`}>{pageProblem()}</Text>
          </If>
          <View class="gap-(--space-2)">
            {(invites()?.codes ?? []).map((i) => (
              <InviteRow invite={i} />
            ))}
          </View>
        </Card>
      </If>
    </>
  );
}
