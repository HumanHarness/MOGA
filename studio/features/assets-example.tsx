// A judged example (a good or bad mark) as media and as a card: the frame it was judged on, or its stretch playing in
// place as it looked then. Split from assets.tsx.
import { Image, signal, Text, Video, View } from 'nsh';
import { viewable } from '../in-app';
import { Button as Press } from 'nsh/base';
import { Button } from '../ui/button';
import { Chip } from '../ui/chip';
import { Icon } from '../ui/icon';
import { fileUrl, type Example } from '../api';
import { playhead, playing, quote, send, tell } from '../store';
import { SCOPE, where } from './describe';
import { t as tr } from 'nsh/i18n';
import { here } from '../scope';

export const seek = (t: number) => {
  playing.set(false);
  playhead.set(t);
};
/** The frame a mark was judged on; a stretch plays its clip in place, as it looked then. */
export function ExampleMedia(props: { e: Example; class: string }) {
  const e = props.e;
  const watching = signal(false);
  return (
    <View class={`${props.class} self-start overflow-hidden rounded-(--radius) bg-muted`} style={{ aspectRatio: 16 / 9 }}>
      <Press
        onPress={() => e.clip && watching.set(!watching())}
        accessibilityLabel={e.clip ? (watching() ? tr('library.stop_clip') : tr('library.play_clip')) : tr('library.frame_then')}
        testID={`example-media-${e.id}`}
        class="absolute inset-0 items-center justify-center"
      >
        {watching() && e.clip ? (
          <Video src={fileUrl(e.clip)} muted repeat class="absolute inset-0 h-full w-full" testID={`example-clip-${e.id}`} />
        ) : e.still ? (
          <Image src={viewable(fileUrl(e.still))} class="absolute inset-0 h-full w-full object-cover" />
        ) : (
          <Icon name="film" tone="muted-foreground" />
        )}
        {e.clip && !watching() ? (
          <View class="absolute h-8 w-8 items-center justify-center rounded-(--radius-full) bg-primary">
            <Icon name="play" size={16} tone="primary-foreground" />
          </View>
        ) : null}
      </Press>
    </View>
  );
}

/** A good / bad mark: the frame it was judged on (a stretch plays its clip as it looked then), what was said, and what
 * to do with it. */
export function ExampleCard(props: { e: Example }) {
  const e = props.e;

  return (
    <View class="flex-row gap-(--space-4) rounded-(--radius-lg) bg-card p-(--space-3)" testID={`example-${e.verdict}`}>
      <ExampleMedia e={e} class="w-28" />
      <View class="flex-1 gap-(--space-2)">
        <View class="flex-row flex-wrap items-center gap-(--space-2)">
          <Chip
            label={e.verdict === 'good' ? tr('common.good_example') : tr('common.bad_example')}
            icon={e.verdict === 'good' ? 'thumbs-up' : 'thumbs-down'}
            tone={e.verdict}
          />
          <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
            {SCOPE(e.scope)} · {where(e)}
          </Text>
          {e.gone ? <Chip label={tr('library.gone')} icon="circle-exclamation-point" /> : null}
        </View>
        <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{e.note}</Text>
        <View class="flex-row flex-wrap items-center gap-(--space-2)">
          {e.verdict === 'bad' ? (
            e.guard ? (
              <Chip label={tr('library.guarded', { rule: e.guard.rule })} icon="shield-check" />
            ) : (
              <Button
                label={tr('library.make_rule')}
                icon="shield-check"
                variant="text"
                size="sm"
                onPress={() => {
                  const w = here();
                  void send(tr('library.make_rule_prompt'), 'lesson').then(() => w.run(() => quote({ kind: 'example', id: e.id })));
                }}
              />
            )
          ) : null}
          <Button
            label={tr('common.quote')}
            icon="quote"
            variant="text"
            size="sm"
            onPress={() => {
              quote({ kind: 'example', id: e.id });
              tell(tr('library.example_quoted'));
            }}
          />
          <If when={e.t !== undefined || e.from !== undefined}>
            <Button label={tr('library.go_to')} icon="play" variant="text" size="sm" onPress={() => seek(e.t ?? e.from ?? 0)} />
          </If>
        </View>
      </View>
    </View>
  );
}
