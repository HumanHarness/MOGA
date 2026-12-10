import { effect, Scroll, signal, Text, View } from 'nsh';
import { TextView, type TextViewBlock, type TextViewDocument } from 'nsh/base';
import { op } from '../api';
import { revision } from '../store';
import { Empty } from '../ui/surface';
import { docTitle } from './tabs';

type DocText = { title: string; format: 'markdown' | 'code'; language?: string; text: string; path?: string };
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
  const doc = signal<DocText | null>(null);
  const failed = signal('');
  effect(() => {
    const [kind, ...rest] = props.item.split(':');
    if (kind === 'composition' || kind === 'layer') revision();
    let current = true;
    doc.set(null);
    failed.set('');
    op<DocText>('read_item', { kind, name: rest.join(':') }).then(
      (d) => current && doc.set(d),
      (e: Error) => current && failed.set(e.message),
    );
    return () => {
      current = false;
    };
  });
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
        <Scroll class="flex-1 rounded-(--radius-xl) bg-surface-container-lowest" contentClass="gap-(--space-3) p-(--space-6)">
          <If when={doc()?.path}>
            <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID="doc-path">
              {doc()?.path ?? ''}
            </Text>
          </If>
          <TextView document={page()} class="text-(length:--type-body-large) leading-(--type-body-large-line) text-foreground" classes={DOC_MD} />
        </Scroll>
      </If>
    </View>
  );
}
