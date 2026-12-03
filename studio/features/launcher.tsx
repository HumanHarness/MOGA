// The start screen, on every launch (as WeftCut opens on its own): before the whole Studio with all its buttons, a calm
// page. The first time, it asks only for the language and how the window looks (light, dark or the system's, the colour it is tinted with) and
// which panels it starts with; once confirmed that is left to Settings. Then the ways in, as cards: the sample project
// (where the onboarding runs), a new project, a new project the AI makes (say what film to make and pick who makes it:
// Claude Code or Codex on the desktop, a model service on the person's own key on the web; a project is made for it and
// the Studio opens on the agent at work; files dropped, pasted or picked there come into the new project's library and
// go along with the first message, so a film can start from what the person already has), and on the desktop a
// project folder. A card's form opens under the cards, so
// the API key is asked for only when the AI is the way in. Then the projects opened lately. The web build opens on the
// same page.
import { effect, Notifications, Scroll, signal, Storage, Text, untracked, View, type JSX } from 'nsh';
import { Button as Press } from 'nsh/base';
import { Button } from '../ui/button';
import { TextField } from '../ui/field';
import { Icon, type IconName } from '../ui/icon';
import { LogoMark } from '../ui/logo';
import { op, WEB, type ChatSummary, type EngineId, type ProjectEntry } from '../api';
import {
  chat,
  chats,
  defaultEngine,
  draftSkill,
  engines,
  info,
  launching,
  openChat,
  leftProject,
  mention,
  nextEngine,
  saveSettings,
  send,
  sendingTo,
  tell,
} from '../store';
import { openSide } from '../panels';
import { Chip } from '../ui/chip';
import { ProviderSettings } from './providers';
import { goTo, openPackFile } from './projects';
import { reachable } from './beta';
import { isSample, openSample, startGuide } from './guide';
import { chooseFiles, importFiles, importPaths, refOfImport, type Imported } from './assets';
import { AppearancePick, LanguagePick, PresetPick, SeedPick } from './setup';
import { t as tr } from 'nsh/i18n';
import { here, scopeEffect, scoped, scopedComputed, scopes, type Win } from '../scope';
import { openProject, windowOf } from '../windows';
import { notify } from '../notify';

const leave = () => launching.set(false);
/** Goes into a project from the start screen. Left from a project on the desktop, the project this window works on
 * stays here and the other opens in a window of its own (every project is a window); otherwise this window moves to
 * it. The window the project is in. */
async function enter(id: string): Promise<Win> {
  const w = here();
  const stay = leftProject() && !WEB && info()?.id !== id;
  leave();
  if (stay) return openProject(id);
  if (info()?.id !== id) await goTo(id);
  return w;
}

const all = scoped<ProjectEntry[]>([]);

/** The projects the AI is answering in on this server now, however the turn was started (this window, another, MCP),
 * asked every few seconds (working_projects reads memory only); one list for every window, as they share the server. */
const workingIds = signal<string[]>([]);
/** The projects whose AI finished since the person last opened them: a green dot on the start screen until they do,
 * and their number on the Dock's or the taskbar's icon, as unread messages are. */
