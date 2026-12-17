// The frame a note was written on, as it looked then (a stretch: its first and last), with the part circled for it
// drawn over it, so the thread still shows what was meant after the video changed. The server keeps the pictures with
// the note (ops/registry/note-frames.ts); 存到素材库 brings one into the library as a picture of its own.
import { computed, Image, signal, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { fileUrl, rpc, type Note } from '../api';
import { viewable } from '../in-app';
import { info, tell } from '../store';
import { here } from '../scope';
import { Chip } from '../ui/chip';
import { Box, fitted } from './picture-region';

type Size = { width: number; height: number };

/** One kept frame, whole in its tile, the note's region (composition pixels, as the frame's) drawn where it shows. */
function KeptFrame(props: { note: Note; file: string; label?: string }) {
  const box = signal<Size>({ width: 0, height: 0 });
  const pic = signal<Size | null>(null);
  const region = computed(() => {
    const r = props.note.region;
    if (!r || !pic() || !box().width) return null;
    const f = fitted(box(), pic()!);
    return { x: f.x + r.x * f.k, y: f.y + r.y * f.k, w: r.w * f.k, h: r.h * f.k };
  });
  return (
    <View class="flex-1 gap-(--space-1)">
      <View
        class="overflow-hidden rounded-(--radius) bg-surface-container"
        style={{ aspectRatio: 16 / 9 }}
        onLayout={(e) => box.set({ width: e.bounds.size.width, height: e.bounds.size.height })}
      >
        <Image
          src={viewable(fileUrl(props.file))}
          class="h-full w-full object-contain"
          onLoad={(e) => pic.set(e.size)}
          accessibilityLabel={tr('timeline.note_frame')}
          testID="note-frame"
        />
        <If when={region()}>
          {/* the annotation red, as a reviewer circles a mistake on a print: the same in both themes, since it is drawn on footage */}
          <Box r={region()!} edge="bg-annotation" testID="note-frame-region" />
        </If>
      </View>
      <If when={props.label}>
        <Text class="text-(length:--type-label-small) text-muted-foreground">{props.label}</Text>
      </If>
    </View>
  );
}

/** The note's kept frames and a way to keep the first in the library. */
export function NoteFrames(props: { note: Note }) {
  const n = () => props.note;
  const s = here();
  const keep = async () => {
    const dir = s.run(() => info()?.dir);
    if (!dir) return;
    try {
      await rpc('import_file', { path: `${dir}/${n().frames![0]}`, name: `${tr('timeline.note_frame_file', { id: n().id })}.webp` }, s);
      s.run(() => tell(tr('timeline.note_frame_kept')));
    } catch (err) {
      s.run(() => tell(err instanceof Error ? err.message : String(err)));
    }
  };
  return (
    <If when={n().frames?.length}>
      <View class="gap-(--space-2)" testID="note-frames">
        <View class="flex-row gap-(--space-2)">
          {n().frames!.map((f, k) => (
            <KeptFrame note={n()} file={f} label={n().frames!.length > 1 ? tr(k ? 'timeline.note_frame_last' : 'timeline.note_frame_first') : undefined} />
          ))}
        </View>
        <View class="flex-row">
          <Chip label={tr('timeline.note_frame_keep')} icon="image" onPress={() => void keep()} testID="note-frame-keep" />
        </View>
      </View>
    </If>
  );
}
