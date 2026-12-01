// Settings: what a person sets once and then forgets, kept off the working panels. A screen of its own over the panels
// (they stay as they were behind it): its sections down the left, the chosen one's page on the right. Appearance and
// the colour scheme, the language the preview shows, the agent new conversations start with, shortcuts, rating
// dimensions, project folders and the server, and which panels exist (MOGA's own and the project's plugins).
import { effect, keymap, Scroll, signal, Storage, Text, View, type JSX } from 'nsh';
import { Segmented } from '../ui/tabs';
import { Picker } from '../ui/select';
import { BrandIcon, engineBrand, type Brand } from '../ui/brand';
import { TextField } from '../ui/field';
import { Chip } from '../ui/chip';
import { Icon, type IconName } from '../ui/icon';
import { Button, IconButton } from '../ui/button';
import { startGuide } from './guide';
import { spot } from '../ui/spot';
import { op, server, DEFAULT_SERVER } from '../api';
import {
  afterSaying,
  defaultEngine,
  dimensions,
  engines,
  info,
  lang,
  loadProject,
  mode,
  refresh,
  saveSettings,
  scheme,
  setAfterSaying,
  type AfterSaying,
} from '../store';
import themes from '../themes.json';
import { panels, subs, toggleSub } from '../panels';
import { Button as Press } from 'nsh/base';
import { ACTIONS, custom, keysOf, setKeys, shown, type Action } from '../shortcuts';
import { UpdateRow } from './update';
import { AFTER } from './feedback';
import { AppearancePick, PresetPick } from './setup';
import { ProviderSettings } from './providers';

