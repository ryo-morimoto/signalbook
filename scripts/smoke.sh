#!/usr/bin/env bash
# Smoke test against a running dev server (npx vp dev --port 5299). Exits non-zero on the first failure.
set -u
B=${SIGNALBOOK_URL:-http://localhost:5299}
H='Authorization: Bearer dev-human'; A='Authorization: Bearer dev-agent'; J='Content-Type: application/json'
fail=0
expect() { # name expected actual
  if [ "$2" = "$3" ]; then echo "ok   $1 ($3)"; else echo "FAIL $1 (want $2, got $3)"; fail=1; fi
}
code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
field() { node -pe "JSON.parse(require('fs').readFileSync(0)).$1"; }
isid() { [ "$1" -gt 0 ] 2>/dev/null && echo yes || echo no; }
expect "no auth" 401 "$(code $B/api/signals)"
ID=$(curl -s -H "$A" -H "$J" -d '{"summary":"smoke: the retry loop swallowed the timeout","source":"review","sourceUrl":"https://example.com/pr/1#c1","tags":["smoke"]}' $B/api/signals | field id)
expect "agent create returns id" yes "$(isid "$ID")"
expect "bad input" 400 "$(code -H "$A" -H "$J" -d '{"summary":"","source":"boss","sourceUrl":"x"}' $B/api/signals)"
expect "patch" 200 "$(code -X PATCH -H "$A" -H "$J" -d '{"context":"more"}' $B/api/signals/$ID)"
expect "dismiss without a reason" 400 "$(code -H "$A" -H "$J" -d '{"decision":"dismiss"}' $B/api/signals/$ID/triage)"
expect "accept" 200 "$(code -H "$A" -H "$J" -d '{"decision":"accept"}' $B/api/signals/$ID/triage)"
expect "apply needs a kind" 400 "$(code -H "$A" -H "$J" -d '{"url":"https://example.com/commit/1"}' $B/api/signals/$ID/apply)"
expect "apply" 200 "$(code -H "$A" -H "$J" -d '{"url":"https://example.com/commit/1","kind":"check"}' $B/api/signals/$ID/apply)"
SIM=$(curl -s -G -H "$A" --data-urlencode 'q=timeout swallowed by retry loop' $B/api/similar | node -pe "JSON.parse(require('fs').readFileSync(0)).some(s=>s.id===$ID)")
expect "similar finds it" true "$SIM"
ID2=$(curl -s -H "$A" -H "$J" -d '{"summary":"smoke: retry loop swallowed a timeout again","source":"ci","tags":["smoke"]}' $B/api/signals | field id)
expect "recur" 200 "$(code -H "$A" -H "$J" -d "{\"of\":$ID}" $B/api/signals/$ID2/recur)"
expect "recur again is a conflict" 409 "$(code -H "$A" -H "$J" -d "{\"of\":$ID}" $B/api/signals/$ID2/recur)"
expect "apply a recurrence is a conflict" 409 "$(code -H "$A" -H "$J" -d '{"url":"https://example.com/commit/2","kind":"check"}' $B/api/signals/$ID2/apply)"
INEFF=$(curl -s -H "$A" $B/api/brief | node -pe "JSON.parse(require('fs').readFileSync(0)).ineffective.some(s=>s.id===$ID)")
expect "brief shows the ineffective fix" true "$INEFF"
CHAIN=$(curl -s -H "$A" $B/api/signals/$ID2 | node -pe "JSON.parse(require('fs').readFileSync(0)).chain.length")
expect "chain" 2 "$CHAIN"
DID=$(curl -s -H "$A" -H "$J" -d '{"summary":"smoke: the review says this will not scale past 10k rows","source":"review","tags":["smoke","critic:someone"]}' $B/api/signals | field id)
expect "defer without a question" 400 "$(code -H "$A" -H "$J" -d '{"decision":"defer"}' $B/api/signals/$DID/triage)"
expect "defer" 200 "$(code -H "$A" -H "$J" -d '{"decision":"defer","questionUrl":"https://brierbook.example/q/7"}' $B/api/signals/$DID/triage)"
PEND=$(curl -s -H "$A" $B/api/brief | node -pe "JSON.parse(require('fs').readFileSync(0)).pending.some(s=>s.id===$DID && s.questionUrl.endsWith('/q/7'))")
expect "brief shows the pending signal with its question" true "$PEND"
expect "settle it" 200 "$(code -H "$A" -H "$J" -d '{"decision":"dismiss","note":"settled by https://brierbook.example/q/7"}' $B/api/signals/$DID/triage)"
KEPT=$(curl -s -H "$A" $B/api/signals/$DID | node -pe "JSON.parse(require('fs').readFileSync(0)).questionUrl")
expect "the question link stays after settling" "https://brierbook.example/q/7" "$KEPT"
curl -s -o /dev/null -X DELETE -H "$H" $B/api/signals/$DID
expect "list status" 200 "$(code -H "$A" "$B/api/signals?status=applied")"
expect "bad status" 400 "$(code -H "$A" "$B/api/signals?status=nope")"
expect "export" 200 "$(code -H "$H" $B/api/export)"
expect "schema" 200 "$(code -H "$A" $B/api/schema.json)"
expect "human token list by tag" 200 "$(code -H "$H" "$B/api/signals?tag=smoke")"
expect "bad bearer token" 401 "$(code -H "Authorization: Bearer nope" $B/api/signals)"
expect "page redirects to sign-in" 302 "$(code $B/)"
expect "signal page redirects to sign-in" 302 "$(code $B/s/$ID)"
expect "sign-in page is open" 200 "$(code $B/sign-in)"
expect "agent delete forbidden" 403 "$(code -X DELETE -H "$A" $B/api/signals/$ID)"
expect "human delete" 204 "$(code -X DELETE -H "$H" $B/api/signals/$ID2)"
expect "human delete" 204 "$(code -X DELETE -H "$H" $B/api/signals/$ID)"
expect "missing" 404 "$(code -H "$H" $B/api/signals/$ID)"
# MCP
M='Accept: application/json, text/event-stream'
mcp() { curl -s -H "$A" -H "$M" -H "$J" -d "$1" $B/mcp; }
TOOLS=$(mcp '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).result.tools.map(t=>t.name).sort().join(",")')
expect "mcp tools (no delete tool)" "add_signal,apply_signal,brief,get_signal,link_recurrence,list_signals,similar_signals,triage_signal,update_signal" "$TOOLS"
MID=$(mcp '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"add_signal","arguments":{"summary":"smoke mcp","source":"self","tags":["smoke"]}}}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).result.structuredContent.id')
expect "mcp add" yes "$(isid "$MID")"
ERR=$(mcp '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"triage_signal","arguments":{"id":'"$MID"',"decision":"dismiss"}}}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).result.isError')
expect "mcp dismiss without a reason is a tool error" true "$ERR"
BR=$(mcp '{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"brief","arguments":{}}}' | node -pe 'Array.isArray(JSON.parse(require("fs").readFileSync(0)).result.structuredContent.triage)')
expect "mcp brief" true "$BR"
expect "mcp no auth" 401 "$(code -H "$M" -H "$J" -d '{}' $B/mcp)"
CHAL=$(curl -s -o /dev/null -D - -H "$M" -H "$J" -d '{}' $B/mcp | grep -i '^www-authenticate' | grep -c 'resource_metadata')
expect "mcp 401 links the resource metadata" 1 "$CHAL"
# OAuth discovery (RFC 9728, RFC 8414) and dynamic client registration (RFC 7591), all Better Auth's
expect "resource metadata for /mcp" 200 "$(code $B/.well-known/oauth-protected-resource/mcp)"
expect "resource metadata for /api" 200 "$(code $B/.well-known/oauth-protected-resource/api)"
AS=$(curl -s $B/.well-known/oauth-authorization-server/api/auth)
expect "authorization server has registration" true "$(echo "$AS" | node -pe "'registration_endpoint' in JSON.parse(require('fs').readFileSync(0))")"
expect "authorization server has device flow" true "$(echo "$AS" | node -pe "'device_authorization_endpoint' in JSON.parse(require('fs').readFileSync(0))")"
REG=$(echo "$AS" | node -pe "JSON.parse(require('fs').readFileSync(0)).registration_endpoint")
CLIENT=$(curl -s -H "$J" -d '{"client_name":"smoke","redirect_uris":["http://127.0.0.1:9/cb"],"token_endpoint_auth_method":"none","grant_types":["authorization_code"]}' "$REG" | node -pe "JSON.parse(require('fs').readFileSync(0)).client_id ?? ''")
expect "dynamic client registration" yes "$([ -n "$CLIENT" ] && echo yes || echo no)"
curl -s -o /dev/null -X DELETE -H "$H" $B/api/signals/$MID
# CLI
npm run -s build:cli >/dev/null 2>&1 || { echo "FAIL build:cli"; fail=1; }
export SIGNALBOOK_URL=$B SIGNALBOOK_TOKEN=dev-human
C=cli/dist/signalbook.mjs
CID=$(node $C add "smoke cli: docs promised a flag that does not exist" --source reader --tag smoke --json | field id)
expect "cli add" yes "$(isid "$CID")"
node $C similar "flag that does not exist in docs" >/dev/null; expect "cli similar" 0 $?
node $C ls --tag smoke >/dev/null; expect "cli ls" 0 $?
node $C show $CID >/dev/null; expect "cli show" 0 $?
node $C edit $CID --artifact https://example.com/docs >/dev/null; expect "cli edit" 0 $?
node $C defer $CID https://brierbook.example/q/8 >/dev/null; expect "cli defer" 0 $?
node $C defer $CID >/dev/null 2>&1; expect "cli defer without a question" 2 $?
node $C accept $CID >/dev/null; expect "cli accept" 0 $?
node $C apply $CID https://example.com/commit/3 --kind check >/dev/null; expect "cli apply" 0 $?
node $C brief >/dev/null; expect "cli brief" 0 $?
node $C export >/dev/null; expect "cli export" 0 $?
node $C dismiss $CID >/dev/null 2>&1; expect "cli dismiss without a reason" 2 $?
SIGNALBOOK_TOKEN=dev-agent node $C rm $CID >/dev/null 2>&1; expect "cli agent rm forbidden" 2 $?
node $C show 99999 >/dev/null 2>&1; expect "cli missing" 3 $?
node $C rm $CID >/dev/null; expect "cli rm" 0 $?
EMPTY=$(mktemp -d)
env -u SIGNALBOOK_TOKEN XDG_CONFIG_HOME=$EMPTY node $C ls >/dev/null 2>&1; expect "cli not signed in" 1 $?
XDG_CONFIG_HOME=$EMPTY node $C logout >/dev/null 2>&1; expect "cli logout" 0 $?
rm -rf "$EMPTY"
exit $fail
