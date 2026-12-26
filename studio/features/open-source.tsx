// The icon at the end of a row whose element places a composition (the tab column's tree, tsx-nodes.tsx, issue 2980):
// it opens that composition in a tab of its own, as 打开源合成 in the menus does (open-layer.ts), where its contents are
// edited for every use. A double press on the row shows the element as it is placed here.
import { t as tr } from 'nsh/i18n';
import { IconButton } from '../ui/button';
import { openComposition } from './open-composition';

export function OpenSource(props: { composition: string; layer: string; title: string }) {
  return (
    <IconButton
      size="sm"
      icon="external-link"
      label={props.title + ' · ' + tr('preview.open_source')}
      hint={`${tr('preview.open_source')}\n${tr('preview.open_source_hint')}`}
      onPress={() => openComposition(props.composition)}
      testID={'tsx-open-source-' + props.layer}
    />
  );
}
