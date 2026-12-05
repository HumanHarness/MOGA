// The preview: MOGA's own stage in a web view (the renderer's page, so what shows is what renders) and a scrubber.
// A person points at components, not pixels: hovering outlines the component under the pointer, a click picks it (a
// second click at the same place picks the one beneath), and a card by it takes a comment or a judgement on it over
// a stretch of time. Circling a region stays for what is not one component.
import { elementIcon, elementLabel } from './labels';
import { computed, createMotion, effect, Scroll, signal, Text, untracked, View, WebView, type InputRef, type ViewRef } from 'nsh';
import { Button as Press, Input, TextView, type TextViewBlock, type TextViewDocument } from 'nsh/base';
import { Button, Hint, IconButton } from '../ui/button';
import { keyLabel } from '../shortcuts';
import { spot, type Point } from '../ui/spot';
import { wheelScrub } from './wheel-scrub';
import type { Region } from '../api';
import { Box } from '../ui/pick-box';
import { base, op, WEB } from '../api';
import {
  asset,
  composition,
  setTimeUnit,
  stamp,
  timeUnit,
  info,
  reference,
  mediaFile,
  docItem,
  playhead,
  playing,
  quote,
  selection,
  timeline,
  duration,
  refresh,
} from '../store';
import { layerFocus, layerSource } from './layer-focus';
import { tabsLayout } from './tab-layout';
import { regionText } from './describe';
import { Icon } from '../ui/icon';
import { CircularProgress } from '../ui/progress';
import { Panel, PanelHeader } from '../ui/panel';
import { RightMenu } from '../ui/menu';
import { pickUnderPointer, previewMenu } from './preview-menu';
import { Empty } from '../ui/surface';
import { PREVIEW } from '../panels';
import { adds, clickLayer, pickedHere, pickLayer, pickWholeFrame, openLayer, sayAboutIt, seek, picksOf } from './feedback';
import { docTitle, OpenTabs } from './tabs';
import { TabSide } from './tab-column';
import { ExportButton } from './export';
import { CompareBar, CompareStage, comparing } from './compare';
import { RevertButton } from './history';
import { dragTime, PlayBar } from './preview-time';
import { VisibilitySlot } from './visibility';
import { CropFrame } from './crop-trim';
import { UsedIn } from './used-in';
import { ARROW, scrubCursor } from '../ui/cursors';
import { SaidCard } from './playbar-ticks';
import { double, LASSO_STEP, Outline, outlineBox, PickMode, pickTool, PickTool } from './preview-pick';
import { t as tr } from 'nsh/i18n';
import { TokensPane } from './tokens';
import { MediaNote, MediaStage, fileWaiting } from './preview-media';
import { bind, here, scoped, scopedComputed, scopeEffect } from '../scope';
import {
  SLOW_MS,
  attachStage,
  copyDiagnosis,
  failed,
  followed,
  hit,
  hovered,
  onMessage,
  picksKey,
  post,
  ready,
  retry,
  slow,
  st,
  stageHtml,
  stageSrc,
  trace,
  looping,
  buffering,
  type Picked,
} from './preview-stage';
const regionNow = scoped<Record<string, Region>>({});
scopeEffect(() => {
  const s = selection();
  if (!s?.region || s.scope !== 'frame') return;
  const from = s.from ?? s.t ?? 0,
    to = s.to ?? from;
  const key = `${JSON.stringify(s.region)}|${JSON.stringify(s.path ?? null)}|${from}|${to}`;
  if (key === st().unionKey || to <= from) return;
  clearTimeout(st().unionWait);
  const w = here();
  // a pause in the dragging, then every frame of the stretch is asked once
  st().unionWait = setTimeout(
    () =>
      w.run(() => {
        st().unionKey = key;
        void hit(from, s.region!, to, s.path).then((r) =>
          w.run(() => {
            const now = selection();
            const at = now?.from ?? now?.t ?? 0;
            if (!now?.region || `${JSON.stringify(now.region)}|${JSON.stringify(now.path ?? null)}|${at}|${now.to ?? at}` !== key) return;
            selection.set({
              ...now,
              layers: r.layers,
              scene: now.scene ?? (r.scene || undefined),
              label: `${tr('pick.circle')} ${regionText(now.region)}${r.layers.length ? ' · ' + r.layers.join(tr('common.list_sep')) : ''}`,
            });
          }),
        );
      }),
    150,
  );
});
scopeEffect(() => {
  const s = selection();
  const t = +playhead().toFixed(3);
  if (!s?.region || s.scope !== 'frame' || playing()) return regionNow.set({});
  const from = s.from ?? s.t ?? 0,
    to = s.to ?? from;
  if (t < from - 1e-3 || t > to + 1e-3) return regionNow.set({});
  if (t === st().nowAt && Object.keys(untracked(regionNow)).length) return;
  st().nowAt = t;
  const w = here();
  void hit(t, s.region, undefined, s.path).then((r) => w.run(() => +playhead().toFixed(3) === t && regionNow.set(r.boxes)));
});

