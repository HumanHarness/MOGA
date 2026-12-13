// One project's curve popover stays open while another project takes focus.
import { keymap, mount, signal, Text, View } from 'nsh';
import { projectId } from '../api';
import { CurvePresets } from '../features/curve-presets-pop';
import { focusScope, newScope, ScopeContext, type Win } from '../scope';
import { notice } from '../store';

const editor = newScope('editor');
const other = newScope('other');
for (const w of [editor, other]) w.run(() => projectId.set(w.win));
focusScope(editor);
const secondWindow = signal(false);
keymap.bind(
  {
    f6: () => focusScope(other),
    f7: () => focusScope(editor),
    f8: () => {
      focusScope(other);
      secondWindow.set(true);
    },
  },
  { when: 'always' },
);
function WindowMenu(props: { win: Win }) {
  return (
    <ScopeContext.Provider value={props.win}>
      <CurvePresets
        name={() => 'x'}
        target={() => null}
        active={() => [1]}
        stops={() => [
          { t: 0, v: 0 },
          { t: 1, v: 1, ease: 'linear' },
        ]}
        tokens={() => ({})}
      />
    </ScopeContext.Provider>
  );
}
mount(() => (
  <View class="flex-1">
    <If when={secondWindow()} else={<WindowMenu win={editor} />}>
      <WindowMenu win={other} />
    </If>
    <Text>{'editor/' + (notice.of(editor)()?.text ?? '')}</Text>
    <Text>{'other/' + (notice.of(other)()?.text ?? '')}</Text>
  </View>
));
