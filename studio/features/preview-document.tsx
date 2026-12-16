import { computed, Scroll, Text, View } from 'nsh';
import { Editor, TextView, type TextViewBlock, type TextViewDocument } from 'nsh/base';
import { base, rpc } from '../api';
import type { RpcInput } from '../../core/operation-rpc.ts';
import type { ItemText } from '../../core/edit-rpc.ts';
import { here, perScope } from '../scope';
import { revision } from '../store';
import { Empty } from '../ui/surface';
import { docTitle } from './tabs';

// Retain just the last composition or element read in this window, including an in-flight read.
const lastSource = perScope(() => ({ entry: null as { key: string; read: Promise<ItemText> } | null }));
function readDoc(item: string) {
  const [kind, ...rest] = item.split(':');
  const w = here();
  const read = () => rpc('read_item', { kind: kind as RpcInput<'read_item'>['kind'], name: rest.join(':') }, w);
  if (kind !== 'composition' && kind !== 'layer') return read();
  const cache = lastSource();
  const key = JSON.stringify([base(), revision(), item]);
  if (cache.entry?.key === key) return cache.entry.read;
  const entry = { key, read: read() };
  cache.entry = entry;
  void entry.read.catch(() => {
    if (cache.entry === entry) cache.entry = null;
  });
  return entry.read;
}
// a document at reading size: body text, headings that step down, tables and code at the body's small size
const DOC_MD = {
  paragraph: 'text-(length:--type-body-large) leading-(--type-body-large-line)',
  heading: 'mt-(--space-4) text-(length:--type-title-large) leading-(--type-title-large-line) font-semibold',
  list: 'gap-(--space-1)',
  code: 'rounded-(--radius-sm) bg-surface-container-high px-(--space-2) text-(length:--type-body-medium) leading-(--type-body-medium-line)',
  codeBlock: 'rounded-(--radius) text-(length:--type-body-medium) leading-(--type-body-medium-line)',
};
function wrapCode(b: TextViewBlock): TextViewBlock {
  if (b.type === 'codeBlock') return { ...b, wrap: true };
  if (b.type === 'blockquote' || b.type === 'details') return { ...b, children: b.children.map(wrapCode) };
  if (b.type === 'list') return { ...b, items: b.items.map((i) => ({ ...i, children: i.children.map(wrapCode) })) };
  return b;
}
/** A rule, a skill or a code file, read: Markdown as a page, code in a block, nothing to edit (the agent edits). */
export function DocStage(props: { item: string }) {
  // read again when the item, the project or its revision changes (what readDoc reads before it waits); a read
  // superseded by the next is dropped
  const read = computed(async () => {
    const item = props.item;
    return { item, text: await readDoc(item) };
  });
  // another item's text is not shown while this one's is read; this one's stays while it is read again (an edit)
  const doc = (): ItemText | null => {
    const r = read();
    return r && r.item === props.item ? r.text : null;
  };
  // why the last read failed, until the next read starts
  const failed = () => (read.loading() ? '' : ((read.error() as Error | undefined)?.message ?? ''));
  // code shows as one block in its language; long lines wrap at the page's width, here and in a Markdown page's code
  const page = (): TextViewDocument => {
    const d = doc();
    if (!d) return { blocks: [] };
    if (d.format === 'code') return { blocks: [{ type: 'codeBlock', language: d.language ?? undefined, code: d.text.replace(/\n$/, ''), wrap: true }] };
    const md = TextView.parse(d.text);
    return { ...md, blocks: md.blocks.map(wrapCode) };
  };
  return (
    <View class="flex-1 pl-(--space-3)" testID="doc-stage">
      <If when={!failed()} else={<Empty icon="circle-exclamation-point" title={docTitle(props.item)} body={failed()} />}>
        <View class="flex-1 gap-(--space-3) rounded-(--radius-xl) bg-surface-container-lowest p-(--space-6)">
          <If when={doc()?.path}>
            <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID="doc-path">
              {doc()?.path ?? ''}
            </Text>
          </If>
          {/* The editor draws the visible rows of JSON, including when the composition is thousands of lines long. */}
          <If
            when={doc()?.language === 'json' && doc()?.format === 'code'}
            else={
              <Scroll class="flex-1">
                <TextView document={page()} class="text-(length:--type-body-large) leading-(--type-body-large-line) text-foreground" classes={DOC_MD} />
              </Scroll>
            }
          >
            <Editor class="flex-1" readOnly softWrap language="json" value={doc()?.text} accessibilityLabel={docTitle(props.item)} testID="doc-json" />
          </If>
        </View>
      </If>
    </View>
  );
}
