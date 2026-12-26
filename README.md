# waas

Run WordPress as a Service with an AI agent.

In WordPress as a Service (WaaS), one operator picks the plugins for each kind of site, tests them together, pins the versions and updates every site from the top. This plugin gives Claude Code (and other agents that read skills) what it needs to do that work:

- **WordPress's official agent skills**, from [WordPress/agent-skills](https://github.com/WordPress/agent-skills) at commit `e6d9f2b6`: `wp-playground`, `blueprint`, `wp-block-themes`, `wp-patterns`, `wp-plugin-development`, `wp-abilities-api`, `wp-wpcli-and-ops`, `wp-performance` and the rest, 20 in all.
- **One stack file.** `stack.json` lists the theme, the plugins every site gets, and each kind of site (website, store, events, anything you sell) with its own plugins, each pinned to a version. Use any plugins you like, from wordpress.org or a zip URL.
- **One Blueprint per site type**, made from that file, to open any kind of site on WordPress Playground in seconds.
- **A check before every update.** Each site type boots on Playground with only its own plugins, signs in, opens the home page and every screen in the wp-admin menu, and reads the PHP error log. A fatal error on any screen fails that site type.
- **Pins kept current.** One command lists every plugin, theme and WordPress version behind its newest release, and moves them when you're ready, so you run the check before anything reaches a site.

Everything runs on WordPress Playground (WebAssembly, SQLite), so nothing needs a server and nothing touches a live site.

## Install

In Claude Code:

```
/plugin marketplace add hamchowderr/waas
/plugin install waas@waas
```

Then ask Claude to "set up my WaaS stack" or "check my stack". The `waas` skill walks through it.

You need Node.js 20.18 or newer.

## Use it without an agent

```bash
cp stack.example.json stack.json                    # then edit your site types and plugins
node scripts/blueprints.mjs stack.json              # blueprints/<site type>.json
node scripts/check.mjs stack.json                   # waas-check/report.md, exit 1 on a fatal error
node scripts/pins.mjs stack.json                    # pins behind the newest release
node scripts/pins.mjs stack.json --write            # move them, then run check.mjs again
```

`check.mjs` takes `--type=store` to check one site type and `--strict` to fail on warnings and deprecations too.

## stack.json

```json
{
  "name": "My WaaS",
  "wordpress": "7.2",
  "php": "8.3",
  "theme": "twentytwentyfive@1.5",
  "everySite": ["wordpress-seo@29.1", "wp-mail-smtp@4.11.0"],
  "siteTypes": {
    "website": ["contact-form-7@6.2.6"],
    "store": ["contact-form-7@6.2.6", "woocommerce@11.4.1"],
    "events": ["contact-form-7@6.2.6", "the-events-calendar@6.18.7.1"]
  }
}
```

Each plugin or theme is `slug@version` from wordpress.org, a bare `slug` for the newest release, or the URL of a zip.

## Run the check in CI

`.github/workflows/check.yml` in this repository runs the check on the example stack. Copy it next to your own `stack.json` to check every pull request that changes a pin.

## Licence

GPL-2.0-or-later, because it ships WordPress's agent skills. `scripts/sync-wp-skills.sh` refreshes them; a weekly workflow opens a pull request when they change.
