// Loads Playwright and Lighthouse for the browser checks (nags and speed). Uses copies already installed for Node,
// otherwise installs them once into the tools folder (CACHE) and downloads Chromium with Playwright.
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// Where the browser tools go: WAAS_TOOLS if set, else ~/.cache/waas-tools, else (when a sandbox such as Codex's
// only lets the agent write in the folder it works in) .waas-tools in that folder.
export const CACHE = process.env.WAAS_TOOLS || [join(homedir(), '.cache', 'waas-tools'), join(process.cwd(), '.waas-tools')].find(writable) || join(process.cwd(), '.waas-tools');

function writable(dir) {
    try {
        mkdirSync(dir, { recursive: true });
        const probe = join(dir, '.write-test');
        writeFileSync(probe, '');
        rmSync(probe);
        return true;
    } catch {
        return false;
    }
}

function resolveFrom(base, name) {
    try { return createRequire(base).resolve(name); } catch { return null; }
}

function find(name) {
    return resolveFrom(join(CACHE, 'package.json'), name) || resolveFrom(import.meta.url, name) || resolveFrom(join(process.cwd(), 'package.json'), name);
}

function install(packages) {
    mkdirSync(CACHE, { recursive: true });
    if (!existsSync(join(CACHE, 'package.json'))) writeFileSync(join(CACHE, 'package.json'), '{"private":true}\n');
    console.log(`Installing ${packages.join(' and ')} into ${CACHE} (once)...`);
    execSync(`npm install --no-audit --no-fund ${packages.map((p) => `${p}@latest`).join(' ')}`, { cwd: CACHE, stdio: 'inherit' });
}

export async function loadBrowserTools() {
    const missing = ['playwright', 'lighthouse'].filter((n) => !find(n));
    if (missing.length) install(missing);
    const playwrightPath = find('playwright');
    const { chromium } = createRequire(playwrightPath)(playwrightPath);
    if (!existsSync(chromium.executablePath())) {
        console.log('Downloading Chromium for Playwright (once)...');
        execSync(`node "${join(playwrightPath, '..', 'cli.js')}" install chromium`, { stdio: 'inherit' });
    }
    const lighthouse = (await import(pathToFileURL(find('lighthouse')).href)).default;
    return { chromium, lighthouse };
}
