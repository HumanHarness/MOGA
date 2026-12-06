// 批注 on a phone (features/phone.tsx): feedback without the desktop's fine editing. Under the stage, every element of
// the composition as a chip; a tap picks it (and outlines it on the stage, as the desktop's preview does), a tap on the
// stage picks what is under the finger. Then the stretch it is about (one moment, or two ends dragged apart) and what
// should change, sent straight to the AI or kept as a note. Nothing picked, the note is about the frame shown.
import { computed, Scroll, Text, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { composition, playhead, selection, tell, timeline } from '../store';
import { Button } from '../ui/button';
import { TextField } from '../ui/field';
import { Icon } from '../ui/icon';
import { Empty } from '../ui/surface';
import { canSubmit, draft, picksOf, seek, submit, toggleLayer, writing } from './feedback';
import { elementIcon } from './labels';
import { RangeBar } from './preview-feedback';

type Element = { scene: string; layer: string; name: string; start: number; end: number };

export function PhoneFeedback() {
  // each element once, in the order the timeline lists them, with its time in the film
  const elements = computed((): Element[] => {
    const tl = timeline();
    if (!tl) return [];
    const seen = new Map<string, Element>();
    for (const t of tl.tracks)
      for (const p of t.parts)
        if (p.layer && !seen.has(p.layer)) seen.set(p.layer, { scene: p.scene, layer: p.layer, name: p.name || p.layer, start: p.start, end: p.end });
    return [...seen.values()];
  });
  const picked = computed(() => new Set(picksOf(selection()).map((k) => k.layer)));
  const pick = (el: Element) => {
    const adding = !picked().has(el.layer);
    toggleLayer(el.scene, el.layer);
    // picked while off screen: go to where it shows, so its outline is there to see
    if (adding && (playhead() < el.start || playhead() > el.end)) seek(el.start);
  };
  const send = async (toChat: boolean) => {
    if (!writing()) writing.set('note');
    await submit(toChat);
    if (toChat) tell(tr('phone.sent'));
  };

  return (
    <If
      when={composition() && timeline()}
      else={<Empty icon="message-square-plus" title={tr('phone.feedback_empty_title')} body={tr('phone.feedback_empty_body')} />}
    >
      <View class="flex-1" testID="phone-feedback">
        <Scroll class="flex-1" contentClass="gap-(--space-3) px-(--space-4) pt-(--space-3) pb-(--space-4)">
          <View class="min-h-8 flex-row items-center justify-between gap-(--space-2)">
            <Text class="text-(length:--type-title-small) leading-(--type-title-small-line) font-medium text-foreground">{tr('phone.elements')}</Text>
            <If when={picked().size > 0}>
              <Button label={tr('phone.clear')} variant="text" size="sm" onPress={() => selection.set(null)} testID="phone-feedback-clear" />
            </If>
          </View>
          <View class="flex-row flex-wrap gap-(--space-2)">
            {elements().map((el) => (
              <Press
                onPress={() => pick(el)}
                selected={picked().has(el.layer)}
                accessibilityLabel={el.name}
                class="group h-8 max-w-full flex-row items-center gap-(--space-2) rounded-(--radius-sm) bg-surface-container-high px-(--space-3) selected:bg-secondary-container"
                testID={`phone-element-${el.layer}`}
              >
                <Icon name={elementIcon(el.layer)} size={16} tone={picked().has(el.layer) ? 'on-secondary-container' : 'muted-foreground'} />
                <Text class="truncate text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-muted-foreground group-selected:text-on-secondary-container">
                  {el.name}
                </Text>
              </Press>
            ))}
          </View>
          <If when={!picked().size}>
            <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('phone.frame_hint')}</Text>
          </If>
        </Scroll>
        <View class="gap-(--space-2) bg-surface-container px-(--space-4) py-(--space-3)">
          {/* the stretch: one moment, or its two ends dragged apart, the stage following the end being dragged; kept in
              sight however many elements a composition has */}
          <RangeBar id="phone-range" />
          <TextField
            value={draft()}
            onChange={(v) => {
              if (!writing()) writing.set('note');
              draft.set(v);
            }}
            placeholder={tr('phone.note_placeholder')}
            multiline
            label={tr('phone.note_placeholder')}
            testID="phone-feedback-note"
          />
          <View class="flex-row justify-end gap-(--space-2)">
            <Button label={tr('phone.save')} variant="text" size="sm" disabled={!canSubmit()} onPress={() => void send(false)} testID="phone-feedback-save" />
            <Button label={tr('phone.send')} icon="send" size="sm" disabled={!canSubmit()} onPress={() => void send(true)} testID="phone-feedback-send" />
          </View>
        </View>
      </View>
    </If>
  );
}
