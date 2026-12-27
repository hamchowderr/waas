#!/usr/bin/env node
// SessionStart hook. In a folder with a WaaS profile it tells Claude what the stack is and how its last check went,
// so the person is never asked the same questions twice. The first time Claude Code opens after the plugin is
// installed, in a folder without one, it says the person hasn't been set up yet so Claude can offer the tour.
// Everything else stays silent.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const data = process.env.CLAUDE_PLUGIN_DATA;
const read = (f) => { try { return JSON.parse(readFileSync(join(dir, f), 'utf8')); } catch { return null; } };
const say = (context, message) => {
    const out = { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: context } };
    if (message) out.systemMessage = message;
    process.stdout.write(JSON.stringify(out));
    process.exit(0);
};

const profile = read('waas-profile.json');
const stack = read('stack.json');
if (profile || stack) {
    const lines = ['This folder holds a WaaS stack managed with the waas plugin (skill: waas).'];
    if (profile) lines.push(`Profile (waas-profile.json): ${JSON.stringify(profile)}`);
    if (stack) lines.push(`stack.json site types: ${Object.keys(stack.siteTypes || {}).join(', ') || 'none yet'}; WordPress ${stack.wordpress || 'latest'}.`);
    const report = read('waas-check/report.json');
    if (report) {
        const days = Math.floor((Date.now() - new Date(report.checkedAt).getTime()) / 86400000);
        const failed = (report.results || []).filter((r) => !r.ok).map((r) => r.type);
        lines.push(`Last check ${days === 0 ? 'today' : `${days} days ago`}: ${failed.length ? `failed for ${failed.join(', ')}` : 'every site type passed'}.`);
        if (existsSync(join(dir, 'stack.json')) && statSync(join(dir, 'stack.json')).mtimeMs > new Date(report.checkedAt).getTime()) {
            lines.push('stack.json changed after that check, so the new pins are unchecked.');
        }
    } else if (stack) {
        lines.push('The stack has never been checked in this folder.');
    }
    say(lines.join(' '));
}

// No stack here. Offer the tour once, the first time after install; after that the person asks for it (/waas:tour).
if (!data) process.exit(0);
const marker = join(data, 'tour-offered');
if (existsSync(marker)) process.exit(0);
mkdirSync(data, { recursive: true });
writeFileSync(marker, new Date().toISOString());
say(
    'The waas plugin (WordPress as a Service: one tested plugin stack per kind of site, checked on WordPress Playground before updates ship) was just installed and this person has not set it up. There is no waas-profile.json in this folder. If they mention WordPress or seem to be getting started, offer the short tour from the waas tour skill in one line.',
    'waas is installed. Type /waas:tour to see what it can do for your WordPress sites.',
);
