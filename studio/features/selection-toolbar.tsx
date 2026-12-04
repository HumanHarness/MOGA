// What is picked on the preview, said about where it is picked: an M3 Expressive floating toolbar over
// the window, by default at the bottom above where the snack bar shows, in a colour of its own to stand apart from the
// panels. Folded, two rows: the grip that moves it, the stretch's ends as wide as the row leaves them, hide, focus, quote
// and close above; the words, send (to the agent, which queues it) and thumbs below. A pause over it opens it: the path
// and the elements, what is drawn next to them on the frame to add with a press (nearby.tsx), then tags and dimensions.
// With the stretch, that is how several elements over a time range are picked. Moved by its grip, it stays inside the
// window and where it was left. Only over an open project: never on the start screen or
// Settings. The 历史 panel does not come up on a pick: only when it is asked for.
import { inContent } from '../ui/zoom';
import { cleanup, computed, effect, keymap, reduceMotion, signal, Storage, Text, untracked, View, type ViewRef } from 'nsh';
import { Hint, IconButton, VerdictSplit } from '../ui/button';
import { Chip } from '../ui/chip';
import { dragCursor } from '../ui/cursors';
import { SplitButton } from '../ui/select';
import { spot } from '../ui/spot';
import { SPRING } from '../ui/motion';
import { Icon } from '../ui/icon';
import { TextField } from '../ui/field';
import { Button as Press } from 'nsh/base';
import { composition, dimensions, launching, selection, sendKey } from '../store';
import {
  canSubmit,
  draft,
  judge,
  levels,
  offeredTags,
  pickedHidden,
  pickedTracks,
  quoteSelection,
  setSayInput,
  submit,
  tag,
  tagged,
  toggleFocus,
  isFocused,
  toggleHide,
  writing,
} from './feedback';
import { CreateChip, DimensionChip, RangeBar } from './preview-feedback';
import { NearbyRow } from './nearby';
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

/** What the toolbar's send does with the words: both make them a note quoted in the chat's composer; 'send' also sends
 * the chat's message at once, with every quote gathered there. The chosen one is on Enter and the button's own half,
 * the other on Alt+Enter. Sending is the default; with quote chosen, note, Enter, note, Enter, a third, Alt+Enter sends
 * all three. Kept on this device. */
type SendMode = 'quote' | 'send';
const SEND_KEY = 'moga.toolbar-send';
const sendMode = signal<SendMode>('send');
void Storage.getItem(SEND_KEY).then((v) => (v === 'quote' || v === 'send') && sendMode.set(v));
const setSendMode = (v: SendMode) => {
  sendMode.set(v);
  void Storage.setItem(SEND_KEY, v);
};
const other = (m: SendMode): SendMode => (m === 'quote' ? 'send' : 'quote');
/** quote keeps the note (its quote waits in the composer); send also sends it into the open conversation. */
const say = (m: SendMode) => submit(m === 'send');
// Alt+Enter: the mode not chosen. The field's own Enter may come with it, so that one waits a turn and gives way
let altAt = 0;
function onAltEnter() {
  if (!selection() || !canSubmit()) return;
  altAt = Date.now();
  void say(other(sendMode()));
}
function onEnter() {
  setTimeout(() => Date.now() - altAt > 250 && void say(sendMode()), 0);
}
const keyName = (k: string) => {
  try {
    return keymap.label(k);
  } catch {
    return k;
  }
};
const KEPT = 'moga.toolbar-at';
/** Where it was left: from the window's left and bottom edges (px), or null for the middle. */
const at = signal<{ x: number; b: number } | null>(null);
void Storage.getItem(KEPT).then((v) => {
  try {
    const p = v && JSON.parse(v);
    if (p && typeof p.x === 'number' && typeof p.b === 'number') at.set(p);
  } catch {
    // a kept place from another version: the middle again
  }
});

