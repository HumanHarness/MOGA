// The preview: MOGA's own stage in a web view (the renderer's page, so what shows is what renders) and a scrubber.
// A person points at components, not pixels: hovering outlines the component under the pointer, a click picks it (a
// second click at the same place picks the one beneath), and a card by it takes a comment or a judgement on it over
// a stretch of time. Circling a region stays for what is not one component.
import { DEFAULT_ICON } from '../ui/labels';
import { cleanup, computed, createMotion, signal, Text, untracked, View, type PinchEvent, type ViewRef, type WheelEvent } from 'nsh';
import { Button, IconButton } from '../ui/button';
import { keyLabel, step } from '../shortcuts';
import { spot, type Point } from '../ui/spot';
import { wheelScrub } from './wheel-scrub';
import { aroundWheel } from './preview-wheel';
import { middleHeld, previewZoom, ZoomedFrame, type FrameZoom } from './preview-zoom';
import { frameLayout, noteFrame } from './pick-toolbar';
import type { Region } from '../api';
import { rpc, WEB } from '../api';
import { asset, composition, info, reference, mediaFile, docItem, noteOn, playhead, playing, quote, selection, timeline, duration, refresh } from '../store';
import { CommentButton, StillPane } from './item-notes';
import { ReadOnlyChip, viewOnlyNow } from './read-only';
import { SourceButton } from './source-button';
import { TsxCode } from './tsx-code-panel';
import { layerFocus, layerSource } from './layer-focus';
import { regionText } from './describe';
import { Icon } from '../ui/icon';
import { Panel, PanelHeader } from '../ui/panel';
import { RightMenu } from '../ui/menu';
import { pickUnderPointer, previewMenu } from './preview-menu';
import { Empty } from '../ui/surface';
import { PREVIEW } from '../panels';
import { selectElement, pickedHere, pickLayer, openLayer, soundTab } from './feedback';
import { SoundFrame } from './sound-frame';
import { DocStage } from './preview-document';
import { TabSide } from './tab-column';
import { ExportButton } from './export';
import { BakeCount, BakePlayButton } from './bake-play';
import { PreviewQuality } from './preview-quality-menu';
import { CompareBar, CompareStage, compareFrame, comparing } from './compare';
import { ExitCompare, RevertButton } from './history';
import { HistoryButton } from './history-popover';
import { CheckCount } from './inbox';
import { StageRefresh } from './stage-refresh';
import { dragTime, PlayBar } from './preview-time';
import { HandFeedback } from './hand-feedback';
import { SnapToggle } from './param-keys';
import { CurveArea, CurveToggle } from './curve-area';
import { CropFrame } from './crop-trim';
import { UsedIn } from './used-in';
import { ARROW, dragCursor, scrubCursor } from '../ui/cursors';
import { SaidCard } from './playbar-ticks';
import { PlayOptions } from './play-options';
import { Clock } from './preview-clock';
import { DRAG_SLOP, secondPressAt, type CanvasPress } from './double-press';
import { picksAlone } from './pick-mode';
import { PreviewTools } from './preview-tools';
import { PresenceStack } from './presence';
import { FollowChip } from './follow';
import { LASSO_STEP, Outline, outlineBox, pickTool } from './preview-pick';
import { frameCursor, TransformBox, transformCancel, transformCursor, transformMove, transformPress, transformRelease } from './transform-box';
import {
  cameraCancel,
  cameraLeave,
  cameraMiddle,
  cameraMiddleUp,
  cameraMove,
  cameraPress,
  cameraRelease,
  cameraTool,
  cameraWheel,
  hasCamera,
} from './camera-tool';
import { MotionPathView } from './motion-path';
import { t as tr } from 'nsh/i18n';
import { TokensPane } from './tokens';
import { MediaChip, fileWaiting } from './preview-media';
import { StillMedia, marketOn } from './market-preview';
import { bind, here, scoped, scopedComputed, scopeEffect } from '../scope';
import { LinearProgress } from '../ui/progress';
import { layoutDragging } from '../ui/collapse';
import { StageFrame } from './stage-frame';
import { pointerTake, TakeBar, TakeButton, TakePad } from './take-pad';
import { tsxShown } from './stage-page';
import { canvasHover } from './element-hover';
import { SLOW_MS, copyDiagnosis, failed, hit, loadProgress, post, ready, retry, slow, st, stageHtml, trace, pickAt, stageOwner } from './preview-stage';
import { clickTarget, enterTarget, pickedNow } from './frame-pick';
import { editTextAt, finishTextEdit, TextEditor } from './text-edit';
import { Outlines, regionNow } from './preview-outlines';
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
            if (
              !r ||
              now?.scope !== 'frame' ||
              !now.region ||
              `${JSON.stringify(now.region)}|${JSON.stringify(now.path ?? null)}|${at}|${now.to ?? at}` !== key
            )
              return;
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
  void hit(t, s.region, undefined, s.path).then((r) =>
    w.run(() => r && selection()?.region === s.region && +playhead().toFixed(3) === t && regionNow.set(r.boxes)),
  );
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