/** The region already picked, drawn over the frame while it is selected. */
function PickedRegion(props: { width: number }) {
  const s = computed(() => selection());
  const k = computed(() => props.width / (timeline()?.width ?? 1920));
  return (
    <If when={s()?.region && playhead() >= (s()!.from ?? s()!.t ?? 0) - 0.02 && playhead() <= (s()!.to ?? s()!.from ?? s()!.t ?? 0) + 0.02}>
      <If
        when={s()!.path}
        else={
          <View
            class="absolute bg-primary/12"
            style={{ left: s()!.region!.x * k(), top: s()!.region!.y * k(), width: s()!.region!.w * k(), height: s()!.region!.h * k(), pointerEvents: 'none' }}
            testID="picked-region"
          >
            {/* the marquee's own solid 2 pt edge, so it stays as drawn while the playhead moves through its stretch */}
            <View class="absolute inset-x-0 top-0 h-0.5 bg-primary" />
            <View class="absolute inset-x-0 bottom-0 h-0.5 bg-primary" />
            <View class="absolute inset-y-0 left-0 w-0.5 bg-primary" />
            <View class="absolute inset-y-0 right-0 w-0.5 bg-primary" />
          </View>
        }
      >
        {/* the region stays as it was drawn (a box, or a lasso), in the same fill and edge */}
        <Outline points={s()!.path!.map(([x, y]) => [x * k(), y * k()] as [number, number])} fill={0.12} testID="picked-region" />
      </If>
    </If>
  );
}

function pickAt(x: number, y: number) {
  return new Promise<Picked>((resolve) => {
    st().pickWaiter = resolve;
    post({ type: 'pick', x, y });
    setTimeout(() => resolve({ scene: '', layers: [] }), 1500);
  });
}

/** Which component is under the pointer, asked at most every 50 ms. */
function hover(at: { x: number; y: number }, k: number) {
  if (playing() || Date.now() - st().hoverAt < 50) return;
  st().hoverAt = Date.now();
  post({ type: 'pick', x: at.x / k, y: at.y / k, hover: true });
}

/**
 * The frame is a canvas, as in Figma: hover shows the component under the pointer; a click picks it (again: the one
 * beneath; a double click opens it in a tab); a drag draws a marquee, or with the lasso tool a freehand outline, and
 * picks every component it touches but one that covers all of it (a background filling the frame), with the region. A
 * click or a marquee picks anew or adds, as the pick mode says (`pickMode`, feedback.ts; Shift adds either way); a click
 * on the one component picked takes it out, a click on nothing lets everything go. Option (Alt) picks the one component
 * alone instead, and again the one beneath it.
 */
