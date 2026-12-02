// The beta lock (FR13): the released app and the web version at app.trymoga.app open only for invited people. Until
// this computer holds a beta pass (`beta`), a screen over the whole window takes an invite code and an email
// (`beta_redeem`), asks a new member who they are when the code needs it, and lets anyone without a code join the
// waitlist from here (`beta_apply`). Settings › Beta shows the pass and the member's own invite codes to give on
// (`beta_invites`). A build from source (`nsh run`, `pnpm web`) never asks; its operations still work.
import { Clipboard, effect, Scroll, signal, Storage, Text, View, type JSX } from 'nsh';
import { shellInfo } from 'nsh/updater';
import { t as tr } from 'nsh/i18n';
import { Button } from '../ui/button';
import { Chip } from '../ui/chip';
import { TextField } from '../ui/field';
import { Icon } from '../ui/icon';
import { LogoMark } from '../ui/logo';
import { op, WEB } from '../api';
import { uiLocale } from '../store';
import { VERSION } from './changelog';

export type BetaStatus = {
  unlocked: boolean;
  member?: { email: string; name: string };
  expiresAt?: number;
  reason?: 'none' | 'revoked' | 'expired';
};
export type Invite = { code: string; link: string; state: 'available' | 'used'; usedBy: string | null; usedAt: number | null };

// web/src/boot.ts marks a production build of the web version; the desktop app's release has a version, a development run none
type Page = { mogaBeta?: boolean; top?: Page | null };
const page = ((globalThis as Page).top ?? globalThis) as Page;
/** This build asks for an invite code: the released desktop app, the web version at app.trymoga.app, or a test that turned it on. */
export const betaBuild = signal(WEB ? !!page.mogaBeta : !!shellInfo()?.version);
const forced = Storage.getItem('moga.beta')
  .then((v) => void (v === 'on' && betaBuild.set(true)))
  .catch(() => {});

export const beta = signal<BetaStatus | null>(null);
/** Asks MOGA whether this computer may use the beta (it trades an old pass in on the way). */
export const loadBeta = () =>
  op<BetaStatus>('beta', { appVersion: VERSION }).then(
    (s) => (beta.set(s), s),
    () => null,
  );
// checked on launch, then every few hours: a member revoked meanwhile is locked out without a restart
const first = Promise.all([forced, loadBeta()]);
setInterval(() => void loadBeta(), 3 * 60 * 60 * 1000);

/** The lock shows: a build that asks, and MOGA said this computer has no valid pass. */
export const locked = () => betaBuild() && beta() !== null && !beta()!.unlocked;

/** Resolves once the lock is not showing (at once in a build that does not ask). */
export async function untilUnlocked() {
  await first;
  while (locked()) await new Promise((r) => setTimeout(r, 300));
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

async function apply() {
  const v = { email: form.email().trim(), name: form.name().trim(), about: form.about().trim(), useCase: form.useCase().trim() };
  if (!v.email || !v.name || !v.about || !v.useCase) return problem.set(tr('beta.error.missing'));
  busy.set(true);
  problem.set('');
  try {
    await op('beta_apply', { ...v, contact: form.contact().trim(), links: form.links().trim(), lang: mailLang() });
    mode.set('sent');
  } catch (e) {
    problem.set(problemOf(e));
  } finally {
    busy.set(false);
  }
}

const go = (m: 'code' | 'apply') => {
  problem.set('');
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
      <If when={beta()?.reason === 'revoked'}>
        <Text class={`${BODY} text-muted-foreground`}>{tr('beta.revoked')}</Text>
      </If>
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
      <Field label={tr('beta.contact')} value={form.contact} onChange={form.contact.set} hint={tr('beta.contact_hint')} optional testID="beta-apply-contact" />
      <Field label={tr('beta.about')} value={form.about} onChange={form.about.set} hint={tr('beta.about_hint')} multiline testID="beta-apply-about" />
      <Field
        label={tr('beta.use_case')}
        value={form.useCase}
        onChange={form.useCase.set}
        hint={tr('beta.use_case_hint')}
        multiline
        testID="beta-apply-use-case"
      />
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
export function BetaLock() {
  return (
    <If when={locked()}>
      <View class="absolute inset-0 bg-surface-container-low" testID="beta-lock">
        <Scroll class="flex-1" contentClass="flex-grow items-center justify-center px-(--space-6) py-(--space-10)">
          <View class="w-full max-w-xl gap-(--space-8)">
            <View class="flex-row items-center gap-(--space-4)">
              <View class="h-16 w-16 items-center justify-center rounded-(--radius-xl) bg-primary-container">
                <LogoMark size={40} playing={() => false} tone="on-primary-container" />
              </View>
              <View class="flex-1 gap-(--space-1)">
                <Text class="text-(length:--type-title-large) leading-(--type-title-large-line) font-semibold text-foreground">
                  {mode() === 'code' ? tr('beta.title') : tr('beta.apply_title')}
                </Text>
                <Text class={`${BODY} text-muted-foreground`}>{mode() === 'code' ? tr('beta.body') : tr('beta.apply_body')}</Text>
              </View>
            </View>
            {mode() === 'code' ? <CodeForm /> : mode() === 'apply' ? <ApplyForm /> : <Sent />}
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

const day = (ms: number) => new Date(ms).toLocaleDateString(uiLocale());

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
        else={<Card title={tr('beta.locked_title')} body={betaBuild() ? tr('beta.locked_body') : tr('beta.source_body')} testID="beta-status-card" />}
      >
        <Card
          title={tr('beta.member', { name: beta()?.member?.name || beta()?.member?.email || '' })}
          body={tr('beta.member_body', { email: beta()?.member?.email ?? '', date: beta()?.expiresAt ? day(beta()!.expiresAt!) : '—' })}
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
