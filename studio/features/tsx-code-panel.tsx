// The code panel of a composition written in TSX (docs/decisions/nodes.md TB12): the file as it stands, read only, each
// line numbered and coloured by what it is (tsx-code.ts). A press on a line picks what the line writes, the same pick
// the rows and the graph view show (tsx-picked.ts); the pick's lines are marked; the lines the last change of the file
// changed are flashed once (tsx-open.ts `tsxFlash`). The lines of each element come from read_tsx's answer for this
// very text: while there are none for it (an answer still on its way) a press picks nothing and says so.
import { List, Text, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { scoped } from '../scope';
import { lineToPick, pickLines, tokens, type Token } from './tsx-code';
import { tsxFlash, tsxLines, tsxState } from './tsx-open';
import { pickTsx, tsxPick } from './tsx-picked';

/** Which view the TSX part shows: the layers' rows (nodes) or the file (code). Kept while the app is open. */
export type TsxView = 'nodes' | 'code';
export const tsxView = scoped<TsxView>('nodes');

const CODE = 'font-mono text-(length:--type-body-small) leading-(--type-body-small-line)';
const SMALL = 'text-(length:--type-body-small) leading-(--type-body-small-line)';
/** A line before it is measured (one that wraps is taller). */
const LINE_H = 16;

// the panels' parameter hues (theme.json `param-*`), each readable on the panel and on a marked line in both schemes
const TONE: Record<Token['kind'], string> = {
  tag: 'text-param-blue',
  attr: 'text-param-purple',
  string: 'text-param-green',
  number: 'text-param-amber',
  comment: 'text-muted-foreground italic',
  keyword: 'text-param-pink',
  plain: 'text-foreground',
};

/** What each line of the file is marked as: changed by the last write (for as long as it flashes, over the pick), in the
 * pick, or neither. */
export type LineMark = 'picked' | 'flashed' | 'none';

export function TsxCode() {
  const text = () => tsxState().text ?? '';
  const rows = () => text().split('\n');
  // the lines of each element, only while they are for the text held
  const lines = () => {
    const l = tsxLines();
    return l && l.text === tsxState().text ? l.lines : null;
  };
  const picked = () => {
    const l = lines();
    return l ? pickLines(l, tsxPick()) : null;
  };
  const flashed = () => new Set(tsxFlash()?.revision === tsxState().revision ? (tsxFlash()?.lines ?? []) : []);
  const inPick = (n: number) => {
    const p = picked();
    return !!p && p[0] <= n && n <= p[1];
  };
  const mark = (n: number): LineMark => {
    if (flashed().has(n)) return 'flashed';
    return inPick(n) ? 'picked' : 'none';
  };
  const press = (n: number) => {
    const l = lines();
    if (l) pickTsx(lineToPick(l, n));
  };
  return (
    <View class="min-h-0 flex-1 gap-(--space-1)" testID="tsx-code">
      <If when={!lines()}>
        <Text class={`px-(--space-3) ${SMALL} text-muted-foreground`} testID="tsx-code-unlined">
          {tr('preview.tsx_code_unlined')}
        </Text>
      </If>
      {/* a file of hundreds of lines: only the lines near the view are made, as it scrolls */}
      <List
        class="min-h-0 flex-1"
        contentClass="pb-(--space-2)"
        each={rows().map((_, i) => i + 1)}
        keyExtractor={(n: number) => String(n)}
        estimatedItemSize={LINE_H}
        testID="tsx-code-lines"
      >
        {(n: () => number) => (
          <Press
            onPress={() => press(n())}
            accessibilityLabel={tr(flashed().has(n()) ? 'preview.tsx_code_line_changed' : 'preview.tsx_code_line', { n: n() })}
            accessibilityState={{ selected: inPick(n()) }}
            class={`flex-row gap-(--space-3) px-(--space-3) ${mark(n()) === 'picked' ? 'bg-secondary-container' : mark(n()) === 'flashed' ? 'bg-param-amber-container' : 'hover:bg-accent'}`}
            testID={`tsx-code-line-${n()}`}
          >
            <Text class={`${CODE} tabular-nums text-muted-foreground`}>{String(n()).padStart(String(rows().length).length, ' ')}</Text>
            <Text class={`flex-1 ${CODE}`}>
              {tokens(rows()[n() - 1] ?? '').map((t) => (
                <Text class={TONE[t.kind]}>{t.text}</Text>
              ))}
            </Text>
          </Press>
        )}
      </List>
    </View>
  );
}
