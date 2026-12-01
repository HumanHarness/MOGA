// Rule files: TASTE.md and rules/*.md, the Markdown a project settles on, which people write and edit. They live in the
// library as their own kind (规则) and open in a preview tab as a plain Markdown editor: the text is the file, saved
// whole through write_rule_file, so the change is in history like any other and ⌘Z takes it back.
import { computed, effect, signal, Text, View } from 'nsh';
import { Button } from '../ui/button';
import { Chip } from '../ui/chip';
import { TextField } from '../ui/field';
import { Icon } from '../ui/icon';
import { op } from '../api';
import { activeTab, closeTab, openTab, tabs, tell } from '../store';

export type RuleFile = { name: string; file: string; title: string; description: string; bytes: number; modified: string; text?: string };

/** The open rule file as it is on disk, and as it is in the editor. */
const saved = signal<RuleFile | null>(null);
const text = signal('');
const diagnostics = signal<string[]>([]);
const confirming = signal(false);
const busy = signal(false);
const open = computed(() => (activeTab()?.kind === 'rule' ? activeTab()!.name : ''));
const dirty = computed(() => !!saved() && text() !== saved()!.text);
/** Edits not yet saved, per file, so switching tabs keeps them. */
const drafts = new Map<string, string>();
/** Counts saves and deletes, so the library lists the files as they are now. */
export const changed = signal(0);

effect(() => {
  const name = open();
  confirming.set(false);
  diagnostics.set([]);
  if (!name) return saved.set(null);
  void op<RuleFile & { text: string }>('read_rule_file', { name }).then(
    (f) => {
      if (open() !== name) return;
      text.set(drafts.get(name) ?? f.text);
      saved.set(f);
    },
    (e: Error) => {
      saved.set(null);
      tell(e.message);
    },
  );
});
/** What is typed: kept as a draft of its file until it is saved or matches the file again. */
function edit(v: string) {
  text.set(v);
  const f = saved();
  if (!f) return;
  if (v === f.text) drafts.delete(f.name);
  else drafts.set(f.name, v);
}

/** Saves the open rule file (⌘S); for TASTE.md, says what the taste ignored. */
export async function saveRule() {
  const f = saved();
  if (!f || !dirty() || busy()) return;
  busy.set(true);
  try {
    const r = await op<RuleFile & { diagnostics?: string[] }>('write_rule_file', { name: f.name, text: text() });
    const now = await op<RuleFile & { text: string }>('read_rule_file', { name: f.name });
    drafts.delete(f.name);
    saved.set(now);
    text.set(now.text);
    diagnostics.set(r.diagnostics ?? []);
    changed.set(changed() + 1);
    tell(r.diagnostics?.length ? `存好了，但有 ${r.diagnostics.length} 处没有生效` : `存好了 ${r.file}`);
  } catch (e) {
    tell(`没有存上：${(e as Error).message}`);
  } finally {
    busy.set(false);
  }
}

async function remove() {
  const f = saved();
  if (!f) return;
  await op('delete_rule_file', { name: f.name });
  drafts.delete(f.name);
  tell(`删掉了 ${f.file}，撤回（⌘Z）能找回来`);
  const i = tabs().findIndex((t) => t.kind === 'rule' && t.name === f.name);
  if (i >= 0) closeTab(i);
  changed.set(changed() + 1);
}

/** A new rule file in rules/, opened at once to write in. */
export async function newRule(name: string) {
  const n = name.trim();
  if (!n) return;
  // one that is there already opens as it is, never written over
  const there = (await op<RuleFile[]>('list_rule_files', {})).find((r) => r.name === n.replace(/\.md$/i, ''));
  const f = there ?? (await op<RuleFile>('write_rule_file', { name: n, text: n === 'TASTE' ? `---\nextends: m3-expressive\n---\n\n` : `# ${n}\n\n` }));
  if (!there) changed.set(changed() + 1);
  openTab({ kind: 'rule', name: f.name });
  return f;
}

/** The editor a rule tab shows where a composition's stage would be. */
export function RuleEditor() {
  return (
    <View class="flex-1 self-stretch gap-(--space-3) pb-(--space-4)" testID="rule-editor">
      <View class="flex-row flex-wrap items-center gap-(--space-2)">
        <Icon name="scroll-text" size={18} tone="primary" />
        <View class="flex-1">
          <Text class="truncate text-(length:--type-title-small) leading-(--type-title-small-line) font-medium text-foreground" testID="rule-title">
            {saved()?.name === 'TASTE' ? '品味' : (saved()?.title ?? open())}
          </Text>
          <Text class="truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
            {saved()
              ? `${saved()!.file}${saved()!.name === 'TASTE' ? ' · 风格、动效预设和从反馈里学到的规则，lint 会照着检查' : ' · agent 开工前会读'}`
              : '读取中…'}
          </Text>
        </View>
        <If when={dirty()}>
          <Chip label="没存" icon="square-pen" testID="rule-dirty" />
        </If>
        <If when={confirming()} else={<Button label="删除" icon="trash" variant="text" size="sm" onPress={() => confirming.set(true)} testID="rule-delete" />}>
          <Button label="取消" variant="text" size="sm" onPress={() => confirming.set(false)} testID="rule-delete-cancel" />
          <Button label="确定删除" icon="trash" variant="danger" size="sm" onPress={() => void remove()} testID="rule-delete-confirm" />
        </If>
        <Button label="还原" icon="undo-2" variant="text" size="sm" onPress={() => saved() && edit(saved()!.text ?? '')} testID="rule-revert" />
        <Button label={busy() ? '保存中' : '保存'} icon="check" size="sm" onPress={() => void saveRule()} testID="rule-save" />
      </View>
      <If when={diagnostics().length}>
        <View class="gap-(--space-1) rounded-(--radius-lg) bg-secondary-container px-(--space-4) py-(--space-2)" testID="rule-diagnostics">
          <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-on-secondary-container">这些没有生效</Text>
          {diagnostics().map((d) => (
            <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-on-secondary-container">{d}</Text>
          ))}
        </View>
      </If>
      <TextField value={text()} onChange={edit} multiline fill label={`编辑 ${saved()?.file ?? ''}`} testID="rule-text" />
    </View>
  );
}
