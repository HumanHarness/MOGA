// The field a person writes feedback in inside 反馈 (docs/decisions/feedback.md#note-skill): a new note with nothing
// picked, and a follow-up on an opened one. One box as the conversation's composer is (chat.tsx): the words, then
// + (a reference picture), @ (name something), / (a skill) and send under them. What it names goes along as mentions
// (say-mentions.tsx), the same for a note and for a reply.
import { signal, untracked, View, type Signal } from 'nsh';
import { RichEditor } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Hint, IconButton } from '../ui/button';
import { spot } from '../ui/spot';
import { mentionEditor } from './say-mentions';
import { AddFilesButton } from './chat-sessions';
import { importPaste, toFeedback } from './imports';

export type NoteFieldProps = {
  placeholder: string;
  hint?: string;
  /** The send button's label. */
  sendLabel: string;
  /** Whether a send can go now, besides having words. */
  ready?: () => boolean;
  /** Sends the words and what they name (and says so itself when it cannot): true empties the field, false keeps them. */
  onSend: (text: string, mentions: string[]) => Promise<boolean>;
  /** Its words, when the caller reads them while they are written (a button beside the field). */
  text?: Signal<string>;
  /** Ids: `<testID>-input`, `-at`, `-slash`, `-send`. */
  testID: string;
};

export function NoteField(props: NoteFieldProps) {
  const text = props.text ?? signal('');
  const sending = signal(false);
  const can = () => !!text().trim() && !sending() && (props.ready?.() ?? true);
  const send = async () => {
    if (!untracked(can)) return;
    sending.set(true);
    try {
      if (await props.onSend(text().trim(), m.mentions())) m.clear();
    } finally {
      sending.set(false);
    }
  };
  const m = mentionEditor(text, () => void send());
  // tests and the guide type into it the way a person does (as the toolbar's words: selection-toolbar.tsx)
  const inputSpot = spot(`${props.testID}-input`, undefined, { value: () => text(), type: m.type });
  return (
    <View class="gap-(--space-1) rounded-(--radius-lg) bg-muted p-(--space-2)" testID={props.testID}>
      <View ref={inputSpot} tooltip={props.hint ? <Hint>{props.hint}</Hint> : undefined}>
        <RichEditor
          editor={m.ed}
          placeholder={props.placeholder}
          accessibilityLabel={props.placeholder}
          onChange={m.change}
          onCompositionChange={(e) => {
            m.ime.change(e.composing);
            m.composing.set(e.composing);
          }}
          onPasteFiles={(e) => void m.bring(importPaste(e.paste.files, e.paste.uris, toFeedback()))}
          class="max-h-40 min-h-10 px-(--space-2) pt-(--space-3) pb-(--space-1)"
          classes={{ content: 'text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground', placeholder: 'text-muted-foreground' }}
          testID={`${props.testID}-input`}
        />
      </View>
      <View class="flex-row items-center gap-(--space-1)">
        <AddFilesButton onPick={(got) => void m.bring(got)} />
        <IconButton icon="at-sign" label={tr('chat.mention')} size="sm" onPress={() => m.sign('@')} testID={`${props.testID}-at`} />
        <IconButton icon="slash" label={tr('chat.use_skill')} size="sm" onPress={() => m.sign('/')} testID={`${props.testID}-slash`} />
        <View class="flex-1" />
        <IconButton icon="send" label={props.sendLabel} variant="filled" disabled={!can()} onPress={() => void send()} testID={`${props.testID}-send`} />
      </View>
    </View>
  );
}
