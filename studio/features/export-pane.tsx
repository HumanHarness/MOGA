// The Exports panel (`EXPORTS`): what was asked for in this window, in two groups (exporting or waiting, and ended),
// each a row of one line with its settings under it on demand; with nothing asked for yet, offers for what is open.
// The queue, the dialog and the files it lists are in export.tsx.
import { Image, Scroll, Text, untracked, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { viewable, WEB } from '../api';
import { Button, IconButton } from '../ui/button';
import { Icon } from '../ui/icon';
import { LinearProgress } from '../ui/progress';
import { SplitButton } from '../ui/select';
import { spot } from '../ui/spot';
import { Empty } from '../ui/surface';
import { scoped } from '../scope';
import { info, shownComposition } from '../store';
import { reveal } from './export-delivery';
import type { Row as LibraryRow } from './assets-library';
import { frameOf, Wanted } from './library-cover';
import { aspect, Offer } from './export-offer';
import { CloudAction, cloudLine } from './export-cloud';
import {
  clearFinished,
  formatOf,
  isTsx,
  openExport,
  openFrameExport,
  openLayerExport,
  patch,
  pct,
  pickedLayer,
  queue,
  renderNow,
  retry,
  stop,
  titleOf,
  waiting,
  type Entry,
} from './export';
import { exportFile, files, KIND, retryFrame, type FileEntry } from './export-files';
import { exportVia, moreItems, picked } from './export-menu';
import { framesOf } from './export-frame';

/** The Exports panel: its top row renders the composition on screen (渲染当前合成, the menu half every other way
 * out: every open composition, the settings, the picked layer alone, files), then what was asked for in this window in
 * two groups, what is exporting or waiting and what has ended (done, failed or stopped, videos and files). Each row
 * says only what it is and how it went in one line; its settings open under it when asked. With nothing asked for
 * yet, the body offers what is open: the composition on screen as a card (its size, frame rate, length and
 * languages, and 渲染视频), and the element picked, when it is made from an asset or draws a project component. */
export function ExportsPane() {
  const active = () => queue().filter((e) => e.status === 'waiting' || e.status === 'running');
  const ended = () =>
    [
      ...queue()
        .filter((e) => e.status !== 'waiting' && e.status !== 'running')
        .map((e) => ({ key: e.key, video: e, file: undefined })),
      ...files().map((f) => ({ key: f.key, file: f, video: undefined })),
    ]
      // the newest first: what just finished is what a person looks for
      .sort((a, b) => (a.key < 0 || b.key < 0 ? a.key - b.key : b.key - a.key));
  const any = () => queue().length + files().length > 0;
  const heading = 'flex-1 text-(length:--type-label-medium) leading-(--type-label-medium-line) font-semibold text-muted-foreground';
  return (
    <View class="flex-1 gap-(--space-2)">
      <View class="flex-row flex-wrap items-center gap-(--space-2) px-(--space-4)" testID="exports-actions">
        <SplitButton
          size="sm"
          label={tr('export.render_this')}
          icon="film"
          disabled={!shownComposition()}
          onPress={() => openExport()}
          items={moreItems()}
          value=""
          onChange={exportVia}
          menuLabel={tr('export.more')}
          align="start"
          testID="exports-render"
          menuTestID="exports-more"
        />
      </View>
      <If when={any()} else={<Offers />}>
        <Scroll class="flex-1">
          <View class="gap-(--space-1) px-(--space-2) pb-(--space-2)" testID="export-list">
            <If when={active().length}>
              <View class="h-10 flex-row items-center gap-(--space-2) px-(--space-3)">
                <Text class={heading}>{tr('export.queue_busy')}</Text>
                <If when={waiting()}>
                  <Text class={small}>{tr('export.waiting_n', { n: waiting() })}</Text>
                </If>
              </View>
              <Each of={active()} key={(e) => e.key}>
                {(e) => <Row e={e()} />}
              </Each>
            </If>
            <If when={ended().length}>
              <View class="h-10 flex-row items-center gap-(--space-2) px-(--space-3)">
                <Text class={heading}>{tr('export.section_ended')}</Text>
                <Button label={tr('export.clear')} variant="text" size="sm" onPress={clearFinished} testID="export-clear" />
              </View>
              <Each of={ended()} key={(x) => x.key}>
                {(x) => (x().video ? <Row e={x().video!} /> : <FileRow f={x().file!} />)}
              </Each>
            </If>
          </View>
        </Scroll>
      </If>
    </View>
  );
}

const small = 'tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground';

/** A composition's picture, as the library's card shows it (library-cover.tsx frameOf): '' while it is being drawn or
 * when it can't be. */
const rowOf = (name: string): LibraryRow => ({
  kind: 'composition',
  name,
  title: '',
  detail: '',
  folder: '',
  tags: [],
  duration: info()?.compositions.find((c) => c.name === name)?.duration,
});
const stillOf = (name: string) => frameOf(rowOf(name));

/** The empty panel: the composition on screen, and the element picked, each with what it can become. */
function Offers() {
  // the composition on screen, a TSX tab's too
  const shown = shownComposition;
  const tl = () => (shown() ? formatOf(shown()) : undefined);
  // a TSX composition renders as written, in its source language
  const ls = () => (isTsx(shown()) ? 1 : (info()?.langs?.length ?? 1));
  const p = () => picked();
  return (
    <Scroll class="flex-1">
      <View class="gap-(--space-3) px-(--space-4) pb-(--space-4)" testID="export-offers">
        <If when={tl()} else={<Empty icon="download" title={tr('export.empty_title')} body={tr('export.empty_body')} />}>
          <View class="gap-(--space-3) rounded-(--radius-lg) bg-surface-container-high p-(--space-4)" testID="export-offer-render">
            {/* a frame of it, letterboxed into 16:9 so a vertical video does not make the card tall */}
            <View class="overflow-hidden rounded-(--radius-xs) bg-surface-container-lowest" style={{ aspectRatio: 16 / 9 }}>
              {/* on screen: its picture is drawn first (one per composition shown) */}
              <Each of={[shown()]} key={(c) => c}>
                {(c) => <Wanted r={untracked(() => rowOf(c()))} />}
              </Each>
              <If when={stillOf(shown())}>
                <Image src={viewable(stillOf(shown()))} class="h-full w-full object-contain" />
              </If>
            </View>
            <View class="gap-(--space-1)">
              <Text class="text-(length:--type-title-small) leading-(--type-title-small-line) font-semibold text-foreground">{titleOf(shown())}</Text>
              <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID="export-offer-specs">
                {[
                  aspect(tl()!.width, tl()!.height),
                  `${tl()!.width}×${tl()!.height}`,
                  `${tl()!.fps} fps`,
                  // a one-frame composition is a picture: its length is that frame
                  framesOf(tl()!) === 1 ? tr('export.one_frame') : `${tl()!.duration.toFixed(1)} s`,
                  ...(ls() > 1 ? [tr('export.lang_count', { n: ls() })] : []),
                ].join(' · ')}
              </Text>
            </View>
            <View class="flex-row flex-wrap items-center gap-(--space-2)">
              {framesOf(tl()!) === 1 ? (
                <Button label={tr('export.image_start')} icon="image" size="sm" onPress={() => openFrameExport()} testID="export-offer-picture" />
              ) : (
                <Button label={tr('export.render_video')} icon="film" size="sm" onPress={() => renderNow()} testID="export-offer-render-now" />
              )}
              <Button label={tr('export.render_settings')} variant="text" size="sm" onPress={() => openExport()} testID="export-offer-settings" />
            </View>
          </View>
        </If>
        <If when={tl() && !isTsx(shown()) && pickedLayer()}>
          <Text class="px-(--space-1) text-(length:--type-body-small) leading-(--type-body-small-line) font-medium text-muted-foreground">
            {tr('export.picked', { name: pickedLayer() })}
          </Text>
          <View class="flex-row flex-wrap gap-(--space-2)">
            <Offer
              icon="layers"
              title={tr('export.offer_layer')}
              body={tr('export.offer_layer_body', { name: pickedLayer() })}
              onPress={openLayerExport}
              testID="export-offer-layer"
            />
            <If when={p()?.component}>
              <Offer
                icon="file-code"
                title={tr('export.offer_component')}
                body={tr('export.offer_component_body', { tag: p()!.component! })}
                onPress={() => void exportFile('component', p()!.component!)}
                testID="export-offer-component"
              />
            </If>
            <If when={p()?.asset}>
              <Offer
                icon="shapes"
                title={tr('export.offer_asset')}
                body={tr('export.offer_asset_body', { name: p()!.asset! })}
                onPress={() => void exportFile('asset', p()!.asset!)}
                testID="export-offer-asset"
              />
            </If>
          </View>
        </If>
      </View>
    </Scroll>
  );
}

/** The row whose settings are open under it: one at a time. */
const opened = scoped<number | null>(null);
const toggle = (key: number) => opened.set(opened() === key ? null : key);

/** A row's picture, 16:9: a frame of the composition once its video is done, otherwise how it stands. */
function Thumb(props: { e: Entry }) {
  const e = () => props.e;
  const still = () => (e().status === 'done' && e().composition ? stillOf(e().composition) : '');
  return (
    <View class="h-9 w-16 shrink-0 items-center justify-center overflow-hidden rounded-(--radius-sm) bg-surface-container-highest">
      <If
        when={still()}
        else={
          e().status === 'running' ? (
            <Text class="tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) font-semibold text-foreground">{`${pct(e())}%`}</Text>
          ) : (
            <Icon
              name={e().status === 'done' ? 'check' : e().status === 'failed' ? 'circle-exclamation-point' : e().status === 'waiting' ? 'clock' : 'x'}
              size={16}
              tone={e().status === 'done' ? 'good-foreground' : e().status === 'failed' ? 'bad-foreground' : 'muted-foreground'}
            />
          )
        }
      >
        <Image src={viewable(still())} class="h-full w-full object-cover" />
      </If>
    </View>
  );
}

/** One file in the list: written at once, so it is being written, done or failed. */
function FileRow(props: { f: FileEntry }) {
  const f = () => files().find((x) => x.key === props.f.key) ?? props.f;
  const kb = () => (f().bytes ? (f().bytes! >= 1e6 ? `${(f().bytes! / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(f().bytes! / 1e3))} KB`) : '');
  const line = () =>
    f().status === 'running'
      ? tr('export.writing')
      : f().status === 'failed'
        ? [tr('export.status_failed'), f().error].filter(Boolean).join(' · ')
        : [`${KIND[f().kind]()} ${f().title}`, kb()].filter(Boolean).join(' · ');
  return (
    <View
      class="flex-row items-center gap-(--space-4) rounded-(--radius-lg) px-(--space-3) py-(--space-2) hover:bg-accent"
      testID={`export-file-${props.f.key}`}
    >
      <View class="h-9 w-16 shrink-0 items-center justify-center rounded-(--radius-sm) bg-surface-container-highest">
        <Icon
          name={f().status === 'failed' ? 'circle-exclamation-point' : f().kind === 'frame' ? 'image' : 'file-code'}
          size={16}
          tone={f().status === 'failed' ? 'bad-foreground' : 'muted-foreground'}
        />
      </View>
      <View class="flex-1 gap-(--space-1)">
        <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{f().file}</Text>
        <Text class={`truncate ${small}`}>{!WEB && f().out ? f().out : line()}</Text>
      </View>
      <If when={f().status === 'done' && !WEB && !!f().out}>
        <IconButton icon="folder-open" label={tr('export.show')} size="sm" onPress={() => void reveal(f().out!)} testID={`export-file-show-${props.f.key}`} />
      </If>
      <If when={f().status === 'failed'}>
        <IconButton
          icon="rotate-ccw-clock"
          label={tr('export.retry')}
          size="sm"
          onPress={() => {
            const was = f();
            if (was.kind === 'frame') return retryFrame(was);
            files.update((q) => q.filter((x) => x.key !== props.f.key));
            void exportFile(was.kind, was.name);
          }}
          testID={`export-file-retry-${props.f.key}`}
        />
      </If>
    </View>
  );
}

/** One video in the list, as the library shows a row: its picture, its file name and one line of how it stands
 * (exporting with its progress, waiting, or done with its format, length and how long it took). Everything
 * else it was exported with opens under it. */
function Row(props: { e: Entry }) {
  const e = () => queue().find((x) => x.key === props.e.key) ?? props.e;
  const open = () => opened() === props.e.key;
  const ext = () => (e().file.split('.').pop() ?? '').toUpperCase();
  // the status, then where 上传到云端 is (export-cloud.tsx)
  const line = () => [status(), ...cloudLine(e())].filter(Boolean).join(' · ');
  const status = () => {
    const x = e();
    if (x.status === 'running') return [x.lang ?? tr('export.source_lang'), tr('export.status_running', { pct: pct(x) })].join(' · ');
    if (x.status === 'waiting') return [tr('export.waiting'), x.part].join(' · ');
    if (x.status === 'failed') return [tr('export.status_failed'), x.error].filter(Boolean).join(' · ');
    if (x.status === 'cancelled') return [tr('export.status_cancelled'), x.part].join(' · ');
    return [ext(), `${x.seconds.toFixed(1)} s`, x.took ? tr('export.took', { secs: x.took.toFixed(1) }) : ''].filter(Boolean).join(' · ');
  };
  const details = () => {
    const x = e();
    return [
      [tr('export.detail_what'), [x.title, x.part, x.lang ?? tr('export.source_lang')].join(' · ')],
      // a sound by itself has no picture
      ...(x.soundInput
        ? []
        : [
            [
              tr('export.detail_picture'),
              [
                `${x.width}×${x.height}`,
                `${x.fps} fps`,
                tr('export.frames', { n: x.frames }),
                x.quality === 'draft' ? tr('export.draft') : tr('export.final'),
              ].join(' · '),
            ],
          ]),
      [tr('export.detail_encoding'), x.encoding],
      [
        tr('export.detail_time'),
        [tr('export.asked_at', { at: x.at }), x.took ? tr('export.took', { secs: x.took.toFixed(1) }) : ''].filter(Boolean).join(' · '),
      ],
      ...(x.out ? [[tr('export.detail_file'), x.out]] : []),
    ];
  };
  return (
    <View class={`rounded-(--radius-lg) ${open() ? 'bg-surface-container-high' : ''}`}>
      <View
        class={`flex-row items-center gap-(--space-4) rounded-(--radius-lg) px-(--space-3) py-(--space-2) hover:bg-accent ${e().status === 'cancelled' ? 'opacity-80' : ''}`}
        ref={spot(`export-row-${props.e.key}`)}
        testID={`export-row-${props.e.key}`}
      >
        <Thumb e={e()} />
        <View class="flex-1 gap-(--space-1)">
          <Text
            class={`truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium ${e().status === 'failed' ? 'text-destructive' : 'text-foreground'}`}
          >
            {e().file}
          </Text>
          <Text class={`truncate ${small}`} testID={`export-line-${props.e.key}`}>
            {line()}
          </Text>
          <If when={e().status === 'running'}>
            {/* the same progress line as an import or a download shows */}
            <LinearProgress value={() => (e().total ? e().done / e().total : null)} testID={`export-progress-${props.e.key}`} />
          </If>
        </View>
        <If when={e().status === 'waiting' || e().status === 'running'}>
          <IconButton icon="x" label={tr('export.cancel')} size="sm" onPress={() => void stop(e())} testID={`export-stop-${props.e.key}`} />
        </If>
        <If when={e().status === 'done' && !WEB && !!e().out}>
          <IconButton icon="folder-open" label={tr('export.show')} size="sm" onPress={() => void reveal(e().out!)} testID={`export-show-${props.e.key}`} />
        </If>
        <If when={e().status === 'failed' || e().status === 'cancelled'}>
          <IconButton icon="rotate-ccw-clock" label={tr('export.retry')} size="sm" onPress={() => retry(e())} testID={`export-retry-${props.e.key}`} />
        </If>
        <CloudAction e={e()} patch={patch} />
        <IconButton
          icon={open() ? 'chevron-up' : 'chevron-down'}
          label={open() ? tr('export.details_hide') : tr('export.details')}
          size="sm"
          onPress={() => toggle(props.e.key)}
          testID={`export-details-${props.e.key}`}
        />
      </View>
      <If when={open()}>
        {/* the settings it was exported with, a label and its value a line each, lined up under the file name */}
        <View class="flex-row gap-(--space-4) px-(--space-3) pb-(--space-4)" testID={`export-detail-${props.e.key}`}>
          <View class="w-16 shrink-0" />
          <View class="flex-1 gap-(--space-2)">
            {details().map(([k, v]) => (
              <View class="flex-row gap-(--space-4)">
                <Text class={`w-16 shrink-0 ${small}`}>{k}</Text>
                <Text class="flex-1 tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-foreground">{v}</Text>
              </View>
            ))}
          </View>
        </View>
      </If>
    </View>
  );
}
