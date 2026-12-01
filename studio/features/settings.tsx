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

export function SettingsPane() {
  const address = signal(server());
  const dimension = signal('');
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
      <Row title="评价维度" body="整个素材库共用的打分维度，每条好或不好的标记都可以在这些维度上打 1 到 5 分，素材库可以按分数筛选。">
        <View class="gap-(--space-2)">
          {dimensions().map((d) => (
            <View class="h-10 flex-row items-center gap-(--space-3)" testID={`dimension-${d.id}`}>
              <Text class="flex-1 text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{d.name}</Text>
              <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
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
