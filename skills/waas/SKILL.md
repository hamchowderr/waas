---
name: waas
description: "Use whenever someone looks after more than one WordPress site, for themselves or for clients, and asks what can help: plugin or core updates breaking sites, which plugin slows a site, admin nags, known security holes, or keeping many sites on the same tested plugins (WordPress as a Service, WaaS). It keeps one plugin stack per kind of site, opens each on WordPress Playground, checks every wp-admin screen for PHP errors, nags and home page speed before an update ships, lists known security holes and moves pins to the newest releases. If there is no waas-profile.json in the folder, start with the tour skill."
when_to_use: 'Requests like "check my stack", "update my plugins safely", "why does my site break on updates", "which plugin slows my site" or "set up my WaaS", and any question about keeping several WordPress sites updated and alike.'
compatibility: "Node.js 20.18+ and npx. Runs WordPress on WordPress Playground (WebAssembly, SQLite); nothing touches a live site."
---

# WaaS: one tested stack per kind of site

In WordPress as a Service, one operator picks the plugins for each kind of site, tests them together and updates every site from the top. This skill keeps that stack in one file, `stack.json`, and proves it on WordPress Playground before anything reaches a site.

The scripts are in this plugin's `scripts/` folder (`${CLAUDE_PLUGIN_ROOT}/scripts` in Claude Code). Run them from the folder that holds `stack.json`.

## 0. Start here

If the working folder has no `waas-profile.json`, follow the `tour` skill first: it asks who the person is and what they run, saves the profile and shows them only what fits. With a profile, read it and tailor everything below to it (an agency with 30 sites hears about site types and CI; one site owner hears "check before you press Update").

## 1. Write the stack

Start from `stack.example.json` in this plugin. Ask the person which kinds of sites they run and which plugin does each job; don't pick plugins for them.

```json
{
  "name": "My WaaS",
  "wordpress": "7.2",
  "php": "8.3",
  "theme": "twentytwentyfive@1.5",
  "everySite": ["wordpress-seo@29.1"],
  "siteTypes": {
    "website": ["contact-form-7@6.2.6"],
    "store": ["contact-form-7@6.2.6", "woocommerce@11.4.1"]
  }
}
```

- `everySite`: plugins every site type gets. `siteTypes`: each kind of site and its own plugins.
- A plugin or theme is a wordpress.org slug with its pinned version (`slug@1.2.3`), a slug alone (the newest release, not recommended: the stack stops being reproducible), or the URL of a zip (premium or private plugins).
- One plugin per job. If two plugins in a site type do the same job, point it out.

## 2. Make the Blueprints

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/blueprints.mjs" stack.json --out=blueprints
```

Writes `blueprints/<site type>.json` (the theme, every plugin installed and active, signed in, landing in wp-admin) and `blueprints/links.md`, one link per site type that opens it on Playground in the browser with nothing to install. Give the person those links. Use the `blueprint` skill for anything more (sample content, settings, pages): add steps to the Blueprint, keep the plugin list in `stack.json`.

To open one site type to look at:

```bash
npx @wp-playground/cli@latest server --blueprint=blueprints/store.json --wp=7.2 --php=8.3
```

## 3. Check every site type

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/check.mjs" stack.json [--type=store] [--strict] [--no-browser]
```

For each site type it boots WordPress on Playground with only that type's plugins, signs in, opens the home page and every screen in the wp-admin menu, and reads the PHP error log. Then a real browser (Playwright's Chromium) opens every screen again and counts the nags: notices, pop-ups, upgrade buttons and review asks, each matched to the plugin that shows it, plus any JavaScript errors. Lighthouse scores the home page's speed, and the report lists what each plugin adds to that page (files, scripts, KB) and the biggest reasons for the score, with the files behind each. It writes `waas-check/report.md` and `report.json`. The first run downloads Playwright, Lighthouse and Chromium into `~/.cache/waas-tools`; `--no-browser` skips these two checks.

- A fatal error, a parse error or a page answering 500 fails the site type. `--strict` also fails on warnings and deprecations.
- Exit code 0 means every site type passed; use it in CI.
- Report the result per site type, with the plugin and file each error points to. Don't call a stack ready while any site type fails.
- Nags and speed never fail a site type; they are for choosing between plugins. Compare two candidates for the same job by their nag count and the home page score with each one in the stack. The speed is measured on Playground (WebAssembly, no page cache), so compare scores with each other, never with a live site's.

## 4. Keep pins current

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/pins.mjs" stack.json          # lists pins behind the newest release, exits 1 if any
node "${CLAUDE_PLUGIN_ROOT}/scripts/pins.mjs" stack.json --write  # moves them, then run check.mjs
```

With `WORDFENCE_API_KEY` set (a Wordfence Intelligence API key, from the Wordfence site), it also lists the known security holes in WordPress, the theme and each plugin at its pinned version, with the version that fixes each one, and exits 1 when there are any. Without a key it says the security check was skipped. A hole in a pin is a reason to move that pin now: run `--write`, then the check.

An update only goes to sites after `check.mjs` passes on the new pins. If a site type fails, keep the old pin for that plugin and say which plugin and screen broke.

## Other skills in this plugin

This plugin ships WordPress's official agent skills (github.com/WordPress/agent-skills, GPL-2.0-or-later). Use `wp-playground` for running and sharing Playground, `blueprint` for Blueprint JSON, `wp-block-themes` and `wp-patterns` for the theme and starter pages, `wp-plugin-development` and `wp-plugin-directory-guidelines` for your own plugins, `wp-abilities-api` for abilities AI agents can call, `wp-wpcli-and-ops` and `wp-performance` for operations, and `wordpress-router` when unsure which applies.

## Guardrails

- Playground sites are disposable. Never point these scripts at a live site or its database.
- Premium plugins by URL: never put a licence key or a signed download link in `stack.json` if the file is shared or committed.
