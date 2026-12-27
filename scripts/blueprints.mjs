#!/usr/bin/env node
// Writes one Blueprint per site type from stack.json, and links.md with a link that opens each one in the browser.
//   node blueprints.mjs [stack.json] [--out=blueprints]
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { args, blueprintFor, playgroundLink, readStack } from './lib.mjs';

const a = args();
const stackPath = resolve(a._[0] || 'stack.json');
const out = resolve(a.out || 'blueprints');
const stack = readStack(stackPath);
mkdirSync(out, { recursive: true });
const links = [`# ${stack.name || 'WaaS'}: open each site type in the browser`, ''];
for (const type of Object.keys(stack.siteTypes)) {
    const blueprint = blueprintFor(stack, type);
    const file = `${out}/${type}.json`;
    writeFileSync(file, `${JSON.stringify(blueprint, null, 2)}\n`);
    links.push(`- [${type}](${playgroundLink(blueprint)})`);
    console.log(`${type}: ${file}`);
}
// Links for plugins from wordpress.org; a plugin from a private zip URL only installs if that server allows browsers to fetch it.
writeFileSync(`${out}/links.md`, `${links.join('\n')}\n`);
console.log(`Browser links: ${out}/links.md`);
