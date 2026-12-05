// A test-only entry: the feedback card's words (the TextField the selection toolbar shows) and the chat's composer (its
// editor, draftEditor), each with a send button, under the send setting Enter, on no server, so return-key.test.tsx
// can press Return on them as an iPad's on-screen keyboard and as a desktop's keys do. Each shows how many lines it
// holds and how many times it sent.
import { mount, signal, Text, View } from 'nsh';
import { command, RichEditor } from 'nsh/base';
import { Button } from '../ui/button';
import { TextField } from '../ui/field';
import { sends } from '../ui/send-keys';
import { sendKeyNow } from '../ui/keyboard';
import { draftEditor } from '../features/draft';

function Fields() {
  const words = signal('');
  const said = signal(0);
  const sent = signal(0);
  const paragraphs = signal(1);
  const ed = draftEditor((key) => {
    if (sends(key, sendKeyNow('enter'))) sent.set(sent() + 1);
    else ed.run(command('splitBlock'));
  });
  const count = () => paragraphs.set(ed.getJSON().content?.length ?? 1);
  return (
    <View class="flex-1 gap-(--space-5) p-(--space-8)">
      <View class="w-96 gap-(--space-2)">
        <TextField
          multiline
          sendKey={sendKeyNow('enter')}
          value={words()}
          onChange={words.set}
          onSubmit={() => said.set(said() + 1)}
          label="words"
          testID="words"
        />
        <Button label="send words" onPress={() => said.set(said() + 1)} testID="words-send" />
        <Text class="text-foreground tabular-nums" testID="words-state">{`words lines ${words().split('\n').length} sent ${said()}`}</Text>
      </View>
      <View class="w-96 gap-(--space-2)">
        <View class="min-h-11 bg-muted px-(--space-4) py-(--space-2)">
          <RichEditor editor={ed} accessibilityLabel="composer" onChange={count} testID="composer" />
        </View>
        <Button label="send composer" onPress={() => sent.set(sent() + 1)} testID="composer-send" />
        <Text class="text-foreground tabular-nums" testID="composer-state">{`composer lines ${paragraphs()} sent ${sent()}`}</Text>
      </View>
      <Text class="text-foreground" testID="mode">{`enter sends ${sendKeyNow('enter') === 'enter'}`}</Text>
    </View>
  );
}

mount(() => <Fields />);
