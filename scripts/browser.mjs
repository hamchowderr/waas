// The browser checks for one running site type: nags on every wp-admin screen, and a Lighthouse score for the home page.
const NAG_JS = () => {
    const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && s.opacity !== '0'; };
    const txt = (el) => el.innerText.trim().replace(/\s+/g, ' ').slice(0, 160);
    const html = (el) => el.outerHTML.slice(0, 3000).toLowerCase();
    const out = [];
    // Notices and banners across the top of the screen (the outermost one only). Class names are matched whole, so a
    // table column ("manage-column") or a list row isn't taken for a nag.
    const nagClass = (el) => [...el.classList].some((c) => /^(notice|update-nag|error|updated)$|(^|[-_])(notice|nag|banner|promo|upsell)([-_]|$)/i.test(c));
    const parentNag = (el) => { for (let p = el.parentElement; p && p.id !== 'wpbody-content'; p = p.parentElement) if (nagClass(p)) return true; return false; };
    for (const el of document.querySelectorAll('#wpbody-content [class]')) {
        if (!nagClass(el) || /^(TH|TD|TR|LI|INPUT|LABEL|OPTION)$/.test(el.tagName) || !vis(el) || parentNag(el)) continue;
        if (el.matches('#message, .settings-error') && /saved|updated/i.test(el.innerText)) continue;
        if (txt(el).length >= 20) out.push({ kind: 'notice', text: txt(el), html: html(el) });
    }
    // Pop-ups: anything fixed over the screen that isn't WordPress's own menu or toolbar.
    for (const el of document.querySelectorAll('body *')) {
        // WordPress's own editors (block, site and customizer) are full-screen on purpose.
        if (el.closest('#adminmenuwrap, #wpadminbar, .interface-interface-skeleton, .edit-site, .block-editor, .wp-full-overlay, .components-popover')) continue;
        const s = getComputedStyle(el);
        if (s.position !== 'fixed') continue;
        const r = el.getBoundingClientRect();
        if (vis(el) && r.width > 250 && r.height > 120 && txt(el)) out.push({ kind: 'pop-up', text: txt(el), html: html(el) });
    }
    // Upsells and review asks inside the screen.
    for (const el of document.querySelectorAll('#wpbody-content a, #wpbody-content button')) {
        // A button inside a notice already counted is part of that notice.
        if (nagClass(el) || parentNag(el)) continue;
        if (vis(el) && /\b(go pro|get pro|upgrade|unlock|premium|buy now|pricing|rate us|leave a review|★★★★★)\b/i.test(el.innerText) && txt(el).length < 80) {
            out.push({ kind: 'upsell', text: txt(el), html: html(el) + (el.href || '').toLowerCase() });
        }
    }
    // Whose screen this is: the open top-level menu item.
    const top = document.querySelector('#adminmenu li.wp-has-current-submenu > a, #adminmenu li.current > a, #adminmenu li.wp-menu-open > a');
    const menu = top ? (top.querySelector('.wp-menu-name')?.innerText || top.innerText).trim() : '';
    return out.map((n) => ({ ...n, menu, menuHref: top ? top.getAttribute('href') || '' : '' }));
};

// Which plugin a nag belongs to: its slug or name in the element, else the plugin whose screen it is on.
function owner(nag, url, plugins) {
    const named = (p) => p.name && (nag.html.includes(p.name.toLowerCase()) || nag.text.toLowerCase().includes(p.name.toLowerCase()));
    for (const p of plugins) if (nag.html.includes(p.slug) || named(p)) return p.slug;
    // Else the plugin whose menu the screen is under ("Yoast SEO", "Contact"...).
    const menu = nag.menu.toLowerCase().replace(/\s*\d+$/, '');
    for (const p of plugins) {
        const name = (p.name || '').toLowerCase();
        if (menu && name && (name.startsWith(menu) || menu.startsWith(name) || (menu.split(' ')[0].length > 3 && name.split(' ')[0] === menu.split(' ')[0]))) return p.slug;
        if (nag.menuHref.toLowerCase().includes(p.slug)) return p.slug;
    }
    const screen = decodeURIComponent(url).toLowerCase();
    for (const p of plugins) if (screen.includes(p.slug) || p.prefixes.some((x) => screen.includes(`page=${x}`) || screen.includes(`post_type=${x}`))) return p.slug;
    return 'WordPress or not matched';
}

export async function nagPass(chromium, base, urls, plugins) {
    const browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
    const jsErrors = [];
    page.on('pageerror', (e) => jsErrors.push({ url: page.url().replace(base, ''), message: String(e.message || e).slice(0, 200) }));
    try {
        await page.goto(`${base}/wp-login.php`);
        await page.fill('#user_login', 'admin');
        await page.fill('#user_pass', 'password');
        await Promise.all([page.waitForLoadState('load'), page.click('#wp-submit')]);
        const nags = [];
        for (const url of urls) {
            try {
                await page.goto(url, { waitUntil: 'load', timeout: 60000 });
                await page.waitForTimeout(1500);
                for (const n of await page.evaluate(NAG_JS)) nags.push({ screen: url.replace(base, ''), kind: n.kind, text: n.text, plugin: owner(n, url, plugins) });
            } catch { /* the PHP check reports screens that don't load */ }
        }
        // One line per distinct nag, with the screens it shows on.
        const distinct = new Map();
        for (const n of nags) {
            const key = `${n.plugin}|${n.kind}|${n.text}`;
            const d = distinct.get(key) || { plugin: n.plugin, kind: n.kind, text: n.text, screens: 0 };
            d.screens++;
            distinct.set(key, d);
        }
        const list = [...distinct.values()].sort((x, y) => x.plugin.localeCompare(y.plugin) || y.screens - x.screens);
        const byPlugin = {};
        for (const d of list) byPlugin[d.plugin] = (byPlugin[d.plugin] || 0) + 1;
        return { total: list.length, byPlugin, list, jsErrors: dedupe(jsErrors) };
    } finally {
        await browser.close();
    }
}

function dedupe(errors) {
    const seen = new Map();
    for (const e of errors) if (!seen.has(e.message)) seen.set(e.message, e);
    return [...seen.values()];
}

export async function speedPass(chromium, lighthouse, url, port) {
    const browser = await chromium.launch({ args: [`--remote-debugging-port=${port}`] });
    try {
        const run = await lighthouse(url, { port, output: 'json', logLevel: 'error', onlyCategories: ['performance'] });
        const lhr = run.lhr;
        const audit = (id) => lhr.audits[id];
        const requests = audit('network-requests')?.details?.items || [];
        return {
            score: Math.round((lhr.categories.performance.score || 0) * 100),
            lcp: audit('largest-contentful-paint')?.displayValue,
            tbt: audit('total-blocking-time')?.displayValue,
            weight: audit('total-byte-weight')?.displayValue,
            scripts: requests.filter((r) => r.resourceType === 'Script').length,
            styles: requests.filter((r) => r.resourceType === 'Stylesheet').length,
        };
    } finally {
        await browser.close();
    }
}