function Canvas(props: { width: number; height: number; onDown?: () => void }) {
  const w = here();
  const k = computed(() => props.width / (timeline()?.width ?? 1920));
  const from = signal<{ x: number; y: number } | null>(null);
  const to = signal<{ x: number; y: number } | null>(null);
  // the lasso's outline as it is drawn, in frame pixels
  const trail = signal<[number, number][]>([]);
  // with Option (Alt) a click picks the one element alone, and again the one beneath it
  let alone = false;
  let adding = false;
  const box = computed(() => {
    const a = from(),
      b = to();
    if (!a || !b) return null;
    return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
  });
  // the pick a click asked the stage for, still on its way back
  let picking: Promise<void> = Promise.resolve();
  // the component the last click landed on, which a double click opens
  let clicked: { scene: string; layer: string } | null = null;
  const click = async (x: number, y: number) => {
    const r = await pickAt(x / k(), y / k());
    clicked = r.layers.length ? { scene: r.scene, layer: r.layers[0]!.layer } : null;
    w.run(() => {
      if (!r.layers.length) return selection.set(null);
      const s = selection();
      if (!alone) return clickLayer(r.scene, r.layers[0]!.layer, r.layers[0]!.box, adding);
      const at = s?.scope === 'layer' ? r.layers.findIndex((l) => l.layer === s.layer) : -1;
      const next = r.layers[(at + 1) % r.layers.length]!;
      pickLayer(r.scene, next.layer, next.box);
    });
  };
  const marquee = async (b: Region, drawn: [number, number][]) => {
    const region = { x: b.x / k(), y: b.y / k(), w: b.w / k(), h: b.h / k() };
    // as drawn, from where the drag began: an element under that point is picked only whole (runtime/region.ts)
    const path = drawn.map(([x, y]) => [+(x / k()).toFixed(1), +(y / k()).toFixed(1)] as [number, number]);
    const t = +playhead().toFixed(3);
    const r = await hit(t, region, undefined, path);
    w.run(() => {
      // what was picked in another tab is left behind: a region here adds only to what this tab shows
      const before = adding ? pickedHere().map((p) => p.layer) : [];
      const layers = [...new Set([...before, ...r.layers])];
      selection.set({
        scope: 'frame',
        t,
        region,
        path,
        layers,
        scene: r.scene || undefined,
        label: `${tr('pick.circle')} ${regionText(region)}${layers.length ? ' · ' + layers.join(tr('common.list_sep')) : ''}`,
      });
    });
  };
  // the guide draws a box whichever tool is on, so its demo looks as it says
  let lassoing = false;
  const grant = (e: Point, guided = false) => {
    if (!guided) props.onDown?.();
    playing.set(false);
    lassoing = !guided && pickTool() === 'lasso';
    alone = !!e.modifiers?.alt;
    adding = !alone && adds(e.modifiers);
    from.set({ x: e.locationX, y: e.locationY });
    to.set({ x: e.locationX, y: e.locationY });
    trail.set(lassoing ? [[e.locationX, e.locationY]] : []);
  };
  const move = (e: Point) => {
    to.set({ x: e.locationX, y: e.locationY });
    if (!lassoing) return;
    const p = trail(),
      last = p[p.length - 1];
    if (!last || Math.hypot(e.locationX - last[0], e.locationY - last[1]) >= LASSO_STEP) trail.set([...p, [e.locationX, e.locationY]]);
  };
  const release = () => {
    const b = box(),
      a = from(),
      z = to(),
      p = trail();
    from.set(null);
    to.set(null);
    trail.set([]);
    if (p.length >= 3) {
      const lb = outlineBox(p);
      if (lb.w >= 6 && lb.h >= 6) return void marquee(lb, p);
    } else if (!lassoing && a && z && b && (b.w >= 6 || b.h >= 6))
      return void marquee(b, [
        [a.x, a.y],
        [z.x, a.y],
        [z.x, z.y],
        [a.x, z.y],
      ]);
    if (!a) return;
    // a double click opens the component the first click picked (once that pick is back) in a tab; a second click
    // later picks the one beneath
    if (double(a)) return void picking.then(() => w.run(() => clicked && openLayer(clicked.scene, clicked.layer)));
    picking = click(a.x, a.y);
  };
  return (
    <RightMenu items={previewMenu} onOpenChange={(open) => open && pickUnderPointer()} class="absolute inset-0">
      <View
        class="absolute inset-0"
        onMouseMove={bind((e) => !from() && hover(e.position, k()))}
        onMouseLeave={() => hovered.set(null)}
        // two fingers sideways, Shift + wheel or a mouse wheel scrub through time (a swipe across the frame's width is the
        // whole film); Alt + a mouse wheel steps a frame a notch (wheel-scrub.ts)
        onWheel={bind((e) => {
          const t = wheelScrub(e, playhead(), duration(), props.width, timeline()?.fps ?? 30);
          if (t === null) return;
          playing.set(false);
          playhead.set(t);
        })}
        // the guide's pointer drags a box (or clicks) here through these same handlers
        ref={spot('inspector', undefined, { drag: { grant: (e: Point) => grant(e, true), move, release } })}
        onStartShouldSetResponder={() => true}
        onResponderGrant={(e: Point) => grant(e)}
        onResponderMove={move}
        onResponderRelease={release}
        onResponderTerminate={() => {
          from.set(null);
          to.set(null);
          trail.set([]);
        }}
        accessibilityLabel={tr('preview.inspector')}
        testID="inspector"
      >
        <If when={trail().length >= 2}>
          <Outline points={trail()} fill={0.2} testID="lasso" />
        </If>
        <If when={!trail().length && box() && (box()!.w >= 6 || box()!.h >= 6)}>
          {/* a clear fill with a solid 2 pt edge, so it reads over any frame, light or dark */}
          <View
            class="absolute bg-primary/20"
            style={{ left: box()!.x, top: box()!.y, width: box()!.w, height: box()!.h, pointerEvents: 'none' }}
            testID="marquee"
          >
            <View class="absolute inset-x-0 top-0 h-0.5 bg-primary" />
            <View class="absolute inset-x-0 bottom-0 h-0.5 bg-primary" />
            <View class="absolute inset-y-0 left-0 w-0.5 bg-primary" />
            <View class="absolute inset-y-0 right-0 w-0.5 bg-primary" />
          </View>
        </If>
      </View>
    </RightMenu>
  );
}

