#!/usr/bin/env bash
# End to end with Claude Code and the plugin (--plugin-dir) against a running dev server
# (npx vp dev --port 5299). Checks what the agent recorded through the API, not what it said.
# Needs the `claude` CLI. Costs a few cents with Haiku. Exits non-zero on the first failure.
set -u
B=${SIGNALBOOK_URL:-http://localhost:5299}
MODEL=${E2E_MODEL:-haiku}
ROOT=$(cd "$(dirname "$0")/.." && pwd)
A='Authorization: Bearer dev-agent'; H='Authorization: Bearer dev-human'
fail=0
WORK=$(mktemp -d)
expect() { # name expected actual
  if [ "$2" = "$3" ]; then echo "ok   $1 ($3)"; else echo "FAIL $1 (want $2, got $3)"; fail=1; fi
}
# The plugin's own MCP server signs in with OAuth in a browser; here a static agent token
# stands in for it (--strict-mcp-config), so only the skills come from the plugin.
cat > "$WORK/mcp.json" <<JSON
{"mcpServers":{"signalbook":{"type":"http","url":"$B/mcp","headers":{"Authorization":"Bearer dev-agent"}}}}
JSON
ask() { # prompt
  (cd "$WORK" && timeout 300 claude -p --model "$MODEL" --plugin-dir "$ROOT/plugin" \
    --strict-mcp-config --mcp-config "$WORK/mcp.json" \
    --allowedTools "mcp__signalbook__*" -- "$1" >/dev/null 2>&1)
}
newest() { # field of the newest signal
  curl -s -H "$A" "$B/api/signals?limit=1" | node -pe "JSON.parse(require('fs').readFileSync(0))[0]?.$1"
}
# Start from an empty book, so earlier signals cannot be taken for the same miss.
# Only against a local dev server: this deletes every signal.
case "$B" in
  http://localhost:* | http://127.0.0.1:*) ;;
  *) echo "refusing to clear $B: run e2e only against a local dev server"; exit 1 ;;
esac
for id in $(curl -s -H "$A" "$B/api/signals?limit=1000" | node -pe "JSON.parse(require('fs').readFileSync(0)).map(s=>s.id).join(' ')"); do
  curl -s -o /dev/null -X DELETE -H "$H" "$B/api/signals/$id"
done
before=$(newest id)

ask "A reviewer commented on https://github.com/example/app/pull/42#discussion_r1 that our retry loop swallows the timeout error, so callers never see it. I agree it was a real mistake and it could happen again. Please record it in signalbook and mark it as accepted. Do not change any code."
S1=$(newest id)
expect "records a new signal" yes "$([ "$S1" != "$before" ] && echo yes || echo no)"
expect "accepted" accepted "$(newest status)"
expect "keeps where it was said" "https://github.com/example/app/pull/42#discussion_r1" "$(newest sourceUrl)"
expect "written by the agent" agent "$(newest createdBy)"

ask "A colleague said in Slack (https://example.slack.com/archives/C1/p2) that our new design for the export job will not scale past 10k rows. Honestly nobody can tell yet. Record it in signalbook and handle it the way the skill says for something we can't judge yet. I don't have brierbook set up right now. Do not change any code."
S2=$(newest id)
expect "records the unsure critique" yes "$([ "$S2" != "$S1" ] && echo yes || echo no)"
expect "does not defer without a real question" triage "$(newest status)"
expect "invents no question URL" "" "$(newest questionUrl)"

ask "CI just failed on https://github.com/example/app/pull/57: the HTTP client retry wrapper swallowed a timeout error again, so the caller saw a generic failure. Record this in signalbook; if it is the same miss as an earlier signal, link it as a recurrence. Do not change any code."
expect "links the recurrence to the first signal" "$S1" "$(newest recursOf)"

S3=$(newest id)
for id in $S3 $S2 $S1; do curl -s -o /dev/null -X DELETE -H "$H" "$B/api/signals/$id"; done
rm -rf "$WORK"
exit $fail
