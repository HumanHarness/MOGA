// What is picked on the preview, said about where it is picked: an M3 Expressive floating toolbar over
// the window, opened beside the frame it is about so the frame stays in sight (else at the bottom above where the snack
// bar shows), in a colour of its own to stand apart from the panels. It shows everything at once, on every platform (nothing waits for a hover, which a touch screen does not
// have): the path on one line (the group and the composition it is in, a frame or a stretch), the picked elements and
// what is drawn next to them on the frame, one row of cards to go in and out of the pick (nearby.tsx); then the
// stretch's ends as wide as the row leaves them, hide, focus, crop, 调整 (its values and keyframes: adjust.tsx) and
// close; then the words, 批注 (kept for the batch handed to an agent: hand-feedback.tsx) and thumbs. With the stretch, that is how several elements
// over a time range are picked. Moved by its own surface (any part no control takes: ui/floating.tsx surface), raised
// while hovered or pressed, it stays inside the window and where it was left; its corners size it (toolbar-size.tsx). On a touch screen
// every control is a finger's size (ui/touch.ts). Only over an open project: never on the start screen or Settings. The
// 历史 panel does not come up on a pick: only when it is asked for.
import { cleanup, computed, effect, reduceMotion, signal, Text, untracked, View, type ViewRef } from 'nsh';
import { bind } from '../scope';
import { TOUCH } from '../ui/touch';
import { Button, Hint, IconButton, VerdictSplit } from '../ui/button';
import { floating, Ground, LABEL, PASS, surface } from '../ui/floating';
import { SPRING } from '../ui/motion';
import { spot } from '../ui/spot';
import { RichEditor } from 'nsh/base';
import { launching, selection, timeline } from '../store';
import {
  canSubmit,
  draft,
  elementsOf,
  judge,
  levels,
  markable,
  pickedHidden,
  pickedTracks,
  subject,
  setSayInput,
  submit,
  type SayMode,
  toggleFocus,
  isFocused,
  timeless,
  toggleHide,
  writing,
} from './feedback';
import { TimeChips } from './time-chips';
import { defaultRows, defaultW, kept as keptSize, ResizeCorners, rowsFor, sizing } from './toolbar-size';
import { mentionEditor } from './say-mentions';
import { importPaste, toFeedback } from './imports';
import { PickRows } from './nearby';
import { PickParts } from './quote-group';
import { dropKeys, dropRegion, saidMoment } from './said-moment';
import { drawnOf, peek } from './peek';
import { CropToggle } from './crop-trim';
import { keyPicked } from './key-picked';
import { frameRect, handNow } from './pick-toolbar';
import { AdjustToggle } from './adjust';
import { compositionIcon, compositionLabel, elementLook } from './labels';
import { DEFAULT_LABEL, LOOK, type Label } from '../ui/labels';
import type { IconName } from '../ui/icons';
import { Chip } from '../ui/chip';
import { KIND_ICON } from './assets-library';
import { isSound } from './tab-look';
import { comparing } from './compare';
import { nodeLook, pickedNode } from './node-pick';
import { settingsOpen } from './settings-open';
import { t as tr } from 'nsh/i18n';

/** Above the snack bar, at the bottom of the window. */
const BOTTOM = 88;
/** Between the frame and the words opened beside it. */
const GAP = 16;
/** Something is picked: on the preview or the timeline, or keyframes. */
const picked = () => !!selection() || keyPicked().size > 0;
/** The field's own padding either side and a little room: past this the words would wrap. */
const FIELD_PAD = 32;
/** The island's own colour, so it stands apart from the panels with no line round it. */
const ISLAND = 'bg-primary-container';
/** Its controls: a finger's size on a touch screen. */
const SIZE = TOUCH ? 'lg' : 'sm';
/** Send and the thumbs, beside the words: as tall as the words' one line (44), so the row lines up. */
const WORDS_H = 'lg';

/** What the toolbar's send does with the words: it keeps the note in the batch the person hands an agent at once, by
 * 交给 Agent under the play bar (hand-feedback.tsx), the built-in one or one of their own over MCP. */
const say = (m: SayMode, mentions: string[]) => submit(m, mentions);

/** The levels that are only time: the range bar shows them. */
const TIME_LEVELS = new Set(['frame', 'pick-moment', 'range', 'pick-range']);

/** A level in the icon and colour the Studio draws what it is with everywhere: an element or a nested composition in its kind's (elementLook), an asset, a reference video or
 * a composition as the library draws it. */