/** The component under the pointer (dashed) and the picked ones (solid), each with its name on a tab. A picked
 * element's outline is where the stage draws it on the frame shown, so it follows the element as the playhead moves
 * and is gone while the element is off screen; until the stage answers, it is where it was picked. */
function Outlines(props: { width: number }) {
  const k = computed(() => props.width / (timeline()?.width ?? 1920));
  const frame = computed(() => ({ w: timeline()?.width ?? 1920, h: timeline()?.height ?? 1080 }));
  const picks = computed(() => picksOf(selection()));
  const live = computed(() => {
    const f = followed();
    return f && f.key === picksKey(picks()) ? f.boxes : null;
  });
  const still = computed(() => {
    const s = selection();
    if (!s) return [];
    if (s.boxes) return Object.entries(s.boxes).map(([layer, box]) => ({ layer, box }));
    return s.box && s.layer ? [{ layer: s.layer, box: s.box }] : [];
  });
  const shown = computed(() => (picks().length ? (live() ?? still()) : still()));
  return (
    <>
      <If when={hovered() && !picks().some((p) => p.layer === hovered()!.layer)}>
        <Box
          box={hovered()!.box}
          name={hovered()!.layer}
          icon={elementIcon(hovered()!.layer)}
          strong={false}
          k={k()}
          frame={frame()}
          label={elementLabel(hovered()!.layer)}
          testID="hovered-box"
        />
      </If>
      {shown().map((b) => (
        <Box
          box={b.box}
          name={b.layer}
          icon={elementIcon(b.layer)}
          strong
          k={k()}
          frame={frame()}
          label={elementLabel(b.layer)}
          testID={`picked-box-${b.layer}`}
        />
      ))}
      {/* a circled region: what is in it on the frame shown, which changes as the playhead moves through its stretch */}
      {Object.entries(regionNow()).map(([name, b]) => (
        <Box box={b} name={name} icon={elementIcon(name)} strong k={k()} frame={frame()} label={elementLabel(name)} testID={`region-now-${name}`} />
      ))}
    </>
  );
}

const showing = scopedComputed(() => !!(composition() || asset() || reference() || mediaFile() || docItem()));
/** A tab with nothing to play or check: a picture or sound, or a text. A layer's tab plays its element unless its
 * source is asked for. */
const still = () => !!(mediaFile() || (docItem() && (!layerFocus() || layerSource())));

/**
 * A copy taken from another project says so, and that changing it changes only this project's copy (the default).
 * 也改原件 writes it back over the original there, after one confirmation, as a version the original project keeps.
 */
const confirming = scoped(false);
const wrote = scoped('');
scopeEffect(() => {
  composition();
  asset();
  confirming.set(false);
  wrote.set('');
});
function CopyNote() {
  const from = computed(() => timeline()?.from ?? null);
  const where = () => from()?.projectName ?? tr('common.another_project');
  const write = async () => {
    const w = here();
    const kind = composition() ? 'composition' : 'asset';
    await op('update_original', { kind, name: composition() || asset() });
    await w.run(() => {
      confirming.set(false);
      wrote.set(tr('preview.wrote_back', { where: where() }));
      return refresh();
    });
  };
  return (
    <If when={from()}>
      <View
        class="mx-(--space-7) mb-(--space-2) flex-row flex-wrap items-center gap-(--space-3) rounded-(--radius-lg) bg-secondary-container px-(--space-4) py-(--space-2)"
        testID="copy-note"
      >
        <Icon name="folder-input" size={16} tone="on-secondary-container" />
        <Text class="flex-1 text-(length:--type-body-small) leading-(--type-body-small-line) text-on-secondary-container">
          {wrote() || (confirming() ? tr('preview.write_back_confirm', { where: where(), name: from()?.name }) : tr('preview.copied_from', { where: where() }))}
        </Text>
        <If when={!wrote()}>
          <If
            when={confirming()}
            else={<Button label={tr('preview.update_original')} variant="text" size="sm" onPress={() => confirming.set(true)} testID="update-original" />}
          >
            <Button label={tr('common.cancel')} variant="text" size="sm" onPress={() => confirming.set(false)} testID="update-original-cancel" />
            <Button label={tr('preview.write_back')} variant="tonal" size="sm" onPress={() => void write()} testID="update-original-confirm" />
          </If>
        </If>
      </View>
    </If>
  );
}

