// The foot of the 批注 view in the Agent panel (agent-pane.tsx): feedback written as a message is, without going near the
// preview. Its words keep one note for the batch about what is picked, else what the preview shows at the playhead
// (keepNote in feedback.ts, the toolbar's 批注 by another door); @ names elements, compositions and 素材 as the toolbar's
// words do (say-mentions.tsx). Over it, the notes kept and not handed yet, each taken back with its ✕; beside it, the
// one button that hands them to the agent of the panel's mode: the built-in agent's conversation, or agents outside
// MOGA (docs/decisions/studio.md#agent-panel).
import { Scroll, signal, Text, View } from 'nsh';
import { RichEditor } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Button, IconButton } from '../ui/button';
import { builtIn } from './agent-mode';
import { dropKept, handFeedback, keptNotes } from './hand-feedback';
import { keepNote } from './feedback';
import { mentionEditor } from './say-mentions';

export function FeedbackComposer() {
  const text = signal('');
  const busy = signal(false);
  const keep = async () => {
    if (busy() || !text().trim()) return;
    busy.set(true);
    try {
      if (await keepNote(text(), m.mentions())) m.clear();
    } finally {
      busy.set(false);
    }
  };
  const m = mentionEditor(text, () => void keep());
  const n = () => keptNotes().length;
  return (
    <View class="gap-(--space-2) rounded-(--radius-xl) bg-surface-container-high p-(--space-2)" testID="feedback-composer">
      <If when={n()}>
        <View class="gap-(--space-1)" testID="feedback-kept">
          <Text class="px-(--space-2) text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground">
            {tr('agent_panel.kept', { n: n() })}
          </Text>
          {/* a long batch scrolls here, so the words stay in reach */}
          <Scroll class="max-h-32" contentClass="gap-(--space-1)">
            {keptNotes().map((note) => (
              <View class="min-h-8 flex-row items-center gap-(--space-2) rounded-(--radius-md) bg-surface-container-highest pl-(--space-3)">
                <Text class="min-w-0 flex-1 truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-foreground">{note.text}</Text>
                <IconButton icon="x" label={tr('feedback.delete_note')} size="sm" onPress={() => void dropKept(note.id)} testID={`kept-drop-${note.id}`} />
              </View>
            ))}
          </Scroll>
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
          label={tr(builtIn() ? 'agent_panel.hand_builtin' : 'agent_panel.hand_mcp', { n: n() })}
          icon={builtIn() ? 'agent-spark' : 'plug'}
          variant="tonal"
          size="sm"
          disabled={!n()}
          onPress={() => void handFeedback(builtIn() ? 'chat' : 'agents')}
          testID="feedback-hand"
        />
        <IconButton
          icon="send"
          label={tr('agent_panel.keep')}
          variant="filled"
          disabled={busy() || !text().trim()}
          onPress={() => void keep()}
          testID="feedback-keep"
        />
      </View>
    </View>
  );
}
