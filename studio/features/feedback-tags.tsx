// Shortcuts are local to this device and project. An applied tag lives on the feedback itself.
import { computed, Scroll, signal, Storage, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { Note } from '../api';
import { tagNote } from '../notes';
import { info } from '../store';
import { Chip } from '../ui/chip';
import { IconButton } from '../ui/button';
import { TextField } from '../ui/field';

const defaults = ['👍', '👎'];
const saved = signal<Record<string, string[]>>({});
const keyOf = () => 'moga.feedback-tags.' + info()?.id;

function shortcuts(key: string) {
  if (saved()[key]) return;
  void Storage.getItem(key)
    .then((raw) => {
      if (!raw || saved()[key]) return;
      const tags: unknown = JSON.parse(raw);
      if (Array.isArray(tags) && tags.every((t) => typeof t === 'string')) saved.set({ ...saved(), [key]: tags });
    })
    .catch(() => {});
}
function remember(key: string, tags: string[]) {
  const next = [...new Set(tags)];
  saved.set({ ...saved(), [key]: next });
  void Storage.setItem(key, JSON.stringify(next));
}

export function FeedbackTags(props: { note: Note }) {
  const key = keyOf();
  shortcuts(key);
  const choices = () => saved()[key] ?? defaults;
  const active = () => props.note.tags ?? [];
  const editor = signal<{ id: string; text: string; manage: boolean } | null>(null);
  const edit = computed(() => (editor()?.id === props.note.id ? editor() : null));
  const manage = () => !!edit()?.manage;
  const toggle = (show: boolean) => editor.set(show ? { id: props.note.id, text: '', manage: false } : null);
  async function add() {
    const e = edit();
    const tag = e?.text.trim();
    if (!e || !tag) return;
    await tagNote(e.id, tag);
    remember(key, [...choices(), tag]);
    if (editor() === e) editor.set({ ...e, text: '' });
  }
  return (
    <View class="gap-(--space-1)" testID="feedback-tags">
      <View class="flex-row items-center gap-(--space-2)">
        <Chip icon="tag" tone="raised" label={tr('feedback.tags')} selected={!!edit()} onPress={() => toggle(!edit())} testID="feedback-tag-edit" />
        <Scroll horizontal class="flex-1" contentClass="flex-row items-center gap-(--space-1)">
          {active().map((tag, i) => (
            <Chip label={tag} tone="secondary" onRemove={() => void tagNote(props.note.id, tag, true)} testID={`feedback-tag-${i}`} />
          ))}
        </Scroll>
      </View>
      <If when={edit()}>
        <View class="flex-row items-center gap-(--space-2)">
          <View class="flex-1">
            <TextField
              value={edit()?.text ?? ''}
              onChange={(text) => {
                if (edit()) editor.set({ ...edit()!, text });
              }}
              onSubmit={() => void add()}
              label={tr('feedback.tag_add')}
              placeholder={tr('feedback.tag_add')}
              testID="feedback-tag-text"
            />
          </View>
          <IconButton icon="plus" label={tr('feedback.tag_add')} size="sm" onPress={() => void add()} testID="feedback-tag-add" />
        </View>
        <View class="flex-row items-center gap-(--space-1)">
          <Scroll horizontal class="flex-1" contentClass="flex-row items-center gap-(--space-1)">
            {choices().map((tag, i) =>
              manage() ? (
                <Chip
                  label={tag}
                  icon="x"
                  tone="raised"
                  onPress={() =>
                    remember(
                      key,
                      choices().filter((t) => t !== tag),
                    )
                  }
                  testID={`feedback-hide-${i}`}
                />
              ) : (
                <Chip
                  label={tag}
                  tone="raised"
                  selected={active().includes(tag)}
                  onPress={() => void tagNote(props.note.id, tag, active().includes(tag))}
                  testID={`feedback-shortcut-${i}`}
                />
              ),
            )}
          </Scroll>
          <If when={manage()}>
            <IconButton
              icon="rotate-ccw"
              size="sm"
              label={tr('feedback.tag_restore')}
              onPress={() => remember(key, [...defaults, ...choices()])}
              testID="feedback-tag-restore"
            />
          </If>
          <IconButton
            icon={manage() ? 'check' : 'sliders-horizontal'}
            size="sm"
            label={manage() ? tr('common.ok') : tr('feedback.tag_manage')}
            onPress={() => editor.set({ ...edit()!, manage: !manage() })}
            testID="feedback-tag-manage"
          />
        </View>
      </If>
    </View>
  );
}
