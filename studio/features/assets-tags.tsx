// Tags in the library: a row's tags as a short muted line, and the editor that puts tags on the picked rows and takes
// them off (the tag operation), with the project's other tags to pick from. Split from assets.tsx.
import { signal, Text, View } from 'nsh';
import { Popover } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { op } from '../api';
import { tellError } from '../store';
import { Chip } from '../ui/chip';
import { Hint } from '../ui/button';
import { Icon } from '../ui/icon';
import { TextField } from '../ui/field';
import { spot } from '../ui/spot';
import { scoped } from '../scope';
import { FilterSection } from './assets-filters';
import { browse, listing, type Row } from './assets-library';

/** Which editor is open ('' none): the id of the button it opens from. */
export const tagging = scoped('');
/** What can be tagged: this project's own items, not a file inside a linked codebase. */
export const taggable = (r: Row) => !r.project && r.kind !== 'code';
/** A row's tags as one short line: #intro #minimal. */
export const tagLine = (r: Row) => r.tags.map((t) => '#' + t).join(' ');

/** Puts tags on rows or takes them off, then lists the library again. */
async function change(rows: Row[], c: { add?: string[]; remove?: string[] }) {
  try {
    await op('tag', { items: rows.map((r) => ({ kind: r.kind, name: r.name })), ...c });
    await browse();
  } catch (e) {
    tellError(tr('library.tags.error', { why: (e as Error).message }), e);
  }
}

/** The tag button of a picked row (or of several picked together), and the editor it opens: the tags they have, each
 * taken off with its ×; a field that adds what is typed on Enter (commas split it); the project's other tags. */
export function TagButton(props: { rows: Row[]; id: string; label: string }) {
  const draft = signal('');
  const own = () => [...new Set(props.rows.flatMap((r) => r.tags))];
  const others = () =>
    (listing()?.tags ?? [])
      .map((t) => t.tag)
      .filter((t) => !own().includes(t))
      .slice(0, 12);
  const add = (words: string) => {
    const tags = words
      .split(/[,，、]/)
      .map((w) => w.trim())
      .filter(Boolean);
    draft.set('');
    if (tags.length) void change(props.rows, { add: tags });
  };
  const at = spot(`tags-${props.id}`, () => () => tagging.set(tagging() === props.id ? '' : props.id));
  return (
    <Popover
      open={tagging() === props.id}
      onOpenChange={({ open }) => tagging.set(open ? props.id : '')}
      placement="bottom"
      align="end"
      offset={6}
      popupClass="w-80 gap-(--space-4) rounded-(--radius) bg-surface-container-highest p-(--space-4) shadow-lg"
      trigger={
        <View
          ref={at}
          testID={`tags-${props.id}`}
          accessibilityLabel={props.label}
          tooltip={<Hint>{props.label}</Hint>}
          class="h-8 w-8 items-center justify-center rounded-(--radius-full) hover:bg-accent active:bg-muted"
        >
          <Icon name="tag" size={18} tone="muted-foreground" />
        </View>
      }
    >
      <View class="gap-(--space-4)" testID={`tags-editor-${props.id}`}>
        <FilterSection title={props.label}>
          {own().length ? (
            own().map((t) => <Chip label={'#' + t} size="sm" onRemove={() => void change(props.rows, { remove: [t] })} testID={`tag-own-${t}`} />)
          ) : (
            <Text class="px-(--space-1) text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('library.tags.none')}</Text>
          )}
        </FilterSection>
        <TextField
          value={draft()}
          onChange={draft.set}
          onSubmit={() => add(draft())}
          label={tr('library.tags.add')}
          placeholder={tr('library.tags.add_hint')}
          icon="tag"
          autoFocus
          testID={`tags-field-${props.id}`}
        />
        {others().length ? (
          <FilterSection title={tr('library.tags.used')}>
            {others().map((t) => (
              <Chip label={'#' + t} size="sm" onPress={() => void change(props.rows, { add: [t] })} testID={`tag-add-${t}`} />
            ))}
          </FilterSection>
        ) : null}
      </View>
    </Popover>
  );
}
