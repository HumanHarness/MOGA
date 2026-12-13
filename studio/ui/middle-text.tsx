// One line of text that, too long for its place, is cut in the middle so its start and its end both show
// (`intro-title…final.mp4`: a file's extension and a numbered take stay readable). The whole text is measured once, off
// to the side and unseen, and the place it has on every layout; the cut is arithmetic on the two, at the text's mean
// character width.
// Design: docs/decisions/timeline.md#middle-ellipsis.
import { signal, Text, View } from 'nsh';

/** `text` cut to `fit` characters, its middle replaced by one ellipsis: the start keeps the extra character. */
export function middleCut(text: string, fit: number): string {
  const chars = [...text];
  if (chars.length <= fit) return text;
  const keep = Math.max(0, Math.floor(fit) - 1);
  const tail = Math.floor(keep / 2);
  return chars.slice(0, keep - tail).join('') + '…' + (tail ? chars.slice(-tail).join('') : '');
}

export function MiddleText(props: { text: string; class: string; testID?: string }) {
  const room = signal(0);
  const full = signal(0);
  // characters taken off the estimate while the cut text is still wider than its room (a name of wide letters)
  const taken = signal({ text: '', n: 0 });
  const fewer = () => (taken().text === props.text ? taken().n : 0);
  const fit = () => {
    const n = [...props.text].length;
    if (!room() || !full() || full() <= room() || !n) return n;
    return Math.max(1, Math.floor(room() / (full() / n)) - fewer());
  };
  return (
    <View
      class="flex-1 overflow-hidden"
      onLayout={(e) => {
        taken.set({ text: '', n: 0 });
        room.set(e.bounds.size.width);
      }}
      testID={props.testID}
    >
      <View class="absolute left-0 top-0 flex-row opacity-0" style={{ width: 100000, pointerEvents: 'none' }} accessibilityElementsHidden>
        <View class="shrink-0" onLayout={(e) => full.set(e.bounds.size.width)}>
          <Text class={props.class}>{props.text}</Text>
        </View>
      </View>
      <View class="flex-row">
        <View class="shrink-0" onLayout={(e) => e.bounds.size.width > room() + 0.5 && fit() > 1 && taken.set({ text: props.text, n: fewer() + 1 })}>
          <Text class={props.class}>{middleCut(props.text, fit())}</Text>
        </View>
      </View>
    </View>
  );
}
