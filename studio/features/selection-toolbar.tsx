// What is picked on the preview, said about where it is picked: an M3 Expressive floating toolbar over
// the window, by default at the bottom above where the snack bar shows, in a colour of its own to stand apart from the
// panels. It shows everything at once, on every platform (nothing waits for a hover, which a touch screen does not
// have): the path on one line (the group and the composition it is in, a frame or a stretch), the picked elements and
// what is drawn next to them on the frame, a row each, a chip moving between them to go in and out of the pick
// (nearby.tsx), tags and
// dimensions; then the stretch's ends as wide as the row leaves them, hide, focus, quote and
// close; then the words, send (to the agent, which queues it) and thumbs. With the stretch, that is how several elements
// over a time range are picked. Moved by its own surface (any part no control takes: ui/floating.tsx surface), raised
// while hovered or pressed, it stays inside the window and where it was left. On a touch screen
// every control is a finger's size (ui/touch.ts). Only over an open project: never on the start screen or Settings. The
// 历史 panel does not come up on a pick: only when it is asked for.
import { computed, effect, reduceMotion, signal, Storage, Text, untracked, View, type ViewRef } from 'nsh';
import { TOUCH } from '../ui/touch';
import { Hint, IconButton, VerdictSplit } from '../ui/button';
import { Chip } from '../ui/chip';
import { floating, Ground, LABEL, PASS, surface } from '../ui/floating';
import { SplitButton } from '../ui/select';
import { SPRING } from '../ui/motion';
import { Icon } from '../ui/icon';
import { spot } from '../ui/spot';
import { TextField } from '../ui/field';
import { sendKeyNow } from '../ui/keyboard';
import { Button as Press } from 'nsh/base';
import { composition, dimensions, launching, selection, sendKey } from '../store';
import {
  canSubmit,
  draft,
  elementsOf,
  judge,
  levels,
  offeredTags,
  pickedHidden,
  pickedTracks,
  quoteSelection,
  quotePreviewed,
  subject,
  setSayInput,
  submit,
  type SayMode,
  tag,
  tagged,
  toggleFocus,
  isFocused,
  toggleHide,
  writing,
} from './feedback';
import { CreateChip, DimensionChip, RangeBar } from './preview-feedback';
import { clearMentions, mentionField, mentioned, MentionList } from './say-mentions';
import { PickRows } from './nearby';
import { drawnOf, peek } from './peek';
import { colorsOf } from './preview-stage';
import { ColorDots } from '../ui/color-dots';
import { CropToggle } from './crop-trim';
import { keyLabel } from '../shortcuts';
import { elementIcon, elementLabel } from './labels';
import { LOOK } from '../ui/labels';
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
const say = (m: SendMode) => {
  const mentions = mentioned(draft());
  clearMentions();
  return submit(m, mentions);
};

