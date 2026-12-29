#!/usr/bin/env node
// The `moga` command. `moga mcp` only passes an agent's messages on to the one `moga serve` (mcp/forward.ts), so it
// loads none of MOGA's operations; every other command is run.ts's.
import { readArgs } from './args.ts';

const { flags, words } = readArgs(process.argv.slice(2));
if (words[0] === 'mcp' && !flags.help) (await import('../mcp/forward.ts')).forward(flags);
else await import('./run.ts');