/** One shortcut: what it does and its keys; pressing the keys lets the person type others. */
function KeyRow(props: { a: Action; editing: boolean; onEdit: (on: boolean) => void }) {
  const typed = signal('');
  const problem = signal<string | null>(null);
  const mine = () => custom()[props.a.id] !== undefined;
  return (
    <View class="gap-(--space-1)" testID={`key-${props.a.id}`}>
      <View class="h-10 flex-row items-center gap-(--space-3)">
        <Text class="flex-1 text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{props.a.label}</Text>
        {props.editing ? (
          <View class="w-40">
            <TextField
              value={typed()}
              onChange={(v) => {
                typed.set(v);
                problem.set(null);
              }}
              onSubmit={() => {
                const why = setKeys(props.a.id, typed());
                problem.set(why);
                if (!why) props.onEdit(false);
              }}
              autoFocus
              label={`${props.a.label} 的快捷键`}
              placeholder={keysOf(props.a)}
              testID={`key-input-${props.a.id}`}
            />
          </View>
        ) : (
          <Press
            onPress={() => {
              typed.set('');
              props.onEdit(true);
            }}
            accessibilityLabel={`改 ${props.a.label} 的快捷键，现在是 ${shown(keysOf(props.a)) ?? keysOf(props.a)}`}
            class="h-8 min-w-12 items-center justify-center rounded-(--radius-sm) bg-muted px-(--space-3) hover:bg-accent"
            testID={`key-edit-${props.a.id}`}
          >
            <Text class="tabular-nums text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-foreground">
              {shown(keysOf(props.a)) ?? keysOf(props.a)}
            </Text>
          </Press>
        )}
        {mine() ? <IconButton icon="undo-2" label={`${props.a.label} 恢复默认`} size="sm" onPress={() => setKeys(props.a.id, '')} /> : <View class="w-8" />}
      </View>
      {problem() ? <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive">{problem()}</Text> : null}
    </View>
  );
}

/** How each agent is reached: a subscription one signs in to, or an API key (and whose, when it is not the agent's maker). */
const HOW: Record<string, { via?: Brand; ok: string; missing: string }> = {
  api: { ok: 'API key · 你自己的模型服务', missing: 'API key · 在上面选一家模型服务，填上 key' },
  claude: { ok: '订阅 · 用你的 Claude Code 登录', missing: '订阅 · 装好 Claude Code，运行一次 claude 登录' },
  codex: { ok: '订阅 · 用你的 Codex 登录', missing: '订阅 · 装好 Codex，运行 codex login' },
  deepseek: { via: 'opencode', ok: 'API key · OpenCode Go', missing: 'API key · 设置 OPENCODE_GO_API_KEY' },
};

function Row(props: { title: string; body?: string; children?: JSX.Element }) {
  return (
    <View class="gap-(--space-3) rounded-(--radius-lg) bg-card p-(--space-5)">
      <View class="gap-(--space-1)">
        <Text class="text-(length:--type-title-small) leading-(--type-title-small-line) font-medium text-foreground">{props.title}</Text>
        {props.body ? <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{props.body}</Text> : null}
      </View>
      {props.children}
    </View>
  );
}

/** Folders kept in sync between computers (or shared): projects in them list in 工程 without opening them first. */
const indexed = signal<string[]>([]);
const loadIndexed = () => op<string[]>('indexed_folders').then(indexed.set, () => indexed.set([]));
function Folders() {
  const draft = signal('');
  const problem = signal('');
  void loadIndexed();
  const add = async () => {
    const d = draft().trim();
    if (!d) return;
    try {
      indexed.set(await op<string[]>('index_folder', { dir: d }));
      draft.set('');
      problem.set('');
    } catch (e) {
      problem.set((e as Error).message);
    }
  };
  return (
    <View class="gap-(--space-2)">
      {indexed().map((f) => (
        <View class="flex-row items-center gap-(--space-3)">
          <Icon name="folder" size={16} tone="muted-foreground" />
          <Text class="flex-1 truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-foreground">{f}</Text>
          <IconButton
            icon="x"
            label={`不再索引 ${f}`}
            size="sm"
            onPress={async () => indexed.set(await op<string[]>('index_folder', { dir: f, remove: true }))}
            testID={`unindex-${f}`}
          />
        </View>
      ))}
      <TextField
        value={draft()}
        onChange={draft.set}
        onSubmit={() => void add()}
        icon="folder-plus"
        label="要索引的文件夹"
        placeholder="文件夹的路径，比如 ~/Dropbox/MOGA，回车添加"
        testID="settings-folder"
      />
      <If when={problem()}>
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive">{problem()}</Text>
      </If>
    </View>
  );
}

/** Whether Settings is showing, over the panels. */
export const settingsOpen = signal(false);
type Section = 'appearance' | 'general' | 'agent' | 'keys' | 'rating' | 'projects' | 'panels';
const SECTIONS: { id: Section; title: string; icon: IconName }[] = [
  { id: 'appearance', title: '外观', icon: 'palette' },
  { id: 'general', title: '通用', icon: 'sliders-horizontal' },
  { id: 'agent', title: 'Agent', icon: 'bot' },
  { id: 'keys', title: '快捷键', icon: 'keyboard' },
  { id: 'rating', title: '评价维度', icon: 'star' },
  { id: 'projects', title: '工程与服务器', icon: 'server' },
  { id: 'panels', title: '面板', icon: 'panels-top-left' },
];
export const section = signal<Section>('appearance');

const SEEDS: { id: string; title: string }[] = [
  { id: 'classic-blue', title: '经典蓝' },
  { id: 'mist-purple', title: '雾紫' },
  { id: 'forest-green', title: '森林绿' },
  { id: 'warm-amber', title: '暖琥珀' },
];
const VARIANTS: { value: string; label: string }[] = [
  { value: 'tonal-spot', label: '柔和' },
  { value: 'vibrant', label: '鲜艳' },
  { value: 'fidelity', label: '还原' },
];
const SCHEMES = themes.schemes as Record<string, { light: Record<string, string>; dark: Record<string, string> }>;

/** A seed colour to pick: its primary over its container in the variant chosen, one hue told apart by lightness. */
function Swatch(props: { seed: string; title: string }) {
  const variant = () => scheme().split('/')[1] ?? 'tonal-spot';
  const id = () => `${props.seed}/${variant()}`;
  const c = () => SCHEMES[id()]![mode()];
  const on = () => scheme().startsWith(props.seed + '/');
  return (
    <Press
      onPress={() => saveSettings({ scheme: id() })}
      selected={on()}
      accessibilityLabel={`主题色 ${props.title}`}
      class={`group items-center gap-(--space-2) rounded-(--radius-lg) p-(--space-3) hover:bg-accent ${on() ? 'bg-secondary-container' : ''}`}
      testID={`scheme-${props.seed}`}
    >
      <View class="h-14 w-14 overflow-hidden rounded-(--radius-full)" style={{ backgroundColor: c()['primary-container'] }}>
        <View class="flex-1" style={{ backgroundColor: c()['primary'] }} />
        <View class="flex-1" style={{ backgroundColor: c()['primary-container'] }} />
      </View>
      <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-foreground">{props.title}</Text>
    </Press>
  );
}

function Page(props: { id: Section }) {
  const address = signal(server());
  const dimension = signal('');
  const editingKey = signal<string | null>(null);
  switch (props.id) {
    case 'appearance':
      return (
        <>
          <Row title="明暗" body="跟随系统时，系统切换深浅色，MOGA 跟着变。">
            <AppearancePick />
          </Row>
          <Row title="主题色" body="M3 Expressive 的配色：选一个颜色，整套颜色（面板、按钮、强调色）都从它生成。">
            <View class="flex-row flex-wrap gap-(--space-2)">
              {SEEDS.map((x) => (
                <Swatch seed={x.id} title={x.title} />
              ))}
            </View>
          </Row>
          <Row title="配色方式" body="同一个颜色的几种浓淡：柔和最安静，鲜艳更饱和，还原最贴近原色。">
            <Segmented
              value={scheme().split('/')[1] ?? 'tonal-spot'}
              onChange={(v) => saveSettings({ scheme: `${scheme().split('/')[0]}/${v}` })}
              items={VARIANTS}
            />
          </Row>
        </>
      );
    case 'general':
      return (
        <>
          <Row title="预览语言" body="画面里的文字用哪种语言显示。翻译在工程的 locales/ 里。">
            <Picker
              items={[{ value: '', title: '源语言' }, ...(info()?.langs ?? []).map((l) => ({ value: l, title: l }))]}
              value={lang() ?? ''}
              onChange={(v) => saveSettings({ lang: v || null })}
              label="预览语言"
              outlined
              testID="settings-lang"
            />
          </Row>
          <Row title="批注发表后" body="批注栏「发表」按钮默认做什么；按钮右边的箭头可以临时换一种。">
            <Picker
              items={(Object.keys(AFTER) as AfterSaying[]).map((k) => ({ value: k, title: AFTER[k].title }))}
              value={afterSaying()}
              onChange={(v) => setAfterSaying(v as AfterSaying)}
              label="批注发表后"
              outlined
              testID="settings-after"
            />
          </Row>
          <Row title="新手引导" body="6 个小任务：指针先在真的界面上做一遍，再你自己来。">
            <Button
              label="开始"
              icon="mouse-pointer-click"
              variant="tonal"
              size="sm"
              onPress={() => {
                settingsOpen.set(false);
                startGuide();
              }}
              testID="settings-guide"
            />
          </Row>
          <Row title="版本与更新" body="启动时和之后每 6 小时在后台查一次新版本，有新版会问你要不要装；选了自动更新后，退出时自动装好。">
            <UpdateRow />
          </Row>
        </>
      );
    case 'agent':
      return (
        <>
          <Row
            title="模型服务"
            body="用你自己的 key 接一家模型服务（DeepSeek、OpenCode Go、OpenRouter、Claude、OpenAI、Gemini 或任何 OpenAI 兼容的地址），Agent 就能动手改片子。key 只存在这台电脑的 MOGA 设置里。"
          >
            <ProviderSettings />
          </Row>
          <Row title="默认 Agent" body="新对话用它。已有的对话保持原来的 Agent。">
            <Picker
              items={engines().map((e) => ({ value: e.id, title: e.ok ? e.label : `${e.label}（不可用）`, disabled: !e.ok, brand: engineBrand(e) }))}
              value={defaultEngine() ?? engines().find((e) => e.ok)?.id ?? null}
              placeholder="Agent"
              onChange={(v) => saveSettings({ engine: v as never })}
              label="默认 Agent"
              outlined
              testID="settings-engine"
            />
          </Row>
          <Row title="连接" body="Claude Code 和 Codex 用你自己的订阅登录；DeepSeek 用 OpenCode Go 的 API key。">
            {engines().map((e) => {
              const how = HOW[e.id];
              return (
                <View class="flex-row items-center gap-(--space-3)" testID={`connect-${e.id}`}>
                  <BrandIcon brand={engineBrand(e)} size={24} />
                  <View class="flex-1">
                    <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{e.label}</Text>
                    <View class="flex-row items-center gap-(--space-1)">
                      {how?.via ? <BrandIcon brand={how.via} size={16} tone="muted-foreground" /> : null}
                      <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
                        {e.ok ? how?.ok : how?.missing}
                      </Text>
                    </View>
                  </View>
                  <Icon name={e.ok ? 'check' : 'circle-exclamation-point'} size={18} tone={e.ok ? 'good-strong' : 'muted-foreground'} />
                </View>
              );
            })}
          </Row>
        </>
      );
    case 'keys':
      return (
        <Row
          title="快捷键"
          body="在聚焦的窗口里生效，输入框里打字时不生效。点按键改成自己的，写法如 space、shift+right、mod+k（mod 是 Mac 的 ⌘、其他系统的 Ctrl），回车确认。"
        >
          <View class="gap-(--space-1)">
            {ACTIONS.map((a) => (
              <KeyRow a={a} editing={editingKey() === a.id} onEdit={(on) => editingKey.set(on ? a.id : null)} />
            ))}
          </View>
        </Row>
      );
    case 'rating':
      return (
        <Row title="评价维度" body="整个素材库共用的打分维度，每条好或不好的标记都可以在这些维度上打 1 到 5 分，素材库可以按分数筛选。">
          <View class="gap-(--space-2)">
            {dimensions().map((d) => (
              <View class="h-10 flex-row items-center gap-(--space-3)" testID={`dimension-${d.id}`}>
                <Text class="flex-1 text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{d.name}</Text>
                <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
                  {d.scored ? `${d.scored} 条 · 平均 ${d.mean}` : '还没打过分'}
                </Text>
                <IconButton
                  icon="x"
                  label={`删除维度 ${d.name}`}
                  size="sm"
                  onPress={async () => {
                    await op('remove_dimension', { id: d.id });
                    await refresh();
                  }}
                />
              </View>
            ))}
            <TextField
              value={dimension()}
              onChange={dimension.set}
              onSubmit={async () => {
                const id = dimension().trim();
                if (!id) return;
                await op('set_dimension', { id, name: id });
                dimension.set('');
                await refresh();
              }}
              label="新维度"
              placeholder="例如 可读性、节奏、品牌感，回车添加"
              testID="settings-dimension"
            />
          </View>
        </Row>
      );
    case 'projects':
      return (
        <>
          <Row
            title="工程文件夹"
            body="放工程的文件夹（同步盘、共享盘）。里面的工程会出现在「工程」里，不用先打开；导出的工程也放到第一个文件夹里，换台电脑接着做。"
          >
            <Folders />
          </Row>
          <Row title="服务器" body={`MOGA 通过它读写工程（moga serve）。默认 ${DEFAULT_SERVER}`}>
            <TextField
              value={address()}
              onChange={address.set}
              onSubmit={() => {
                server.set(address().trim() || DEFAULT_SERVER);
                void Storage.setItem('moga.server', server());
                void loadProject();
              }}
              label="服务器地址"
              placeholder={DEFAULT_SERVER}
              testID="settings-server"
            />
          </Row>
          <Row title="版本与更新" body="启动时和之后每 6 小时在后台查一次新版本，有新版会问你要不要装；选了自动更新后，退出时自动装好。">
            <UpdateRow />
          </Row>
        </>
      );
    case 'panels':
      return (
        <>
          <Row title="布局" body="从一种布局开始：面板回到它的位置和大小。之后还能随意拖动。">
            <PresetPick />
          </Row>
          <Row title="面板" body="左边竖栏切换面板，拖动可以放到任何位置。工程的 plugins/ 里可以加自己的面板，同名的会替换 MOGA 自带的。">
            <View class="gap-(--space-2)">
              {panels().map((p) => (
                <View class="h-10 flex-row items-center gap-(--space-3)">
                  <Icon name={p.icon} size={18} tone="muted-foreground" />
                  <Text class="flex-1 text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{p.title}</Text>
                  <Chip label={p.source === 'plugin' ? '插件' : 'MOGA'} tone={p.source === 'plugin' ? 'primary' : 'neutral'} />
                  {p.place === 'sub' ? <Chip label={subs()[p.id] ? '显示' : '隐藏'} selected={!!subs()[p.id]} onPress={() => toggleSub(p.id)} /> : null}
                </View>
              ))}
            </View>
          </Row>
        </>
      );
  }
}

/** Settings over the panels: its sections down the left (an M3 navigation drawer), the chosen one's page on the right. */
export function SettingsScreen() {
  const title = () => SECTIONS.find((x) => x.id === section())!.title;
  // Esc leaves, as the rail's 关闭 and the page's back arrow do
  effect(() => keymap.bind({ escape: () => settingsOpen.set(false) }, { when: 'always' }));
  // a page of its own over everything right of the rail: one solid surface (nothing of the panels shows through), its
  // sections down the left, the section's page on the right
  return (
    <View class="absolute inset-0 flex-row overflow-hidden rounded-(--radius-lg) bg-surface-container-low" testID="settings-screen">
      <View class="w-64 gap-(--space-1) p-(--space-3)" testID="settings-nav">
        <View class="flex-row items-center gap-(--space-1) pb-(--space-3) pt-(--space-1)">
          <IconButton icon="chevron-left" label="返回工作区" onPress={() => settingsOpen.set(false)} testID="settings-close" />
          <Text class="text-(length:--type-title-large) leading-(--type-title-large-line) font-semibold text-foreground">设置</Text>
        </View>
        {SECTIONS.map((x) => (
          <Press
            ref={spot(`settings-nav-${x.id}`, () => () => section.set(x.id))}
            onPress={() => section.set(x.id)}
            selected={section() === x.id}
            accessibilityLabel={x.title}
            class="group h-14 flex-row items-center gap-(--space-4) rounded-(--radius-full) px-(--space-5) hover:bg-accent selected:bg-secondary-container"
            testID={`settings-nav-${x.id}`}
          >
            <Icon name={x.icon} size={20} tone={section() === x.id ? 'on-secondary-container' : 'muted-foreground'} />
            <Text class="text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-muted-foreground group-selected:text-on-secondary-container">
              {x.title}
            </Text>
          </Press>
        ))}
      </View>
      <View class="flex-1 overflow-hidden rounded-(--radius-lg) bg-surface-container-lowest my-(--space-3) mr-(--space-3)">
        <View class="h-(--panel-header) shrink-0 flex-row items-center px-(--space-6)">
          <Text class="flex-1 text-(length:--type-title-medium) leading-(--type-title-medium-line) font-semibold text-foreground">{title()}</Text>
        </View>
        <Scroll class="flex-1" contentClass="max-w-3xl gap-(--space-3) px-(--space-6) pb-(--space-6)" testID="settings">
          {section() ? <Page id={section()} /> : null}
        </Scroll>
      </View>
    </View>
  );
}
