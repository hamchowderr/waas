#!/usr/bin/env bash
# Refreshes skills/ from WordPress/agent-skills (GPL-2.0-or-later). Leaves skills/waas alone.
# Usage: scripts/sync-wp-skills.sh [path-to-agent-skills-checkout]
set -euo pipefail
root="$(git rev-parse --show-toplevel)"
src="${1:-}"; [ -n "$src" ] && src="$(cd "$src" && pwd)"
if [ -z "$src" ]; then
  src="$(mktemp -d)/agent-skills"
  git clone --quiet --depth 1 https://github.com/WordPress/agent-skills.git "$src"
fi
(cd "$src" && node shared/scripts/skillpack-build.mjs --clean --targets=claude >/dev/null)
built="$src/dist/claude/.claude/skills"
commit="$(git -C "$src" rev-parse --short=8 HEAD)"
for dir in "$built"/*/; do
  name="$(basename "$dir")"
  rm -rf "${root:?}/skills/$name"
  cp -R "$dir" "$root/skills/$name"
done
# Point the router to the tour (Codex picks skills by their description alone).
note=' For someone looking after WordPress sites (updates, nags, speed, security) in a folder with no waas-profile.json, use the tour skill first.'
sed -i -E "/^description: /{/waas-profile/!s/\"\$/${note}\"/}" "$root/skills/wordpress-router/SKILL.md"
# and put the same rule at the top of the router's instructions.
if ! grep -q 'waas-profile.json' <(sed -n '6,$p' "$root/skills/wordpress-router/SKILL.md"); then
  sed -i "/^# WordPress Router$/r $root/scripts/router-note.md" "$root/skills/wordpress-router/SKILL.md"
  sed -i '0,/^# WordPress Router$/s//# WordPress Router\n/' "$root/skills/wordpress-router/SKILL.md"
fi
sed -i -E "s/agent-skills\` at commit \`[0-9a-f]+\`/agent-skills\` at commit \`$commit\`/" "$root/README.md"
echo "commit=$commit"