const doneIds = signal<string[]>([]);
effect(() => {
  const n = doneIds().length;
  if (!WEB) void Notifications.setBadge(n).catch(() => {});
});
const nameOf = (dir: string) => dir.split(/[\\/]/).filter(Boolean).pop() ?? dir;
setInterval(() => {
  const s = untracked(scopes)[0];
  if (!s) return;
  void op<{ id: string; dir: string }[]>('working_projects', {}, s).then(
    (l) => {
      const ids = l.map((p) => p.id);
      const was = untracked(workingIds);
      if (ids.join() === was.join()) return;
      // a project the AI just finished in: a green dot, and the system's notification while MOGA is not in front (a
      // project open in a window gets the conversation's own notification instead)
      const ended = was.filter((id) => !ids.includes(id));
      const dirs = new Map(untracked(lastDirs).map((p) => [p.id, p.dir]));
      for (const id of ended) {
        doneIds.update((d) => (d.includes(id) ? d : [...d, id]));
        if (!windowOf(id)) void notify('replyDone', { id: `project:${id}`, title: tr('launcher.done_title', { name: nameOf(dirs.get(id) ?? id) }), body: '' });
      }
      lastDirs.set([...l, ...untracked(lastDirs).filter((p) => !ids.includes(p.id))]);
      workingIds.set(ids);
    },
    () => {},
  );
}, 3000);
const lastDirs = signal<{ id: string; dir: string }[]>([]);
// a project a window is on is seen: its green dot goes
scopeEffect(() => {
  const id = info()?.id;
  if (!launching() && id && doneIds().includes(id)) doneIds.update((d) => d.filter((x) => x !== id));
});
/** Whether the AI is at work for this window: in its project, or on its start screen in any project. */
export const aiWorking = scopedComputed(() =>
  launching() ? workingIds().length > 0 : workingIds().includes(info()?.id ?? '') || chat()?.messages.at(-1)?.status === 'running',
);
// a turn started outside this window (another window, MCP) shows here once the server says the project is at work:
// the conversations are read again, and the one open is followed when it is the one answering
scopeEffect(() => {
  const id = info()?.id;
  if (launching() || !id || !workingIds().includes(id) || untracked(() => chat()?.messages.at(-1)?.status === 'running')) return;
  const w = here();
  void op<ChatSummary[]>('list_chats', {}, w).then(
    (list) =>
      w.run(() => {
        chats.set(list);
        const open = chat();
        if (open && list.some((c) => c.id === open.id && c.status === 'running')) void openChat(open.id);
      }),
    () => {},
  );
});
const asking = scoped<'new' | 'open' | 'ai' | null>(null);
const text = scoped('');
const problem = scoped('');
const everything = scoped(false);
const firstTime = signal(false);
void Storage.getItem('moga.onboarded')
  .catch(() => '1')
  .then((v) => firstTime.set(!v));

/** The look and the layout were confirmed once: the start screen leaves them to Settings from then on. */
const setUp = signal(true);
void Storage.getItem('moga.setup')
  .catch(() => 'done')
  .then((v) => setUp.set(v === 'done'));
const confirmSetup = () => {
  setUp.set(true);
  void Storage.setItem('moga.setup', 'done');
};

const ago = (iso: string) => {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (!Number.isFinite(s)) return '';
  if (s < 60) return tr('time.just_now');
  if (s < 3600) return tr('time.minutes_ago', { n: Math.floor(s / 60) });
  if (s < 86400) return tr('time.hours_ago', { n: Math.floor(s / 3600) });
  return tr('time.days_ago', { n: Math.floor(s / 86400) });
};

function Way(props: { id: string; icon: IconName; title: string; body: string; strong?: boolean; open?: boolean; badge?: string; onPress: () => void }) {
  return (
    <Press
      onPress={props.onPress}
      selected={props.open}
      class={`flex-1 gap-(--space-3) rounded-(--radius-xl) p-(--space-4) ${props.strong ? 'bg-primary-container hover:bg-primary-container/85' : 'bg-surface-container hover:bg-surface-container-highest selected:bg-surface-container-highest'}`}
      accessibilityLabel={`${props.title}：${props.body}`}
      testID={`launch-${props.id}`}
    >
      <View class="flex-row items-center justify-between">
        <View class={`h-10 w-10 items-center justify-center rounded-(--radius-full) ${props.strong ? 'bg-primary' : 'bg-secondary-container'}`}>
          <Icon name={props.icon} size={20} tone={props.strong ? 'primary-foreground' : 'on-secondary-container'} />
        </View>
        {props.badge ? (
          <View class="rounded-(--radius-full) bg-tertiary-container px-(--space-2) py-(--space-1)">
            <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-medium text-on-tertiary-container">{props.badge}</Text>
          </View>
        ) : null}
      </View>
      <View class="gap-(--space-1)">
        <Text
          class={`text-(length:--type-title-medium) leading-(--type-title-medium-line) font-medium ${props.strong ? 'text-on-primary-container' : 'text-foreground'}`}
        >
          {props.title}
        </Text>
        <Text
          class={`text-(length:--type-body-small) leading-(--type-body-small-line) ${props.strong ? 'text-on-primary-container' : 'text-muted-foreground'}`}
        >
          {props.body}
        </Text>
      </View>
    </Press>
  );
}

