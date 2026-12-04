// What is picked on the preview or the timeline, said about where it is picked: an M3 Expressive floating toolbar over
// the window, by default at the bottom above where the snack bar shows. Folded, one row: the grip that moves it, a short
// bar for the stretch's ends, thumbs, the words and send (to the agent, which queues it), hide, focus and quote. Opened (the
// chevron, or a pause over it), the path and the elements, then tags and dimensions. Moved by its grip, it stays inside
// the window and where it was left, and it keeps out of the way while the tracks are being brushed. The 反馈与历史 panel no longer comes up on a pick: only when it is asked for.
import { inContent } from '../ui/zoom';
import { computed, signal, Storage, Text, View } from 'nsh';
import { IconButton, VerdictSplit } from '../ui/button';
import { Chip } from '../ui/chip';
import { Icon } from '../ui/icon';
import { TextField } from '../ui/field';
import { Button as Press } from 'nsh/base';
import { composition, dimensions, selection, sendKey } from '../store';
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
  solo,
  submit,
  tag,
  tagged,
  toggleFocus,
  toggleHide,
  writing,
} from './feedback';
import { CreateChip, DimensionChip, RangeBar } from './preview-feedback';
import { comparing } from './compare';
import { brushing } from './timeline-brush';
import { t as tr } from 'nsh/i18n';

/** Above the snack bar, at the bottom of the window. */
const BOTTOM = 88;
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
  const open = signal(false);
  const hover = signal(false);
  const dragging = signal(false);
  // a pause over it opens it, but not while it is being moved
  const shown = computed(() => open() || (hover() && !dragging()));
  const area = signal({ w: 0, h: 0 });
  const width = signal(0);
  /** The folded row's height: where it is kept is where the row is, opened or not. */
  const rowH = signal(0);
  const verdict = () => (writing() === 'good' || writing() === 'bad' ? (writing() as 'good' | 'bad') : null);
  const isSolo = () => !!solo() && solo() === selection()?.layer;
  // kept inside the window however it is moved or the window resized
  const clamp = (p: { x: number; b: number }) => ({
    x: Math.max(0, Math.min(area().w - width(), p.x)),
    b: Math.max(0, Math.min(area().h - rowH() - 16, p.b)),
  });
  const place = computed(() => clamp(at() ?? { x: (area().w - width()) / 2, b: BOTTOM }));
  // in the window's upper half it opens downwards, so the row stays under the pointer and inside the window
  const high = computed(() => place().b + rowH() / 2 > area().h / 2);
  let from = { px: 0, py: 0, x: 0, b: 0 };
  const drop = () => {
    if (!dragging()) return;
    dragging.set(false);
    void Storage.setItem(KEPT, JSON.stringify(place()));
  };
  return (
    <If when={selection() && !comparing() && !brushing()}>
      <View class="absolute inset-0" style={{ pointerEvents: 'box-none' }} onLayout={(e) => area.set({ w: e.bounds.size.width, h: e.bounds.size.height })}>
        <View
          class={`absolute max-w-full gap-(--space-3) rounded-(--radius-xl) bg-surface-container-high p-(--space-2) shadow-lg ${high() ? 'flex-col-reverse' : ''}`}
          style={high() ? { left: place().x, top: area().h - place().b - rowH() - 16 } : { left: place().x, bottom: place().b }}
          onLayout={(e) => width.set(e.bounds.size.width)}
          onMouseEnter={() => hover.set(true)}
          onMouseLeave={() => hover.set(false)}
          testID="selection-toolbar"
        >
          <If when={shown()}>
            <View class={`max-w-180 gap-(--space-3) px-(--space-2) ${high() ? 'pb-(--space-2)' : 'pt-(--space-2)'}`} testID="selection-toolbar-more">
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
                    >
                      <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground">{l.detail}</Text>
                      <Text class="min-w-0 shrink truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">
                        {l.label}
                      </Text>
                    </Press>
                  </>
                ))}
              </View>
              <View class="flex-row flex-wrap items-center gap-(--space-2)">
                <CreateChip />
                {tagged().map((t) => (
                  <Chip label={t} icon="hash" tone="primary" onRemove={() => tagged.set(tagged().filter((x) => x !== t))} />
                ))}
                {dimensions().map((d) => (
                  <DimensionChip id={d.id} name={d.name} />
                ))}
                {offeredTags().map((o) => (
                  <Chip label={o.fresh ? tr('preview.new_tag', { tag: o.tag }) : o.tag} icon="hash" tone="raised" onPress={() => tag(o.tag)} />
                ))}
              </View>
            </View>
          </If>
          <View class="flex-row items-center gap-(--space-2)" onLayout={(e) => rowH.set(e.bounds.size.height)}>
            {/* the grip: pressed and dragged, the toolbar follows, inside the window */}
            <View
              class={`h-10 w-6 items-center justify-center rounded-(--radius-sm) ${dragging() ? 'bg-secondary-container' : 'hover:bg-accent'}`}
              style={{ cursor: dragging() ? 'grabbing' : 'grab' }}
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
              tooltip={tr('toolbar.move')}
              testID="toolbar-grip"
            >
              <Icon name="grip-vertical" size={16} tone="muted-foreground" />
            </View>
            <RangeBar compact id="toolbar-range" />
            <VerdictSplit value={verdict()} onChange={judge} labels={{ good: tr('common.good'), bad: tr('common.bad') }} />
            <View class="w-72">
              <TextField
                multiline
                sendKey={sendKey()}
                value={draft()}
                onChange={draft.set}
                onSubmit={() => void submit('fix')}
                inputRef={setSayInput}
                label={tr('preview.write_comment')}
                placeholder={tr('preview.comment_placeholder')}
                testID="toolbar-draft"
              />
            </View>
            <IconButton
              icon="send"
              label={tr('after.fix_button')}
              variant="filled"
              disabled={!canSubmit()}
              onPress={() => void submit('fix')}
              testID="toolbar-send"
            />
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
            <If when={selection()?.layer}>
              <IconButton
                icon="scan"
                label={`${isSolo() ? tr('preview.see_all') : tr('preview.solo')} (F)`}
                size="sm"
                selected={isSolo()}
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
            <IconButton
              icon={shown() ? 'chevron-down' : 'chevron-up'}
              label={tr('toolbar.more')}
              size="sm"
              selected={open()}
              onPress={() => open.set(!open())}
              testID="toolbar-more"
            />
            <IconButton icon="x" label={tr('shortcut.clear')} size="sm" onPress={() => selection.set(null)} testID="toolbar-close" />
          </View>
        </View>
      </View>
    </If>
  );
}
