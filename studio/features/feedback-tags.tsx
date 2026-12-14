// Only the tags a person applies are written to the project.
import { computed, Scroll, signal, Storage, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { here } from '../scope';
import { ask, kept } from '../query';
import { noteError } from '../log';
import { Bone } from '../ui/skeleton';
import { base, rpc, stillInProject, type Note } from '../api';
import { tagNote } from '../notes';
import { info } from '../store';
import { Chip } from '../ui/chip';
import { IconButton } from '../ui/button';
import { TextField } from '../ui/field';
import { account, loadAccount } from './account';
import { changeFavorites, completions, defaults, favorites, readFavorites, parseStoredTags, type Favorites } from './feedback-favorites';

const saved = signal<Record<string, Favorites>>({});
const personalKey = () => 'moga.feedback-favorites.' + (account()?.id ?? 'local');
// Windows share one queue. Read the current list for each edit so a change in another tab survives.
let writes = Promise.resolve();
function personalTags(key: string, tags?: string[], keep = false) {
  const task = writes.then(async () => {
    const current = readFavorites(await Storage.getItem(key));
    const next = tags ? changeFavorites(current, tags, keep) : current;
    if (tags) await Storage.setItem(key, JSON.stringify(next));
    saved.set({ ...saved(), [key]: next });
  });
  writes = task.catch(() => {});
  return task;
}

type Editor = { id: string; project: string; text: string; manage: boolean };

export function FeedbackTags(props: { note: Note }) {
  const active = () => props.note.tags ?? [];
  const editor = signal<Editor | null>(null);
  const edit = computed(() => (editor()?.id === props.note.id && editor()?.project === info()?.id ? editor() : null));
  const manage = () => !!edit()?.manage;
  const projectTags = signal<string[] | undefined>(undefined);
  const owner = signal('');
  const ready = () => owner() === personalKey();
  const problem = signal('');
  function failed() {
    // A JSON parse error can contain private words.
    problem.set(noteError('studio.feedback.favorites', new Error('Cannot access favorite feedback tags')));
  }
  function remember(tags: string[], keep: boolean) {
    if (ready()) void personalTags(owner(), tags, keep).catch(failed);
  }
  const legacy = signal<string[] | undefined>(undefined);
  const choices = computed(() => {
    const value = saved()[personalKey()];
    return ready() && value ? favorites(value, legacy()) : [];
  });
  const projectSuggestions = computed(() => {
    const tags = completions(projectTags() ?? [], active(), choices(), legacy());
    return manage() ? tags : tags.filter((tag) => !active().includes(tag));
  });
  const matches = (tag: string) => tag.toLowerCase().includes(edit()?.text.trim().toLowerCase() ?? '');
  let request = 0;
  function refreshTags() {
    const version = ++request;
    const w = here();
    const key = ['feedback-tags', base(), info()?.id, personalKey()];
    projectTags.set(kept<string[]>(key));
    void ask(key, () => rpc('list_feedback_tags', {}, w))
      .then((tags) => {
        if (version === request) projectTags.set(tags);
      })
      .catch(() => {
        if (version === request) projectTags.set([]);
      });
  }
  async function load(id: string) {
    if (account() === undefined) await loadAccount();
    const key = personalKey();
    const [raw] = await Promise.all([Storage.getItem('moga.feedback-tags.' + id), personalTags(key)]);
    if (editor()?.project !== id || personalKey() !== key) return;
    legacy.set(raw ? parseStoredTags(JSON.parse(raw)) : undefined);
    owner.set(key);
  }
  function toggle(show: boolean) {
    const id = info()?.id;
    if (!show || !id) return editor.set(null);
    editor.set({ id: props.note.id, project: id, text: '', manage: false });
    owner.set('');
    legacy.set(undefined);
    problem.set('');
    refreshTags();
    void load(id).catch(failed);
  }
  async function apply(tag: string, remove = false) {
    const e = edit();
    if (!tag) return;
    const w = here();
    const current = stillInProject(w);
    await tagNote(props.note.id, tag, remove);
    if (remove && e && current() && editor()?.project === e.project) w.run(refreshTags);
    if (e && editor() === e) editor.set({ ...e, text: '' });
  }
  const add = () => apply(edit()?.text.trim() ?? '');
  function choice(tag: string, i: number, starred: boolean) {
    return manage() ? (
      <Chip
        label={tag}
        icon={starred ? 'star-filled' : 'star'}
        selected={starred}
        tone="raised"
        onPress={() => remember([tag], !starred)}
        testID={starred ? `feedback-hide-${i}` : `feedback-save-${i}`}
      />
    ) : (
      <Chip
        label={tag}
        icon={starred ? 'star-filled' : undefined}
        tone="raised"
        selected={active().includes(tag)}
        onPress={() => void apply(tag, active().includes(tag))}
        testID={starred ? `feedback-shortcut-${i}` : `feedback-project-tag-${i}`}
      />
    );
  }
  return (
    <View class="gap-(--space-1)" testID="feedback-tags">
      <View class="flex-row items-center gap-(--space-2)">
        <Chip icon="tag" tone="raised" label={tr('feedback.tags')} selected={!!edit()} onPress={() => toggle(!edit())} testID="feedback-tag-edit" />
        <Scroll horizontal class="flex-1" contentClass="flex-row items-center gap-(--space-1)">
          {active().map((tag, i) => (
            <Chip label={tag} tone="secondary" onRemove={() => void apply(tag, true)} testID={`feedback-tag-${i}`} />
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
        <If when={problem()}>
          <Text class="text-(length:--type-body-small) text-destructive">
            {tr('feedback.tag_failed')} · {problem()}
          </Text>
        </If>
        <If when={manage()}>
          <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('feedback.tag_favorites')}</Text>
        </If>
        <View class="flex-row items-center gap-(--space-1)">
          <Scroll horizontal class="flex-1" contentClass="flex-row items-center gap-(--space-1)">
            <If when={projectTags() === undefined || (!ready() && !problem())}>
              <Bone h={28} w={72} round />
            </If>
            {choices()
              .filter(matches)
              .map((tag, i) => choice(tag, i, true))}
            {projectSuggestions()
              .filter(matches)
              .map((tag, i) => choice(tag, i, false))}
          </Scroll>
          <If when={manage()}>
            <IconButton icon="rotate-ccw" size="sm" label={tr('feedback.tag_restore')} onPress={() => remember(defaults, true)} testID="feedback-tag-restore" />
          </If>
          <IconButton
            disabled={!ready()}
            icon={manage() ? 'check' : 'star'}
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
