// The foot of the 批注 view in the Agent panel (agent-pane.tsx): feedback written as a message is, without going near the
// preview. Its send key keeps one note for the batch about what is picked, else what the preview shows at the playhead
// (keepNote in feedback.ts, the toolbar's 批注 by another door), and never hands anything over; @ names elements,
// compositions and 素材 as the toolbar's words do (say-mentions.tsx). Over it, folded until opened, the notes kept and
// not handed yet, rows as the list above draws its notes: each handed alone or deleted, and pressed, its words come
// back into the composer to be reworded (edit_held_note; no agent has seen them). Beside it, the one button that hands
// the batch, with the words still typed kept first, to the agent of the panel's mode: the built-in agent's
// conversation, or agents outside MOGA (docs/decisions/studio.md#agent-panel).
import { Scroll, signal, Text, View } from 'nsh';
import { Button as Press, RichEditor } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Button, IconButton } from '../ui/button';
import { Icon } from '../ui/icon';
import { ListRow } from '../ui/list';
import { composition, timeline } from '../store';
import type { Note } from '../api';
import { builtIn } from './agent-mode';
import { span } from './draft';
import { dropKept, editKept, handFeedback, keptNotes } from './hand-feedback';
import { keepNote } from './feedback';
import { mentionEditor } from './say-mentions';

const where = (n: Note) => `${n.layer ?? n.track ?? (composition() || n.on?.slice(n.on.indexOf(':') + 1))}${timeline() ? ` · ${span(n.t, n.to)}` : ''}`;

export function FeedbackComposer() {
  const text = signal('');
  const busy = signal(false);
  /** The kept list unfolded (folded at first, so the words stay in reach). */
  const open = signal(false);
  /** The kept note whose words are in the composer to be reworded, and what it mentioned. */
  const editing = signal<Note | null>(null);
  const to = () => (builtIn() ? ('chat' as const) : ('agents' as const));
  const keep = async () => {
    if (busy() || !text().trim()) return false;
    busy.set(true);
    try {
      const was = editing();
      if (was) {
        // the chips typed now, and what it named before (its @names are plain words once back in the composer)
        await editKept(was.id, text(), [...new Set([...(was.mentions ?? []), ...m.mentions()])]);
        editing.set(null);
        m.clear();
        return true;
      }
      if (await keepNote(text(), m.mentions())) {
        m.clear();
        return true;
      }
      return false;
    } finally {
      busy.set(false);
    }
  };
  const m = mentionEditor(text, () => void keep());
  const n = () => keptNotes().length;
  const edit = (note: Note) => {
    editing.set(note);
    m.type(note.text);
    m.ed.focus();
  };
  const stopEditing = () => {
    editing.set(null);
    m.clear();
  };
  const handAll = async () => {
    // what is typed and not kept yet goes with the batch
    if (text().trim() && !(await keep())) return;
    await handFeedback(to());
  };
  return (
    <View class="gap-(--space-2)" testID="feedback-composer">
      <If when={n()}>
        <View class="gap-(--space-1)" testID="feedback-kept">
          <Press
            class="h-8 flex-row items-center gap-(--space-2) rounded-(--radius-full) px-(--space-3) hover:bg-accent"
            onPress={() => open.set(!open())}
            accessibilityLabel={tr('agent_panel.kept', { n: n() })}
            testID="feedback-kept-toggle"
          >
            <Icon name={open() ? 'chevron-down' : 'chevron-right'} size={16} tone="muted-foreground" />
            <Text class="min-w-0 flex-1 tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground">
              {tr('agent_panel.kept', { n: n() })}
            </Text>
          </Press>
          <If when={open()}>
            {/* a long batch scrolls here, so the words stay in reach */}
            <Scroll class="max-h-56" contentClass="gap-(--space-1)">
              {keptNotes().map((note, i) => (
                <ListRow
                  index={i}
                  count={n()}
                  icon="feedback-pin"
                  headline={note.text}
                  supporting={where(note)}
                  selected={editing()?.id === note.id}
                  fill="highest"
                  onPress={() => edit(note)}
                  trailing={
                    <>
                      <IconButton
                        icon={builtIn() ? 'agent-spark' : 'plug'}
                        label={tr(builtIn() ? 'feedback.send_one_chat' : 'feedback.send_one')}
                        size="sm"
                        onPress={() => void handFeedback(to(), [note.id])}
                        testID={`kept-send-${note.id}`}
                      />
                      <IconButton
                        icon="trash"
                        label={tr('feedback.delete_note')}
                        size="sm"
                        onPress={() => {
                          if (editing()?.id === note.id) stopEditing();
                          void dropKept(note.id);
                        }}
                        testID={`kept-drop-${note.id}`}
                      />
                    </>
                  }
                  testID={`kept-row-${note.id}`}
                  pressID={`kept-edit-${note.id}`}
                />
              ))}
            </Scroll>
          </If>
        </View>
      </If>
      <View class="gap-(--space-2) rounded-(--radius-xl) bg-surface-container-high p-(--space-2)">
        <If when={editing()}>
          <View class="flex-row items-center gap-(--space-2) pl-(--space-2)" testID="feedback-editing">
            <Icon name="pencil-line" size={14} tone="muted-foreground" />
            <Text class="min-w-0 flex-1 text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground">
              {tr('agent_panel.editing')}
            </Text>
            <IconButton icon="x" label={tr('agent_panel.edit_cancel')} size="sm" onPress={stopEditing} testID="feedback-edit-cancel" />
          </View>
        </If>
        <RichEditor
          editor={m.ed}
          placeholder={tr('agent_panel.write')}
          accessibilityLabel={tr('agent_panel.write')}
          onChange={m.change}
          onCompositionChange={(e) => {
            m.ime.change(e.composing);
            m.composing.set(e.composing);
          }}
          class="max-h-40 min-h-10 px-(--space-2) pt-(--space-2)"
          classes={{ content: 'text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground', placeholder: 'text-muted-foreground' }}
          testID="feedback-draft"
        />
        <View class="flex-row items-center gap-(--space-1)">
          <IconButton
            icon="at-sign"
            label={tr('chat.mention')}
            size="sm"
            onPress={() => {
              m.ed.focus();
              m.ed.insertContent('@');
              m.change();
            }}
            testID="feedback-at"
          />
          <View class="flex-1" />
          {/* the batch to the panel's agent: the conversation, or agents outside MOGA (one waiting gets it at once) */}
          <Button
            label={tr(builtIn() ? 'agent_panel.hand_builtin' : 'agent_panel.hand_mcp', { n: n() + (text().trim() && !editing() ? 1 : 0) })}
            icon={builtIn() ? 'agent-spark' : 'plug'}
            variant="tonal"
            size="sm"
            disabled={busy() || (!n() && !text().trim())}
            onPress={() => void handAll()}
            testID="feedback-hand"
          />
          <IconButton
            icon={editing() ? 'check' : 'send'}
            label={tr(editing() ? 'agent_panel.edit_save' : 'agent_panel.keep')}
            variant="filled"
            disabled={busy() || !text().trim()}
            onPress={() => void keep()}
            testID="feedback-keep"
          />
        </View>
      </View>
    </View>
  );
}
