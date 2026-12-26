import { t as tr } from 'nsh/i18n';
import { IconButton } from '../ui/button';
import { scopedLinked } from '../scope';
import { activeTab, playing } from '../store';

/** The tab shows its composition's source instead of the composition playing; every tab opens on it playing. */
export const layerSource = scopedLinked(() => (activeTab(), false));

export function SourceButton(props: { close?: () => void }) {
  return (
    <IconButton
      icon={layerSource() ? 'clapperboard' : 'file-code'}
      label={layerSource() ? tr('preview.layer_preview') : tr('preview.layer_source')}
      size="sm"
      variant={layerSource() ? 'tonal' : 'standard'}
      onPress={() => {
        props.close?.();
        playing.set(false);
        layerSource.set(!layerSource());
      }}
      testID="layer-source"
    />
  );
}
