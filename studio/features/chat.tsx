// The conversation: messages with what they quote and the tools the agent used, and a composer that takes quotes,
// @-mentions and /skills the way Tobs' composer does (the query after @ or / opens a list; picking one makes a chip).
import { computed, Scroll, signal, Text, View } from 'nsh';
import { Button as Press, TextView } from 'nsh/base';
import { Picker } from '../ui/select';
import { Button, IconButton } from '../ui/button';
import { Chip } from '../ui/chip';
import { TextField } from '../ui/field';
import { Empty } from '../ui/surface';
import { Icon } from '../ui/icon';
import type { Engine, Message, Quote, Ref } from '../api';
import {
  chat,
  chats,
  composition,
  openComposition,
  playhead,
  playing,
  selection,
  draftQuotes,
  draftRefs,
  engines,
  examples,
  mention,
  newChat,
  openChat,
  quote,
  send,
  skills,
  stop,
  templates,
  timeline,
} from '../store';
import { quoteLabel } from './describe';

const ENGINE_NAME: Record<string, string> = { claude: 'Claude Code', codex: 'Codex', deepseek: 'DeepSeek' };
const TOOL_NAME: Record<string, string> = {
  mark_example: '记录例子',
  guard_example: '守护反例',
  promote_example: '复用正例',
  use_template: '插入模板',
  set_props: '改属性',
  set_motion: '改动效',
  patch_composition: '改文档',
  lint: '检查',
  check_examples: '查反例',
  still: '看画面',
  preview: '预览',
  judge: '模型评审',
};

function Header() {
  const engineItems = computed(() =>
    engines().map((e) => ({ value: e.id, title: `${ENGINE_NAME[e.id] ?? e.label}${e.ok ? '' : '（未就绪）'}`, disabled: !e.ok })),
  );
  return (
    <View class="h-14 flex-row items-center gap-2 border-b border-border px-3">
      <View class="flex-1 flex-row">
        <Picker
          items={chats().map((c) => ({ value: c.id, title: c.title }))}
          value={chat()?.id ?? null}
          placeholder="选择对话"
          onChange={openChat}
          label="对话"
          grow
          testID="chat-picker"
        />
      </View>
      <Picker
        items={engineItems()}
        value={chat()?.engine ?? engines().find((e) => e.ok)?.id ?? null}
        placeholder="Agent"
        onChange={(v) => newChat(v as Engine['id'])}
        label="Agent"
        outlined
        testID="engine-picker"
      />
      <IconButton icon="plus" label="新对话" onPress={() => newChat(chat()?.engine ?? engines().find((e) => e.ok)?.id ?? 'deepseek')} testID="new-chat" />
    </View>
  );
}

/** Shows a quoted moment again: its composition at its time, with the region that was circled. */
function revisit(q: Quote) {
  if (q.kind !== 'moment') return;
  if (q.composition !== composition()) openComposition(q.composition);
  playing.set(false);
  playhead.set(q.t);
  selection.set({ scope: 'frame', t: q.t, region: q.region, layers: q.layers, label: quoteLabel(q, examples(), timeline()?.notes) });
}

function QuoteCard(props: { q: Quote; mine: boolean }) {
  const all = chat()?.messages ?? [];
  const q = props.q;
  const text = q.kind === 'message' ? (q.excerpt ?? all.find((m) => m.id === q.message)?.text ?? '') : quoteLabel(q, examples(), timeline()?.notes);
  const e = q.kind === 'example' ? examples().find((x) => x.id === q.id) : undefined;
  const card = (
    <View
      class={`flex-row items-center gap-2 rounded-(--radius-sm) border-l-2 px-2 py-1 ${props.mine ? 'border-on-primary-container/50 bg-surface-container-lowest/40' : 'border-primary bg-surface-container-high'}`}
    >
      <Icon
        name={q.kind === 'moment' ? 'scan' : q.kind === 'example' ? (e?.verdict === 'good' ? 'thumbs-up' : 'thumbs-down') : 'quote'}
        size={16}
        tone="muted-foreground"
      />
      <Text class="line-clamp-2 flex-1 text-xs text-muted-foreground">{text}</Text>
    </View>
  );
  return q.kind === 'moment' ? (
    <Press onPress={() => revisit(q)} accessibilityLabel={`回到 ${text}`} class="rounded-(--radius-sm) active:opacity-80" testID="quote-moment">
      {card}
    </Press>
  ) : (
    card
  );
}

// a reply's Markdown at the conversation's size: body text, small headings, compact lists and code
const MD = {
  paragraph: 'text-sm leading-5',
  heading: 'mt-2 text-sm font-semibold',
  list: 'gap-0.5',
  code: 'rounded-(--radius-sm) bg-surface-container-high px-1 text-xs',
  codeBlock: 'rounded-(--radius) text-xs',
};

