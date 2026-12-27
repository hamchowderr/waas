---
name: tour
description: "Start here for any question about looking after or updating WordPress sites. Shows someone what the waas plugin can do for their WordPress sites and sets it up for them. Use when they call the tour ($tour in Codex, /waas:tour in Claude Code), have just installed waas, ask what it can do, or ask any question about running or updating WordPress sites (for example \"updates keep breaking my client sites, what can you do?\") in a folder with no waas-profile.json."
when_to_use: 'First run, "what can this do", "help me manage my WordPress sites", "set up my WaaS", or any WordPress site-management question in a folder without waas-profile.json.'
argument-hint: "[nothing, or what you want to do]"
---

# The waas tour

Goal: in a few minutes the person knows what this plugin does **for them**, and leaves with something they can see: their own kinds of site running on WordPress Playground. Keep it a conversation, not a manual.

## 1. Check for a profile first

Look for `waas-profile.json` in the working folder. If it exists, the person is already set up: greet them by what they run ("your 3 site types, last checked ...") and skip to step 4. Never ask the questions again; update the file when an answer changes.

## 2. Ask four questions

Ask with your question tool (AskUserQuestion in Claude Code) when you have one, otherwise in one short message. One question at a time if they seem new to this.

1. **Who are you?** Freelancer or agency running client sites / developer / business running its own site / building sites with AI / host or platform / something else.
2. **How many WordPress sites, and what kinds?** For example 12 brochure sites, 3 shops, 1 membership site.
3. **What goes wrong today?** Updates breaking sites, slow sites, plugin nags and upsells, security worries, every site built differently, too much upkeep, or nothing yet.
4. **Which plugins do you use for each job?** If they don't know, offer to read the list from a site: in wp-admin, Plugins, or the site's address plus an application password for the REST API (`/wp-json/wp/v2/plugins`). Never pick plugins for them; point out when two plugins do the same job.

Save the answers as `waas-profile.json` next to where `stack.json` will live:

```json
{
  "who": "agency",
  "sites": "12 brochure, 3 shops",
  "pains": ["updates break sites", "nags"],
  "where": "claude-code",
  "setUp": "2026-12-27"
}
```

`where` is `claude-code` when you can run `node` and `npx`, otherwise `chat`.

## 3. Show only what fits them

Lead with their pain, in their words, then the capability that answers it:

| They said | Show them |
|---|---|
| Updates break sites | Every update checked first: each kind of site opens on Playground, every wp-admin screen is visited and the PHP log read. A broken plugin fails the check before any site gets it. |
| Every site is different / too much upkeep | One stack file: a few site types instead of dozens of one-off sites, each pinned to versions, updated from the top. |
| Slow sites | The speed report: each site type's home page scored, with what each plugin adds and the biggest reasons. Swap or switch off the costly plugin once for every site. |
| Nags and upsells | The nag list: every notice, pop-up and upgrade button on every screen, with the plugin that shows it. |
| Security | The security check: known holes in each pinned version, with the version that fixes it (needs a Wordfence Intelligence API key). |
| Building with AI | WordPress's own agent skills are in this plugin, so the agent builds themes, patterns, blocks and Blueprints the way WordPress documents them. |

Skip what doesn't apply. A person with one site doesn't need site types explained; for them it's "check before you press Update".

## 4. Give them something to see

Write their `stack.json` from the answers (format in the waas skill), then:

- **Claude Code** (`where: claude-code`): run `node "${CLAUDE_PLUGIN_ROOT}/scripts/blueprints.mjs" stack.json`, give them the links from `blueprints/links.md`, and offer the full check (`check.mjs`), which takes a few minutes per site type.
- **Chat, or no shell**: write each site type's Blueprint yourself (the `blueprint` skill has the format: `installTheme`, `installPlugin` with `wordPressPlugin` resources, `login`, `landingPage: "/wp-admin/"`), then give a link per site type: `https://playground.wordpress.net/#` followed by the Blueprint JSON passed through `encodeURIComponent`. The site opens in their browser in seconds. Say once that the full check (every screen, nags, speed, security) needs Claude Code, and what it would show them.

End with one line on what to ask next time ("check my stack", "update my pins", "which plugin slows my store?"). The waas skill does the rest.
