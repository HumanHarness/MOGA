// The command line as `moga` reads it: --flag value, --flag=value or a bare --flag, and the words between. --help and -h
// take no value: `moga --help serve` asks about serve.
export type Flags = Record<string, string | true>;

export function readArgs(argv: string[]): { flags: Flags; words: string[] } {
  const flags: Flags = {};
  const words: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '--help' || a === '-h') flags.help = true;
    else if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split('=');
      flags[k!] = v !== undefined ? v : argv[i + 1] && !argv[i + 1]!.startsWith('--') ? argv[++i]! : true;
    } else words.push(a);
  }
  return { flags, words };
}