function Recent(props: { p: ProjectEntry }) {
  const p = props.p;
  const busy = () => workingIds().includes(p.id);
  const done = () => !busy() && doneIds().includes(p.id);
  const here = () => info()?.id === p.id;
  return (
    <Press
      onPress={() => {
        if (p.missing) return;
        void enter(p.id);
      }}
      disabled={p.missing}
      class="flex-row items-center gap-(--space-3) rounded-(--radius-lg) px-(--space-3) py-(--space-2) hover:bg-surface-container-highest"
      accessibilityLabel={
        busy() || done()
          ? `${tr('launcher.open_project', { name: p.name })}，${tr(busy() ? 'launcher.working' : 'launcher.done')}`
          : tr('launcher.open_project', { name: p.name })
      }
      testID={`launch-project-${p.id}`}
    >
      <View class="h-8 w-8 items-center justify-center rounded-(--radius) bg-surface-container-high">
        <Icon name={isSample(p.name) ? 'clapperboard' : 'folder'} size={16} tone="muted-foreground" />
      </View>
      <View class="flex-1 gap-(--space-1)">
        <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground line-clamp-1">{p.name}</Text>
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground line-clamp-1">
          {p.missing ? tr('launcher.missing', { dir: p.dir }) : p.dir}
        </Text>
      </View>
      {busy() || done() ? (
        // a small dot: the AI at work (the ink's colour), or done since the project was last opened (green)
        <View class="flex-row items-center gap-(--space-2)" testID={`launch-${busy() ? 'working' : 'done'}-${p.id}`}>
          <View class={`h-2 w-2 rounded-(--radius-full) ${busy() ? 'bg-foreground' : 'bg-good-strong'}`} />
          <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
            {tr(busy() ? 'launcher.working' : 'launcher.done')}
          </Text>
        </View>
      ) : (
        <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
          {here() ? tr('launcher.last_opened') : ago(p.openedAt)}
        </Text>
      )}
    </Press>
  );
}

function Section(props: { title: string; body?: string; children?: JSX.Element }) {
  return (
    <View class="gap-(--space-2)">
      <View class="gap-(--space-1) px-(--space-1)">
        <Text class="text-(length:--type-title-small) leading-(--type-title-small-line) font-medium text-foreground">{props.title}</Text>
        {props.body ? <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{props.body}</Text> : null}
      </View>
      {props.children}
    </View>
  );
}