/** The tools a turn used, once each, with how many times; a failed one in the error tone. */
function Tools(props: { tools: NonNullable<Message['tools']> }) {
  const used = new Map<string, { n: number; failed: boolean }>();
  for (const t of props.tools) {
    const u = used.get(t.name) ?? { n: 0, failed: false };
    used.set(t.name, { n: u.n + 1, failed: u.failed || t.ok === false });
  }
  return (
    <View class="flex-row flex-wrap items-center gap-x-2 gap-y-1 border-t border-border/60 pt-2">
      <Icon name="wrench" size={16} tone="muted-foreground" />
      {[...used].map(([name, u]) => (
        <Text class={`text-[11px] ${u.failed ? 'text-destructive' : 'text-muted-foreground'}`}>{`${TOOL_NAME[name] ?? name}${u.n > 1 ? ' ×' + u.n : ''}`}</Text>
      ))}
    </View>
  );
}

function Bubble(props: { m: Message }) {
  const m = props.m;
  const mine = m.role === 'user';
  return (
    <View class={`gap-1.5 ${mine ? 'items-end pl-10' : 'items-start pr-6'}`} testID={`message-${m.role}`}>
      <View class={`max-w-full gap-2 rounded-(--radius-lg) px-3.5 py-2.5 ${mine ? 'bg-primary-container' : 'bg-surface-container-low'}`}>
        {(m.quotes ?? []).map((q) => (
          <QuoteCard q={q} mine={mine} />
        ))}
        <If when={m.skill || m.refs?.length}>
          <View class="flex-row flex-wrap gap-1">
            {m.skill ? <Chip label={`/${m.skill}`} icon="slash" tone="primary" /> : null}
            {(m.refs ?? []).map((r) => (
              <Chip label={`@${r.label ?? r.id}`} icon="at-sign" />
            ))}
          </View>
        </If>
        <If when={m.text}>
          {mine ? (
            <Text class="text-sm leading-5 text-on-primary-container">{m.text}</Text>
          ) : (
            <TextView markdown={m.text} options={{ streaming: m.status === 'running' }} class="text-sm leading-5 text-foreground" classes={MD} />
          )}
        </If>
        <If when={m.status === 'running' && !m.text}>
          <Text class="text-sm text-muted-foreground">正在看画面和文档…</Text>
        </If>
        <If when={m.error}>
          <Text class="text-xs text-destructive">{m.error}</Text>
        </If>
        <If when={m.tools?.length}>
          <Tools tools={m.tools ?? []} />
        </If>
      </View>
      <View class="flex-row items-center gap-1 px-1">
        <Text class="text-[11px] text-muted-foreground">{mine ? '我' : `${ENGINE_NAME[m.engine ?? ''] ?? 'Agent'}${m.model ? ' · ' + m.model : ''}`}</Text>
        <Press
          onPress={() => quote({ kind: 'message', message: m.id, excerpt: m.text.slice(0, 120) })}
          accessibilityLabel="引用这条消息"
          class="rounded-(--radius-sm) px-1.5 py-0.5 hover:bg-accent"
        >
          <Text class="text-[11px] font-medium text-primary">引用</Text>
        </Press>
      </View>
    </View>
  );
}

// What @ can point at in this project, and / can run.
type Option = { key: string; label: string; detail: string; ref?: Ref; skill?: string };
function mentionOptions(query: string): Option[] {
  const tl = timeline();
  const out: Option[] = [];
  for (const t of tl?.tracks ?? []) {
    out.push({ key: 'track:' + t.track, label: t.track, detail: `轨道 · ${t.parts.length} 段`, ref: { kind: 'track', id: t.track, label: t.track } });
    for (const p of t.parts)
      out.push({
        key: `layer:${p.scene}/${p.layer}`,
        label: p.layer,
        detail: `图层 · ${p.scene}`,
        ref: { kind: 'layer', id: p.layer, scene: p.scene, label: p.layer },
      });
  }
  for (const s of tl?.scenes ?? [])
    out.push({
      key: 'scene:' + s.id,
      label: s.id,
      detail: `场景 · ${s.start.toFixed(1)}–${s.end.toFixed(1)} s`,
      ref: { kind: 'scene', id: s.id, label: s.id },
    });
  for (const e of examples())
    out.push({
      key: 'example:' + e.id,
      label: e.note.slice(0, 18),
      detail: e.verdict === 'good' ? '正例' : '反例',
      ref: { kind: 'example', id: e.id, label: e.note.slice(0, 18) },
    });
  for (const t of templates()) out.push({ key: 'template:' + t.name, label: t.name, detail: '模板', ref: { kind: 'template', id: t.name, label: t.name } });
  const q = query.toLowerCase();
  return out.filter((o) => o.label.toLowerCase().includes(q) || o.detail.includes(q)).slice(0, 8);
}

