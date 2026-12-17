// Tags in the library: a row's tags as a short muted line, and the editor that puts tags on the picked rows and takes
// them off (the tag operation), with the project's other tags to pick from, and for one row what it shows in words
// (describe), which a package it goes into carries to the Marketplace. Split from assets.tsx.
import { isSourceComponent } from '../../core/library.ts';
import { signal, Text, View } from 'nsh';
import { Popover } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { rpc } from '../api';
import { tellError } from '../store';
import { Chip } from '../ui/chip';
import { Hint } from '../ui/button';
import { Icon } from '../ui/icon';
import { TextField } from '../ui/field';
import { spot } from '../ui/spot';
import { here, scoped } from '../scope';
import { FilterSection } from './assets-filters';
import { browse, listing, type Row } from './assets-library';
import { errorWords } from './error-words';

/** Which editor is open ('' none): the id of the button it opens from. */
export const tagging = scoped('');
/** What can be tagged: this project's own items, not a file inside a linked codebase. */
export const taggable = (r: Row) => !r.project && !r.inline && !isSourceComponent(r) && r.kind !== 'code';
/** A row's tags as one short line: #intro #minimal. */
export const tagLine = (r: Row) => r.tags.map((t) => '#' + t).join(' ');

/** The ref describe takes for a row, for what can be described (a composition, asset, component, picture, clip or
 * sound); none for the rest. */
export const describedRef = (r: Row) =>
  r.kind === 'composition' || r.kind === 'asset' || r.kind === 'component'
    ? `${r.kind}:${r.name}`
    : r.kind === 'reference' || (r.kind === 'media' && r.media !== 'lut' && r.media !== 'subtitle')
      ? `media:${r.name}`
      : '';

/** Says what a row shows (describe; empty takes it away), then lists the library again. */
async function describe(r: Row, text: string) {
  const at = here();
  try {
    await rpc('describe', { ref: describedRef(r), text: text.trim() }, at);
    await at.run(browse);
  } catch (e) {
    at.run(() => tellError(tr('library.describe.error', { why: errorWords(e) }), e));
  }
}

/** Puts tags on rows or takes them off, then lists the library again. */
async function change(rows: Row[], c: { add?: string[]; remove?: string[] }) {
  try {
    await rpc('tag', { items: rows.map((r) => ({ kind: r.kind, name: r.name })), ...c });
    await browse();
  } catch (e) {
    tellError(tr('library.tags.error', { why: errorWords(e) }), e);
  }
}

/** The tag button of a picked row (or of several picked together), and the editor it opens: the tags they have, each
 * taken off with its ×; a field that adds what is typed on Enter (commas split it); the project's other tags. */
export function TagButton(props: { rows: Row[]; id: string; label: string }) {
  const draft = signal('');
  // one row that can be described: its description, read and changed here beside its tags
  const one = () => (props.rows.length === 1 && describedRef(props.rows[0]!) ? props.rows[0]! : null);
  const said = signal(props.rows[0]?.described ?? '');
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
        {one() ? (
          <FilterSection title={tr('library.describe.title')}>
            <View class="w-full">
              <TextField
                value={said()}
                onChange={said.set}
                onSubmit={() => void describe(one()!, said())}
                multiline
                sendKey="enter"
                label={tr('library.describe.title')}
                placeholder={tr('library.describe.hint')}
                testID={`describe-field-${props.id}`}
              />
            </View>
          </FilterSection>
        ) : null}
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