function levelLook(l: { key: string; label: string; element?: string; on?: string; node?: string }): { icon: IconName; look?: Label } {
  if (l.key === 'layers') return { icon: 'layers' };
  // a node of a layer's graph: its kind's icon and the colour of what it gives out, as its box in the graph has them
  if (l.key === 'node' && l.element && l.node) return nodeLook(l.element, l.node);
  // a library item that is not a composition: the icon the library draws its kind with (a sound: a note)
  if (l.key === 'item' && l.on) {
    const kind = l.on.slice(0, l.on.indexOf(':'));
    if (kind === 'media' && isSound(l.on)) return { icon: 'music' };
    return { icon: KIND_ICON[kind as keyof typeof KIND_ICON] ?? 'file-text', ...(kind === 'reference' ? { look: 'clay' as Label } : {}) };
  }
  if (l.key === 'layer' || l.key === 'scene') {
    const e = elementLook(l.element ?? l.label);
    return { icon: e.icon, look: e.label };
  }
  if (l.key === 'track') {
    const e = elementLook(timeline()?.tracks.find((t) => t.track === l.label)?.parts[0]?.layer ?? l.label);
    return { icon: e.icon, look: e.label };
  }
  const tl = timeline();
  if (tl?.asset) return { icon: KIND_ICON.asset };
  if (tl?.reference) return { icon: KIND_ICON.reference, look: 'clay' };
  return { icon: compositionIcon(l.label), look: compositionLabel(l.label) };
}

/** Room between the words and the window's edge. */
const EDGE = 8;

/** Where the words open so the frame they are about stays in sight (`frame` in the window's points): at its right, else
 * at its left, their foot on the frame's foot, else under it; null when there is no room by it or the frame is not
 * known. */
export function besideFrame(
  area: { w: number; h: number },
  size: { w: number; h: number },
  frame: { x: number; y: number; w: number; h: number } | null,
): { x: number; b: number } | null {
  if (!frame) return null;
  const foot = Math.max(EDGE, area.h - (frame.y + frame.h));
  const right = frame.x + frame.w + GAP;
  if (right + size.w + EDGE <= area.w) return { x: right, b: foot };
  const left = frame.x - GAP - size.w;
  if (left >= EDGE) return { x: left, b: foot };
  const below = frame.y + frame.h + GAP;
  if (below + size.h + EDGE <= area.h)
    return { x: Math.max(EDGE, Math.min(frame.x + (frame.w - size.w) / 2, area.w - size.w - EDGE)), b: area.h - below - size.h };
  return null;
}