/** A name for a project from what it is about: its first words, without what a folder name cannot hold. */
const nameFrom = (t: string) =>
  t
    .replace(/[\\/:*?"<>|\n\r\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 18)
    .trim() || tr('launcher.untitled');

const wish = scoped('');
const who = scoped<EngineId | null>(null);
const starting = scoped(false);
const keying = scoped(false);
/** Picking another AI than the one already set up. */
const changing = scoped(false);
/** Files to start from, held until the project they go into is made: their bytes (dropped on the web, pasted, picked),
 * or where they are on this computer (dropped on the desktop). */
type Held = { name: string; file?: File | null; uri?: string };
const held = scoped<Held[]>([]);
const holdOver = scoped(false);
const nameOfUri = (u: string) =>
  decodeURIComponent(u.replace(/^file:\/\//, ''))
    .split('/')
    .pop() ?? u;
function hold(files: { name: string; file: File | null }[], uris: string[]) {
  const more: Held[] = [...files.map((f) => ({ name: f.name, file: f.file })), ...uris.map((u) => ({ name: nameOfUri(u), uri: u }))];
  if (more.length) held.set([...held(), ...more]);
}
/** Brings the held files into the project open now, each going along with the first message. */
async function bringHeld(list: Held[]) {
  const w = here();
  const files = list.flatMap((h) => (h.uri ? [] : [{ name: h.name, file: h.file ?? null }]));
  const uris = list.flatMap((h) => (h.uri ? [h.uri] : []));
  const got: Imported[] = [...(files.length ? await importFiles(files) : []), ...(uris.length ? await w.run(() => importPaths(uris)) : [])];
  w.run(() => {
    for (const x of got) {
      if (x.kind === 'skill') draftSkill.set(x.name);
      else {
        const ref = refOfImport(x);
        if (ref) mention(ref);
      }
    }
  });
  return got;
}

/** The files held, each a chip that lets go of it, and the way to pick more. */
function HeldFiles() {
  return (
    <View class="flex-row flex-wrap items-center gap-(--space-2)" testID="launch-files">
      {held().map((h, i) => (
        <Chip label={h.name} icon="folder-input" size="sm" onRemove={() => held.set(held().filter((_, j) => j !== i))} testID={`launch-file-${i}`} />
      ))}
      <Button
        label={tr('launcher.add_files')}
        icon="folder-open"
        variant="text"
        size="sm"
        onPress={() => {
          const w = here();
          void chooseFiles().then((f) => w.run(() => hold(f, [])));
        }}
        testID="launch-add-files"
      />
    </View>
  );
}

/** Say what to make, pick who makes it: a new project for it, and the Studio opens on the agent making it. */
function Ask() {
  const ready = () => engines().filter((e) => e.ok);
  // on the web nothing answers before a key is in: the place for it is open from the start
  const keyNeeded = () => WEB && !ready().length;
  // an AI picked before that still answers: it is the one, and the choice folds away
  const chosen = () => (changing() ? null : (ready().find((e) => e.id === defaultEngine()) ?? null));
  const to = () => (ready().some((e) => e.id === who()) ? who() : (sendingTo() ?? ready()[0]?.id ?? null));
  const go = async () => {
    const files = held();
    // files alone are enough to start from: the agent is asked to make a film of them
    const text = wish().trim() || (files.length ? tr('launcher.files_wish') : '');
    const engine = to();
    if (!text || !engine || starting()) return;
    starting.set(true);
    const w = here();
    // named by what it is about, else by the first file
    const name = wish().trim() ? nameFrom(text) : nameFrom(files[0]!.name.replace(/\.[^.]+$/, ''));
    try {
      let p: ProjectEntry | null = null;
      for (let k = 1; !p && k <= 5; k++)
        p = await op<ProjectEntry>('new_project', { name: k === 1 ? name : `${name} ${k}` }).catch((e) => {
          if (k === 5) throw e;
          return null;
        });
      w.run(() => {
        saveSettings({ engine: engine });
        changing.set(false);
        wish.set('');
        held.set([]);
      });
      const to = await w.run(() => enter(p!.id));
      await to.run(async () => {
        openSide('chat');
        // the project is made: the files go into its library first, and along with the message as references
        if (files.length) await bringHeld(files);
        nextEngine.set(engine);
        return send(text);
      });
    } catch (e) {
      w.run(() => tell((e as Error).message));
    } finally {
      w.run(() => starting.set(false));
    }
  };
  return (
    <View
      class={`gap-(--space-3) rounded-(--radius-xl) p-(--space-4) ${holdOver() ? 'bg-primary-container' : 'bg-surface-container'}`}
      onFileDragEnter={() => holdOver.set(true)}
      onFileDragLeave={() => holdOver.set(false)}
      onFileDrop={(e) => {
        holdOver.set(false);
        hold(e.files, e.files.length ? [] : e.uris);
      }}
      testID="launch-ask"
    >
      <TextField
        value={wish()}
        onChange={wish.set}
        multiline
        label={tr('launcher.wish')}
        placeholder={tr('launcher.wish_placeholder')}
        onPaste={(e) =>
          hold(
            e.files.map((f) => ({ name: f.name, file: f })),
            e.uris,
          )
        }
        testID="launch-ask-text"
      />
      <HeldFiles />
      <View class="flex-row flex-wrap items-center gap-(--space-2)">
        <Text class="text-(length:--type-label-large) leading-(--type-label-large-line) text-muted-foreground">{tr('launcher.hand_to')}</Text>
        <If
          when={!chosen()}
          else={
            <>
              <Text class="text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-foreground" testID="launch-ai-chosen">
                {chosen()?.label ?? ''}
              </Text>
              <Button variant="text" size="sm" label={tr('launcher.change_ai')} onPress={() => changing.set(true)} testID="launch-ai-change" />
            </>
          }
        >
          {ready().map((e) => (
            <Chip label={e.label} selected={to() === e.id} onPress={() => who.set(e.id)} testID={`launch-engine-${e.id}`} />
          ))}
          <If when={!ready().length}>
            <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
              {WEB ? tr('launcher.need_key_web') : tr('launcher.need_agent')}
            </Text>
          </If>
          <If when={!keyNeeded()}>
            <Chip
              label={keying() ? tr('launcher.key_hide') : ready().length ? tr('launcher.key_use') : tr('launcher.key_fill')}
              onPress={() => keying.set(!keying())}
              testID="launch-key"
            />
          </If>
        </If>
        <View class="flex-1" />
        <Button
          label={starting() ? tr('launcher.starting') : tr('launcher.start')}
          icon="sparkles"
          disabled={starting() || (!wish().trim() && !held().length) || !to()}
          onPress={() => void go()}
          testID="launch-ask-go"
        />
      </View>
      <If when={!chosen() && (keying() || keyNeeded())}>
        <ProviderSettings />
      </If>
      <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('launcher.start_note')}</Text>
    </View>
  );
}

function Page() {
  effect(() => {
    const set = all.set;
    // asked again once MOGA answers, when it was started only after the app (the beta lock asked for `moga serve`)
    if (launching() && reachable() !== false) void op<ProjectEntry[]>('list_projects').then(set, () => set([]));
  });
  const go = async () => {
    const v = text().trim();
    if (!v) return;
    const w = here();
    try {
      const p = asking() === 'new' ? await op<ProjectEntry>('new_project', { name: v }) : await op<ProjectEntry>('open_project', { dir: v });
      await w.run(() => {
        asking.set(null);
        text.set('');
        problem.set('');
        return enter(p.id);
      });
    } catch (e) {
      w.run(() => problem.set((e as Error).message));
    }
  };
  const ask = (a: 'new' | 'open' | 'ai') => {
    problem.set('');
    text.set('');
    asking.set(asking() === a ? null : a);
  };
  const sample = async () => {
    leave();
    const w = here();
    if (isSample(info()?.name) || (await openSample())) w.run(() => startGuide());
  };
  const shown = () => (everything() ? all() : all().slice(0, 4));
  return (
    <Scroll class="flex-1" contentClass="flex-grow items-center justify-center px-(--space-6) py-(--space-10)" testID="launcher-scroll">
      <View class="w-full max-w-3xl gap-(--space-8)">
        {/* left from a project: the way back to it, where the eye starts */}
        <If when={leftProject() && info()}>
          <View class="flex-row">
            <Button variant="outlined" icon="chevron-left" label={tr('launcher.back', { name: info()!.name })} onPress={leave} testID="launch-back" />
          </View>
        </If>
        <View class="flex-row items-center gap-(--space-4)">
          <View class="h-16 w-16 items-center justify-center rounded-(--radius-xl) bg-primary-container">
            <LogoMark size={40} playing={() => false} tone="on-primary-container" />
          </View>
          <View class="flex-1 gap-(--space-1)">
            <Text class="text-(length:--type-title-large) leading-(--type-title-large-line) font-semibold text-foreground">MOGA</Text>
            <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">{tr('launcher.tagline')}</Text>
          </View>
        </View>

        {/* asked until confirmed once, before anything else; after that the look and the panels are in Settings */}
        <If when={!setUp()}>
          <Section title={tr('launcher.look')} body={tr('launcher.look_body')}>
            <View class="gap-(--space-4) rounded-(--radius-xl) bg-surface-container p-(--space-4)" testID="launch-look">
              <View class="flex-row items-center gap-(--space-3)">
                <Text class="flex-1 text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-foreground">
                  {tr('settings.ui_lang')}
                </Text>
                <LanguagePick testID="launch-lang" />
              </View>
              <View class="flex-row items-center gap-(--space-3)">
                <Text class="flex-1 text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-foreground">{tr('settings.mode')}</Text>
                <AppearancePick />
              </View>
              <View class="gap-(--space-2)">
                <Text class="text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-foreground">{tr('settings.seed')}</Text>
                <SeedPick />
              </View>
              <View class="gap-(--space-2)">
                <Text class="text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-foreground">
                  {tr('settings.section.panels')}
                </Text>
                <PresetPick />
              </View>
              <View class="flex-row justify-end">
                <Button label={tr('launcher.look_done')} icon="check" onPress={confirmSetup} testID="launch-look-done" />
              </View>
            </View>
          </Section>
        </If>

        <If when={setUp()}>
          <View class="gap-(--space-3)">
            <View class="flex-row gap-(--space-3)">
              <Way
                id="sample"
                icon="clapperboard"
                title={tr('guide.open_sample')}
                body={tr('launcher.sample_body')}
                strong
                badge={firstTime() ? tr('launcher.first_time') : undefined}
                onPress={() => void sample()}
              />
              <Way id="new" icon="folder-plus" title={tr('projects.new')} body={tr('launcher.new_body')} open={asking() === 'new'} onPress={() => ask('new')} />
              <Way
                id="ai"
                icon="sparkles"
                title={tr('launcher.ai_new')}
                body={tr('launcher.ai_start_body')}
                open={asking() === 'ai'}
                onPress={() => ask('ai')}
              />
              {/* the web version has no folders of the person's to open: a project comes in as its .moga file */}
              {WEB ? (
                <Way
                  id="pack"
                  icon="box"
                  title={tr('launcher.pack')}
                  body={tr('launcher.pack_body')}
                  onPress={() => {
                    const w = here();
                    void openPackFile().then((done) => done && w.run(leave));
                  }}
                />
              ) : (
                <Way
                  id="open"
                  icon="folder-input"
                  title={tr('launcher.open')}
                  body={tr('launcher.open_body')}
                  open={asking() === 'open'}
                  onPress={() => ask('open')}
                />
              )}
            </View>
            <If when={asking() === 'ai'}>
              <Ask />
            </If>
            <If when={asking() === 'new' || asking() === 'open'}>
              <View class="gap-(--space-1) rounded-(--radius-xl) bg-surface-container p-(--space-3)">
                <View class="flex-row items-center gap-(--space-2)">
                  <View class="flex-1">
                    <TextField
                      value={text()}
                      onChange={text.set}
                      onSubmit={() => void go()}
                      autoFocus
                      label={asking() === 'new' ? tr('launcher.name') : tr('launcher.folder')}
                      placeholder={asking() === 'new' ? tr('launcher.name_hint') : tr('launcher.folder_hint')}
                      testID="launch-field"
                    />
                  </View>
                  <Button label={asking() === 'new' ? tr('launcher.create') : tr('launcher.go_open')} onPress={() => void go()} testID="launch-go" />
                </View>
                {/* a project can also come as one .moga file */}
                <If when={asking() === 'open'}>
                  <View class="flex-row">
                    <Button
                      variant="text"
                      size="sm"
                      icon="box"
                      label={tr('launcher.pack')}
                      // on the desktop it opens in a window of its own; this one stays on the start screen
                      onPress={() => void openPackFile()}
                      testID="launch-pack"
                    />
                  </View>
                </If>
                <If when={problem()}>
                  <Text class="px-(--space-1) text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive">{problem()}</Text>
                </If>
              </View>
            </If>
          </View>

          <If when={all().length > 0}>
            <Section title={tr('launcher.recent')}>
              <View class="gap-(--space-1)" testID="launch-recent">
                {shown().map((p) => (
                  <Recent p={p} />
                ))}
                <If when={all().length > 4}>
                  <View class="flex-row">
                    <Button
                      variant="text"
                      size="sm"
                      label={everything() ? tr('launcher.less') : tr('launcher.all', { n: all().length })}
                      onPress={() => everything.set(!everything())}
                      testID="launch-all"
                    />
                  </View>
                </If>
              </View>
            </Section>
          </If>
        </If>
      </View>
    </Scroll>
  );
}

/** Over the whole window while it is the start screen. */
export function Launcher() {
  return (
    <If when={launching()}>
      <View class="absolute inset-0 bg-surface-container-low" testID="launcher">
        <Page />
      </View>
    </If>
  );
}
