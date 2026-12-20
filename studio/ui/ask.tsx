// Asking before a menu item goes on: one dialog for the whole window, mounted once at the root (App.tsx). It asks
// before something is deleted or taken back (askFirst), or for a new name (askName), and waits for the answer.
import { signal, Text, View } from 'nsh';
import { Dialog } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Button } from './button';
import { dialogBox } from './dialog';
import { TextField } from './field';
import { Icon } from './icon';

type Ask = { title: string; body?: string; action: string; name?: string; answer: (a: string | null) => void };
const asking = signal<Ask | null>(null);
const typed = signal('');
/** Whether a confirmation or rename dialog is open right now. */
export const askOpen = () => !!asking();

function ask(o: Omit<Ask, 'answer'>): Promise<string | null> {
  asking()?.answer(null);
  typed.set(o.name ?? '');
  return new Promise((answer) => asking.set({ ...o, answer }));
}

/** Asks the person before a destructive step: `title` says what goes ("删除合成 teaser？"), `body` what follows from it,
 * `action` is the button that does it. Resolves true only when they press it; Escape or a press outside is no. */
export const askFirst = (o: { title: string; body?: string; action: string }) => ask(o).then((a) => a !== null);

/** Asks for a new name, `name` given to type over. Resolves the name (trimmed), or null when it is left or unchanged. */
export const askName = (o: { title: string; body?: string; name: string; action: string }) =>
  ask(o).then((a) => {
    const n = a?.trim();
    return n && n !== o.name ? n : null;
  });

/** Runs `run` once the person says yes to `o`. */
export const afterYes = (o: { title: string; body?: string; action: string }, run: () => unknown) => () =>
  void askFirst(o).then((yes) => (yes ? run() : undefined));

export function AskFirst() {
  const naming = () => asking()?.name !== undefined;
  const done = (yes: boolean) => {
    const a = asking();
    asking.set(null);
    a?.answer(yes ? typed() : null);
  };
  return (
    <Dialog
      open={!!asking()}
      onOpenChange={({ open }) => !open && done(false)}
      accessibilityLabel={asking()?.title ?? ''}
      style={dialogBox(440)}
      class="m-auto gap-(--space-4) rounded-(--radius-xl) bg-surface-container-high p-(--space-6) shadow-lg"
      backdropClass="absolute inset-0 bg-scrim/40"
      testID="ask-first"
    >
      <View class="flex-row items-center gap-(--space-3)">
        <View class={`h-10 w-10 items-center justify-center rounded-(--radius-full) ${naming() ? 'bg-primary-container' : 'bg-bad'}`}>
          <Icon name={naming() ? 'pencil-line' : 'trash'} size={20} tone={naming() ? 'on-primary-container' : 'bad-foreground'} />
        </View>
        <Text class="flex-1 text-(length:--type-title-large) leading-(--type-title-large-line) text-foreground">{asking()?.title ?? ''}</Text>
      </View>
      {asking()?.body ? <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">{asking()!.body!}</Text> : null}
      {naming() ? (
        <TextField
          value={typed()}
          onChange={typed.set}
          label={asking()?.title ?? ''}
          autoFocus
          selectTextOnFocus
          onSubmit={() => done(true)}
          testID="ask-name"
        />
      ) : null}
      <View class="flex-row justify-end gap-(--space-2)">
        <Button label={tr('common.cancel')} variant="text" onPress={() => done(false)} testID="ask-first-no" />
        <Button label={asking()?.action ?? ''} variant={naming() ? 'filled' : 'danger'} onPress={() => done(true)} testID="ask-first-yes" />
      </View>
    </Dialog>
  );
}
