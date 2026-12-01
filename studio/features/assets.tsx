// Assets: the library of judged examples (good ones to reuse, bad ones checked like failing tests) and the templates
// good examples became. Pointing and judging happen on the timeline under the preview.
import { computed, effect, Image, Scroll, signal, Text, Video, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { Button } from '../ui/button';
import { Chip } from '../ui/chip';
import { TextField } from '../ui/field';
import { Empty, SectionTitle } from '../ui/surface';
import { Segmented } from '../ui/tabs';
import { Icon } from '../ui/icon';
import { op, server, type Example } from '../api';
import { composition, examples, info, openTab, references, playhead, playing, quote, refresh, send, templates } from '../store';

const seek = (t: number) => {
  playing.set(false);
  playhead.set(t);
};
import { SCOPE, where } from './describe';

function ExampleCard(props: { e: Example }) {
  const e = props.e;
  const naming = signal(false);
  const name = signal('');
  const watching = signal(false);
  const promote = async () => {
    await op('promote_example', { id: e.id, name: name().trim() });
    naming.set(false);
    await refresh();
  };
  return (
    <View class="flex-row gap-(--space-4) rounded-(--radius-lg) bg-card p-(--space-3)" testID={`example-${e.verdict}`}>
      {/* the frame it was judged on; a stretch plays its clip in place, as it looked then */}
      <View class="w-28 self-start overflow-hidden rounded-(--radius) bg-muted" style={{ aspectRatio: 16 / 9 }}>
        <Press
          onPress={() => e.clip && watching.set(!watching())}
          accessibilityLabel={e.clip ? (watching() ? '停止播放片段' : '播放当时的片段') : '当时的画面'}
          testID={`example-media-${e.id}`}
          class="absolute inset-0 items-center justify-center"
        >
          {watching() && e.clip ? (
            <Video src={`${server()}/${e.clip}`} muted repeat class="absolute inset-0 h-full w-full" testID={`example-clip-${e.id}`} />
          ) : e.still ? (
            <Image src={`${server()}/${e.still}`} class="absolute inset-0 h-full w-full object-cover" />
          ) : (
            <Icon name="film" tone="muted-foreground" />
          )}
          {e.clip && !watching() ? (
            <View class="absolute h-8 w-8 items-center justify-center rounded-(--radius-full) bg-primary">
              <Icon name="play" size={16} tone="primary-foreground" />
            </View>
          ) : null}
        </Press>
      </View>
      <View class="flex-1 gap-(--space-2)">
        <View class="flex-row flex-wrap items-center gap-(--space-2)">
          <Chip label={e.verdict === 'good' ? '正例' : '反例'} icon={e.verdict === 'good' ? 'thumbs-up' : 'thumbs-down'} tone={e.verdict} />
          <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
            {SCOPE[e.scope]} · {where(e)}
          </Text>
          {e.gone ? <Chip label="原素材已删除，留着当时的样子" icon="circle-exclamation-point" /> : null}
        </View>
        <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{e.note}</Text>
        <View class="flex-row flex-wrap items-center gap-(--space-2)">
          {e.verdict === 'bad' ? (
            e.guard ? (
              <Chip label={`规则 ${e.guard.rule} 已守住`} icon="shield-check" />
            ) : (
              <Button
                label="变成规则"
                icon="shield-check"
                variant="text"
                size="sm"
                onPress={() => send(`把这个反例变成能抓到它的规则`, 'lesson').then(() => quote({ kind: 'example', id: e.id }))}
              />
            )
          ) : e.promoted ? (
            <Chip label={`已复用为 ${e.promoted.asset ?? e.promoted.template}`} icon="layout-template" />
          ) : (
            <Button label="存成可复用" icon="layout-template" variant="text" size="sm" onPress={() => naming.set(true)} testID="promote" />
          )}
          <Button label="引用" icon="quote" variant="text" size="sm" onPress={() => quote({ kind: 'example', id: e.id })} />
          <If when={e.t !== undefined || e.from !== undefined}>
            <Button label="跳到" icon="play" variant="text" size="sm" onPress={() => seek(e.t ?? e.from ?? 0)} />
          </If>
        </View>
        <If when={naming()}>
          <View class="flex-row items-center gap-(--space-3)">
            <View class="flex-1">
              <TextField
                value={name()}
                onChange={name.set}
                onSubmit={promote}
                autoFocus
                label="正例的名字"
                placeholder="名字，比如 cardTrio"
                testID="promote-name"
              />
            </View>
            <Button label="保存" size="sm" onPress={promote} disabled={!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(name())} />
          </View>
        </If>
      </View>
    </View>
  );
}

function Library() {
  const filter = signal<'all' | 'good' | 'bad'>('all');
  const list = computed(() =>
    examples()
      .filter((e) => filter() === 'all' || e.verdict === filter())
      .slice()
      .reverse(),
  );
  return (
    <View class="flex-1">
      <View class="flex-row items-center justify-between px-(--space-4) py-(--space-3)">
        <Segmented
          value={filter()}
          onChange={filter.set}
          items={[
            { value: 'all', label: `全部 ${examples().length}` },
            { value: 'good', label: `正例 ${examples().filter((e) => e.verdict === 'good').length}` },
            { value: 'bad', label: `反例 ${examples().filter((e) => e.verdict === 'bad').length}` },
          ]}
        />
      </View>
      <If when={list().length} else={<Empty icon="thumbs-up" title="还没有存档的例子" body="在时间线或画面上选中一处，点“好”或“不好”。" />}>
        <Scroll class="flex-1" contentClass="gap-(--space-3) px-(--space-4) pb-(--space-4)" testID="library">
          {list().map((e) => (
            <ExampleCard e={e} />
          ))}
        </Scroll>
      </If>
    </View>
  );
}

function Templates() {
  const KIND = { clip: '片段', track: '轨道', composition: '整段' } as const;
  return (
    <If
      when={templates().length}
      else={<Empty icon="layout-template" title="还没有模板" body="把一个正例“存成可复用”：图层变成素材，场景、片段和轨道变成模板。" />}
    >
      <Scroll class="flex-1" contentClass="gap-(--space-3) p-(--space-4)">
        {templates().map((t) => (
          <View class="flex-row items-center gap-(--space-4) rounded-(--radius-lg) bg-card p-(--space-4)">
            <Icon name="layout-template" tone="primary" />
            <View class="flex-1 gap-(--space-1)">
              <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{t.name}</Text>
              <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
                {KIND[t.kind]} · {t.duration.toFixed(1)} s · {t.description}
              </Text>
            </View>
            <Button
              label="插到这里"
              icon="plus"
              variant="tonal"
              size="sm"
              onPress={async () => {
                await op('use_template', { template: t.name, composition: composition(), at: +playhead().toFixed(3) });
                await refresh();
              }}
            />
          </View>
        ))}
      </Scroll>
    </If>
  );
}

type AssetRow = { name: string; type: string; description: string; usedBy: string[]; good: string[]; bad: string[] };

// The project's assets, each with how it has been judged; open one in a tab to look at it alone.
function AssetList() {
  const rows = signal<AssetRow[]>([]);
  effect(() => {
    examples(); // re-read when a verdict lands
    void op<AssetRow[]>('list_assets', {}).then(rows.set);
  });
  return (
    <If when={rows().length} else={<Empty icon="shapes" title="还没有素材" body="合成里用到的组件会出现在这里。" />}>
      <Scroll class="flex-1" contentClass="gap-(--space-2) px-(--space-4) pb-(--space-4)" testID="asset-list">
        {rows().map((a) => (
          <View class="flex-row items-center gap-(--space-4) rounded-(--radius-lg) bg-card p-(--space-3)">
            <Icon name="shapes" tone="primary" />
            <View class="flex-1 gap-(--space-1)">
              <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{a.name}</Text>
              <Text class="truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{a.description}</Text>
            </View>
            <If when={a.good.length}>
              <Chip label={`好 ${a.good.length}`} icon="thumbs-up" tone="good" />
            </If>
            <If when={a.bad.length}>
              <Chip label={`不好 ${a.bad.length}`} icon="thumbs-down" tone="bad" />
            </If>
            <Button
              label="打开"
              accessibilityLabel={`打开素材 ${a.name}`}
              icon="app-window"
              variant="tonal"
              size="sm"
              onPress={() => openTab({ kind: 'asset', name: a.name })}
              testID={`open-asset-${a.name}`}
            />
          </View>
        ))}
        {references().map((r) => (
          <View class="flex-row items-center gap-(--space-4) rounded-(--radius-lg) bg-card p-(--space-3)">
            <Icon name="video" tone="primary" />
            <View class="flex-1 gap-(--space-1)">
              <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{r.name}</Text>
              <Text class="truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
                参考 · {r.path} · {r.duration.toFixed(1)} s
              </Text>
            </View>
            <If when={r.good.length}>
              <Chip label={`好 ${r.good.length}`} icon="thumbs-up" tone="good" />
            </If>
            <If when={r.bad.length}>
              <Chip label={`不好 ${r.bad.length}`} icon="thumbs-down" tone="bad" />
            </If>
            <Button
              label="打开"
              accessibilityLabel={`打开参考 ${r.name}`}
              icon="app-window"
              variant="tonal"
              size="sm"
              onPress={() => openTab({ kind: 'reference', name: r.path })}
              testID={`open-reference-${r.name}`}
            />
          </View>
        ))}
      </Scroll>
    </If>
  );
}

export function AssetsPane() {
  const view = signal<'assets' | 'library' | 'templates'>('assets');
  return (
    <View class="flex-1">
      <SectionTitle
        title={view() === 'assets' ? '打开一个素材，单独看它、给它打分' : view() === 'library' ? '正例可复用，反例会一直被检查' : '从正例存下来的模板'}
      />
      <View class="px-(--space-4) pb-(--space-3)">
        <Segmented
          value={view()}
          onChange={view.set}
          items={[
            { value: 'assets', label: `素材 ${info()?.assets.length ?? 0}` },
            { value: 'library', label: `案例库 ${examples().length}` },
            { value: 'templates', label: `模板 ${templates().length}` },
          ]}
        />
      </View>
      <If when={view() === 'assets'}>
        <AssetList />
      </If>
      <If when={view() === 'library'}>
        <Library />
      </If>
      <If when={view() === 'templates'}>
        <Templates />
      </If>
    </View>
  );
}
