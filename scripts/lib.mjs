// Shared by blueprints.mjs, check.mjs and pins.mjs: reads stack.json and turns each site type into a Blueprint.
import { readFileSync } from 'node:fs';

export function readStack(path) {
    const stack = JSON.parse(readFileSync(path, 'utf8'));
    if (!stack.siteTypes || !Object.keys(stack.siteTypes).length) throw new Error(`${path} has no siteTypes`);
    return stack;
}

// "slug", "slug@1.2.3" (wordpress.org) or "https://.../plugin.zip".
export function parseEntry(entry) {
    if (/^https?:\/\//.test(entry)) return { url: entry };
    const [slug, version] = entry.split('@');
    return { slug, version };
}

const orgZip = (kind, { slug, version }) =>
    `https://downloads.wordpress.org/${kind}/${slug}${version ? `.${version}` : ''}.zip`;

function resource(kind, entry) {
    const e = parseEntry(entry);
    if (e.url) return { resource: 'url', url: e.url };
    // A pinned version comes from its own zip; an unpinned one from the directory's latest.
    if (e.version) return { resource: 'url', url: orgZip(kind, e) };
    return { resource: kind === 'plugin' ? 'wordpress.org/plugins' : 'wordpress.org/themes', slug: e.slug };
}

// Every plugin a site type gets: the ones every site gets, then its own, each once.
export function pluginsFor(stack, type) {
    if (!stack.siteTypes[type]) throw new Error(`No site type "${type}". Site types: ${Object.keys(stack.siteTypes).join(', ')}`);
    const seen = new Set();
    return [...(stack.everySite || []), ...stack.siteTypes[type]].filter((entry) => {
        const key = parseEntry(entry).slug || entry;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
}

export function blueprintFor(stack, type, extraSteps = []) {
    const steps = [];
    if (stack.theme) steps.push({ step: 'installTheme', themeData: resource('theme', stack.theme), options: { activate: true } });
    for (const entry of pluginsFor(stack, type)) {
        steps.push({ step: 'installPlugin', pluginData: resource('plugin', entry), options: { activate: true } });
    }
    steps.push(...extraSteps, { step: 'login' });
    return {
        $schema: 'https://playground.wordpress.net/blueprint-schema.json',
        meta: { title: `${stack.name || 'WaaS'}: ${type}`, author: stack.author || 'waas' },
        landingPage: '/wp-admin/',
        preferredVersions: { wp: stack.wordpress || 'latest', php: stack.php || '8.3' },
        steps,
    };
}

export function args(argv = process.argv.slice(2)) {
    const out = { _: [] };
    for (const a of argv) {
        const m = a.match(/^--([^=]+)(?:=(.*))?$/);
        if (m) out[m[1]] = m[2] ?? true;
        else out._.push(a);
    }
    return out;
}

// A link that opens the Blueprint on WordPress Playground in the browser: nothing to install, nothing on a server.
export function playgroundLink(blueprint) {
    return `https://playground.wordpress.net/#${encodeURIComponent(JSON.stringify(blueprint))}`;
}
