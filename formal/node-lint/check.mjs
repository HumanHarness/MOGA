// Model-checks formal/node-lint/NodeLint.tla (a layer's graph of nodes under the Studio's writes: engine/format/src/format.rs
// lint, docs/decisions/nodes.md sections 6 to 8) with TLC, once per config, and compares each result with what the
// config is expected to give (EXPECT below); formal/tlc.mjs runs it.
import path from 'node:path';
import { check } from '../tlc.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);

const EXPECT = {
  // three nodes added, deleted, wired, unwired and taken in and out of Draw's list in any order: every reference names
  // a node (N1), nothing loops and every input is above what takes it (N2), every port holds its type and count (N3),
  // and no node is left undrawn but by the person's own choice (N5)
  NodeLint: 'pass',
  // a text (a Vector) taken into a Union
  NoTypeGuard: 'N3 violated',
  // two unions wired into each other
  NoCycleGuard: 'N2 violated',
  // a union's only input deleted or cut
  NoArityGuard: 'N3 violated',
  // a node wired into one written above it, the order left as it was
  NoOrderMove: 'N2 violated',
  // a node added and not put in Draw's list: not drawn, and nobody chose that
  NoWireOnAdd: 'N5 violated',
  // a union deleted, the shapes it took left out of Draw's list
  NoReturnInputs: 'N5 violated',
};

check(here, 'NodeLint', EXPECT);
