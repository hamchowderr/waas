#!/usr/bin/env node
// Boots each site type on WordPress Playground, signs in, opens the home page and every wp-admin screen in the
// admin menu, and reports PHP fatal errors, warnings and deprecations. Exits 1 when any site type has a fatal error.
//   node check.mjs [stack.json] [--type=website,store] [--out=waas-check] [--port=9500] [--strict]
// --strict also fails on warnings. --no-browser skips the browser checks (nags on every screen, a Lighthouse score
// for the home page). Needs Node 20.18+; downloads @wp-playground/cli with npx, and Playwright, Lighthouse and
// Chromium for the browser checks, on the first run.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { args, blueprintFor, parseEntry, pluginsFor, readStack } from './lib.mjs';
import { nagPass, speedPass } from './browser.mjs';
import { loadBrowserTools } from './tools.mjs';

const a = args();
const stackPath = resolve(a._[0] || 'stack.json');
const stack = readStack(stackPath);
const types = a.type ? String(a.type).split(',') : Object.keys(stack.siteTypes);
const out = resolve(a.out || 'waas-check');
const basePort = Number(a.port || 9500);
mkdirSync(out, { recursive: true });
const tools = a['no-browser'] ? null : await loadBrowserTools();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const decode = (s) => s.replace(/&amp;/g, '&').replace(/&#0?38;/g, '&');
const errorOnPage = (html) => (html.match(/There has been a critical error[^<]*|Fatal error<\/b>:[^<]*<b>[^<]*|Parse error<\/b>:[^<]*/i) || [])[0];

// A tiny cookie jar: enough for wp-login.php and wp-admin.
function jar() {
    const cookies = new Map();
    return {
        take(res) { for (const c of res.headers.getSetCookie?.() || []) { const [pair] = c.split(';'); const i = pair.indexOf('='); cookies.set(pair.slice(0, i), pair.slice(i + 1)); } },
        header() { return [...cookies].map(([k, v]) => `${k}=${v}`).join('; '); },
    };
}

async function get(url, cookies, init = {}) {
    // Follow redirects by hand so cookies set on the way are kept.
    let res;
    for (let hop = 0; hop < 6; hop++) {
        res = await fetch(url, { ...init, redirect: 'manual', headers: { ...(init.headers || {}), cookie: cookies.header() }, signal: AbortSignal.timeout(120000) });
        cookies.take(res);
        const next = res.headers.get('location');
        if (!next || res.status < 300 || res.status > 399) break;
        url = new URL(next, url).href;
        init = {};
    }
    return { status: res.status, url, html: await res.text() };
}

// The PHP log: one entry per distinct message, with how often it came up.
function readLog(file) {
    if (!existsSync(file)) return [];
    const seen = new Map();
    for (const line of readFileSync(file, 'utf8').split('\n')) {
        const m = line.match(/^\[[^\]]+\]\s+PHP\s+(Fatal error|Parse error|Warning|Deprecated|Notice):\s+(.*)$/);
        if (!m) continue;
        const key = `${m[1]}: ${m[2].replace(/\s+/g, ' ').slice(0, 400)}`;
        seen.set(key, { level: m[1], message: m[2].slice(0, 400), count: (seen.get(key)?.count || 0) + 1 });
    }
    return [...seen.values()];
}

