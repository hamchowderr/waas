#!/usr/bin/env node
// Compares every pinned version in stack.json with the newest release on wordpress.org.
//   node pins.mjs [stack.json] [--write]
// --write moves each pin to the newest release; run check.mjs afterwards before the new pins reach any site.
// With WORDFENCE_API_KEY set (a Wordfence Intelligence API key), it also lists the known security holes in each
// pinned version and in the version it would move to, from Wordfence's vulnerability feed.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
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

// Known security holes, from Wordfence Intelligence's scanner feed (downloaded once a day).
const holes = await vulnerabilities();
if (holes) {
    let open = 0;
    const checks = [['core', 'wordpress', stack.wordpress], ...entries.map(([kind, e]) => [kind, parseEntry(e).slug, parseEntry(e).version])];
    const seen = new Set();
    for (const [kind, slug, version] of checks) {
        if (!version || version === 'latest' || seen.has(`${slug}@${version}`)) continue;
        seen.add(`${slug}@${version}`);
        const found = holes.filter((h) => h.type === kind && h.slug === slug && h.affects(version));
        for (const h of found) {
            console.log(`SECURITY ${slug} ${version}: ${h.title}${h.cvss ? ` (CVSS ${h.cvss})` : ''}${h.patched ? `, fixed in ${h.patched}` : ', no fix yet'}`);
            open++;
        }
    }
    console.log(open ? `${open} known security holes in the pinned versions.` : 'No known security holes in the pinned versions.');
    if (open && !a.write) behind++;
} else if (!process.env.WORDFENCE_API_KEY) {
    console.log('Security check skipped: set WORDFENCE_API_KEY (a Wordfence Intelligence API key) to list known holes in each pin.');
}
process.exit(behind && !a.write ? 1 : 0);
if (a.write && behind) {
    if (stack.theme) stack.theme = bump.get(stack.theme) || stack.theme;
    if (stack.everySite) stack.everySite = stack.everySite.map((e) => bump.get(e) || e);
    for (const t of Object.keys(stack.siteTypes)) stack.siteTypes[t] = stack.siteTypes[t].map((e) => bump.get(e) || e);
    writeFileSync(stackPath, `${JSON.stringify(stack, null, 2)}\n`);
    console.log(`Updated ${stackPath}. Run check.mjs before these versions reach a site.`);
}

async function vulnerabilities() {
    const key = process.env.WORDFENCE_API_KEY;
    if (!key) return null;
    const dir = join(process.env.WAAS_TOOLS || join(homedir(), '.cache', 'waas-tools'));
    const file = join(dir, 'wordfence-scanner.json');
    if (!existsSync(file) || Date.now() - statSync(file).mtimeMs > 24 * 3600 * 1000) {
        const res = await fetch('https://www.wordfence.com/api/intelligence/v3/vulnerabilities/scanner', { headers: { Authorization: `Bearer ${key}` } });
        if (!res.ok) {
            console.log(`Security check failed: Wordfence answered ${res.status} ${(await res.text()).slice(0, 120)}`);
            return null;
        }
        mkdirSync(dir, { recursive: true });
        writeFileSync(file, await res.text());
    }
    const feed = JSON.parse(readFileSync(file, 'utf8'));
    const list = [];
    for (const v of Object.values(feed)) {
        for (const sw of v.software || []) {
            const ranges = Object.values(sw.affected_versions || {});
            list.push({
                type: sw.type, slug: sw.slug, title: v.title, cvss: v.cvss?.score, patched: (sw.patched_versions || [])[0],
                affects: (ver) => ranges.some((r) => inside(ver, r)),
            });
        }
    }
    return list;
}

function compare(x, y) {
    const p = (v) => String(v).split(/[.-]/).map((n) => parseInt(n, 10) || 0);
    const [a1, b1] = [p(x), p(y)];
    for (let i = 0; i < Math.max(a1.length, b1.length); i++) if ((a1[i] || 0) !== (b1[i] || 0)) return (a1[i] || 0) - (b1[i] || 0);
    return 0;
}

function inside(version, r) {
    const from = r.from_version === '*' || compare(version, r.from_version) > 0 || (r.from_inclusive && compare(version, r.from_version) === 0);
    const to = r.to_version === '*' || compare(version, r.to_version) < 0 || (r.to_inclusive && compare(version, r.to_version) === 0);
    return from && to;
}