function Toolbar() {
  // the format is changed in Settings, what waits and what the checks found are counted in the 反馈与历史 panel's
  // header: the preview's own header keeps its room for the tabs (when they run along it), and export as an icon
  return (
    <PanelHeader icon="video" title={tr('panel.preview')} handle={PREVIEW}>
      {/* tabs down the preview's side leave the header to the title and the tools at its right end */}
      <If when={tabsLayout() === 'horizontal'} else={<View class="flex-1" />}>
        <OpenTabs />
      </If>
      {/* a layer's tab plays its element; its source (a code layer's page, any other element's JSON) is one press away */}
      <If when={layerFocus()}>
        <IconButton
          icon={layerSource() ? 'clapperboard' : 'file-code'}
          label={layerSource() ? tr('preview.layer_preview') : tr('preview.layer_source')}
          size="sm"
          variant={layerSource() ? 'tonal' : 'standard'}
          onPress={() => {
            playing.set(false);
            layerSource.set(!layerSource());
          }}
          testID="layer-source"
        />
      </If>
      <If when={composition() && !reference() && !still() && !layerFocus()}>
        <ExportButton />
      </If>
    </PanelHeader>
  );
}

/** "6.2", "6.2s", "0:06.2" or "1:02" as seconds; null when it is not a time. */
export function parseTime(text: string): number | null {
  const m = text
    .trim()
    .replace(/s$/, '')
    .match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/);
  return m ? Number(m[1] ?? 0) * 60 + Number(m[2]) : null;
}

/**
 * The time under the preview as one chip: the left half switches what it counts (a timestamp or frames), the right
 * half shows where the playhead is and takes a time or a frame number to go to, following as it is typed.
 */
function Clock(props: { jump: string; onJump: (v: string) => void }) {
  const fps = () => timeline()?.fps ?? 30;
  const d = () => duration();
  const frames = () => timeUnit() === 'frame';
  const editing = signal(false);
  let field: InputRef | undefined;
  const now = () => (frames() ? String(Math.round(playhead() * fps())) : stamp(playhead()));
  const go = (v: string) => {
    const t = frames() ? (/^\d+$/.test(v.trim()) ? Number(v.trim()) / fps() : null) : parseTime(v);
    if (t === null) return;
    playing.set(false);
    seek(Math.min(t, Math.max(0, d() - 1 / fps())));
  };
  return (
    <View class="h-10 flex-row items-center rounded-(--radius) bg-muted" testID="clock-chip">
      <Press
        onPress={() => setTimeUnit(frames() ? 'time' : 'frame')}
        accessibilityLabel={frames() ? tr('preview.in_frames') : tr('preview.in_seconds')}
        class="h-10 flex-row items-center gap-(--space-1) rounded-l-(--radius) pl-(--space-3) pr-(--space-2) hover:bg-accent"
        testID="clock-unit"
      >
        {/* the mark at the size of the unit beside it, not over it */}
        <Icon name={frames() ? 'film' : 'clock'} size={14} tone="muted-foreground" />
        <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-medium text-muted-foreground">
          {frames() ? tr('preview.frames_unit') : tr('preview.seconds_unit')}
        </Text>
      </Press>
      <Input
        value={editing() ? props.jump : now()}
        onChange={({ value }) => {
          props.onJump(value);
          // the frame follows as it is typed
          go(value);
        }}
        // the time it shows stays in to edit, the caret after it: frame 30, ⌫ and 8 go to 38
        onFocus={() => {
          props.onJump(now());
          editing.set(true);
        }}
        onBlur={() => editing.set(false)}
        onSubmit={() => {
          // Return goes there and gives the keys back to the shortcuts
          props.onJump('');
          editing.set(false);
          field?.blur();
        }}
        ref={(r: InputRef) => (field = r)}
        placeholder={now()}
        accessibilityLabel={frames() ? tr('preview.go_frame') : tr('preview.go_time')}
        class="h-10 w-24 px-(--space-2) tabular-nums text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground placeholder:text-muted-foreground"
        testID="clock"
      />
    </View>
  );
}

