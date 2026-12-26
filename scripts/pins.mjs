#!/usr/bin/env node
// Compares every pinned version in stack.json with the newest release on wordpress.org.
//   node pins.mjs [stack.json] [--write]
// --write moves each pin to the newest release; run check.mjs afterwards before the new pins reach any site.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { args, parseEntry, readStack } from './lib.mjs';

const a = args();
const stackPath = resolve(a._[0] || 'stack.json');
const stack = readStack(stackPath);

async function latest(kind, slug) {
    const url = kind === 'core'
        ? 'https://api.wordpress.org/core/version-check/1.7/'
        : `https://api.wordpress.org/${kind}s/info/1.2/?action=${kind}_information&request[slug]=${encodeURIComponent(slug)}`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = await res.json();
    return kind === 'core' ? data.offers?.[0]?.version : data.version || null;
}

let behind = 0;
const bump = new Map();
const core = await latest('core');
if (stack.wordpress && stack.wordpress !== 'latest' && core && stack.wordpress !== core) {
    console.log(`WordPress: ${stack.wordpress} -> ${core}`);
    behind++;
    if (a.write) stack.wordpress = core;
}
const entries = [['theme', stack.theme], ...[...(stack.everySite || []), ...Object.values(stack.siteTypes).flat()].map((e) => ['plugin', e])];
for (const [kind, entry] of entries) {
    if (!entry || bump.has(entry)) continue;
    const { slug, version, url } = parseEntry(entry);
    if (url || !version) continue;
    const now = await latest(kind, slug);
    bump.set(entry, now && now !== version ? `${slug}@${now}` : entry);
    if (now && now !== version) { console.log(`${slug}: ${version} -> ${now}`); behind++; }
}
if (!behind) console.log('Every pin is on the newest release.');
if (a.write && behind) {
    if (stack.theme) stack.theme = bump.get(stack.theme) || stack.theme;
    if (stack.everySite) stack.everySite = stack.everySite.map((e) => bump.get(e) || e);
    for (const t of Object.keys(stack.siteTypes)) stack.siteTypes[t] = stack.siteTypes[t].map((e) => bump.get(e) || e);
    writeFileSync(stackPath, `${JSON.stringify(stack, null, 2)}\n`);
    console.log(`Updated ${stackPath}. Run check.mjs before these versions reach a site.`);
}
process.exit(behind && !a.write ? 1 : 0);
