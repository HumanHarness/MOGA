// A note in a layer's graph (graph-view.md "Notes in the graph"): a `<Note text about>` in the TSX, so an agent writes
// and reads it as it does the nodes, drawn as a sticky note with a dashed line to each box it is about. Held, it moves
// (its place in graph.json, written once as it is let go); pressed, it is picked, and then its text can be edited
// (write_tsx_nodes value) and × deletes it. A new note is about the box picked, and is written just above it.
import { signal, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { TsxEl } from '../../core/tsx-tree.ts';
import { scoped } from '../scope';
import { IconButton } from '../ui/button';
import { dragCursor } from '../ui/cursors';
import { TextField } from '../ui/field';
import { movedTo, newId } from './graph-gesture';
import { sideLink } from './graph-layout';
import { BOX_W, boxHeight, NOTE_H, NOTE_W, type Box, type NoteBox } from './graph-model';
import { drag, gestureNow, type ViewCtl, type XY } from './graph-surface';
import { cancelPlace, commitPlace, graphHeld, holdPlace, unplaced } from './held-graph';
import { editTsx, placeTsx } from './tsx-open';
import { Icon } from '../ui/icon';

/** The note picked (layer/id): only it shows its text to edit, the boxes it is about, and its ×. */
export const notePicked = scoped<string | null>(null);
/** The composition's section picked, by id (graph-comp-extras.tsx): one thing is picked at a time, so a note picked
 * lets go of it. */
export const compSectionPicked = scoped<string | null>(null);
/** A line held from a note's dot: let go on a box, the note is about it too, or no longer is when it was. */
export const noteLink = scoped<{ layer: string; note: string; a: XY; at: XY; over: string | null } | null>(null);
/** The view a note lives in: a layer's graph by its id, or the composition's ('' here, null to write_tsx_nodes). */
const viewOf = (layer: TsxEl | null) => layer?.id ?? '';

/** A note's `about` (or a section's `of`) written: these boxes, or none. `layer` null: straight in the composition. */
export function writeAbout(layer: string | null, note: string, about: string[], attr = 'about') {
  const value = about.length ? `{[${about.map((id) => `ref(${JSON.stringify(id)})`).join(', ')}]}` : null;
  return editTsx({ layer, edit: { edit: 'value', node: note, attr, value } });
}
/** The box under a point, if any. */
export const boxAt = (boxes: Box[], at: XY) => boxes.find((b) => at.x >= b.x && at.x <= b.x + BOX_W && at.y >= b.y && at.y <= b.y + boxHeight(b))?.id ?? null;

const SMALL = 'text-(length:--type-body-small) leading-(--type-body-small-line)';

/** A note in a layer's graph (`layer`), held to move it; or in the composition's (`layer` null), where nothing has a
 * place of its own, so it stays where it is drawn. `over` names the box under a point, for the bind dot. */
export function NoteView(props: { note: NoteBox; shown: () => XY; layer: TsxEl | null; ctl: ViewCtl; over: (at: XY) => string | null }) {
  const n = () => props.note;
  const lid = () => props.layer?.id ?? null;
  const key = () => `${viewOf(props.layer)}/${n().id}`;
  const picked = () => notePicked() === key();
  const text = signal(n().text);
  const adapter = () => graphHeld(viewOf(props.layer), n().id, props.shown, () => (props.layer ? unplaced(props.layer) : {}));
  let a = adapter();
  let at0: XY = { x: 0, y: 0 };
  const move = drag(props.ctl, 'moving', {
    start: () => {
      a = adapter();
      at0 = props.shown();
    },
    near: () => ({ x: at0.x + 20, y: at0.y + 12 }),
    move: (d) => holdPlace(a, movedTo(at0, d.x, d.y)),
    end: (moved) => {
      if (moved) void commitPlace(a);
    },
    cancel: () => cancelPlace(a),
  });
  // the dot on the note's right edge: held, it draws a line; let go on a box, the note is about it (or no longer)
  let a0: XY = { x: 0, y: 0 };
  const bind = drag(props.ctl, 'linking', {
    start: () => {
      a0 = { x: n().x + NOTE_W, y: n().y + NOTE_H / 2 };
      noteLink.set({ layer: viewOf(props.layer), note: n().id, a: a0, at: a0, over: null });
    },
    near: () => a0,
    move: (d) => {
      const at = { x: a0.x + d.x, y: a0.y + d.y };
      noteLink.set({ layer: viewOf(props.layer), note: n().id, a: a0, at, over: props.over(at) });
    },
    end: () => {
      const l = noteLink();
      noteLink.set(null);
      if (!l?.over) return;
      notePicked.set(key()); // picked, so its chips show what it is about now
      const about = n().about.includes(l.over) ? n().about.filter((x) => x !== l.over) : [...n().about, l.over];
      // what is shown where it is not yet placed is pinned first, so the note stays put rather than moving to its new boxes
      const pin = n().placed || !props.layer ? Promise.resolve() : placeTsx(props.layer.id, { at: unplaced(props.layer) });
      void pin.then(() => writeAbout(lid(), n().id, about));
    },
    cancel: () => noteLink.set(null),
  });
  const save = () => {
    const t = text().trim();
    if (t !== n().text) void editTsx({ layer: lid(), edit: { edit: 'value', node: n().id, attr: 'text', value: JSON.stringify(t) } });
  };
  return (
    <View
      {...(props.layer ? move.props : {})}
      onPress={() => {
        if (move.moved()) return;
        compSectionPicked.set(null);
        notePicked.set(key());
      }}
      class={`absolute gap-(--space-1) rounded-(--radius-lg) bg-label-amber/25 p-(--space-2) ${picked() ? 'shadow-lg' : 'shadow-sm'}`}
      style={{ left: n().x, top: n().y, width: NOTE_W, minHeight: NOTE_H, cursor: props.layer ? dragCursor(gestureNow() === 'moving') : 'default' }}
      accessibilityLabel={tr('graph.note', { text: n().text })}
      testID={`graph-note-${n().id}${picked() ? '-picked' : ''}`}
    >
      <If
        when={picked()}
        else={
          <View class="flex-row items-start gap-(--space-1)">
            <Icon name="sticky-note" size={14} tone="label-amber" />
            <Text class={`min-w-0 flex-1 ${SMALL} text-foreground`} testID={`graph-note-text-${n().id}`}>
              {n().text || tr('graph.note_empty')}
            </Text>
          </View>
        }
      >
        <View class="flex-row items-start gap-(--space-1)">
          <View class="min-w-0 flex-1">
            <TextField
              bare
              multiline
              value={text()}
              onChange={(v) => text.set(v)}
              onBlur={save}
              label={tr('graph.note_text')}
              testID={`graph-note-field-${n().id}`}
            />
          </View>
          <IconButton
            size="sm"
            icon="x"
            label={tr('graph.note_remove')}
            onPress={() => {
              notePicked.set(null);
              void editTsx({ layer: lid(), edit: { edit: 'delete', nodes: [n().id] } });
            }}
            testID={`graph-note-remove-${n().id}`}
          />
        </View>
        <View class="flex-row flex-wrap items-center gap-(--space-1)">
          <Text class={`${SMALL} text-muted-foreground`}>{tr('graph.note_about')}</Text>
          <Each of={n().about} key={(id) => id}>
            {(id) => (
              <View
                class="h-6 flex-row items-center gap-(--space-1) rounded-(--radius-full) bg-surface-container-high pl-(--space-2)"
                testID={`graph-note-about-${n().id}-${id()}`}
              >
                <Text class={`${SMALL} text-foreground`}>{id()}</Text>
                <IconButton
                  size="sm"
                  icon="x"
                  label={tr('graph.note_unbind', { node: id() })}
                  onPress={() =>
                    void writeAbout(
                      lid(),
                      n().id,
                      n().about.filter((x) => x !== id()),
                    )
                  }
                  testID={`graph-note-unbind-${n().id}-${id()}`}
                />
              </View>
            )}
          </Each>
          <If when={!n().about.length}>
            <Text class={`${SMALL} text-muted-foreground`}>{tr('graph.note_about_none')}</Text>
          </If>
        </View>
      </If>
      <View
        {...bind.props}
        class="absolute items-center justify-center"
        style={{ right: -11, top: NOTE_H / 2 - 11, width: 22, height: 22, cursor: 'crosshair' }}
        accessibilityLabel={tr('graph.note_bind')}
        testID={`graph-note-bind-${n().id}`}
      >
        <View class="rounded-(--radius-full) bg-label-amber" style={{ width: 10, height: 10 }} />
      </View>
    </View>
  );
}

/** A note added: about the box picked (written just above it in the TSX), or about nothing (after the nodes). `layer`
 * null: straight in the composition, `comp` its element. */
export async function addNote(layer: TsxEl | null, about: string | null, comp?: TsxEl) {
  const id = newId('note', (layer ?? comp)?.children.map((c) => c.id) ?? []);
  const attrs: Record<string, string> = { text: JSON.stringify(tr('graph.note_new')) };
  if (about) attrs.about = `{[ref(${JSON.stringify(about)})]}`;
  if (await editTsx({ layer: layer?.id ?? null, edit: { edit: 'add', node: { id, tag: 'Note', attrs } } })) notePicked.set(`${viewOf(layer)}/${id}`);
}

/** Where a note's dashed line to each box it is about runs: between the sides that face each other, curved like a wire. */
export function aboutLines(notes: NoteBox[], boxes: Map<string, Box>): [XY, XY, XY, XY][] {
  return notes.flatMap((n) =>
    n.about.flatMap((id) => {
      const b = boxes.get(id);
      return b ? [sideLink({ x: n.x, y: n.y, w: NOTE_W, h: NOTE_H }, { x: b.x, y: b.y, w: BOX_W, h: boxHeight(b) })] : [];
    }),
  );
}
