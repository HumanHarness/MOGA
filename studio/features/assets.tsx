// Assets: the composition as a timeline to point at (the whole video, a scene, a track, one layer, the current frame),
// the library of judged examples, and the templates good examples became. Nothing here reorders time: editing is the
// agent's job; a person points and judges.
import { computed, Image, Scroll, signal, Text, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { Button } from '../ui/button';
import { Chip } from '../ui/chip';
import { TextField } from '../ui/field';
import { Dot, Empty, SectionTitle } from '../ui/surface';
import { Segmented } from '../ui/tabs';
import { Icon } from '../ui/icon';
import { op, server, type Example } from '../api';
import { composition, examples, fmt, markExample, playhead, playing, quote, refresh, selection, send, templates, timeline, type Selection } from '../store';
import { SCOPE, where } from './describe';

const pct = (t: number, d: number) => `${Math.max(0, Math.min(100, (t / d) * 100))}%` as `${number}%`;
const seek = (t: number) => {
  playing.set(false);
  playhead.set(t);
};
const isSel = (s: Partial<Selection>) => {
  const c = selection();
  return !!c && c.scope === s.scope && c.scene === s.scene && c.track === s.track && c.layer === s.layer;
};

// examples marked on a row: the dots a person sees before judging the same thing twice
function Marks(props: { list: Example[]; d: number }) {
  return (
    <>
      {props.list.map((e) => {
        const t = e.t ?? e.from ?? 0;
        return (
          <View class="absolute top-1 h-2 w-2 -ml-1 rounded-(--radius-full)" style={{ left: pct(t, props.d) }}>
            <Dot tone={e.verdict === 'good' ? 'good' : 'bad'} />
          </View>
        );
      })}
    </>
  );
}

function TimelineView() {
  const tl = timeline;
  const d = computed(() => tl()?.duration || 1);
  const on = (pred: (e: Example) => boolean) => (tl()?.examples ?? []).filter(pred);
  return (
    <If when={tl()} else={<Empty icon="list-video" title="还没有打开 composition" />}>
      <Scroll class="flex-1" contentClass="gap-1 px-3 pb-3" testID="timeline">
        {/* the whole video and the current frame */}
        <View class="flex-row gap-2 py-2">
          <Chip
            label={`整段 · ${tl()!.duration.toFixed(1)} s`}
            icon="film"
            selected={isSel({ scope: 'composition' })}
            onPress={() => selection.set({ scope: 'composition', label: `整段 ${tl()!.composition}` })}
            testID="select-composition"
          />
          <Chip
            label={`当前画面 · ${fmt(playhead(), tl()!.fps)}`}
            icon="scan"
            selected={isSel({ scope: 'frame' }) && selection()?.t === playhead()}
            onPress={() => selection.set({ scope: 'frame', t: +playhead().toFixed(3), label: `画面 ${fmt(playhead(), tl()!.fps)}` })}
            testID="select-frame"
          />
        </View>
        {/* scenes: the ruler */}
        <View class="h-10 flex-row">
          <View class="w-24 justify-center">
            <Text class="text-xs text-muted-foreground">场景</Text>
          </View>
          <View class="flex-1 relative">
            {tl()!.scenes.map((s) => (
              <Press
                onPress={() => {
                  seek(s.start);
                  selection.set({ scope: 'scene', scene: s.id, label: `场景 ${s.id}` });
                }}
                selected={isSel({ scope: 'scene', scene: s.id })}
                class="absolute inset-y-1 justify-center overflow-hidden rounded-(--radius-sm) border border-border bg-card px-2 hover:bg-accent selected:bg-primary-container selected:border-primary"
                style={{ left: pct(s.start, d()), width: pct(s.end - s.start, d()) }}
                accessibilityLabel={`场景 ${s.id}`}
              >
                <Text class="text-xs font-medium text-foreground">{s.id}</Text>
              </Press>
            ))}
            <Marks list={on((e) => ['composition', 'range', 'frame', 'scene'].includes(e.scope))} d={d()} />
            <View class="absolute inset-y-0 w-0.5 bg-primary" style={{ left: pct(playhead(), d()) }} />
          </View>
        </View>
        {/* tracks: every layer showing the same asset */}
        {tl()!.tracks.map((t) => (
          <View class="h-9 flex-row" testID={`track-${t.track}`}>
            <Press
              onPress={() => selection.set({ scope: 'track', track: t.track, label: `轨道 ${t.track}` })}
              selected={isSel({ scope: 'track', track: t.track })}
              class="w-24 flex-row items-center gap-1.5 rounded-(--radius-sm) px-1 hover:bg-accent selected:bg-primary-container"
              accessibilityLabel={`轨道 ${t.track}`}
            >
              <Icon name={t.asset ? 'box' : 'layers'} size={16} tone="muted-foreground" />
              <Text class="flex-1 text-xs text-foreground">{t.track}</Text>
            </Press>
            <View class="flex-1 relative">
              {t.parts.map((p) => (
                <Press
                  onPress={() => {
                    seek(p.start);
                    selection.set({ scope: 'layer', scene: p.scene, layer: p.layer, label: `图层 ${p.layer}（${p.scene}）` });
                  }}
                  selected={isSel({ scope: 'layer', scene: p.scene, layer: p.layer })}
                  class="absolute inset-y-1.5 justify-center overflow-hidden rounded-(--radius-sm) bg-secondary px-2 hover:bg-secondary/80 selected:bg-primary"
                  style={{ left: pct(p.start, d()), width: pct(p.end - p.start, d()) }}
                  accessibilityLabel={`图层 ${p.layer}`}
                  testID={`part-${p.scene}-${p.layer}`}
                >
                  <Text class="text-[11px] text-secondary-foreground">{p.layer}</Text>
                </Press>
              ))}
              <Marks
                list={on((e) => e.track === t.track || (e.scope === 'layer' && t.parts.some((p) => p.layer === e.layer && p.scene === e.scene)))}
                d={d()}
              />
              <View class="absolute inset-y-0 w-0.5 bg-primary" style={{ left: pct(playhead(), d()) }} />
            </View>
          </View>
        ))}
      </Scroll>
    </If>
  );
}

/** What is selected, and the two judgements a person can make about it. */
export function JudgeBar() {
  const verdict = signal<'good' | 'bad' | null>(null);
  const note = signal('');
  const save = async () => {
    const s = selection();
    if (!s || !verdict() || !note().trim()) return;
    await markExample(s, verdict()!, note().trim());
    verdict.set(null);
    note.set('');
  };
  return (
    <If when={selection()}>
      <View class="gap-2 border-t border-border bg-surface-container-low p-3" testID="judge-bar">
        <View class="flex-row items-center gap-2">
          <Text class="flex-1 text-sm font-medium text-foreground">{selection()!.label}</Text>
          <Button label="引用" icon="quote" variant="text" size="sm" onPress={() => quoteSelection(selection()!)} />
          <Button
            label="好"
            icon="thumbs-up"
            variant={verdict() === 'good' ? 'filled' : 'tonal'}
            size="sm"
            onPress={() => verdict.set('good')}
            testID="mark-good"
          />
          <Button
            label="不好"
            icon="thumbs-down"
            variant={verdict() === 'bad' ? 'danger' : 'tonal'}
            size="sm"
            onPress={() => verdict.set('bad')}
            testID="mark-bad"
          />
        </View>
        <If when={verdict()}>
          <View class="flex-row items-center gap-2">
            <View class="flex-1">
              <TextField
                value={note()}
                onChange={note.set}
                onSubmit={save}
                autoFocus
                placeholder={verdict() === 'good' ? '好在哪里？之后可以复用它' : '哪里不好？之后的检查都会对照它'}
                testID="judge-note"
              />
            </View>
            <Button label="存档" icon="check" size="sm" onPress={save} disabled={!note().trim()} testID="judge-save" />
          </View>
        </If>
      </View>
    </If>
  );
}

/** Quote what is selected into the conversation: a moment for a frame, a mention for an element. */
export function quoteSelection(s: Selection) {
  const c = composition();
  if (s.scope === 'frame')
    quote({
      kind: 'moment',
      composition: c,
      t: s.t ?? playhead(),
      ...(s.region ? { region: s.region } : {}),
      ...(s.layers?.length ? { layers: s.layers } : {}),
    });
  else if (s.scope === 'layer') quote({ kind: 'moment', composition: c, t: +playhead().toFixed(3), layers: [s.layer!] });
  else if (s.scope === 'scene') quote({ kind: 'moment', composition: c, t: +playhead().toFixed(3) });
  else quote({ kind: 'moment', composition: c, t: +playhead().toFixed(3) });
}

function ExampleCard(props: { e: Example }) {
  const e = props.e;
  const naming = signal(false);
  const name = signal('');
  const promote = async () => {
    await op('promote_example', { id: e.id, name: name().trim() });
    naming.set(false);
    await refresh();
  };
  return (
    <View class="flex-row gap-3 rounded-(--radius-lg) bg-card p-2.5" testID={`example-${e.verdict}`}>
      <View class="w-28 overflow-hidden rounded-(--radius) bg-muted" style={{ aspectRatio: 16 / 9 }}>
        {e.still ? <Image src={`${server()}/${e.still}`} class="h-full w-full object-cover" /> : <Icon name="film" tone="muted-foreground" />}
      </View>
      <View class="flex-1 gap-1">
        <View class="flex-row flex-wrap items-center gap-1.5">
          <Chip label={e.verdict === 'good' ? '正例' : '反例'} icon={e.verdict === 'good' ? 'thumbs-up' : 'thumbs-down'} tone={e.verdict} />
          <Text class="text-xs text-muted-foreground">
            {SCOPE[e.scope]} · {where(e)}
          </Text>
        </View>
        <Text class="text-sm text-foreground">{e.note}</Text>
        <View class="flex-row flex-wrap items-center gap-1">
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
          <View class="flex-row items-center gap-2">
            <View class="flex-1">
              <TextField value={name()} onChange={name.set} onSubmit={promote} autoFocus placeholder="名字，比如 cardTrio" testID="promote-name" />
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
      <View class="flex-row items-center justify-between px-3 py-2">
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
        <Scroll class="flex-1" contentClass="gap-2 px-3 pb-3" testID="library">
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
      <Scroll class="flex-1" contentClass="gap-2 p-3">
        {templates().map((t) => (
          <View class="flex-row items-center gap-3 rounded-(--radius-lg) bg-card p-3">
            <Icon name="layout-template" tone="primary" />
            <View class="flex-1 gap-0.5">
              <Text class="text-sm font-medium text-foreground">{t.name}</Text>
              <Text class="text-xs text-muted-foreground">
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

export function AssetsPane() {
  const view = signal<'timeline' | 'library' | 'templates'>('timeline');
  return (
    <View class="flex-1">
      <SectionTitle
        title={
          view() === 'timeline' ? '选中整段、场景、轨道或图层，评一句好或不好' : view() === 'library' ? '正例可复用，反例会一直被检查' : '从正例存下来的模板'
        }
      />
      <View class="px-3 pb-2">
        <Segmented
          value={view()}
          onChange={view.set}
          items={[
            { value: 'timeline', label: '时间线' },
            { value: 'library', label: '案例库' },
            { value: 'templates', label: '模板' },
          ]}
        />
      </View>
      <If when={view() === 'timeline'}>
        <TimelineView />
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