export function SelectionToolbar() {
  const hover = signal(false);
  const dragging = signal(false);
  // a pause over it opens it, but not while it is being moved
  const shown = computed(() => hover() && !dragging());
  const area = signal({ w: 0, h: 0 });
  const width = signal(0);
  /** The folded rows' height: where it is kept is where they are, opened or not. */
  const rowH = signal(0);
  const verdict = () => (writing() === 'good' || writing() === 'bad' ? (writing() as 'good' | 'bad') : null);
  // kept inside the window however it is moved or the window resized
  const clamp = (p: { x: number; b: number }) => ({
    x: Math.max(0, Math.min(area().w - width(), p.x)),
    b: Math.max(0, Math.min(area().h - rowH() - 16, p.b)),
  });
  const place = computed(() => clamp(at() ?? { x: (area().w - width()) / 2, b: BOTTOM }));
  // in the window's upper half it opens downwards, so the row stays under the pointer and inside the window
  const high = computed(() => place().b + rowH() / 2 > area().h / 2);
  let from = { px: 0, py: 0, x: 0, b: 0 };
  cleanup(keymap.bind('alt+enter', onAltEnter, { when: 'always' }));
  // the words outgrow one line of the row they share with send and the thumbs: first the field takes a row of its own
  // (on a spring, unless motion is reduced), and only then does it wrap. Short again, cleared or sent: back to one row
  const oneLine = signal(0); // the field's width while it shares the row
  const textW = signal(0); // the words on one line
  const wantWide = computed(() => draft().includes('\n') || (oneLine() > 0 && textW() > oneLine() - FIELD_PAD));
  const wide = signal(false);
  let words: ViewRef | undefined;
  effect(() => {
    const w = wantWide();
    if (w === untracked(wide)) return;
    if (!reduceMotion()) words?.animateLayout({ type: 'spring', ...SPRING.spatialFast });
    wide.set(w);
  });
  const drop = () => {
    if (!dragging()) return;
    dragging.set(false);
    void Storage.setItem(KEPT, JSON.stringify(place()));
  };
  return (
    <If when={selection() && !launching() && !settingsOpen() && !comparing()}>
      <View class="absolute inset-0" style={{ pointerEvents: 'box-none' }} onLayout={(e) => area.set({ w: e.bounds.size.width, h: e.bounds.size.height })}>
        <View
          class="absolute max-w-full rounded-(--radius-xl) shadow-lg"
          style={high() ? { left: place().x, top: area().h - place().b - rowH() - 16 } : { left: place().x, bottom: place().b }}
          onLayout={(e) => width.set(e.bounds.size.width)}
          onMouseEnter={() => hover.set(true)}
          onMouseLeave={() => hover.set(false)}
          ref={spot('selection-toolbar')}
          testID="selection-toolbar"
        >
          <View class={`w-120 max-w-full gap-(--space-3) rounded-(--radius-xl) ${ISLAND} p-(--space-5) ${high() ? 'flex-col-reverse' : ''}`}>
            <If when={shown()}>
              <View class={`gap-(--space-3) px-(--space-2) ${high() ? 'pb-(--space-2)' : 'pt-(--space-2)'}`} testID="selection-toolbar-more">
                {/* what is picked: its path, and every element in it */}
                <View class="flex-row flex-wrap items-center gap-(--space-2)">
                  {levels().map((l, i) => (
                    <>
                      {i ? <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">›</Text> : null}
                      <Press
                        onPress={l.go}
                        selected={l.active}
                        class="h-8 min-w-0 max-w-full flex-row items-center gap-(--space-2) rounded-(--radius-sm) px-(--space-3) hover:bg-accent selected:bg-secondary-container"
                        accessibilityLabel={`${l.detail} ${l.label}`}
                        testID={`level-${l.key}`}
                      >
                        <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground">{l.detail}</Text>
                        {/* the picked element in its kind's icon and colour, as its box and the nearby chips show it */}
                        {l.element ? <Icon name={elementIcon(l.element)} size={16} tone={LOOK[elementLabel(l.element)].ink} /> : null}
                        <Text class="min-w-0 shrink truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">
                          {l.label}
                        </Text>
                      </Press>
                    </>
                  ))}
                </View>
                {/* what sits next to it on the frame, to add with a press */}
                <NearbyRow />
                <View class="flex-row flex-wrap items-center gap-(--space-2)">
                  <CreateChip />
                  {tagged().map((t) => (
                    <Chip label={t} icon="hash" tone="primary" onRemove={() => tagged.set(tagged().filter((x) => x !== t))} testID={`tagged-${t}`} />
                  ))}
                  {dimensions().map((d) => (
                    <DimensionChip id={d.id} name={d.name} />
                  ))}
                  {offeredTags().map((o) => (
                    <Chip
                      label={o.fresh ? tr('preview.new_tag', { tag: o.tag }) : o.tag}
                      icon="hash"
                      tone="raised"
                      onPress={() => tag(o.tag)}
                      testID={`tag-${o.tag}`}
                    />
                  ))}
                </View>
              </View>
            </If>
            {/* folded: where it is and how to look at it above (grip, stretch, hide, focus, quote, close); the words, send and the
                thumbs below. Opened or not, one width */}
            <View class="gap-(--space-2)" onLayout={(e) => rowH.set(e.bounds.size.height)}>
              <View class="flex-row items-center gap-(--space-2)">
                {/* the grip: pressed and dragged, the toolbar follows, inside the window */}
                <View
                  class={`h-10 w-6 items-center justify-center rounded-(--radius-sm) ${dragging() ? 'bg-secondary-container' : 'hover:bg-accent'}`}
                  style={{ cursor: dragCursor(dragging()) }}
                  onStartShouldSetResponder={() => true}
                  onResponderGrant={(raw) => {
                    const e = inContent(raw);
                    const p = place();
                    from = { px: e.pageX, py: e.pageY, x: p.x, b: p.b };
                    dragging.set(true);
                  }}
                  onResponderMove={(raw) => {
                    const e = inContent(raw);
                    at.set(clamp({ x: from.x + e.pageX - from.px, b: from.b - (e.pageY - from.py) }));
                  }}
                  onResponderRelease={drop}
                  onResponderTerminate={drop}
                  accessibilityLabel={tr('toolbar.move')}
                  tooltip={<Hint>{tr('toolbar.move')}</Hint>}
                  testID="toolbar-grip"
                >
                  <Icon name="grip-vertical" size={16} tone="muted-foreground" />
                </View>
                {/* the stretch's ends, as wide as the row leaves it */}
                <View class="min-w-0 flex-1">
                  <RangeBar compact fill id="toolbar-range" />
                </View>
                <If when={pickedTracks().length}>
                  <IconButton
                    icon={pickedHidden() ? 'eye-off' : 'eye'}
                    label={`${pickedHidden() ? tr('timeline.show', { name: pickedTracks().join(tr('common.list_sep')) }) : tr('timeline.hide', { name: pickedTracks().join(tr('common.list_sep')) })} (H)`}
                    size="sm"
                    selected={pickedHidden()}
                    onPress={toggleHide}
                    testID="toolbar-hide"
                  />
                </If>
                <If when={selection()?.layer || pickedTracks().length}>
                  <IconButton
                    icon="scan"
                    label={`${isFocused() ? tr('preview.see_all') : tr('preview.solo')} (F)`}
                    size="sm"
                    selected={isFocused()}
                    onPress={toggleFocus}
                    testID="toolbar-focus"
                  />
                </If>
                <If when={composition()}>
                  <IconButton
                    icon="quote"
                    label={`${tr('preview.quote_to_chat')} (C)`}
                    size="sm"
                    onPress={() => quoteSelection(selection())}
                    testID="toolbar-quote"
                  />
                </If>
                <IconButton icon="x" label={`${tr('shortcut.clear')} (Esc)`} size="sm" onPress={() => selection.set(null)} testID="toolbar-close" />
              </View>
              <View ref={(r: ViewRef) => (words = r)} class={wide() ? 'gap-(--space-2)' : 'flex-row items-end gap-(--space-2)'} testID="toolbar-words">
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
                  <TextField
                    multiline
                    sendKey={sendKey()}
                    value={draft()}
                    onChange={draft.set}
                    onSubmit={onEnter}
                    inputRef={setSayInput}
                    label={tr('preview.write_comment')}
                    placeholder={tr('toolbar.say_placeholder')}
                    placeholderOneLine
                    testID="toolbar-draft"
                  />
                </View>
                <View class="flex-row items-end justify-end gap-(--space-2)" testID="toolbar-actions">
                  {/* send: what it does is chosen on its menu half, the keys named there. The guide presses it as 记下 (a
                      note quoted in the composer), whatever is chosen, so its demo never starts an agent */}
                  <View ref={spot('toolbar-note', () => () => void say('quote'))}>
                    <SplitButton
                      label={sendMode() === 'quote' ? tr('toolbar.send_quote_button') : tr('toolbar.send_send_button')}
                      icon={sendMode() === 'quote' ? 'quote' : 'send'}
                      disabled={!canSubmit()}
                      onPress={() => void say(sendMode())}
                      items={(['quote', 'send'] as SendMode[]).map((m) => ({
                        value: m,
                        title: `${tr(m === 'quote' ? 'toolbar.send_quote' : 'toolbar.send_send')} · ${keyName(m === sendMode() ? 'enter' : 'alt+enter')}`,
                        icon: m === 'quote' ? 'quote' : 'send',
                      }))}
                      value={sendMode()}
                      onChange={(v) => setSendMode(v as SendMode)}
                      menuLabel={tr('toolbar.send_mode')}
                      align="end"
                      testID="toolbar-send"
                      menuTestID="toolbar-send-mode"
                    />
                  </View>
                  <VerdictSplit
                    value={verdict()}
                    onChange={judge}
                    labels={{ good: tr('common.good'), bad: tr('common.bad') }}
                    testIDs={{ good: 'toolbar-good', bad: 'toolbar-bad' }}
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
