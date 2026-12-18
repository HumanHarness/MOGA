import { t as tr } from 'nsh/i18n';
import { IconButton } from '../ui/button';
import { playing } from '../store';
import { layerSource } from './layer-focus';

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