async function checkType(type, port) {
    const work = mkdtempSync(join(tmpdir(), `waas-${type}-`));
    const logs = join(work, 'logs');
    mkdirSync(logs);
    const blueprint = blueprintFor(stack, type, [
        { step: 'defineWpConfigConsts', consts: { WP_DEBUG: true, WP_DEBUG_LOG: '/waas-logs/debug.log', WP_DEBUG_DISPLAY: false } },
    ]);
    const bpFile = join(work, 'blueprint.json');
    writeFileSync(bpFile, JSON.stringify(blueprint));
    const result = { type, plugins: pluginsFor(stack, type), pages: [], log: [] };
    const started = Date.now();
    // --mount-dir takes the two paths apart, so a Windows drive letter's colon isn't read as the separator.
    // On Windows npx is npx.cmd, which Node only starts through a shell.
    const win = process.platform === 'win32';
    const cliArgs = ['-y', '@wp-playground/cli@latest', 'server', `--port=${port}`, `--blueprint=${bpFile}`, '--mount-dir', logs, '/waas-logs', `--wp=${stack.wordpress || 'latest'}`, `--php=${stack.php || '8.3'}`];
    const cli = spawn('npx', win ? cliArgs.map((x) => `"${x}"`) : cliArgs, { stdio: ['ignore', 'pipe', 'pipe'], detached: !win, shell: win, windowsHide: true });
    let output = '';
    cli.stdout.on('data', (d) => { output += d; });
    cli.stderr.on('data', (d) => { output += d; });
    const base = `http://127.0.0.1:${port}`;
    try {
        // Wait for the site, or for the Blueprint to fail.
        for (let i = 0; ; i++) {
            if (cli.exitCode !== null) throw new Error(`Playground stopped while setting up:\n${output.slice(-2000)}`);
            if (i > 600) throw new Error('Playground did not start within 10 minutes');
            try { if ((await fetch(`${base}/wp-login.php`, { signal: AbortSignal.timeout(5000) })).ok) break; } catch { /* not up yet */ }
            await sleep(1000);
        }
        result.setupSeconds = Math.round((Date.now() - started) / 1000);
        const cookies = jar();
        await get(`${base}/wp-login.php`, cookies);
        const body = new URLSearchParams({ log: 'admin', pwd: 'password', 'wp-submit': 'Log In', testcookie: '1', redirect_to: `${base}/wp-admin/` });
        await get(`${base}/wp-login.php`, cookies, { method: 'POST', body, headers: { 'content-type': 'application/x-www-form-urlencoded' } });
        // Plugins finish their own setup over the first wp-admin visits (a setup wizard may catch the first one, and
        // some menus only appear after it), so the Dashboard is opened until its menu stops growing.
        const menuLinks = (html) => {
            const start = html.search(/id=["']adminmenu["']/);
            if (start < 0) return [];
            const end = html.indexOf('id="wpbody"', start);
            return [...html.slice(start, end > start ? end : undefined).matchAll(/<a\s[^>]*href=["']([^"']+)["']/g)].map((m) => decode(m[1]));
        };
        const hrefs = new Set();
        let landed = '';
        for (let i = 0, stable = 0; i < 15 && (i < 6 || stable < 3); i++) {
            if (i) await sleep(2000);
            const dash = await get(`${base}/wp-admin/index.php`, cookies);
            landed = dash.url;
            const before = hrefs.size;
            for (const h of menuLinks(dash.html)) hrefs.add(h);
            stable = hrefs.size && hrefs.size === before ? stable + 1 : 0;
        }
        if (!hrefs.size) throw new Error(`Could not open the wp-admin Dashboard (landed on ${landed})`);
        const urls = [...new Set([...hrefs].map((h) => new URL(h, `${base}/wp-admin/`).href.split('#')[0]))].filter((u) => u.startsWith(`${base}/wp-admin/`));
        for (const url of [`${base}/`, ...urls]) {
            const page = await get(url, cookies).catch((e) => ({ status: 0, url, html: '', error: String(e).slice(0, 200) }));
            const error = page.error || errorOnPage(page.html);
            result.pages.push({ path: url.replace(base, '') || '/', status: page.status, ...(page.url !== url ? { landed: page.url.replace(base, '') } : {}), ...(error ? { error: error.replace(/<[^>]+>/g, '').slice(0, 300) } : {}) });
        }
        result.log = readLog(join(logs, 'debug.log'));
        if (tools) {
            // The plugins' names as WordPress shows them, to tell whose nag is whose.
            const list = (await get(`${base}/wp-admin/plugins.php`, cookies)).html;
            const names = Object.fromEntries([...list.matchAll(/data-slug="([^"]+)"[\s\S]*?<strong>([^<]+)<\/strong>/g)].map((m) => [m[1], m[2].trim()]));
            const plugins = result.plugins.map((e) => parseEntry(e).slug || e.split('/').pop().replace(/(\.\d[\w.-]*)?\.zip$/, '')).map((slug) => ({
                slug, name: names[slug], prefixes: [slug, slug.replace(/-/g, '_'), ...(slug.split('-')[0].length > 4 ? [slug.split('-')[0]] : [])],
            }));
            result.nags = await nagPass(tools.chromium, base, urls, plugins);
            result.speed = await speedPass(tools.chromium, tools.lighthouse, `${base}/`, port + 1000).catch((e) => ({ error: String(e.message || e).slice(0, 200) }));
        }
    } catch (e) {
        result.failed = String(e.message || e);
    } finally {
        if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(cli.pid), '/T', '/F'], { stdio: 'ignore' });
        else try { process.kill(-cli.pid, 'SIGTERM'); } catch { /* already gone */ }
    }
    const fatal = result.log.filter((l) => /Fatal|Parse/.test(l.level)).length;
    const broken = result.pages.filter((p) => p.error || p.status >= 500).length;
    const warnings = result.log.filter((l) => !/Fatal|Parse/.test(l.level)).length;
    result.ok = !result.failed && fatal === 0 && broken === 0 && (!a.strict || warnings === 0);
    result.summary = result.failed
        ? `FAIL ${type}: ${result.failed.split('\n')[0]}`
        : `${result.ok ? 'ok  ' : 'FAIL'} ${type}: home page + ${result.pages.length - 1} wp-admin screens, ${broken} broken, ${fatal} fatal errors and ${warnings} warnings/deprecations in the PHP log (${result.plugins.length} plugins, set up in ${result.setupSeconds}s)`;
    if (result.nags) result.summary += `\n     nags: ${result.nags.total} (${Object.entries(result.nags.byPlugin).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'})`;
    if (result.speed) result.summary += `\n     home page speed: ${result.speed.error ? `not measured (${result.speed.error})` : `${result.speed.score}/100, LCP ${result.speed.lcp}, blocking ${result.speed.tbt}, ${result.speed.weight}, ${result.speed.scripts} scripts, ${result.speed.styles} stylesheets`}`;
    return result;
}

const results = [];
for (const [i, type] of types.entries()) {
    console.log(`Checking ${type}...`);
    const r = await checkType(type, basePort + i);
    console.log(r.summary);
    results.push(r);
}
writeFileSync(join(out, 'report.json'), `${JSON.stringify({ stack: stackPath, checkedAt: new Date().toISOString(), results }, null, 2)}\n`);
const md = ['# WaaS check', '', `Stack: \`${stackPath}\`, WordPress ${stack.wordpress || 'latest'}, PHP ${stack.php || '8.3'}`, ''];
for (const r of results) {
    md.push(`## ${r.type}: ${r.ok ? 'passed' : 'failed'}`, '', r.summary, '');
    for (const p of r.pages.filter((p) => p.error || p.status >= 400)) md.push(`- \`${p.path}\` ${p.status}${p.error ? `: ${p.error}` : ''}`);
    for (const l of r.log) md.push(`- ${l.level} (x${l.count}): ${l.message}`);
    if (r.nags?.list.length) {
        md.push('', `### Nags: ${r.nags.total}`, '', '| Plugin | Kind | Text | Screens |', '|---|---|---|---|');
        for (const n of r.nags.list) md.push(`| ${n.plugin} | ${n.kind} | ${n.text.replace(/\|/g, '/')} | ${n.screens} |`);
    }
    if (r.nags?.jsErrors.length) {
        md.push('', '### JavaScript errors', '');
        for (const e of r.nags.jsErrors) md.push(`- \`${e.url}\`: ${e.message}`);
    }
    if (r.speed && !r.speed.error) {
        md.push('', '### Home page speed (Lighthouse, mobile, on Playground)', '', `${r.speed.score}/100. Largest paint ${r.speed.lcp}, blocking time ${r.speed.tbt}, page weight ${r.speed.weight}, ${r.speed.scripts} scripts, ${r.speed.styles} stylesheets.`);
        md.push('', 'What each part adds to the home page:', '', '| From | Files | Scripts | KB |', '|---|---|---|---|');
        for (const o of r.speed.byOwner) md.push(`| ${o.owner} | ${o.files} | ${o.scripts} | ${o.kb} |`);
        if (r.speed.reasons.length) {
            md.push('', 'What costs the score, biggest first:', '');
            for (const x of r.speed.reasons) md.push(`- **${x.title}**${x.display ? ` (${x.display})` : ''}${x.savings ? `, could save ${x.savings}` : ''}${x.files.length ? `: ${x.files.map((f) => `\`${f}\``).join(', ')}` : ''}`);
        }
    }
    md.push('');
}
writeFileSync(join(out, 'report.md'), md.join('\n'));
console.log(`Report: ${join(out, 'report.md')}`);
process.exit(results.every((r) => r.ok) ? 0 : 1);
