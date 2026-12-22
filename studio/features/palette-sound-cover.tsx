// A sound effect card's cover (palette-sounds.ts): the test sound as it is and with the effect, each a button that plays
// it (or stops it), so a person hears the two one after the other and knows what the effect does before adding it. One
// sound plays at a time across the Studio (listen.ts); the one playing shows its stop.
import { Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Icon, type IconName, type Tone } from '../ui/icon';
import { PICTURE_RADIUS } from './library-tile';
import { sounding, toggleShipped } from './listen';

function Play(props: { url: string; label: string; strong?: boolean; testID: string }) {
  const on = () => sounding() === props.url;
  return (
    <View
      role="button"
      accessibilityLabel={props.label}
      onPress={() => toggleShipped(props.url)}
      class={`h-8 flex-row items-center gap-(--space-1) rounded-(--radius-full) px-(--space-3) ${
        props.strong ? 'bg-primary hover:bg-primary/90 active:bg-primary/80' : 'bg-surface-container-high hover:bg-accent active:bg-muted'
      }`}
      testID={props.testID}
    >
      <Icon name={on() ? 'pause' : 'play'} size={14} tone={props.strong ? 'primary-foreground' : 'foreground'} />
      <Text
        class={`text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium ${props.strong ? 'text-primary-foreground' : 'text-foreground'}`}
      >
        {props.label}
      </Text>
    </View>
  );
}

export function SoundCover(props: { id: string; sound: { effect: string; original: string }; icon: IconName; tone: Tone }) {
  const playing = () => sounding() === props.sound.effect || sounding() === props.sound.original;
  return (
    <View
      class="items-center justify-center gap-(--space-2) overflow-hidden bg-surface-container-lowest"
      style={{ aspectRatio: 16 / 9, borderRadius: PICTURE_RADIUS }}
      testID={`palette-sound-${props.id}`}
    >
      <Icon name={playing() ? 'audio-lines' : props.icon} size={24} tone={props.tone} />
      <View class="flex-row items-center gap-(--space-2)">
        <Play url={props.sound.original} label={tr('effects.play_original')} testID={`palette-play-original-${props.id}`} />
        <Play url={props.sound.effect} label={tr('effects.play_effect')} strong testID={`palette-play-effect-${props.id}`} />
      </View>
    </View>
  );
}