export function SelectionToolbar() {
  const size = signal({ w: 0, h: 0 });
  // kept inside the window however it is moved or the window resized; in the middle above the snack bar until moved
  const float = floating({
    key: 'moga.toolbar-at',
    size,
    start: (area, size) => ({ x: (area.w - size.w) / 2, b: BOTTOM }),
  });
  const { place } = float;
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
  // @ in the words: the list of what can be named while an @ is typed before the caret (say-mentions.tsx); the send
  // key takes a row while it shows, else says it in the default mode
  const m = mentionField(draft, () => void say(sendMode()));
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
          <View class={`w-120 max-w-full gap-(--space-3) rounded-(--radius-xl) ${ISLAND} p-(--space-5)`} style={PASS}>
            {/* the empty surface: pressed and dragged, the toolbar follows, inside the window */}
            <Ground lift={lift} round="rounded-(--radius-xl)" testID="toolbar-ground" />
            <View class="gap-(--space-3) px-(--space-2) pt-(--space-2)" style={PASS} testID="toolbar-picked">
              {/* what is picked: its path, and every element in it, on one line (each level cut short with …), so a pick
              that grows never changes the toolbar's size or moves the chips under it */}
              <View class="min-w-0 flex-row items-center gap-(--space-2) overflow-hidden" style={PASS} testID="toolbar-path">
                {shownLevels().map((l, i) => {
                  // the picked element, or the nested composition it is in, outlined on the preview while hovered or held
                  const shown = l.element ?? (l.key === 'scene' ? l.label : undefined);
                  const p = shown ? peek(() => drawnOf([shown])) : undefined;
                  return (
                    <>
                      {i ? (
                        <Text
                          class="shrink-0 text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground"
                          style={LABEL}
                          testID={`toolbar-path-gap-${i}`}
                        >
                          ›
                        </Text>
                      ) : null}
                      <Press
                        {...p?.hover}
                        {...p?.press}
                        onPress={l.go}
                        selected={l.active}
                        class={`${TOUCH ? 'h-11' : 'h-8'} min-w-0 shrink flex-row items-center gap-(--space-2) rounded-(--radius-sm) px-(--space-3) hover:bg-accent selected:bg-secondary-container`}
                        accessibilityLabel={`${l.detail} ${l.label}`}
                        testID={`level-${l.key}`}
                      >
                        <Text class="shrink-0 text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground">{l.detail}</Text>
                        {/* the picked element in its kind's icon and colour, as its box and the nearby chips show it */}
                        {l.element ? <Icon name={elementIcon(l.element)} size={16} tone={LOOK[elementLabel(l.element)].ink} /> : null}
                        <Text class="min-w-0 shrink truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">
                          {l.label}
                        </Text>
                        {l.element ? <ColorDots colors={colorsOf()[l.element]} testID={`level-${l.key}-colors`} /> : null}
                      </Press>
                    </>
                  );
                })}
              </View>
              {/* what is picked, and what sits next to it on the frame: one row of cards (批注's subject is one whole:
              none) */}
              <If when={!subject()}>
                <PickRows />
              </If>
              <View class="flex-row flex-wrap items-center gap-(--space-2)" style={PASS}>
                <CreateChip />
                {tagged().map((t) => (
                  <Chip
                    label={t}
                    icon="hash"
                    tone="primary"
                    size={TOUCH ? 'lg' : undefined}
                    onRemove={() => tagged.set(tagged().filter((x) => x !== t))}
                    testID={`tagged-${t}`}
                  />
                ))}
                {dimensions().map((d) => (
                  <DimensionChip id={d.id} name={d.name} />
                ))}
                {offeredTags().map((o) => (
                  <Chip
                    label={o.fresh ? tr('preview.new_tag', { tag: o.tag }) : o.tag}
                    icon="hash"
                    tone="raised"
                    size={TOUCH ? 'lg' : undefined}
                    onPress={() => tag(o.tag)}
                    testID={`tag-${o.tag}`}
                  />
                ))}
              </View>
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
                  <If when={m.choices().length}>
                    <View class="pb-(--space-2)">
                      <MentionList m={m} />
                    </View>
                  </If>
                  <TextField
                    multiline
                    sendKey={sendKeyNow(sendKey())}
                    value={draft()}
                    onChange={m.change}
                    onSubmit={m.enter}
                    onSelectionChange={m.caret.set}
                    inputRef={(r) => {
                      m.ref(r);
                      setSayInput(r);
                    }}
                    label={tr('preview.write_comment')}
                    placeholder={tr('toolbar.say_placeholder')}
                    placeholderOneLine
                    testID="toolbar-draft"
                  />
                </View>
                {/* toolbar-keep: what the onboarding's demo presses to keep a comment without sending it (no model is called) */}
                <View
                  ref={spot('toolbar-keep', () => () => void say('quote'))}
                  class="flex-row items-end justify-end gap-(--space-2)"
                  style={PASS}
                  testID="toolbar-actions"
                >
                  {/* send: what it does is chosen on its menu half, the keys named there */}
                  <SplitButton
                    label={tr(MODE_LOOK[sendMode()].button)}
                    icon={MODE_LOOK[sendMode()].icon}
                    disabled={!canSubmit()}
                    onPress={() => void say(sendMode())}
                    items={MODES.map((m) => ({
                      value: m,
                      title: tr(MODE_LOOK[m].title),
                      icon: MODE_LOOK[m].icon,
                      ...(m === sendMode() ? { badge: tr('toolbar.send_default') } : {}),
                    }))}
                    value={sendMode()}
                    onChange={(v) => setSendMode(v as SendMode)}
                    size={TOUCH ? 'lg' : undefined}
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
                    size={TOUCH ? 'lg' : undefined}
                  />
                </View>
              </View>
            </View>
          </View>
        </View>
      </View>
    </If>
  );
}
