// The start screen, on every launch (as WeftCut opens on its own): before the whole Studio with all its buttons, a calm
// page with three ways in (a new project, a project folder, the sample project, where the onboarding runs) and the
// projects opened lately (on the web, no project folder: there are none of the person's to open). How the window looks (light, dark or the system's) and which panels it starts with are chosen
// here too, and can be changed later in Settings. The web build opens on the same page.
import { effect, Scroll, signal, Storage, Text, View, type JSX } from 'nsh';
import { Button as Press } from 'nsh/base';
import { Button } from '../ui/button';
import { TextField } from '../ui/field';
import { Icon, type IconName } from '../ui/icon';
import { LogoMark } from '../ui/logo';
import { op, WEB, type ProjectEntry } from '../api';
import { info, launching } from '../store';
import { goTo } from './projects';
import { openSample, SAMPLE_NAME, startGuide } from './guide';
import { AppearancePick, PresetPick } from './setup';

const leave = () => launching.set(false);

const all = signal<ProjectEntry[]>([]);
const asking = signal<'new' | 'open' | null>(null);
const text = signal('');
const problem = signal('');
const everything = signal(false);
const firstTime = signal(false);
void Storage.getItem('moga.onboarded')
  .catch(() => '1')
  .then((v) => firstTime.set(!v));

const ago = (iso: string) => {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (!Number.isFinite(s)) return '';
  if (s < 60) return '刚刚';
  if (s < 3600) return `${Math.floor(s / 60)} 分钟前`;
  if (s < 86400) return `${Math.floor(s / 3600)} 小时前`;
  return `${Math.floor(s / 86400)} 天前`;
};

function Way(props: { id: string; icon: IconName; title: string; body: string; strong?: boolean; badge?: string; onPress: () => void }) {
  return (
    <Press
      onPress={props.onPress}
      class={`flex-1 gap-(--space-3) rounded-(--radius-xl) p-(--space-4) ${props.strong ? 'bg-primary-container hover:bg-primary-container/85' : 'bg-surface-container hover:bg-surface-container-highest'}`}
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
  const here = () => info()?.id === p.id;
  return (
    <Press
      onPress={() => {
        if (p.missing) return;
        leave();
        if (!here()) void goTo(p.id);
      }}
      disabled={p.missing}
      class="flex-row items-center gap-(--space-3) rounded-(--radius-lg) px-(--space-3) py-(--space-2) hover:bg-surface-container-highest"
      accessibilityLabel={`打开工程 ${p.name}`}
      testID={`launch-project-${p.id}`}
    >
      <View class="h-8 w-8 items-center justify-center rounded-(--radius) bg-surface-container-high">
        <Icon name={p.name === SAMPLE_NAME ? 'clapperboard' : 'folder'} size={16} tone="muted-foreground" />
      </View>
      <View class="flex-1 gap-(--space-1)">
        <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground line-clamp-1">{p.name}</Text>
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground line-clamp-1">
          {p.missing ? `文件夹不见了：${p.dir}` : p.dir}
        </Text>
      </View>
      <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
        {here() ? '上次打开的' : ago(p.openedAt)}
      </Text>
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

function Page() {
  effect(() => {
    if (launching()) void op<ProjectEntry[]>('list_projects').then(all.set, () => all.set([]));
  });
  const go = async () => {
    const v = text().trim();
    if (!v) return;
    try {
      const p = asking() === 'new' ? await op<ProjectEntry>('new_project', { name: v }) : await op<ProjectEntry>('open_project', { dir: v });
      asking.set(null);
      text.set('');
      problem.set('');
      leave();
      await goTo(p.id);
    } catch (e) {
      problem.set((e as Error).message);
    }
  };
  const ask = (a: 'new' | 'open') => {
    problem.set('');
    text.set('');
    asking.set(asking() === a ? null : a);
  };
  const sample = async () => {
    leave();
    if (info()?.name === SAMPLE_NAME || (await openSample())) startGuide();
  };
  const shown = () => (everything() ? all() : all().slice(0, 4));
  return (
    <Scroll class="flex-1" contentClass="flex-grow items-center justify-center px-(--space-6) py-(--space-10)" testID="launcher-scroll">
      <View class="w-full max-w-3xl gap-(--space-8)">
        <View class="flex-row items-center gap-(--space-4)">
          <View class="h-16 w-16 items-center justify-center rounded-(--radius-xl) bg-primary-container">
            <LogoMark size={40} playing={() => false} tone="on-primary-container" />
          </View>
          <View class="flex-1 gap-(--space-1)">
            <Text class="text-(length:--type-title-large) leading-(--type-title-large-line) font-semibold text-foreground">MOGA</Text>
            <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">
              和 AI 说一句话，做出一支片子。先选一个工程开始。
            </Text>
          </View>
        </View>

        <View class="gap-(--space-3)">
          <View class="flex-row gap-(--space-3)">
            <Way
              id="sample"
              icon="clapperboard"
              title="打开样例工程"
              body="MOGA 自己的宣传片。跟着新手引导做 6 个小任务，几分钟上手。"
              strong
              badge={firstTime() ? '第一次用，从这里开始' : undefined}
              onPress={() => void sample()}
            />
            <Way id="new" icon="folder-plus" title="新建工程" body="起个名字，从空白开始。" onPress={() => ask('new')} />
            {/* the web version has no folders of the person's to open */}
            {WEB ? null : <Way id="open" icon="folder-input" title="打开工程" body="已有的工程文件夹（里面有 moga.json）。" onPress={() => ask('open')} />}
          </View>
          <If when={asking()}>
            <View class="gap-(--space-1) rounded-(--radius-xl) bg-surface-container p-(--space-3)">
              <View class="flex-row items-center gap-(--space-2)">
                <View class="flex-1">
                  <TextField
                    value={text()}
                    onChange={text.set}
                    onSubmit={() => void go()}
                    autoFocus
                    label={asking() === 'new' ? '工程名' : '工程文件夹'}
                    placeholder={asking() === 'new' ? '比如：新品发布 15 秒' : '有 moga.json 的文件夹的路径'}
                    testID="launch-field"
                  />
                </View>
                <Button label={asking() === 'new' ? '新建' : '打开'} onPress={() => void go()} testID="launch-go" />
              </View>
              <If when={problem()}>
                <Text class="px-(--space-1) text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive">{problem()}</Text>
              </If>
            </View>
          </If>
        </View>

        <If when={all().length > 0}>
          <Section title="最近的工程">
            <View class="gap-(--space-1)" testID="launch-recent">
              {shown().map((p) => (
                <Recent p={p} />
              ))}
              <If when={all().length > 4}>
                <View class="flex-row">
                  <Button
                    variant="text"
                    size="sm"
                    label={everything() ? '收起' : `全部 ${all().length} 个`}
                    onPress={() => everything.set(!everything())}
                    testID="launch-all"
                  />
                </View>
              </If>
            </View>
          </Section>
        </If>

        <Section title="外观与布局" body="现在选好，以后在设置里也能改。">
          <View class="gap-(--space-4) rounded-(--radius-xl) bg-surface-container p-(--space-4)">
            <View class="flex-row items-center gap-(--space-3)">
              <Text class="flex-1 text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-foreground">明暗</Text>
              <AppearancePick />
            </View>
            <View class="gap-(--space-2)">
              <Text class="text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-foreground">面板</Text>
              <PresetPick />
            </View>
          </View>
        </Section>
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