/**
 * The frame is a canvas, as in Figma and After Effects (docs/decisions/feedback.md#picking-on-the-frame): hover
 * outlines what a click would pick: the topmost thing seen under the pointer (a veil lets it through), as its outermost
 * group or at the level of what is picked; a double click goes a level in (or opens an element holding nothing there;
 * on a text it edits the words where they are drawn, text-edit.tsx);
 * Ctrl/⌘ picks the element drawn there; 选择图层 in the right-click menu lists the whole stack. A drag draws a marquee, or with the lasso tool a freehand outline, and picks every
 * component it touches but one that covers all of it (a background filling the frame), with the region. Shift adds to
 * what is picked (docs/decisions/studio.md#selection-model), a click on nothing lets everything go.
 */
function Canvas(props: {
  width: number;
  height: number;
  /** The whole canvas in the frame's own points (it reaches past the frame, preview-zoom.tsx): presses anywhere on it
   * pick, draw a box or drag what is outside the frame too. The frame's box when not given. */
  around?: { x: number; y: number; width: number; height: number };
  onDown?: () => void;
  zoom?: FrameZoom;
}) {
  const w = here();
  // the canvas's own points to the frame's
  const ax = () => props.around?.x ?? 0,
    ay = () => props.around?.y ?? 0;
  const onFrame = <E extends { locationX: number; locationY: number }>(e: E): E => ({ ...e, locationX: e.locationX + ax(), locationY: e.locationY + ay() });
  const atFrame = <E extends { position: { x: number; y: number } }>(e: E): E => ({ ...e, position: { x: e.position.x + ax(), y: e.position.y + ay() } });
  const k = computed(() => props.width / (timeline()?.width ?? 1920));
  const from = signal<{ x: number; y: number } | null>(null);
  const hover = canvasHover((x, y, seq) => post({ type: 'pick', x: x / k(), y: y / k(), hover: true, seq, picked: pickedNow() }));
  let mounted = true;
  cleanup(
    bind(() => {
      mounted = false;
      hover.leave();
    }),
  );
  const to = signal<{ x: number; y: number } | null>(null);
  // the lasso's outline as it is drawn, in frame pixels
  const trail = signal<[number, number][]>([]);
  let adding = false;
  let held: Point['modifiers'];
  let single = false; // 点击只选一个 with no key held: a click or a marquee picks anew (pick-mode.tsx)
  const box = computed(() => {
    const a = from(),
      b = to();
    if (!a || !b) return null;
    return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
  });
  let began = 0;
  let lastClick: { press: CanvasPress; current: () => boolean; result: ReturnType<typeof click> } | undefined;
  const click = async (x: number, y: number, current: () => boolean) => {
    const keys = held,
      only = single;
    const r = await pickAt(x / k(), y / k());
    if (!r || !mounted || !current()) return null;
    return w.run(() => {
      // Ctrl/⌘ picks the element drawn there, past its groups; Shift adds it, as anywhere else
      const target = clickTarget(r, !!(keys?.platform || keys?.control));
      if (!target) return (selection.set(null), null);
      selectElement(r.scene, target.layer, target.box, keys?.shift ? { shift: true } : undefined, !only && !keys?.shift);
      return { scene: r.scene, layer: target.layer, box: target.box, answer: r };
    });
  };
  const marquee = async (b: Region, drawn: [number, number][]) => {
    const region = { x: b.x / k(), y: b.y / k(), w: b.w / k(), h: b.h / k() };
    // as drawn, from where the drag began: an element under that point is picked only whole (runtime/region.ts)
    const path = drawn.map(([x, y]) => [+(x / k()).toFixed(1), +(y / k()).toFixed(1)] as [number, number]);
    const t = +playhead().toFixed(3);
    const r = await hit(t, region, undefined, path);
    if (!r) return;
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
  // a press on the picked elements' transform box is its drag: a move, a scale, a turn, the anchor (transform-box.tsx)
  let transforming = false;
  const grant = (e: Point, guided = false) => {
    // a press on the frame outside the text being edited finishes it (text-edit.tsx)
    finishTextEdit();
    if (!guided) props.onDown?.();
    if (!guided) noteFrame({ x: e.pageX, y: e.pageY }, { x: e.locationX, y: e.locationY }, k());
    began = Date.now();
    playing.set(false);
    // a camera tool on (camera-tool.tsx): the drag moves the camera, nothing is picked
    if (!guided && cameraPress(e, k(), props.width)) return;
    lassoing = !guided && pickTool() === 'lasso';
    held = e.modifiers;
    // Ctrl/⌘ on the frame picks deep (core/pick-under.ts), so only Shift adds
    single = picksAlone({ shift: e.modifiers?.shift });
    adding = !single;
    from.set({ x: e.locationX, y: e.locationY });
    to.set({ x: e.locationX, y: e.locationY });
    trail.set(lassoing ? [[e.locationX, e.locationY]] : []);
    transforming = !guided && transformPress(e, k());
  };
  const move = (e: Point) => {
    if (cameraMove(e)) return;
    if (transforming && transformMove(e, k())) return;
    to.set({ x: e.locationX, y: e.locationY });
    if (!lassoing) return;
    const p = trail(),
      last = p[p.length - 1];
    if (!last || Math.hypot(e.locationX - last[0], e.locationY - last[1]) >= LASSO_STEP) trail.set([...p, [e.locationX, e.locationY]]);
  };
  const release = () => {
    if (cameraRelease()) return;
    const b = box(),
      a = from(),
      z = to(),
      p = trail();
    from.set(null);
    to.set(null);
    trail.set([]);
    if (transforming && ((transforming = false), transformRelease())) return;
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
    // a double click goes one level into the group the first click picked (once that pick is back), or, on an element
    // that holds nothing there, opens it in a tab
    const press = { ...a, at: began };
    const previous = lastClick;
    if (!held?.shift && !held?.control && !held?.platform && previous?.current() && secondPressAt(previous.press, press)) {
      lastClick = undefined;
      return void previous.result.then((item) => {
        if (!item || !mounted || !previous.current()) return;
        w.run(() => {
          const inner = enterTarget(item.answer);
          if (inner) pickLayer(item.answer.scene, inner.layer, inner.box);
          // on a text, the double click edits it where it is drawn (text-edit.tsx), as After Effects does
          if (editTextAt(item.answer, inner ?? item)) return;
          if (!inner) openLayer(item.scene, item.layer);
        });
      });
    }
    const current = stageOwner();
    const result = click(a.x, a.y, current);
    lastClick = held?.shift || held?.control || held?.platform ? undefined : { press, current, result };
  };
  const frameAt = frameLayout(spot('inspector', undefined, { drag: { grant: (e: Point) => grant(e, true), move, release } }), () => untracked(k)); // the guide's pointer drags a box (or clicks) here through these same handlers
  const area = () =>
    props.around
      ? { left: props.around.x, top: props.around.y, width: props.around.width, height: props.around.height }
      : { left: 0, top: 0, right: 0, bottom: 0 };
  return (
    <RightMenu items={previewMenu} onOpenChange={(open) => open && pickUnderPointer()} class="absolute" style={area()}>
      <View
        class="absolute inset-0"
        // a middle-button drag pans the camera with a camera tool on and Alt held (camera-tool.tsx), else moves the
        // canvas, wherever on it it starts (preview-zoom.tsx)
        onMouseMove={bind((m) => {
          if (layoutDragging()) return;
          const e = atFrame(m);
          frameCursor.set(transformCursor(e.position.x, e.position.y, k())); // over a handle, its shape (transform-box.tsx)
          if (cameraMiddle(e, k(), props.width) || props.zoom?.middle(e) || e.pressedButton || playing() || from()) return;
          noteFrame(e.pagePosition, e.position, k());
          hover.move(e.position.x, e.position.y);
        })}
        onMouseUp={bind((e) => (middleHeld.set(false), cameraMiddleUp(e)))}
        onMouseLeave={bind(() => (cameraLeave(), frameCursor.set(null), hover.leave()))}
        style={{ cursor: middleHeld() ? dragCursor(true) : cameraTool() !== 'select' && hasCamera() ? dragCursor(false) : (frameCursor() ?? ARROW) }}
        onPinch={bind((e: PinchEvent) => props.zoom?.pinch(atFrame(e)))}
        // a wheel moves the canvas, Ctrl/⌘ + wheel zooms it (preview-view.ts); Alt + a mouse wheel steps a frame a notch
        // (wheel-scrub.ts)
        onWheel={bind((e) => {
          // with a camera tool on, Alt + the wheel up and down dollies (camera-tool.tsx)
          if (cameraWheel(atFrame(e), k(), props.width)) return;
          if (props.zoom?.wheel(atFrame(e))) return;
          const t = wheelScrub(e, playhead(), duration(), props.width, timeline()?.fps ?? 30);
          if (t === null) return;
          playing.set(false);
          playhead.set(t);
        })}
        onStartShouldSetResponder={() => true}
        onResponderGrant={(e: Point) => grant(onFrame(e))}
        onResponderMove={(e: Point) => move(onFrame(e))}
        onResponderRelease={release}
        onResponderTerminate={() => {
          cameraCancel();
          transforming = false;
          transformCancel();
          from.set(null);
          to.set(null);
          trail.set([]);
        }}
        accessibilityLabel={tr('preview.inspector')}
        testID="inspector"
      >
        {/* the frame's box on the canvas: what is drawn here is in the frame's points */}
        <View class="absolute" style={{ left: -ax(), top: -ay(), width: props.width, height: props.height, pointerEvents: 'none' }} {...frameAt}>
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
      </View>
    </RightMenu>
  );
}

// a composition in TSX is shown by the engine page (stage-page.ts)
const showing = scopedComputed(() => !!(composition() || asset() || reference() || mediaFile() || docItem() || tsxShown()));
/** A tab with nothing to edit: a picture or sound, a text, a market preview; a layer's tab unless its source is asked. */
const sourceItem = () => docItem() || (composition() && layerSource() ? `composition:${composition()}` : '');
const still = () => !!(tsxShown() && layerSource()) || !!((mediaFile() && !soundTab()) || marketOn() || (sourceItem() && (!layerFocus() || layerSource())));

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
    await rpc('update_original', { kind, name: composition() || asset() }, w);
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
          {wrote() || (confirming() ? tr('preview.write_back_confirm', { where: where(), name: from()!.name }) : tr('preview.copied_from', { where: where() }))}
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

function Toolbar(props: { compactQuality: boolean }) {
  // the format is changed in Settings: the header keeps the title and its tools at the right end, export as an icon
  return (
    <PanelHeader icon="video" title={tr('panel.preview')} handle={PREVIEW}>
      <If when={composition()}>
        <UsedIn />
      </If>
      {/* a refresh of the frame that takes a while, or failed (stage-refresh.tsx): never a cover over the frame */}
      <StageRefresh />
      {/* the media it uses still downloading, failed or only on another device (preview-media.tsx): a chip here, so the
      frame below never moves as it comes and goes */}
      <MediaChip />
      {/* whom the preview follows, if anyone (follow.tsx), and who else is on the project: the other windows and the
      agents at work (presence.tsx) */}
      <FollowChip />
      <ReadOnlyChip />
      <PresenceStack />
      {/* how a click and a drag on the frame pick, in the free space, or folded into a settings button when it is narrow */}
      <PreviewTools on={!!(composition() || tsxShown()) && !still() && !comparing()} />
      {/* how the preview draws while it plays (picked here, by the picture, and kept on this device); what the checks found */}
      <If when={(composition() || tsxShown()) && !still()}>
        <PreviewQuality compact={props.compactQuality} />
        <If when={composition()}>
          <CheckCount />
        </If>
      </If>
      {/* what changed the element or composition in front, and the whole project's versions, taken back from here */}
      <HistoryButton />
      <If when={(composition() || tsxShown()) && !comparing()}>
        <SourceButton />
      </If>
      <If when={composition() && !reference() && !still() && !layerFocus()}>
        <ExportButton />
      </If>
    </PanelHeader>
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
  const meta = () => (tl() ? `${tl()!.width}×${tl()!.height} · ${+tl()!.fps.toFixed(3)} fps · ${tl()!.duration.toFixed(1)} s` : '');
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
  const take = pointerTake();
  const recording = () => take.active() && !comparing() && !layerSource() && !!tsxShown();
  const jump = signal('');
  const rowWidth = signal(0);
  /** The right group's free room at its left (its controls sit at its right end). */
  const restRoom = signal(0);
  // the frame fits the room it has, by width and by height, at the composition's aspect
  const room = signal({ width: 0, height: 0 });
  // the room is a canvas the frame sits on, zoomed and moved (preview-zoom.tsx)
  const zoom = previewZoom(room, () => comparing() || !showing());
  const shown = zoom.shown;
  /** The canvas: the preview's whole room, in the frame's points from its top left (negative where it reaches past it). */
  const canvasArea = () => ({ x: -shown().image.x, y: -shown().image.y, w: shown().room.width, h: shown().room.height });
  const bodyWheel = aroundWheel(
    () => frameWidth(),
    () => showing() && !recording(),
  );
  const d = computed(() => duration() || 1);
  // the preview's own stop for the keyboard focus: a press on the frame, around it or on the play bar takes the focus
  // off the button or field that had it (a header's menu button, the composer), so the keys are the preview's: Space
  // plays, as in an editor, even after Tab had focused a control
  let keys: ViewRef | undefined;
  const takeKeys = () => keys?.focus();
  const frameWidth = () => (comparing() ? compareFrame(room()).width : shown().fitWidth);
  // compare mode's frames have no canvas: a sideways drag around them moves time and a tap plays (compare.tsx); on the
  // canvas, a press around the frame picks, boxes or lets go of what is picked instead (Canvas)
  const around = dragTime(frameWidth, () => showing() && comparing() && !recording(), takeKeys);
  // the preview's lower part (the play bar and its rows): on its empty space a sideways drag moves time and a tap plays
  // or pauses, as around compare mode's frames; the canvas above keeps its presses
  const below = dragTime(frameWidth, () => showing() && !recording(), takeKeys);
  return (
    <Panel id={PREVIEW} testID="panel-preview">
      <Toolbar compactQuality={rowWidth() < ROW_WORDS} />
      <CopyNote />
      <View class="flex-1 flex-row pr-(--space-3) pb-(--space-3)">
        {/* the tab column at the preview's side (none when the tabs run along its header) */}
        <TabSide>
          <If when={(!still() || layerSource()) && !fileWaiting()}>
            {/* a sideways swipe anywhere in the body scrubs, not only over the frame (preview-wheel.ts); a pinch zooms, Space the hand */}
            <View
              ref={(r: ViewRef) => (keys = r)}
              focusable={!layerSource()}
              accessibilityElementsHidden={!!layerSource()}
              class="flex-1"
              style={{ pointerEvents: layerSource() ? 'none' : 'auto' }}
              {...zoom.body(bind((e: WheelEvent) => bodyWheel(e)))}
            >
              {/* the canvas fills this room (preview-zoom.tsx); around compare mode's frames, held and dragged sideways, time
            moves (a drag across a frame's width is the whole film) and a tap plays or pauses; a frame keeps its presses */}
              <View
                class={`flex-1 items-center pl-(--space-7) pr-(--space-5) pt-(--space-5) ${showing() && !comparing() ? 'justify-start' : 'justify-center'}`}
                style={{ cursor: showing() && comparing() ? scrubCursor(around.held()) : 'auto' }}
                onLayout={bind((e) =>
                  room.set({ width: Math.max(0, e.bounds.size.width - FRAME_LEFT - FRAME_RIGHT), height: Math.max(0, e.bounds.size.height - FRAME_TOP) }),
                )}
                {...around.props}
                ref={spot('preview-around', undefined, { drag: around.drag })}
                testID="preview-around"
              >
                <If when={showing()} else={<Empty icon={DEFAULT_ICON} title={tr('preview.empty_title')} body={tr('preview.empty_body')} />}>
                  <If when={!comparing()} else={<CompareStage room={room()} />}>
                    {/* a sound: its card where the frame would be, played here on the same bar (sound-frame.tsx) */}
                    <If when={!soundTab()} else={<SoundFrame room={room()} />}>
                      <ZoomedFrame zoom={zoom} stage={<StageFrame gliding={zoom.gliding} />}>
                        <PickedRegion width={shown().image.width} />
                        <Canvas
                          width={shown().image.width}
                          height={shown().image.height}
                          around={{ x: canvasArea().x, y: canvasArea().y, width: canvasArea().w, height: canvasArea().h }}
                          onDown={takeKeys}
                          zoom={zoom.onFrame}
                        />
                        {/* outlined, boxed and pathed over the whole canvas: an element off the frame shows its box there */}
                        <Outlines width={shown().image.width} area={canvasArea()} />
                        <MotionPathView width={shown().image.width} area={canvasArea()} />
                        <TransformBox width={shown().image.width} area={canvasArea()} />
                        <CropFrame k={shown().image.width / (timeline()?.width ?? 1920)} />
                        {/* the field a text is edited in, over the outlines and handles around it (text-edit.tsx) */}
                        <TextEditor k={shown().image.width / (timeline()?.width ?? 1920)} width={shown().image.width} height={shown().image.height} />
                        {/* until then, the frame at its own size: what is coming, and when it is slow or fails, why, with a retry
                    and the details to report; above the canvas so its buttons take presses */}
                        <If when={!ready()}>
                          <StageSkeleton />
                        </If>
                        <If when={recording()}>
                          <TakePad tool={take} width={shown().image.width} height={shown().image.height} />
                        </If>
                      </ZoomedFrame>
                    </If>
                  </If>
                </If>
                {/* what was said, opened from its icon on the play bar (or its row in 历史): its thread, over the frame's foot */}
                <SaidCard />
              </View>
              <If when={recording()}>
                <TakeBar tool={take} />
              </If>
              <If when={showing() && !recording()}>
                <View
                  class="gap-(--space-1) pl-(--space-7) pr-(--space-5) pb-(--space-3) pt-(--space-3)"
                  style={{ visibility: layerSource() ? 'hidden' : 'visible', cursor: scrubCursor(below.held()) }}
                  {...below.props}
                  testID="preview-below"
                >
                  {/* compare mode: the way out, how the two versions are looked at, over the bar they play on, and taking the change back */}
                  <CompareBar start={<ExitCompare />} end={<RevertButton />} />
                  {/* the play bar, a line of its own as wide as the preview, with air under its handle: rows of moments grow it upward */}
                  <View class="flex-row pb-(--space-2)">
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
                      <If when={tsxShown() && !comparing() && ready()}>
                        <TakeButton tool={take} />
                      </If>
                      {/* bake the seconds from here on, then play them at the film's rate (bake-play.tsx) */}
                      <If when={!soundTab()}>
                        <BakePlayButton />
                      </If>
                      {/* 批注 (item-notes.tsx); nothing to write on a project this device only views (a link's view, a reader) */}
                      <If when={(composition() || noteOn()) && !viewOnlyNow()}>
                        <CommentButton words={rowWidth() >= ROW_WORDS} />
                      </If>
                      {/* the batch of notes for the person's own agent, handed over at once (hand-feedback.tsx) */}
                      <If when={!viewOnlyNow()}>
                        <HandFeedback />
                      </If>
                      {/* undo and redo the project's last change, as their keys do (none where it only views); their keys on hover */}
                      <If when={!viewOnlyNow()}>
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
          {/* Cover the paused stage at its existing size. Collapsing its web view also discards its painted frame. */}
          <If when={still() || fileWaiting()}>
            <View class="absolute inset-0 bg-surface-container-low">
              <If
                when={tsxShown() && layerSource()}
                else={
                  <StillPane>
                    {docItem().startsWith('tokens:') ? <TokensPane /> : sourceItem() ? <DocStage item={sourceItem()} /> : <StillMedia path={mediaFile()} />}
                  </StillPane>
                }
              >
                <TsxCode />
              </If>
            </View>
          </If>
        </TabSide>
      </View>
    </Panel>
  );
}

export { DocStage, Outlines, PlayBar, StageSkeleton, quote, showing, still };
