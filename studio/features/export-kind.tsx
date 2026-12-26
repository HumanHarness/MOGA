// What the export dialog makes: a video, its sound, or 图片, one frame as a picture (export-frame.tsx).
import { Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { scoped } from '../scope';
import { Segmented } from '../ui/tabs';

export const exportKind = scoped<'video' | 'sound' | 'image'>('video');

export function ExportKind(props: { label: string }) {
  return (
    <View class="gap-(--space-2)">
      <Text class={props.label}>{tr('export.kind')}</Text>
      <Segmented
        value={exportKind()}
        onChange={exportKind.set}
        items={[
          { value: 'video' as const, label: tr('export.kind_video') },
          { value: 'sound' as const, label: tr('export.kind_sound') },
          { value: 'image' as const, label: tr('export.kind_image') },
        ]}
        testID="export-kind"
      />
    </View>
  );
}
