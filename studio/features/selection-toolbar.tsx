// What is picked on the preview, said about where it is picked: an M3 Expressive floating toolbar over
// the window, by default at the bottom above where the snack bar shows, in a colour of its own to stand apart from the
// panels. It shows everything at once, on every platform (nothing waits for a hover, which a touch screen does not
// have): the path on one line (the group and the composition it is in, a frame or a stretch), the picked elements and
// what is drawn next to them on the frame, one row of cards to go in and out of the pick (nearby.tsx); then the
// stretch's ends as wide as the row leaves them, hide, focus, quote and
// close; then the words, send (to the agent, which queues it) and thumbs. With the stretch, that is how several elements
// over a time range are picked. Moved by its own surface (any part no control takes: ui/floating.tsx surface), raised
// while hovered or pressed, it stays inside the window and where it was left; its corners size it (toolbar-size.tsx). On a touch screen
// every control is a finger's size (ui/touch.ts). Only over an open project: never on the start screen or Settings. The
// 历史 panel does not come up on a pick: only when it is asked for.
import { computed, effect, reduceMotion, Scroll, signal, Storage, Text, untracked, View, type ViewRef } from 'nsh';
import { TOUCH } from '../ui/touch';
import { Hint, IconButton, VerdictSplit } from '../ui/button';
import { floating, Ground, LABEL, PASS, surface } from '../ui/floating';
import { SplitButton } from '../ui/select';
import { SPRING } from '../ui/motion';
import { spot } from '../ui/spot';
import { RichEditor } from 'nsh/base';
import { composition, launching, selection, timeline } from '../store';
import {
  canSubmit,
  draft,
  elementsOf,
  judge,
  levels,
  pickedHidden,
  pickedTracks,
  quoteSelection,
  quotePreviewed,
  subject,
  setSayInput,
  submit,
  type SayMode,
  toggleFocus,
  isFocused,
  toggleHide,
  writing,
} from './feedback';
import { RangeBar } from './preview-feedback';
import { defaultRows, defaultW, kept as keptSize, ResizeCorners, rowsFor, sizing } from './toolbar-size';
import { mentionEditor } from './say-mentions';
import { PickRows } from './nearby';
import { drawnOf, peek } from './peek';
import { colorsOf } from './preview-stage';
import { CropToggle } from './crop-trim';
import { keyLabel } from '../shortcuts';
import { compositionIcon, compositionLabel, elementLook } from './labels';
import { DEFAULT_LABEL, KIND_LABEL, LOOK, type Label } from '../ui/labels';
import type { IconName } from '../ui/icons';
import { Chip } from '../ui/chip';
import { KIND_ICON } from './assets-library';
import { comparing } from './compare';
import { settingsOpen } from './settings-open';
import { t as tr } from 'nsh/i18n';

/** Above the snack bar, at the bottom of the window. */
const BOTTOM = 88;
/** The field's own padding either side and a little room: past this the words would wrap. */
const FIELD_PAD = 32;
/** The island's own colour, so it stands apart from the panels with no line round it. */
const ISLAND = 'bg-primary-container';
/** Its controls: a finger's size on a touch screen. */
const SIZE = TOUCH ? 'lg' : 'sm';
/** Send and the thumbs, beside the words: as tall as the words' one line (44), so the row lines up. */
const WORDS_H = 'lg';

/** What the toolbar's send does with the words: 'note' (the default) only saves the note, for an agent to read through
 * MCP (inbox, list_notes: the composition, the elements, the moment or stretch, what was said and what it @-mentions);
 * 'quote' also quotes it in the chat's composer; 'send' also sends the chat's message at once, with every quote gathered
 * there. The default is the button's own half and the send key (the chat's: Enter, or Ctrl/⌘+Enter, Enter then starting
 * a line); the menu half makes another the default, marked 默认 there. The others have no key. Kept on this device. */