type DocText = { title: string; format: 'markdown' | 'code'; language?: string; text: string; path?: string };
// a document at reading size: body text, headings that step down, tables and code at the body's small size
const DOC_MD = {
  paragraph: 'text-(length:--type-body-large) leading-(--type-body-large-line)',
  heading: 'mt-(--space-4) text-(length:--type-title-large) leading-(--type-title-large-line) font-semibold',
  list: 'gap-(--space-1)',
  code: 'rounded-(--radius-sm) bg-surface-container-high px-(--space-2) text-(length:--type-body-medium) leading-(--type-body-medium-line)',
  codeBlock: 'rounded-(--radius) text-(length:--type-body-medium) leading-(--type-body-medium-line)',
};
function wrapCode(b: TextViewBlock): TextViewBlock {
  if (b.type === 'codeBlock') return { ...b, wrap: true };
  if (b.type === 'blockquote' || b.type === 'details') return { ...b, children: b.children.map(wrapCode) };
  if (b.type === 'list') return { ...b, items: b.items.map((i) => ({ ...i, children: i.children.map(wrapCode) })) };
  return b;
}
/** A rule, a skill or a code file, read: Markdown as a page, code in a block, nothing to edit (the agent edits). */
function DocStage(props: { item: string }) {
  const doc = signal<DocText | null>(null);
  const failed = signal('');
  effect(() => {
    const [kind, ...rest] = props.item.split(':');
    doc.set(null);
    failed.set('');
    op<DocText>('read_item', { kind, name: rest.join(':') }).then(doc.set, (e: Error) => failed.set(e.message));
  });
  // code shows as one block in its language; long lines wrap at the page's width, here and in a Markdown page's code
  const page = (): TextViewDocument => {
    const d = doc();
    if (!d) return { blocks: [] };
    if (d.format === 'code') return { blocks: [{ type: 'codeBlock', language: d.language ?? undefined, code: d.text.replace(/\n$/, ''), wrap: true }] };
    const md = TextView.parse(d.text);
    return { ...md, blocks: md.blocks.map(wrapCode) };
  };
  return (
    <View class="flex-1 pl-(--space-3)" testID="doc-stage">
      <If when={!failed()} else={<Empty icon="circle-exclamation-point" title={docTitle(props.item)} body={failed()} />}>
        <Scroll class="flex-1 rounded-(--radius-xl) bg-surface-container-lowest" contentClass="gap-(--space-3) p-(--space-6)">
          <If when={doc()?.path}>
            <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID="doc-path">
              {doc()?.path ?? ''}
            </Text>
          </If>
          <TextView document={page()} class="text-(length:--type-body-large) leading-(--type-body-large-line) text-foreground" classes={DOC_MD} />
        </Scroll>
      </If>
    </View>
  );
}

/** The frame while the stage loads: a pulsing block at the composition's size with its name and format, then why it
 * waits or failed (the step and the stage's own words), with Retry and Copy details to report it. */
function StageSkeleton() {
  const pulse = createMotion({ initial: { opacity: 1 } });
  void pulse.play({ keyframes: { opacity: [1, 0.55, 1] }, duration: 1600, iterations: 'infinite' });
  const t = () => trace();
  const tl = () => {
    const x = timeline();
    return x && (x.composition === (composition() || null) || x.asset === (asset() || null)) ? x : null;
  };
  // what the tab calls it: a composition's title, else its file name
  const name = () =>
    (reference()
      ? reference().split('/').pop()
      : composition()
        ? (info()?.compositions.find((c) => c.name === composition())?.title ?? composition())
        : asset()) ?? '';
  const meta = () => (tl() ? `${tl()!.width}×${tl()!.height} · ${tl()!.fps} fps · ${tl()!.duration.toFixed(1)} s` : '');
  /** The step a slow load waits on: the document (web), the frame taking it, or the stage drawing it. */
  const waiting = () => {
    const last = t()?.steps.at(-1)?.step;
    return last === 'sent' ? 'stage' : last === 'document' || !WEB ? 'sent' : 'document';
  };
  const status = () =>
    !stageHtml()
      ? tr('preview.no_server')
      : failed()
        ? tr('preview.failed', { step: tr(`preview.step.${t()!.error!.step}`) })
        : slow()
          ? tr('preview.slow', { s: String(SLOW_MS / 1000), step: tr(`preview.wait.${waiting()}`) })
          : tr('preview.loading');
  const stuck = () => failed() || slow() || !stageHtml();
  return (
    // an opaque ground: the stage's frame, blank until it draws, never shows through the pulse
    <View
      class="absolute inset-0 bg-surface-container"
      style={{ pointerEvents: 'box-none' }}
      testID={failed() ? 'stage-failed' : slow() ? 'stage-slow' : 'stage-loading'}
    >
      <If when={!stuck()}>
        <View class="absolute inset-0 bg-surface-container-high" style={{ ...pulse.style, pointerEvents: 'none' }} />
      </If>
      <View class="absolute inset-0 items-center justify-center gap-(--space-2) p-(--space-6)" style={{ pointerEvents: 'box-none' }}>
        <If when={stuck()}>
          <Icon name="circle-exclamation-point" size={24} tone={failed() ? 'destructive' : 'muted-foreground'} />
        </If>
        <If when={name()}>
          <Text class="text-center text-(length:--type-title-small) leading-(--type-title-small-line) font-medium text-foreground" testID="stage-skeleton-name">
            {name()}
          </Text>
        </If>
        <If when={meta()}>
          <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID="stage-skeleton-meta">
            {meta()}
          </Text>
        </If>
        <Text class="text-center text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground" testID="stage-status">
          {status()}
        </Text>
        <If when={failed() && t()?.error?.message}>
          <Text class="text-center text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID="stage-error">
            {`${t()!.error!.message} · ${t()!.error!.ref}`}
          </Text>
        </If>
        <If when={stuck() && stageHtml()}>
          <View class="flex-row gap-(--space-2) pt-(--space-2)">
            <Button label={tr('preview.retry')} icon="refresh-cw" variant="tonal" size="sm" onPress={retry} testID="stage-retry" />
            <Button label={tr('preview.copy_details')} icon="copy" variant="text" size="sm" onPress={copyDiagnosis} testID="stage-copy" />
          </View>
        </If>
      </View>
    </View>
  );
}