function Composer() {
  const text = signal('');
  const caret = signal(0);
  const skill = signal('');
  const busy = computed(() => chat()?.messages.at(-1)?.status === 'running');
  // the @ or / being typed just before the caret (Tobs: activeMentionQuery, activeSkillQuery)
  const active = computed(() => {
    const before = text().slice(0, caret() || text().length);
    const m = /(^|\s)([@/])([^\s@/]{0,32})$/.exec(before);
    return m ? { sign: m[2], query: m[3], start: before.length - m[3].length - 1 } : null;
  });
  const options = computed<Option[]>(() => {
    const a = active();
    if (!a) return [];
    if (a.sign === '/')
      return skills()
        .filter((s) => s.name.includes(a.query))
        .map((s) => ({ key: 'skill:' + s.name, label: '/' + s.name, detail: s.description, skill: s.name }));
    return mentionOptions(a.query);
  });
  const pick = (o: Option) => {
    const a = active()!;
    const end = a.start + 1 + a.query.length;
    const token = o.skill ? '' : '@' + (o.ref?.label ?? o.label) + ' ';
    text.set(text().slice(0, a.start) + token + text().slice(end));
    if (o.skill) skill.set(o.skill);
    if (o.ref) mention(o.ref);
  };
  const submit = async () => {
    const t = text().trim();
    if ((!t && !skill()) || busy()) return;
    const s = skill();
    text.set('');
    skill.set('');
    await send(t || `/${s}`, s || undefined);
  };
  return (
    <View class="gap-2 border-t border-border p-3">
      <If when={options().length}>
        <View class="gap-0.5 rounded-(--radius-lg) bg-popover p-1" testID="suggestions">
          {options().map((o) => (
            <Press onPress={() => pick(o)} class="flex-row items-center gap-3 rounded-(--radius-sm) px-3 py-2 hover:bg-accent">
              <Icon name={o.skill ? 'slash' : 'at-sign'} size={16} tone="muted-foreground" />
              <Text class="text-sm font-medium text-popover-foreground">{o.label}</Text>
              <Text class="flex-1 text-xs text-muted-foreground">{o.detail}</Text>
            </Press>
          ))}
        </View>
      </If>
      <If when={draftQuotes().length || draftRefs().length || skill()}>
        <View class="flex-row flex-wrap gap-1.5" testID="draft-chips">
          {skill() ? <Chip label={`/${skill()}`} icon="slash" tone="primary" onRemove={() => skill.set('')} /> : null}
          {draftQuotes().map((q) => (
            <Chip
              label={quoteLabel(q, examples(), timeline()?.notes)}
              icon={q.kind === 'moment' ? 'scan' : 'quote'}
              tone={q.kind === 'example' ? (examples().find((e) => e.id === (q as { id: string }).id)?.verdict ?? 'neutral') : 'neutral'}
              onRemove={() => draftQuotes.update((all) => all.filter((x) => x !== q))}
            />
          ))}
          {draftRefs().map((r) => (
            <Chip label={`@${r.label ?? r.id}`} icon="at-sign" onRemove={() => draftRefs.update((all) => all.filter((x) => x !== r))} />
          ))}
        </View>
      </If>
      <View class="flex-row items-end gap-2">
        <View class="flex-1">
          <TextField
            value={text()}
            onChange={text.set}
            onSelectionChange={caret.set}
            multiline
            placeholder="说说哪里好、哪里不好。@ 提到素材，/ 用技能"
            testID="composer"
          />
        </View>
        <If when={busy()} else={<IconButton icon="send" label="发送" variant="filled" onPress={submit} disabled={!text().trim() && !skill()} testID="send" />}>
          <IconButton icon="square" label="停止" variant="tonal" onPress={stop} />
        </If>
      </View>
    </View>
  );
}

export function ChatPane() {
  return (
    <View class="flex-1">
      <Header />
      <If
        when={chat()?.messages.length}
        else={
          <View class="flex-1">
            <Empty
              icon="message-square"
              title="和 agent 一起改片子"
              body="在右边画面上圈出一块，或在素材里选中轨道、图层，再说哪里好、哪里不好。说好的会存成可复用的正例，说不好的会存成反例，之后每次检查都会对照。"
            />
            <View class="flex-row flex-wrap justify-center gap-2 px-6 pb-6">
              {skills().map((s) => (
                <Button label={`/${s.name}`} variant="outlined" size="sm" onPress={() => send(`/${s.name}`, s.name)} />
              ))}
            </View>
          </View>
        }
      >
        <Scroll class="flex-1" contentClass="gap-4 p-4" testID="messages">
          {(chat()?.messages ?? []).map((m) => (
            <Bubble m={m} />
          ))}
        </Scroll>
      </If>
      <Composer />
    </View>
  );
}
