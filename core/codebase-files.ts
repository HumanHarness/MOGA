// Which files of a product's source folder MOGA reads (DP1.3): what was written, not what was installed or built. The
// kernel lists a linked folder by it (ops/codebases.ts), and the Studio in a browser copies only these out of the
// folder the person picks (studio/features/folder.ts).

/** Folders that hold what was built or installed, not what was written. */
const SKIP = new Set([
  'node_modules',
  '.git',
  '.hg',
  '.svn',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  '.turbo',
  '.cache',
  '.expo',
  'coverage',
  'Pods',
  'DerivedData',
  '.gradle',
  'target',
  '__pycache__',
  '.venv',
  'venv',
]);
const CODE = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.svelte', '.astro',
  '.css', '.scss', '.sass', '.less', '.styl',
  '.html', '.json', '.yaml', '.yml', '.toml',
  '.swift', '.kt', '.java', '.dart', '.py', '.go', '.rs', '.rb', '.php', '.cs', '.m', '.mm', '.h', '.c', '.cc', '.cpp',
  '.md', '.mdx', '.svg',
]); // prettier-ignore

/** Files past this many are not listed: a link is for a product's source, not a disk. */
export const MAX_FILES = 50_000;
/** A copy (from a browser) leaves out a file larger than this, which is generated or data, not source someone wrote. */
export const COPY_FILE_MAX = 1024 * 1024;
/** What a whole copy may take, in bytes. */
export const COPY_MAX = 64 * 1024 * 1024;

/** Whether a folder or file name is hidden: a dot in front, but for Storybook's, which holds how components look. */
export const hiddenName = (name: string) => name.startsWith('.') && name !== '.storybook';
/** Whether a folder of this name holds what was built or installed. */
export const builtFolder = (name: string) => SKIP.has(name);
/** Whether a file at this path (`/` between parts, relative to the codebase) is source, wherever it is listed from. */
export function sourcePath(rel: string): boolean {
  const parts = rel.split('/');
  const ext = /[^.]\.[^.]+$/.exec(parts.at(-1)!)?.[0].slice(1).toLowerCase() ?? '';
  return CODE.has(ext) && !parts.some(builtFolder);
}