type SendMode = SayMode;
const MODES: SendMode[] = ['note', 'quote', 'send'];
const SEND_KEY = 'moga.toolbar-say';
const sendMode = signal<SendMode>('note');
void Storage.getItem(SEND_KEY).then((v) => MODES.includes(v as SendMode) && sendMode.set(v as SendMode));
const setSendMode = (v: SendMode) => {
  sendMode.set(v);
  void Storage.setItem(SEND_KEY, v);
};
type Key = Parameters<typeof tr>[0];
const MODE_LOOK: Record<SendMode, { title: Key; button: Key; icon: 'message-square-plus' | 'quote' | 'send' }> = {
  note: { title: 'toolbar.send_note', button: 'toolbar.send_note_button', icon: 'message-square-plus' },
  quote: { title: 'toolbar.send_quote', button: 'toolbar.send_quote_button', icon: 'quote' },
  send: { title: 'toolbar.send_send', button: 'toolbar.send_send_button', icon: 'send' },
};
/** note keeps it; quote keeps it and quotes it in the composer; send also sends it into the open conversation. What
 * the words @-mention goes with it. */
const say = (m: SendMode, mentions: string[]) => submit(m, mentions);

/** A level of the path in the icon and colour the Studio draws what it is with everywhere: a moment or a stretch of
 * time in time's own, an element or a nested composition in its kind's (elementLook), an asset, a reference video or
 * a composition as the library draws it. */
