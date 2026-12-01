import { useEffect, useRef, useState } from 'react';
import { FolderGit2 as Github, Send, Square, Sparkles, KeyRound } from 'lucide-react';
import { VStack } from '@astryxdesign/core/VStack';
import { HStack } from '@astryxdesign/core/HStack';
import { Text } from '@astryxdesign/core/Text';
import { Heading } from '@astryxdesign/core/Heading';
import { Button } from '@astryxdesign/core/Button';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Card } from '@astryxdesign/core/Card';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Icon } from '@astryxdesign/core/Icon';
import { Markdown } from '@astryxdesign/core/Markdown';
import { op } from './moga.ts';
import { readRepo, type RepoContext } from './github.ts';
import type { Chat as ChatDoc } from '../../agent/chat.ts';

// The conversation: the same chat operations as the desktop Studio (new_chat, chat_send, get_chat, stop_chat), with
// the person's own model as the engine. A GitHub repository read in the tab rides along as context.
const SUGGESTIONS = ['给这个仓库做一个 15 秒的宣传片', '把第一幕的标题换成更有冲击力的一句话', '整体换成深色、更有科技感的配色'];
const TOOL_NAMES: Record<string, string> = {
  get_composition: '读合成',
  put_composition: '写合成',
  patch_composition: '修改合成',
  new_composition: '新建合成',
  set_props: '改属性',
  set_motion: '改动效',
  set_keyframe: '改关键帧',
  lint: '检查',
  still: '看一帧',
  layers_at: '看画面里有什么',
  list_components: '看组件',
  list_motion: '看动效预设',
  taste: '看风格',
};

export function Chat({ composition, ready, onNeedKey }: { composition: string; ready: boolean; onNeedKey: () => void }) {
  const [chat, setChat] = useState<ChatDoc | null>(null);
  const [draft, setDraft] = useState('');
  const [repoUrl, setRepoUrl] = useState('');
  const [repo, setRepo] = useState<RepoContext | null>(null);
  const [repoStep, setRepoStep] = useState('');
  const [error, setError] = useState('');
  const end = useRef<HTMLElement>(null);
  const running = chat?.messages.at(-1)?.status === 'running';

  // the latest conversation on this composition, or a new one
  useEffect(() => {
    void (async () => {
      const all = await op<{ id: string; composition?: string }[]>('list_chats');
      const mine = all.find((c) => c.composition === composition);
      setChat(await op<ChatDoc>('get_chat', { id: mine ? mine.id : (await op<ChatDoc>('new_chat', { composition, title: '网页试用' })).id }));
    })();
  }, [composition]);

  // while the agent answers, follow the chat file as the turn writes it
  const id = chat?.id;
  useEffect(() => {
    if (!running || !id) return;
    const t = setInterval(() => op<ChatDoc>('get_chat', { id }).then(setChat), 400);
    return () => clearInterval(t);
  }, [running, id]);

  // keep the newest words in view as they arrive
  const last = chat?.messages.at(-1);
  const grown = `${chat?.messages.length}:${last?.text.length}:${last?.tools?.length}`;
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [grown]);

  const importRepo = async () => {
    setError('');
    try {
      setRepo(await readRepo(repoUrl, setRepoStep));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRepoStep('');
    }
  };

  const send = async (text: string) => {
    if (!chat || !text.trim()) return;
    if (!ready) return onNeedKey();
    setError('');
    const body = repo ? `${text.trim()}\n\n<repository name="${repo.name}">\n${repo.text}\n</repository>` : text.trim();
    try {
      await op('chat_send', { chat: chat.id, text: body, background: true });
      setDraft('');
      setRepo(null);
      setChat(await op<ChatDoc>('get_chat', { id: chat.id }));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <VStack gap={3} padding={4} height="100%">
      <Heading level={3}>让 Agent 来做</Heading>
      {!ready && (
        <Banner
          status="info"
          title="先接上一个模型"
          description="选 DeepSeek、OpenRouter、Claude 等任意一家，填入你自己的 API key。"
          endContent={<Button label="选择模型" size="sm" icon={<Icon icon={KeyRound} />} onClick={onNeedKey} />}
          collapsible={false}
        />
      )}
      <VStack gap={2} isScrollable>
        {chat?.messages.length === 0 && (
          <VStack gap={2}>
            <Text color="secondary">说一句你想要什么，Agent 会直接改右边的视频。也可以先读入一个 GitHub 仓库，让它为这个项目做宣传片。</Text>
            {SUGGESTIONS.map((s) => (
              <Button key={s} label={s} variant="ghost" icon={<Icon icon={Sparkles} />} onClick={() => setDraft(s)} />
            ))}
          </VStack>
        )}
        {chat?.messages.map((m) => (
          <Card key={m.id} variant={m.role === 'user' ? 'muted' : 'default'} padding={3}>
            <VStack gap={2}>
              <Text type="supporting">{m.role === 'user' ? '你' : (m.model ?? 'Agent')}</Text>
              {m.role === 'user' ? (
                <Text>{m.text.replace(/\n\n<repository[\s\S]*<\/repository>$/, '  ［附上了仓库内容］')}</Text>
              ) : m.text ? (
                <Markdown density="compact" isStreaming={m.status === 'running'}>
                  {m.text}
                </Markdown>
              ) : (
                m.status === 'running' && <Text color="secondary">正在想…</Text>
              )}
              {!!m.tools?.length && (
                <HStack gap={1} wrap="wrap">
                  {m.tools.map((c, k) => (
                    <Badge key={k} variant={c.ok === false ? 'error' : 'neutral'} label={TOOL_NAMES[c.name] ?? c.name} />
                  ))}
                </HStack>
              )}
              {m.status === 'error' && <Text color="accent">出错了：{m.error}</Text>}
            </VStack>
          </Card>
        ))}
        <VStack ref={end} />
      </VStack>
      {error && <Banner status="error" title={error} collapsible={false} />}
      <VStack gap={2}>
        {repo ? (
          <HStack gap={2} align="center">
            <Badge variant="info" icon={<Icon icon={Github} />} label={`已读入 ${repo.name}${repo.media.length ? `，${repo.media.length} 张图片` : ''}`} />
            <Button label="移除" size="sm" variant="ghost" onClick={() => setRepo(null)} />
          </HStack>
        ) : (
          <HStack gap={2} align="end">
            <TextInput
              label="GitHub 仓库（可选）"
              value={repoUrl}
              onChange={setRepoUrl}
              onEnter={importRepo}
              placeholder="https://github.com/owner/repo"
              type="url"
              startIcon={<Icon icon={Github} />}
              width="100%"
              isLoading={!!repoStep}
              description={repoStep || undefined}
            />
            <Button label="读入" onClick={importRepo} isDisabled={!repoUrl.trim() || !!repoStep} />
          </HStack>
        )}
        <TextArea label="消息" isLabelHidden value={draft} onChange={setDraft} rows={3} placeholder="比如：给这个仓库做一个 15 秒的宣传片" />
        <HStack justify="end" gap={2}>
          {running ? (
            <Button label="停止" icon={<Icon icon={Square} />} onClick={() => chat && op('stop_chat', { id: chat.id })} />
          ) : (
            <Button label="发送" variant="primary" icon={<Icon icon={Send} />} onClick={() => send(draft)} isDisabled={!draft.trim()} />
          )}
        </HStack>
      </VStack>
    </VStack>
  );
}
