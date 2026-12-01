// Settings: what a person sets once and then forgets, kept off the working panels. Appearance, the language the
// preview shows, the agent new conversations start with, the server the Studio talks to, and which panels exist
// (MOGA's own and the project's plugins).
import { Scroll, signal, Storage, Text, View, type JSX } from 'nsh';
import { Segmented } from '../ui/tabs';
import { Picker } from '../ui/select';
import { TextField } from '../ui/field';
import { Chip } from '../ui/chip';
import { Icon } from '../ui/icon';
import { IconButton } from '../ui/button';
import { op, server, DEFAULT_SERVER } from '../api';
import { defaultEngine, dimensions, engines, info, lang, loadProject, mode, refresh, saveSettings, setMode } from '../store';
import { panels, subs, toggleSub } from '../panels';
import { Button as Press } from 'nsh/base';
import { ACTIONS, custom, keysOf, setKeys, shown, type Action } from '../shortcuts';
import { UpdateRow } from './update';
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

export function SettingsPane() {
  const address = signal(server());
  const dimension = signal('');
  const editingKey = signal<string | null>(null);
  return (
    <Scroll class="flex-1" contentClass="gap-(--space-3) px-(--space-4) pb-(--space-4)" testID="settings">
      <Row title="外观">
        <Segmented
          value={mode()}
          onChange={(m) => setMode(m)}
          items={[
            { value: 'light', label: '浅色' },
            { value: 'dark', label: '深色' },
          ]}
        />
      </Row>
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
      <Row
        title="模型服务"
        body="用你自己的 key 接一家模型服务（DeepSeek、OpenCode Go、OpenRouter、Claude、OpenAI、Gemini 或任何 OpenAI 兼容的地址），Agent 就能动手改片子。key 只存在这台电脑的 MOGA 设置里。"
      >
        <ProviderSettings />
      </Row>
      <Row title="默认 Agent" body="新对话用它。已有的对话保持原来的 Agent。">
        <Picker
          items={engines().map((e) => ({ value: e.id, title: e.ok ? e.label : `${e.label}（不可用）`, disabled: !e.ok }))}
          value={defaultEngine() ?? engines().find((e) => e.ok)?.id ?? null}
          placeholder="Agent"
          onChange={(v) => saveSettings({ engine: v as never })}
          label="默认 Agent"
          outlined
          testID="settings-engine"
        />
      </Row>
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
      <Row
        title="工程文件夹"
        body="放工程的文件夹（同步盘、共享盘）。里面的工程会出现在「工程」里，不用先打开；导出的工程也放到第一个文件夹里，换台电脑接着做。"
      >
        <Folders />
      </Row>
      <Row title="服务器" body={`Studio 通过它读写工程（moga serve）。默认 ${DEFAULT_SERVER}`}>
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
      <Row title="面板" body="左边竖栏切换侧边面板；预览上方切换下面的子面板。工程的 plugins/ 里可以加自己的面板，同名的会替换 MOGA 自带的。">
        <View class="gap-(--space-2)">
          {panels().map((p) => (
            <View class="h-10 flex-row items-center gap-(--space-3)">
              <Icon name={p.icon} size={18} tone="muted-foreground" />
              <Text class="flex-1 text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{p.title}</Text>
              <Chip label={p.place === 'side' ? '侧边' : '子面板'} />
              <Chip label={p.source === 'plugin' ? '插件' : 'MOGA'} tone={p.source === 'plugin' ? 'primary' : 'neutral'} />
              {p.place === 'sub' ? <Chip label={subs()[p.id] ? '显示' : '隐藏'} selected={!!subs()[p.id]} onPress={() => toggleSub(p.id)} /> : null}
            </View>
          ))}
        </View>
      </Row>
    </Scroll>
  );
}
