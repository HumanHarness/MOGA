// Reading a public GitHub repository from the tab (DP9). github.com's git endpoints send no CORS headers, but a video
// about a project needs its story, not its history: the GitHub API (CORS for any origin) gives the file tree in one
// call, raw.githubusercontent.com (also CORS) the README, the manifest, a few docs and the pictures. The pictures go
// into media/ so the agent can put them in the video; the text goes into the message as context.
import { addMedia } from './store.ts';

export type RepoContext = { name: string; text: string; media: string[] };

const PICTURE = /\.(png|jpe?g|webp|gif)$/i;
const MAX_PICTURE = 3 * 1024 * 1024;

export function parseRepo(url: string): { owner: string; repo: string; branch?: string } | null {
  const m = /github\.com[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/tree\/([^/?#]+))?(?:[/?#]|$)/.exec(url.trim()) ?? /^([\w.-]+)\/([\w.-]+)$/.exec(url.trim());
  return m ? { owner: m[1], repo: m[2], branch: m[3] } : null;
}

async function json<T>(url: string): Promise<T> {
  const r = await fetch(url, { headers: { accept: 'application/vnd.github+json' } });
  if (r.status === 404) throw new Error('找不到这个仓库：它可能是私有的，或者链接有误。网页版目前只能读公开仓库。');
  if (r.status === 403) throw new Error('GitHub 的匿名访问次数用完了（每小时 60 次），过一会儿再试。');
  if (!r.ok) throw new Error(`GitHub 返回 ${r.status}`);
  return (await r.json()) as T;
}

export async function readRepo(url: string, onStep?: (s: string) => void): Promise<RepoContext> {
  const ref = parseRepo(url);
  if (!ref) throw new Error('看不懂这个链接，应该像 https://github.com/owner/repo');
  const { owner, repo } = ref;
  onStep?.('读取仓库信息');
  const info = await json<{
    full_name: string;
    description: string | null;
    default_branch: string;
    homepage: string | null;
    topics?: string[];
    stargazers_count: number;
  }>(`https://api.github.com/repos/${owner}/${repo}`);
  const branch = ref.branch || info.default_branch;
  onStep?.('读取文件列表');
  const tree = await json<{ tree: { path: string; type: string; size?: number }[]; truncated: boolean }>(
    `https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
  );
  const files = tree.tree.filter((f) => f.type === 'blob');
  const raw = (p: string) =>
    `https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(branch)}/${p.split('/').map(encodeURIComponent).join('/')}`;
  const text = async (p: string, max: number) => {
    const r = await fetch(raw(p));
    return r.ok ? (await r.text()).slice(0, max) : '';
  };

  const readme = files.find((f) => /^readme(\.[a-z]+)?$/i.test(f.path)) ?? files.find((f) => /(^|\/)readme\.md$/i.test(f.path));
  const manifest = files.find((f) => /^(package\.json|pyproject\.toml|Cargo\.toml|go\.mod)$/.test(f.path));
  const docs = files.filter((f) => /^docs\/[^/]+\.md$/i.test(f.path)).slice(0, 2);
  onStep?.('读取 README 和说明');
  const parts = [
    `# ${info.full_name}`,
    info.description ?? '',
    info.homepage ? `主页：${info.homepage}` : '',
    info.topics?.length ? `标签：${info.topics.join('、')}` : '',
  ];
  if (readme) parts.push(`## ${readme.path}`, await text(readme.path, 8000));
  if (manifest) parts.push(`## ${manifest.path}`, await text(manifest.path, 2000));
  for (const d of docs) parts.push(`## ${d.path}`, await text(d.path, 2500));
  const top = [...new Set(files.map((f) => f.path.split('/')[0]))].slice(0, 40);
  parts.push('## 顶层文件', top.join('\n'));

  // the pictures a README shows first, then screenshots and logos anywhere
  const shown = readme ? [...(await text(readme.path, 20000)).matchAll(/(?:!\[[^\]]*\]\(|<img[^>]+src=["'])([^)"'\s]+)/g)].map((m) => m[1]) : [];
  const local = shown.map((s) => s.replace(/^\.\//, '')).filter((s) => !/^https?:/.test(s));
  const pictures = [
    ...files.filter((f) => local.includes(f.path)),
    ...files.filter((f) => PICTURE.test(f.path) && /(screenshot|logo|banner|hero|preview|demo|cover)/i.test(f.path)),
  ].filter((f, k, all) => PICTURE.test(f.path) && (f.size ?? 0) <= MAX_PICTURE && all.findIndex((x) => x.path === f.path) === k);
  const media: string[] = [];
  for (const p of pictures.slice(0, 6)) {
    onStep?.(`导入图片 ${p.path}`);
    const r = await fetch(raw(p.path));
    if (!r.ok) continue;
    media.push(await addMedia(`gh-${repo}-${p.path.split('/').pop()}`, new Uint8Array(await r.arrayBuffer())));
  }
  if (media.length) parts.push('## 已导入到 media/ 的图片（可以用作 image 图层，src 写 /media/<文件名>）', media.join('\n'));
  return { name: info.full_name, text: parts.filter(Boolean).join('\n\n'), media };
}