/** The frame's inset from the preview's sides (--space-7), and from its top when there is room. */
const FRAME_INSET = 24;

export function PreviewPane() {
  const jump = signal('');
  // the frame fits the room it has, by width and by height, at the composition's aspect
  const room = signal({ width: 0, height: 0 });
  const size = computed(() => {
    const w = timeline()?.width ?? 16,
      h = timeline()?.height ?? 9;
    const k = Math.max(0, Math.min(room().width / w, room().height / h));
    return { width: Math.floor(w * k), height: Math.floor(h * k) };
  });
  // the frame stands at the top, as far from it as from the sides (or less, when that is all the room there is): what
  // height is left goes under it, by the play bar, where the selection toolbar and what was said open
  const top = () => Math.min(FRAME_INSET, Math.max(0, room().height - size().height));
  const d = computed(() => duration() || 1);
  // the preview's own stop for the keyboard focus: a press on the frame, around it or on the play bar takes the focus
  // off the button or field that had it (a header's menu button, the composer), so the keys are the preview's: Space
  // plays, as in an editor, even after Tab had focused a control
  let keys: ViewRef | undefined;
  const takeKeys = () => keys?.focus();
  const around = dragTime(
    () => size().width,
    () => showing() && !comparing(),
    takeKeys,
  );
  return (
    <Panel id={PREVIEW} testID="panel-preview">
      <Toolbar />
      <CopyNote />
      <MediaNote />
      <View class="flex-1 flex-row pr-(--space-3) pb-(--space-3)">
        {/* the tab column at the preview's side (none when the tabs run along its header) */}
        <TabSide>
          {/* a picture or a sound has no stage or timeline: it is looked at, or listened to; a file still coming, its progress */}
          <If
            when={!still() && !fileWaiting()}
            else={docItem().startsWith('tokens:') ? <TokensPane /> : docItem() ? <DocStage item={docItem()} /> : <MediaStage path={mediaFile()} />}
          >
            <View ref={(r: ViewRef) => (keys = r)} focusable class="flex-1">
              {/* held and dragged sideways on the empty space around the frame, time moves (a drag across the frame's width
            is the whole film, as the wheel), and a tap plays or pauses; the frame keeps every press on it (to pick, box, circle) */}
              <View
                class={`flex-1 items-center px-(--space-7) ${showing() && !comparing() ? 'justify-start' : 'justify-center'}`}
                style={{ cursor: showing() && !comparing() ? scrubCursor(around.held()) : 'auto' }}
                onLayout={bind((e) => room.set({ width: e.bounds.size.width - 2 * FRAME_INSET, height: e.bounds.size.height }))}
                {...around.props}
                ref={spot('preview-around', undefined, { drag: around.drag })}
                testID="preview-around"
              >
                <If when={showing()} else={<Empty icon="clapperboard" title={tr('preview.empty_title')} body={tr('preview.empty_body')} />}>
                  <If when={!comparing()} else={<CompareStage room={room()} />}>
                    <View style={{ width: size().width, height: size().height, marginTop: top(), cursor: ARROW }} onStartShouldSetResponder={() => true}>
                      <View ref={spot('stage-frame')} class="absolute inset-0 overflow-hidden" testID="stage-frame">
                        <If when={stageHtml()}>
                          <WebView
                            ref={bind(attachStage)}
                            src={stageSrc() || undefined}
                            html={stageSrc() ? undefined : stageHtml()}
                            baseUrl={`${base()}/runtime/stage.html`}
                            scrollable={false}
                            onMessage={bind((e) => onMessage(e.data))}
                            class="absolute inset-0"
                            testID="stage"
                          />
                        </If>
                        {/* the stage says when it has drawn the composition (stage-ready): the native check (test/native.test.tsx)
                tells a stage that never loaded from a picture that misses the WebView */}
                        <If when={ready()}>
                          <View class="absolute left-0 top-0 h-px w-px" style={{ pointerEvents: 'none' }} testID="stage-ready" />
                        </If>
                        <PickedRegion width={size().width} />
                      </View>
                      <Canvas width={size().width} height={size().height} onDown={takeKeys} />
                      <Outlines width={size().width} />
                      <CropFrame k={size().width / (timeline()?.width ?? 1920)} />
                      {/* until then, the frame at its own size: what is coming, and when it is slow or fails, why, with a retry
                    and the details to report; above the canvas so its buttons take presses */}
                      <If when={!ready()}>
                        <StageSkeleton />
                      </If>
                    </View>
                  </If>
                </If>
                {/* what was said, opened from its tick on the play bar (or its row in 历史): its thread, over the frame's foot */}
                <SaidCard />
              </View>
              <If when={showing()}>
                <View class="gap-(--space-1) px-(--space-7) pb-(--space-3) pt-(--space-3)">
                  {/* a compare tab: how the two versions are looked at, over the bar they play on, and going back to before */}
                  <CompareBar end={<RevertButton />} />
                  {/* the bar has the panel's whole width: it is the one place time is picked and what was said is marked */}
                  <View class="flex-row items-center gap-(--space-3)">
                    <PlayBar d={d()} onDown={takeKeys} badge />
                    {/* feedback on the whole frame shown, nothing picked first: the same toolbar, about every element on it */}
                    <If when={composition() && !layerFocus()}>
                      {/* its hint names its key (C, or what the person set in Settings) */}
                      <View tooltip={<Hint>{tr('preview.comment_frame_hint', { keys: keyLabel('comment') })}</Hint>} testID="comment-frame-hint">
                        <Button
                          label={tr('common.comment')}
                          icon="message-square-plus"
                          variant="tonal"
                          size="sm"
                          onPress={() => void pickWholeFrame().then(sayAboutIt)}
                          testID="comment-frame"
                        />
                      </View>
                    </If>
                  </View>
                  {/* in a narrow preview (the tab column beside it) the frame's tools wrap under the play controls */}
                  <View class="flex-row flex-wrap items-center gap-(--space-4)" testID="tool-row">
                    {/* while playing waits for frames (it never skips one), a ring turns around the button */}
                    <View class="relative items-center justify-center">
                      <IconButton
                        icon={playing() ? 'pause' : 'play'}
                        label={playing() ? tr(buffering() ? 'preview.pause_buffering' : 'preview.pause') : tr('preview.play')}
                        variant="filled"
                        onPress={() => playing.set(!playing())}
                        testID="play"
                      />
                      {/* 56 px around the 40 px button: the ring's stroke clear of its edge */}
                      <If when={buffering()}>
                        <View class="pointer-events-none absolute" style={{ left: -8, top: -8 }}>
                          <CircularProgress size={56} testID="play-buffering" />
                        </View>
                      </If>
                    </View>
                    <Clock jump={jump()} onJump={jump.set} />
                    {/* off: playing stops at the end; on: it starts again from the beginning */}
                    <IconButton
                      icon="repeat"
                      label={looping() ? tr('preview.loop_off') : tr('preview.loop_on')}
                      variant={looping() ? 'tonal' : 'standard'}
                      onPress={() => looping.set(!looping())}
                      testID="loop"
                    />
                    {/* the compositions that use this one: up a level, to the element that shows it */}
                    <If when={composition() && !layerFocus()}>
                      <UsedIn />
                    </If>
                    {/* what this tab hides or shows alone, in room already free; then the frame's tools at the row's right end (Segmented's self-start keeps it centred) */}
                    <VisibilitySlot />
                    <View class="flex-row items-center gap-(--space-2)">
                      <PickMode />
                      <PickTool />
                    </View>
                  </View>
                </View>
              </If>
            </View>
          </If>
        </TabSide>
      </View>
    </Panel>
  );
}

export { DocStage, PlayBar, StageSkeleton, quote, showing, still };
