// Material a person brings for a film: documents to read (a PDF, a Word
// file, notes: import_file takes them in, ops/documents.ts), read a stretch at a time and let go, and what is said in
// footage and sound (transcribe, ./transcribe.ts). Part of the operation registry (DP6): ops/registry.ts lists these
// in OPERATIONS at their place.
import fs from 'node:fs';
import path from 'node:path';
import { rpcOperation, type Operation } from '../operation.ts';
import { forget } from '../organize.ts';
import { READ_MAX, readDocument, removeDocument } from '../documents.ts';
import { TRANSCRIPT_OPERATIONS } from './transcribe.ts';

export const MATERIAL_OPERATIONS: Operation[] = [
  {
    name: 'read_document',
    idempotent: true,
    fr: 'FR1',
    description: `Read a document the person brought (a PDF, Word file or notes: search kind document, or @ in their message) a stretch at a time: pages ("3", "3-5", "12-" to the end), the part under a heading of its outline, or q: the passages that hold every word, each with its page. Without any, from the start. Each page comes after a [p.N] line: cite what a film says from it as document:<name>#p<N> (in basis, and to the person as p.N). An answer stops at max characters (default ${READ_MAX}) and says where to read on. Read only what the work needs: the outline (lookup document:<name>) shows where things are.`,
    input: {
      type: 'object',
      required: ['name'],
      properties: {
        name: { type: 'string', description: 'The document (search kind document)' },
        pages: { type: 'string', description: 'A page or a stretch: "3", "3-5", "12-"' },
        heading: { type: 'string', description: 'Words of a heading in its outline: the part under it' },
        q: { type: 'string', description: 'Words every passage must hold' },
        max: { type: 'integer', minimum: 500, maximum: 40000, description: `Most characters (default ${READ_MAX})` },
      },
    },
    positional: ['name'],
    run: (ctx, i) => readDocument(ctx.project.dir, i.name, i),
  },
  {
    name: 'delete_document',
    destructive: true,
    fr: 'FR1',
    description: 'Let a document go: its file and the words taken out of it under documents/<name>/ are removed.',
    mutates: true,
    input: { type: 'object', required: ['name'], properties: { name: { type: 'string', description: 'The document (search kind document)' } } },
    positional: ['name'],
    run: (ctx, i) => {
      removeDocument(ctx.project.dir, i.name);
      forget(ctx.project, { kind: 'document', name: i.name });
      return { deleted: i.name };
    },
  },
  ...TRANSCRIPT_OPERATIONS,
];