function levelLook(l: { key: string; label: string; element?: string }): { icon: IconName; look?: Label } {
  if (l.key === 'frame' || l.key === 'pick-moment') return { icon: 'clock', look: KIND_LABEL.frame };
  if (l.key === 'range' || l.key === 'pick-range') return { icon: 'ruler', look: KIND_LABEL.range };
  if (l.key === 'layers') return { icon: 'layers' };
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

export function SelectionToolbar() {
  const size = signal({ w: 0, h: 0 });
  // kept inside the window however it is moved or the window resized; in the middle above the snack bar until moved
  const float = floating({
    key: 'moga.toolbar-at',
    size,
    start: (area, size) => ({ x: (area.w - size.w) / 2, b: BOTTOM }),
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
  // the elements themselves are the 已选 row's chips: the path keeps where they are (the group, the composition, a frame
  // or a stretch), never a second list of them
  const shownLevels = computed(() =>
    !subject() && elementsOf(selection()).length ? levels().filter((l) => l.key !== 'layer' && l.key !== 'layers') : levels(),
  );
  let words: ViewRef | undefined;
  // @ in the words opens the palette to pick what it names, which goes in as chips (say-mentions.tsx); the send key says
  // it in the default mode
  const m = mentionEditor(draft, () => void say(sendMode(), m.mentions()));
  setSayInput({ focus: () => m.ed.focus(), clear: m.clear });
  // the guide types into the words the way a person does, a letter more each time
  const draftSpot = spot('toolbar-draft', undefined, { value: () => draft(), type: m.type });
  effect(() => {
    const w = wantWide();
    if (w === untracked(wide)) return;
    if (!reduceMotion()) words?.animateLayout({ type: 'spring', ...SPRING.spatialFast });
    wide.set(w);
  });
  return (
    <If when={(selection() || subject()) && !launching() && !settingsOpen() && !comparing()}>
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
            <View class="flex-1 gap-(--space-3) px-(--space-2) pt-(--space-2)" style={PASS} testID="toolbar-picked">
              {/* what is picked: its path, on one line that scrolls sideways (each level whole, never cut with …), so a
              pick that grows never changes the toolbar's size or moves the chips under it. Like the cards, it runs out to
              the toolbar's sides and takes its own touches (no PASS: iPad Safari would not scroll it) */}
              <Scroll horizontal class="-mx-(--space-6)" contentClass="flex-row items-center gap-(--space-2) px-(--space-6)" testID="toolbar-path">
                {shownLevels().map((l, i) => {
                  // the picked element, or the nested composition it is in, outlined on the preview while hovered or held
                  const shown = l.element ?? (l.key === 'scene' ? l.label : undefined);
                  const p = shown ? peek(() => drawnOf([shown])) : undefined;
                  return (
                    <>
                      {i ? (
                        // a › is the surface, as the empty toolbar is: dragged, it moves the toolbar (the levels between
                        // them scroll the row)
                        <View
                          class="shrink-0 self-stretch justify-center"
                          style={lift.ground.style()}
                          onStartShouldSetResponder={lift.ground.onStartShouldSetResponder}
                          onResponderGrant={lift.ground.onResponderGrant}
                          onResponderMove={lift.ground.onResponderMove}
                          onResponderRelease={lift.ground.onResponderRelease}
                          onResponderTerminate={lift.ground.onResponderTerminate}
                          testID={`toolbar-path-gap-${i}`}
                        >
                          <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground" style={LABEL}>
                            ›
                          </Text>
                        </View>
                      ) : null}
                      {/* each level a chip in the system's own icon and colour for what it is, as the cards, the element
                      list and the library draw it; what kind of level it is (画面, 素材, 合成…) is its hint */}
                      <View class="shrink-0" {...(p?.hover ?? {})}>
                        <Chip
                          label={l.label}
                          icon={levelLook(l).icon}
                          ink={LOOK[levelLook(l).look ?? DEFAULT_LABEL].ink}
                          colors={l.element ? colorsOf()[l.element] : undefined}
                          selected={l.active}
                          selectedTone="secondary"
                          size={TOUCH ? 'lg' : 'sm'}
                          hint={`${l.detail} ${l.label}`}
                          onPress={l.go}
                          onPressDown={p?.press.onPressDown}
                          onPressUp={p?.press.onPressUp}
                          testID={`level-${l.key}`}
                        />
                      </View>
                    </>
                  );
                })}
              </Scroll>
              {/* what is picked, and what sits next to it on the frame: one row of cards (批注's subject is one whole:
              none), running out to the toolbar's sides so the cards past its edge show there is more to swipe to; its
              first card still lines up with the path above */}
              <If when={!subject()}>
                <View class="-mx-(--space-6) flex-1" style={PASS} onLayout={(e) => wrapH.set(e.bounds.size.height)} testID="toolbar-cards-area">
                  <PickRows rows={rows()} onRowH={rowH.set} />
                </View>
              </If>
            </View>
            {/* where it is and how to look at it (stretch, hide, focus, quote, close); the words, send and the thumbs */}
            <View class="gap-(--space-2)" style={PASS}>
              <View class="flex-row items-center gap-(--space-2)" style={PASS}>
                {/* the stretch's ends, as wide as the row leaves it */}
                <View class="min-w-0 flex-1">
                  <RangeBar compact fill id="toolbar-range" />
                </View>
                <If when={!subject() && pickedTracks().length}>
                  <IconButton
                    icon={pickedHidden() ? 'eye-off' : 'eye'}
                    label={`${pickedHidden() ? tr('timeline.show', { name: pickedTracks().join(tr('common.list_sep')) }) : tr('timeline.hide', { name: pickedTracks().join(tr('common.list_sep')) })} (H)`}
                    size={SIZE}
                    selected={pickedHidden()}
                    onPress={toggleHide}
                    testID="toolbar-hide"
                  />
                </If>
                <If when={!subject() && (selection()?.layer || pickedTracks().length)}>
                  <IconButton
                    icon="scan"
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
                <If when={composition()}>
                  <IconButton
                    icon="quote"
                    label={`${tr('preview.quote_to_chat')} (${keyLabel('cite')})`}
                    size={SIZE}
                    onPress={() => (subject() ? quotePreviewed() : quoteSelection(selection()))}
                    testID="toolbar-quote"
                  />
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
                  {/* send: what it does is chosen on its menu half, the keys named there */}
                  <SplitButton
                    label={tr(MODE_LOOK[sendMode()].button)}
                    icon={MODE_LOOK[sendMode()].icon}
                    disabled={!canSubmit()}
                    onPress={() => void say(sendMode(), m.mentions())}
                    items={MODES.map((m) => ({
                      value: m,
                      title: tr(MODE_LOOK[m].title),
                      icon: MODE_LOOK[m].icon,
                      ...(m === sendMode() ? { badge: tr('toolbar.send_default') } : {}),
                    }))}
                    value={sendMode()}
                    onChange={(v) => setSendMode(v as SendMode)}
                    size={WORDS_H}
                    menuLabel={tr('toolbar.send_mode')}
                    align="end"
                    testID="toolbar-send"
                    menuTestID="toolbar-send-mode"
                  />
                  <VerdictSplit
                    value={verdict()}
                    onChange={judge}
                    labels={{ good: tr('common.good'), bad: tr('common.bad') }}
                    testIDs={{ good: 'toolbar-good', bad: 'toolbar-bad' }}
                    size={WORDS_H}
                  />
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