export function SelectionToolbar() {
  const size = signal({ w: 0, h: 0 });
  // kept inside the window however it is moved or the window resized; until it is moved, the words open beside the
  // frame they are about (never over it: besideFrame), else in the middle above the snack bar
  const opened = computed(() => (writing(), selection(), handNow()));
  const float = floating({
    key: 'moga.toolbar-at',
    size,
    start: (area, size) => (opened(), besideFrame(area, size, frameRect()) ?? { x: (area.w - size.w) / 2, b: BOTTOM }),
  });
  const { place } = float;
  // its size, by its corners (toolbar-size.tsx); the height goes to rows of cards
  const innerH = signal(0);
  const wrapH = signal(0);
  const rowH = signal(0);
  const fixedH = () => Math.max(0, innerH() - wrapH());
  const width = () => keptSize()?.w ?? defaultW(float.area().w);
  const height = () => keptSize()?.h ?? null;
  const rows = () => {
    const h = height();
    return h == null ? defaultRows(float.area().h) : rowsFor(h, fixedH(), rowH());
  };
  // its own surface moves it: any part no control takes, raised while hovered, pressed or dragged
  const lift = surface(float);
  const toolbarSpot = spot('selection-toolbar');
  const verdict = () => (writing() === 'good' || writing() === 'bad' ? (writing() as 'good' | 'bad') : null);
  // the words outgrow one line of the row they share with send and the thumbs: first the field takes a row of its own
  // (on a spring, unless motion is reduced), and only then does it wrap. Short again, cleared or sent: back to one row
  const oneLine = signal(0); // the field's width while it shares the row
  const textW = signal(0); // the words on one line
  const wantWide = computed(() => draft().includes('\n') || (oneLine() > 0 && textW() > oneLine() - FIELD_PAD));
  const wide = signal(false);
  // no path of levels: what is picked is its cards, and its time the range bar. Only when no element is picked (批注's
  // subject, a frame, a nested composition, a track, the whole film) does one chip say what it is about
  const picksNone = computed(() => !!subject() || !!pickedNode() || !elementsOf(selection()).length);
  const about = computed(() => (picksNone() ? levels().find((l) => !TIME_LEVELS.has(l.key)) : undefined));
  let words: ViewRef | undefined;
  // @ in the words opens the palette to pick what it names, which goes in as chips (say-mentions.tsx); the send key says
  // it in the default mode
  const m = mentionEditor(draft, () => void say('note', m.mentions()));
  setSayInput({ focus: () => m.ed.focus(), clear: m.clear });
  cleanup(bind(() => setSayInput(null)));
  // the guide types into the words the way a person does, a letter more each time
  const draftSpot = spot('toolbar-draft', undefined, { value: () => draft(), type: m.type });
  effect(() => {
    const w = wantWide();
    if (w === untracked(wide)) return;
    if (!reduceMotion()) words?.animateLayout({ type: 'spring', ...SPRING.spatialFast });
    wide.set(w);
  });
  return (
    <If when={((picked() && writing()) || subject()) && !launching() && !settingsOpen() && !comparing()}>
      <View class="absolute inset-0" style={{ pointerEvents: 'box-none' }} onLayout={float.onArea}>
        <View
          {...lift.props}
          class="absolute max-w-full rounded-(--radius-xl)"
          style={{ ...lift.style(), left: place().x, bottom: place().b }}
          accessibilityLabel={tr('toolbar.move')}
          onLayout={(e) => size.set({ w: e.bounds.size.width, h: e.bounds.size.height })}
          ref={(r: ViewRef) => {
            lift.ref(r);
            toolbarSpot?.(r);
          }}
          testID="selection-toolbar"
        >
          <View
            class={`max-w-full gap-(--space-3) rounded-(--radius-xl) ${ISLAND} p-(--space-5)`}
            // the height dragged out is the most it takes: while a corner is held it is that tall, then as tall as its cards
            // need up to it (fewer cards than rows, fewer rows)
            style={{ ...PASS, width: width(), minHeight: sizing() ? (height() ?? undefined) : undefined }}
            onLayout={(e) => innerH.set(e.bounds.size.height)}
          >
            {/* the empty surface: pressed and dragged, the toolbar follows, inside the window */}
            <Ground lift={lift} round="rounded-(--radius-xl)" testID="toolbar-ground" />
            {/* the band above the cards: nothing but the surface, the place to take the toolbar by (what tests drag) */}
            <View class="absolute inset-x-0 top-0 h-(--space-6)" style={LABEL} testID="toolbar-top" />
            <View class="flex-1 gap-(--space-3) px-(--space-2) pt-(--space-2)" style={PASS} testID="toolbar-picked">
              {/* what it is about when no element is picked: one chip in the icon the Studio draws it with everywhere,
              its kind (画面, 素材, 合成…) in its hint; held or hovered, a nested composition is outlined on the preview */}
              <If when={about()}>
                {(level) => {
                  const shown = () => level().element ?? (level().key === 'scene' ? level().label : undefined);
                  const p = peek(() => (shown() ? drawnOf([shown()!]) : null));
                  return (
                    <View class="flex-row" style={PASS}>
                      <View class="shrink" {...p.hover}>
                        <Chip
                          label={level().label}
                          icon={levelLook(level()).icon}
                          ink={LOOK[levelLook(level()).look ?? DEFAULT_LABEL].ink}
                          size={TOUCH ? 'lg' : 'sm'}
                          hint={`${level().detail} ${level().label}`}
                          onPressDown={p.press.onPressDown}
                          onPressUp={p.press.onPressUp}
                          testID={`level-${level().key}`}
                        />
                      </View>
                    </View>
                  );
                }}
              </If>
              {/* what is picked, and what sits next to it on the frame: one row of cards (批注's subject is one whole:
              none), running out to the toolbar's sides so the cards past its edge show there is more to swipe to */}
              <If when={!picksNone()}>
                <View class="-mx-(--space-6) flex-1" style={PASS} onLayout={(e) => wrapH.set(e.bounds.size.height)} testID="toolbar-cards-area">
                  <PickRows rows={rows()} onRowH={rowH.set} />
                </View>
              </If>
            </View>
            {/* where it is and how to look at it (stretch, hide, focus, quote, close); the words, send and the thumbs */}
            <View class="gap-(--space-2)" style={PASS}>
              {/* the region circled and the keyframes picked, which no card shows: each can be taken out (quote-group.tsx) */}
              <PickParts quote={saidMoment()} onRegion={dropRegion} onKeys={dropKeys} />
              <View class="flex-row items-center gap-(--space-2)" style={PASS}>
                {/* when it is about: its start, and an end once one is added (time-chips.tsx) */}
                <View class="min-w-0 flex-1 flex-row">
                  {/* a picture or a text has no time: the note is on it whole */}
                  <If when={!subject()?.untimed && !timeless()}>
                    <TimeChips id="toolbar-range" />
                  </If>
                </View>
                <If when={!subject() && !pickedNode() && pickedTracks().length}>
                  <IconButton
                    // what a press does, as play shows pause while it plays: hide (eye crossed out), or show again
                    icon={pickedHidden() ? 'eye' : 'eye-off'}
                    label={`${pickedHidden() ? tr('timeline.show', { name: pickedTracks().join(tr('common.list_sep')) }) : tr('timeline.hide', { name: pickedTracks().join(tr('common.list_sep')) })} (H)`}
                    size={SIZE}
                    selected={pickedHidden()}
                    onPress={toggleHide}
                    testID="toolbar-hide"
                  />
                </If>
                <If when={!subject() && !pickedNode() && (selection()?.layer || pickedTracks().length)}>
                  <IconButton
                    icon="scan-eye"
                    label={`${isFocused() ? tr('preview.see_all') : tr('preview.solo')} (F)`}
                    size={SIZE}
                    selected={isFocused()}
                    onPress={toggleFocus}
                    testID="toolbar-focus"
                  />
                </If>
                <If when={!subject()}>
                  <CropToggle />
                </If>
                {/* its values and keyframes, tuned in the composition (adjust.tsx) */}
                <If when={!subject()}>
                  <AdjustToggle size={SIZE} />
                </If>
                <IconButton
                  icon="x"
                  label={`${tr('shortcut.clear')} (Esc)`}
                  size={SIZE}
                  onPress={() => (subject() ? subject.set(null) : selection.set(null))}
                  testID="toolbar-close"
                />
              </View>
              <View
                ref={(r: ViewRef) => (words = r)}
                class={wide() ? 'gap-(--space-2)' : 'flex-row items-end gap-(--space-2)'}
                style={PASS}
                testID="toolbar-words"
              >
                {/* the words on one line, unseen: how wide they would be */}
                <View class="absolute left-0 top-0 flex-row opacity-0" style={{ width: 4000, pointerEvents: 'none' }}>
                  <View class="shrink-0" onLayout={(e) => textW.set(e.bounds.size.width)}>
                    <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line)">{draft()}</Text>
                  </View>
                </View>
                <View
                  class={wide() ? 'w-full' : 'min-w-0 flex-1'}
                  onLayout={(e) => !wide() && oneLine.set(e.bounds.size.width)}
                  tooltip={<Hint>{tr('toolbar.say_hint')}</Hint>}
                >
                  <View ref={draftSpot} class="relative">
                    <RichEditor
                      editor={m.ed}
                      placeholder={null}
                      accessibilityLabel={tr('preview.write_comment')}
                      onChange={m.change}
                      onCompositionChange={(e) => {
                        m.ime.change(e.composing);
                        m.composing.set(e.composing);
                      }}
                      // a reference picture pasted in comes into the library and the note (say-mentions.tsx bring)
                      onPasteFiles={(e) => void m.bring(importPaste(e.paste.files, e.paste.uris, toFeedback()))}
                      class="max-h-40 min-h-11 rounded-(--radius) bg-muted px-(--space-4) py-(--space-4)"
                      classes={{ content: 'text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground' }}
                      testID="toolbar-draft"
                    />
                    {/* the hint on one line, cut with …, however narrow the field: drawn over it, not the editor's own */}
                    <If when={!draft() && !m.composing()}>
                      <View class="absolute inset-x-0 top-0 px-(--space-4) py-(--space-4)" style={{ pointerEvents: 'none' }}>
                        <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">
                          {tr('toolbar.say_placeholder')}
                        </Text>
                      </View>
                    </If>
                  </View>
                </View>
                {/* toolbar-keep: what the onboarding's demo presses to keep a comment without sending it (no model is called) */}
                <View
                  ref={spot('toolbar-keep', () => () => void say('quote', m.mentions()))}
                  class="flex-row items-end justify-end gap-(--space-2)"
                  style={PASS}
                  testID="toolbar-actions"
                >
                  {/* send: keeps the note for the batch */}
                  <Button
                    label={tr('toolbar.send_note_button')}
                    icon="feedback-pin"
                    size={WORDS_H}
                    disabled={!canSubmit()}
                    onPress={() => void say('note', m.mentions())}
                    testID="toolbar-send"
                  />
                  {/* good and bad keep a frame of what they judge: a composition, an asset or a video, not a picture, a sound or a text */}
                  <If when={markable()}>
                    <VerdictSplit
                      value={verdict()}
                      onChange={judge}
                      labels={{ good: tr('common.good_example'), bad: tr('common.bad_example') }}
                      testIDs={{ good: 'toolbar-good', bad: 'toolbar-bad' }}
                      size={WORDS_H}
                    />
                  </If>
                </View>
              </View>
            </View>
          </View>
          <ResizeCorners float={float} now={() => ({ w: size().w, h: innerH() })} fixed={fixedH} rowH={rowH} shown={lift.raised} />
        </View>
      </View>
    </If>
  );
}
