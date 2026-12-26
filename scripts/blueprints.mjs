#!/usr/bin/env node
// Writes one Blueprint per site type from stack.json.
//   node blueprints.mjs [stack.json] [--out=blueprints]
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { args, blueprintFor, readStack } from './lib.mjs';

const a = args();
const stackPath = resolve(a._[0] || 'stack.json');
const out = resolve(a.out || 'blueprints');
const stack = readStack(stackPath);
mkdirSync(out, { recursive: true });
for (const type of Object.keys(stack.siteTypes)) {
    const file = `${out}/${type}.json`;
    writeFileSync(file, `${JSON.stringify(blueprintFor(stack, type), null, 2)}\n`);
    console.log(`${type}: ${file}`);
}
