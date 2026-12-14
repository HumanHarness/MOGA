// What is written straight in the composition for people and agents, in its graph (graph-comp.tsx; issue 1252): its
// notes (graph-note.tsx's NoteView, with nothing to move: the composition graph lays its layers out each time) and its
// sections, each drawn round the layers it holds (`of`). A section's chip picks it; picked, its title can be renamed and
// × deletes it, and the dot on its right edge, held and let go on a layer, takes that layer in or out.
import { signal, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { TsxEl } from '../../core/tsx-tree.ts';
import { IconButton } from '../ui/button';
import { TextField } from '../ui/field';
import { newId } from './graph-gesture';
import { COMP_H, COMP_W, NOTE_H, NOTE_W, type CompBox, type GraphFrame, type NoteBox } from './graph-model';
import { sideLink } from './graph-layout';
import { midEllipsis } from './graph-frame';
import { addNote, compSectionPicked, noteLink, notePicked, writeAbout } from './graph-note';
export { compSectionPicked };
import { drag, type ViewCtl, type XY } from './graph-surface';
import { editTsx, tsxOpen } from './tsx-open';
import { Icon } from '../ui/icon';

/** The `<Composition>` of the file open in front, where its own notes and sections are written. */
export const compEl = () => tsxOpen()?.tree.root[0];

const HEAD = 26;

/** The layer box under a point, if any. */
export const compBoxAt = (boxes: CompBox[], at: XY) =>
  boxes.find((b) => at.x >= b.x && at.x <= b.x + COMP_W && at.y >= b.y && at.y <= b.y + COMP_H)?.id ?? null;

/** Each note's dashed line to each layer it is about, between the sides that face. */
export function compAboutLines(notes: NoteBox[], boxes: CompBox[]): [XY, XY, XY, XY][] {
  return notes.flatMap((n) =>
    n.about.flatMap((id) => {
      const b = boxes.find((x) => x.id === id);
      return b ? [sideLink({ x: n.x, y: n.y, w: NOTE_W, h: NOTE_H }, { x: b.x, y: b.y, w: COMP_W, h: COMP_H })] : [];
    }),
  );
}

/** A section added straight in the composition, holding nothing yet, and picked. */
export async function addCompSection(comp: TsxEl) {
  const id = newId(
    'section',
    comp.children.map((c) => c.id),
  );
  const attrs = { title: JSON.stringify(tr('graph.frame_title')), of: '{[]}' };
  if (await editTsx({ layer: null, edit: { edit: 'add', node: { id, tag: 'Section', attrs } } })) compSectionPicked.set(id);
}

/** A section of the composition: its body under the layers (`under`), its chip and dot over them (`over`). */
export function CompSection(props: { frame: GraphFrame; part: 'under' | 'over'; ctl: ViewCtl; over: (at: XY) => string | null }) {
  const f = () => props.frame;
  const picked = () => compSectionPicked() === f().id;
  const title = signal(f().title);
  const rename = () => {
    const t = title().trim();
    if (t && t !== f().title) void editTsx({ layer: null, edit: { edit: 'value', node: f().id, attr: 'title', value: JSON.stringify(t) } });
  };
  let a0: XY = { x: 0, y: 0 };
  const bind = drag(props.ctl, 'linking', {
    start: () => {
      a0 = { x: f().x + f().w, y: f().y + f().h / 2 };
      noteLink.set({ layer: '', note: f().id, a: a0, at: a0, over: null });
    },
    near: () => a0,
    move: (d) => {
      const at = { x: a0.x + d.x, y: a0.y + d.y };
      noteLink.set({ layer: '', note: f().id, a: a0, at, over: props.over(at) });
    },
    end: () => {
      const l = noteLink();
      noteLink.set(null);
      if (!l?.over) return;
      notePicked.set(null);
      compSectionPicked.set(f().id);
      void writeAbout(null, f().id, f().of.includes(l.over) ? f().of.filter((x) => x !== l.over) : [...f().of, l.over], 'of');
    },
    cancel: () => noteLink.set(null),
  });
  if (props.part === 'under')
    return (
      <View
        class={`absolute rounded-(--radius-lg) ${picked() ? 'bg-secondary-container/60' : 'bg-secondary-container/40'}`}
        style={{ left: f().x, top: f().y, width: f().w, height: f().h, pointerEvents: 'none' }}
        testID={`graph-comp-section-${f().id}${picked() ? '-picked' : ''}`}
      />
    );
  return (
    <View class="absolute" style={{ left: f().x, top: f().y, width: f().w, height: f().h, pointerEvents: 'box-none' }}>
      <View
        onPress={() => {
          notePicked.set(null);
          compSectionPicked.set(f().id);
        }}
        class={`absolute flex-row items-center gap-(--space-1) rounded-(--radius-sm) px-(--space-2) ${picked() ? 'bg-surface-container-highest' : 'bg-primary'}`}
        style={{ left: 0, top: -(HEAD + 6), height: HEAD, maxWidth: Math.max(f().w, 200) }}
        testID={`graph-comp-section-chip-${f().id}`}
      >
        <Icon name="frame" size={14} tone={picked() ? 'muted-foreground' : 'primary-foreground'} />
        <If
          when={picked()}
          else={
            <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) font-semibold text-primary-foreground">
              {midEllipsis(f().title, f().w - 24)}
            </Text>
          }
        >
          <View style={{ width: Math.max(120, Math.min(260, f().w - 48)) }}>
            <TextField
              bare
              value={title()}
              onChange={(v) => title.set(v)}
              onSubmit={rename}
              onBlur={rename}
              label={tr('graph.frame_name')}
              testID={`graph-comp-section-title-${f().id}`}
            />
          </View>
          <IconButton
            size="sm"
            icon="x"
            label={tr('graph.frame_remove', { title: f().title })}
            onPress={() => {
              compSectionPicked.set(null);
              void editTsx({ layer: null, edit: { edit: 'delete', nodes: [f().id] } });
            }}
            testID={`graph-comp-section-remove-${f().id}`}
          />
        </If>
      </View>
      <View
        {...bind.props}
        class="absolute items-center justify-center"
        style={{ left: f().w - 11, top: f().h / 2 - 11, width: 22, height: 22, cursor: 'crosshair' }}
        accessibilityLabel={tr('graph.section_bind')}
        testID={`graph-comp-section-bind-${f().id}`}
      >
        <View class="rounded-(--radius-full) bg-secondary" style={{ width: 10, height: 10 }} />
      </View>
    </View>
  );
}

/** The composition graph's own buttons in the crumb row: a section, a note. */
export function CompTools() {
  return (
    <If when={compEl()}>
      <IconButton size="sm" icon="square-dashed" label={tr('graph.frame_add')} onPress={() => void addCompSection(compEl()!)} testID="graph-comp-section-add" />
      <IconButton size="sm" icon="sticky-note" label={tr('graph.note_add')} onPress={() => void addNote(null, null, compEl()!)} testID="graph-comp-note-add" />
    </If>
  );
}
