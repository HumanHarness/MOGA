// The preview: MOGA's own stage in a web view (the renderer's page, so what shows is what renders) and a scrubber.
// A person points at components, not pixels: hovering outlines the component under the pointer, a click picks it (a
// second click at the same place picks the one beneath), and a card by it takes a comment or a judgement on it over
// a stretch of time. Circling a region stays for what is not one component.
import { elementIcon, elementLabel } from './labels';
import { computed, createMotion, effect, Scroll, signal, Text, untracked, View, type PinchEvent, type ViewRef, type WheelEvent } from 'nsh';
import { TextView, type TextViewBlock, type TextViewDocument } from 'nsh/base';
import { Button, Hint, IconButton } from '../ui/button';
import { keyLabel, step } from '../shortcuts';
import { spot, type Point } from '../ui/spot';
import { wheelScrub } from './wheel-scrub';
import { aroundWheel } from './preview-wheel';
import { previewZoom, ZoomedFrame, type FrameZoom } from './preview-zoom';
import type { Region } from '../api';
import { Box } from '../ui/pick-box';
import { op, WEB } from '../api';
import { asset, composition, info, reference, mediaFile, docItem, playhead, playing, quote, selection, timeline, duration, refresh } from '../store';
import { readerNow } from './cloud-sync';
import { layerFocus, layerSource } from './layer-focus';
import { regionText } from './describe';
import { Icon } from '../ui/icon';
import { Panel, PanelHeader } from '../ui/panel';
import { RightMenu } from '../ui/menu';
import { pickUnderPointer, previewMenu } from './preview-menu';
import { Empty } from '../ui/surface';
import { PREVIEW } from '../panels';
import { toggleLayer, pickedHere, pickLayer, commentOnPreviewed, openLayer, picksOf } from './feedback';
import { docTitle } from './tabs';
import { TabSide } from './tab-column';
import { ExportButton } from './export';
import { BakeCount, BakePlayButton } from './bake-play';
import { PreviewQuality } from './preview-quality-menu';
import { CompareBar, CompareScope, CompareStage, compareFrame, comparing } from './compare';
import { ExitCompare, RevertButton } from './history';
import { HistoryButton } from './history-popover';
import { CheckCount } from './inbox';
import { StageRefresh } from './stage-refresh';
import { dragTime, PlayBar } from './preview-time';
import { SnapToggle } from './param-keys';
import { CurveArea, CurveToggle } from './curve-area';
import { CropFrame } from './crop-trim';
import { UsedIn } from './used-in';
import { scrubCursor } from '../ui/cursors';
import { SaidCard } from './playbar-ticks';
import { PlayOptions } from './play-options';
import { Clock } from './preview-clock';
import { DRAG_SLOP, pressBegins, secondPressAt } from './double-press';
import { picksAlone } from './pick-mode';
import { PreviewTools } from './preview-tools';
import { PresenceStack } from './presence';
import { FollowChip } from './follow';
import { JustChanged, OthersOnStage } from './presence-stage';
import { LASSO_STEP, opensAt, Outline, outlineBox, pickTool } from './preview-pick';
import { t as tr } from 'nsh/i18n';
import { TokensPane } from './tokens';
import { MediaNote, fileWaiting } from './preview-media';
import { StillMedia, marketOn } from './market-preview';
import { bind, here, scoped, scopedComputed, scopeEffect } from '../scope';
import { LinearProgress } from '../ui/progress';
import { StageView } from './stage-view';
import {
  SLOW_MS,
  copyDiagnosis,
  failed,
  followed,
  followList,
  hit,
  hovered,
  loadProgress,
  picksKey,
  post,
  ready,
  retry,
  slow,
  st,
  stageHtml,
  trace,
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
 * click or a marquee adds to what is picked (docs/decisions/studio.md#selection-model): a click on a component already
 * picked takes it out, a click on nothing lets everything go. Option (Alt) picks the one component alone instead, and
 * again the one beneath it.
 */
function Canvas(props: { width: number; height: number; onDown?: () => void; zoom?: FrameZoom }) {
  const w = here();
  const k = computed(() => props.width / (timeline()?.width ?? 1920));
  const from = signal<{ x: number; y: number } | null>(null);
  const to = signal<{ x: number; y: number } | null>(null);
  // the lasso's outline as it is drawn, in frame pixels
  const trail = signal<[number, number][]>([]);
  // with Option (Alt) a click picks the one element alone, and again the one beneath it
  let alone = false;
  let adding = false;
  let single = false; // 点击只选一个 with no key held: a click or a marquee picks anew (pick-mode.tsx)
  const box = computed(() => {
    const a = from(),
      b = to();
    if (!a || !b) return null;
    return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
  });
  // the pick a click asked the stage for, still on its way back
  let picking: Promise<void> = Promise.resolve();
  // what the last click landed on, which a double click opens
  let clicked: { scene: string; layer: string } | null = null;
  const click = async (x: number, y: number) => {
    const r = await pickAt(x / k(), y / k());
    clicked = opensAt(r);
    w.run(() => {
      if (!r.layers.length) return selection.set(null);
      const s = selection();
      if (!alone) return (single ? pickLayer : toggleLayer)(r.scene, r.layers[0]!.layer, r.layers[0]!.box);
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
    pressBegins();
    playing.set(false);
    lassoing = !guided && pickTool() === 'lasso';
    alone = !!e.modifiers?.alt;
    single = !alone && picksAlone(e.modifiers);
    adding = !alone && !single;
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
      if (lb.w >= DRAG_SLOP && lb.h >= DRAG_SLOP) return void marquee(lb, p);
    } else if (!lassoing && a && z && b && (b.w >= DRAG_SLOP || b.h >= DRAG_SLOP))
      return void marquee(b, [
        [a.x, a.y],
        [z.x, a.y],
        [z.x, z.y],
        [a.x, z.y],
      ]);
    if (!a) return;
    // a double click opens the component the first click picked (once that pick is back) in a tab; a second click
    // later picks the one beneath
    if (secondPressAt(a)) return void picking.then(() => w.run(() => clicked && openLayer(clicked.scene, clicked.layer)));
    picking = click(a.x, a.y);
  };
  return (
    <RightMenu items={previewMenu} onOpenChange={(open) => open && pickUnderPointer()} class="absolute inset-0">
      <View
        class="absolute inset-0"
        // a middle-button drag moves a zoomed-in picture, wherever on the frame it starts (preview-zoom.tsx)
        onMouseMove={bind((e) => props.zoom?.middle(e) || (!from() && hover(e.position, k())))}
        onMouseLeave={() => hovered.set(null)}
        onPinch={bind((e: PinchEvent) => props.zoom?.pinch(e))}
        // two fingers sideways, Shift + wheel or a mouse wheel scrub through time (a swipe across the frame's width is the
        // whole film); Alt + a mouse wheel steps a frame a notch (wheel-scrub.ts)
        onWheel={bind((e) => {
          // a pinch's Ctrl/⌘ wheel zooms; zoomed in, two fingers move the picture (preview-view.ts)
          if (props.zoom?.wheel(e)) return;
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
        <If when={!trail().length && box() && (box()!.w >= DRAG_SLOP || box()!.h >= DRAG_SLOP)}>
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
  // what the stage says it draws now, for this window's picks and the others' (presence-stage.tsx)
  const all = computed(() => {
    const f = followed();
    return f && f.key === picksKey(followList()) ? f.boxes : null;
  });
  const live = computed(() => all()?.filter((b) => picks().some((p) => p.layer === b.layer)) ?? null);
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
      {/* where the others on this composition are: their picks outlined in their colour (presence-stage.tsx) */}
      <OthersOnStage boxes={all()} k={k()} frame={frame()} />
      <JustChanged boxes={all()} k={k()} frame={frame()} />
      {/* a circled region: what is in it on the frame shown, which changes as the playhead moves through its stretch */}
      {Object.entries(regionNow()).map(([name, b]) => (
        <Box box={b} name={name} icon={elementIcon(name)} strong k={k()} frame={frame()} label={elementLabel(name)} testID={`region-now-${name}`} />
      ))}
    </>
  );
}

const showing = scopedComputed(() => !!(composition() || asset() || reference() || mediaFile() || docItem()));
/** A tab with nothing to edit: a picture or sound, a text, a market preview; a layer's tab unless its source is asked. */
const still = () => !!(mediaFile() || marketOn() || (docItem() && (!layerFocus() || layerSource())));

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
  // the format is changed in Settings: the header keeps the title and its tools at the right end, export as an icon
  return (
    <PanelHeader icon="video" title={tr('panel.preview')} handle={PREVIEW}>
      {/* the tabs are down the preview's side (tab-column.tsx): the header is the title, up a level to the compositions
      that use this one (in an element's own tab, the composition holding it), and the tools at its right end */}
      <If when={composition()}>
        <UsedIn />
      </If>
      {/* a refresh of the frame that takes a while, or failed (stage-refresh.tsx): never a cover over the frame */}
      <StageRefresh />
      {/* whom the preview follows, if anyone (follow.tsx), and who else is on the project: the other windows and the
      agents at work (presence.tsx) */}
      <FollowChip />
      <PresenceStack />
      {/* how a click and a drag on the frame pick, in the free space, or folded into a settings button when it is narrow */}
      <PreviewTools on={!!composition() && !still() && !comparing()} />
      {/* in compare mode, in their place: what the frames show (the whole frame, the element alone, an asset alone) */}
      <CompareScope />
      {/* how the preview draws while it plays (picked here, by the picture, and kept on this device); what the checks found */}
      <If when={composition() && !still()}>
        <PreviewQuality />
        <CheckCount />
      </If>
      {/* what changed the element or composition in front, and the whole project's versions, taken back from here */}
      <HistoryButton />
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

/** The frame while the stage loads: a pulsing block at the composition's size with its name, format and how far the load
 * is, then why it waits or failed (the step and the stage's own words), with Retry and Copy details to report it. */
function StageSkeleton() {
  const pulse = createMotion({ initial: { opacity: 1 } });
  void pulse.play({ keyframes: { opacity: [1, 0.55, 1] }, duration: 1600, iterations: 'infinite' });
  const t = () => trace();
  const tl = () => {
    const x = timeline();
    return x && (x.composition === (composition() || null) || x.asset === (asset() || null)) ? x : null;
  };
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
        <If when={!failed() && stageHtml()}>
          <View class="w-40">
            <LinearProgress value={loadProgress} testID="stage-progress" />
          </View>
        </If>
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

/** The frame's margin under the header (--space-5), level with the tab column's pin block and as far as the play
 * controls stand from the panel's foot. */
const FRAME_TOP = 16;
/** Its margin at its sides (--space-7), from the panel's edge and from the column: a comment's tick on the play bar is
 * centred on its moment, so one at 0 s hangs half its width past the track's start and needs this room. On the right
 * it is --space-5 here and the body's --space-3, or the column's own --space-3 (tab-column.tsx). */
const FRAME_LEFT = 24;
const FRAME_RIGHT = 16;
/** How wide the control row must be for 批注 to say its name; narrower, it is its icon, as tall as play beside it. Where
 * the preview bakes, bake, then play sits between them (40 px and a gap). */
const ROW_WORDS = WEB ? 480 : 532;
/** The room the right group must have free at its left for how far a bake, then play is (BakeCount, "55 / 55 秒"). */
const COUNT_ROOM = 88;

/** An action's name with its keys as this platform writes them, for a tooltip; the name alone when it has none. */
const withKeys = (label: string, id: string) => (keyLabel(id) ? tr('preview.with_keys', { label, keys: keyLabel(id) }) : label);

export function PreviewPane() {
  const jump = signal('');
  const rowWidth = signal(0);
  /** The right group's free room at its left (its controls sit at its right end). */
  const restRoom = signal(0);
  // the frame fits the room it has, by width and by height, at the composition's aspect
  const room = signal({ width: 0, height: 0 });
  // zoomed in, the frame grows past its box up to the whole room and is cut to it (preview-zoom.tsx)
  const zoom = previewZoom(room, () => comparing() || !showing());
  const shown = zoom.shown;
  const bodyWheel = aroundWheel(() => frameWidth(), showing);
  const d = computed(() => duration() || 1);
  // the preview's own stop for the keyboard focus: a press on the frame, around it or on the play bar takes the focus
  // off the button or field that had it (a header's menu button, the composer), so the keys are the preview's: Space
  // plays, as in an editor, even after Tab had focused a control
  let keys: ViewRef | undefined;
  const takeKeys = () => keys?.focus();
  const frameWidth = () => (comparing() ? compareFrame(room()).width : shown().mask.width);
  const around = dragTime(frameWidth, () => showing(), takeKeys);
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
            else={docItem().startsWith('tokens:') ? <TokensPane /> : docItem() ? <DocStage item={docItem()} /> : <StillMedia path={mediaFile()} />}
          >
            {/* a sideways swipe anywhere in the body scrubs, not only over the frame (preview-wheel.ts); a pinch zooms, Space the hand */}
            <View ref={(r: ViewRef) => (keys = r)} focusable class="flex-1" {...zoom.body(bind((e: WheelEvent) => bodyWheel(e)))}>
              {/* held and dragged sideways on the empty space around the frame, time moves (a drag across the frame's width
            is the whole film, as the wheel), and a tap plays or pauses, around compare mode's frames too; a frame keeps its presses */}
              <View
                class={`flex-1 items-center pl-(--space-7) pr-(--space-5) pt-(--space-5) ${showing() && !comparing() ? 'justify-start' : 'justify-center'}`}
                style={{ cursor: showing() ? scrubCursor(around.held()) : 'auto' }}
                onLayout={bind((e) => room.set({ width: e.bounds.size.width - FRAME_LEFT - FRAME_RIGHT, height: e.bounds.size.height - FRAME_TOP }))}
                {...around.props}
                ref={spot('preview-around', undefined, { drag: around.drag })}
                testID="preview-around"
              >
                <If when={showing()} else={<Empty icon="clapperboard" title={tr('preview.empty_title')} body={tr('preview.empty_body')} />}>
                  <If when={!comparing()} else={<CompareStage room={room()} />}>
                    <ZoomedFrame zoom={zoom}>
                      <View ref={spot('stage-frame')} class="absolute inset-0 overflow-hidden" testID="stage-frame">
                        <If when={stageHtml()}>
                          <StageView />
                        </If>
                        {/* the stage says when it has drawn the composition (stage-ready): the native check (test/native.test.tsx)
                tells a stage that never loaded from a picture that misses the WebView */}
                        <If when={ready()}>
                          <View class="absolute left-0 top-0 h-px w-px" style={{ pointerEvents: 'none' }} testID="stage-ready" />
                        </If>
                        <PickedRegion width={shown().image.width} />
                      </View>
                      <Canvas width={shown().image.width} height={shown().image.height} onDown={takeKeys} zoom={zoom.onFrame} />
                      <Outlines width={shown().image.width} />
                      <CropFrame k={shown().image.width / (timeline()?.width ?? 1920)} />
                      {/* until then, the frame at its own size: what is coming, and when it is slow or fails, why, with a retry
                    and the details to report; above the canvas so its buttons take presses */}
                      <If when={!ready()}>
                        <StageSkeleton />
                      </If>
                    </ZoomedFrame>
                  </If>
                </If>
                {/* what was said, opened from its icon on the play bar (or its row in 历史): its thread, over the frame's foot */}
                <SaidCard />
              </View>
              <If when={showing()}>
                <View class="gap-(--space-1) pl-(--space-7) pr-(--space-5) pb-(--space-3) pt-(--space-3)">
                  {/* compare mode: the way out, how the two versions are looked at, over the bar they play on, and taking the change back */}
                  <CompareBar start={<ExitCompare />} end={<RevertButton />} />
                  {/* the play bar, a line of its own as wide as the preview: rows of moments over its track grow it upward */}
                  <View class="flex-row">
                    <PlayBar d={d()} onDown={takeKeys} badge />
                  </View>
                  {/* an element's tab: the curve of the value picked, right under the track, its time lined up with it (curve-area.tsx) */}
                  <CurveArea />
                  {/* under it the controls: what plays and what is said at the left, where the playhead is and how it is
                  heard at the right; a row too narrow for both puts the right group on a line of its own, still at the right */}
                  <View class="flex-row flex-wrap items-center gap-(--space-3)" onLayout={(e) => rowWidth.set(e.bounds.size.width)} testID="tool-row">
                    <View class="flex-row items-center gap-(--space-3)" testID="tool-row-start">
                      <IconButton
                        icon={playing() ? 'pause' : 'play'}
                        label={playing() ? tr('preview.pause') : tr('preview.play')}
                        variant="filled"
                        onPress={() => playing.set(!playing())}
                        testID="play"
                      />
                      {/* bake the seconds from here on, then play them at the film's rate (bake-play.tsx) */}
                      <BakePlayButton />
                      {/* feedback on what the tab shows, whole, at the playhead; what is picked stays as it is; its hint names
                    its key (C, or what the person set in Settings); as tall as play, and in a narrow row its icon alone */}
                      {/* nothing to write on a project this device only views (a link's view, a reader) */}
                      <If when={composition() && !info()?.view && !readerNow()}>
                        <View tooltip={<Hint>{tr('preview.comment_frame_hint', { keys: keyLabel('comment') })}</Hint>} testID="comment-frame-hint">
                          <If
                            when={rowWidth() >= ROW_WORDS}
                            else={
                              <IconButton
                                icon="message-square-plus"
                                label={tr('common.comment')}
                                variant="tonal"
                                onPress={commentOnPreviewed}
                                testID="comment-frame"
                              />
                            }
                          >
                            <Button
                              label={tr('common.comment')}
                              icon="message-square-plus"
                              variant="tonal"
                              onPress={commentOnPreviewed}
                              testID="comment-frame"
                            />
                          </If>
                        </View>
                      </If>
                      {/* undo and redo the project's last change, as their keys do; each names its keys on hover; none on a
                      project this device only views */}
                      <If when={!info()?.view && !readerNow()}>
                        <View class="flex-row items-center gap-(--space-1)">
                          <IconButton
                            icon="undo-2"
                            label={tr('shortcut.undo')}
                            hint={withKeys(tr('shortcut.undo'), 'undo')}
                            onPress={() => void step('undo')}
                            testID="playbar-undo"
                          />
                          <IconButton
                            icon="redo-2"
                            label={tr('shortcut.redo')}
                            hint={withKeys(tr('shortcut.redo'), 'redo')}
                            onPress={() => void step('redo')}
                            testID="playbar-redo"
                          />
                        </View>
                      </If>
                    </View>
                    <View class="min-w-0 shrink grow flex-row items-center justify-end" testID="tool-row-rest">
                      {/* how many seconds bake, then play has baked, over the room left of the group, if there is enough
                      (bake-play.tsx): laid over it, so showing it moves nothing */}
                      <BakeCount room={restRoom() >= COUNT_ROOM} />
                      <View
                        class="min-w-0 shrink flex-row flex-wrap items-center justify-end gap-(--space-3)"
                        onLayout={(e) => restRoom.set(e.bounds.origin.x)}
                      >
                        {/* an element's tab with keyframes: snapping time to them on and off (param-keys.tsx) */}
                        <SnapToggle />
                        {/* the curve area under the track opened and shut (curve-area.tsx) */}
                        <CurveToggle />
                        <Clock jump={jump()} onJump={jump.set} />
                        {/* how loud it is heard here (never what is exported), and looping */}
                        <PlayOptions />
                      </View>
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

export { DocStage, Outlines, PlayBar, StageSkeleton, pickAt, quote, showing, still };
