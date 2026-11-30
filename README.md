# signalbook

An agent-native book of error signals. When something you put out comes back off the mark (a review comment, a colleague's remark, a reader's reply, a bug or revert found later), you tell your agent in one line. It records the signal with where it came from, proposes the strongest fix, and later shows you which fixes did not hold because the same miss came back.

Why: output only turns into quality when the errors it gets back are caught, acted on and checked. Most feedback is read once and lost. signalbook keeps it, links repeats of the same miss, and makes "did the fix work?" visible.

- **Only misses that could happen again**: one-off slips fixed on the spot stay out, so the book stays small enough to review weekly.
- **About the work, not the person**: a signal describes what was off, with a link to where it was said and to what was off.
- **Sort, then fix, strongest first**: accept or dismiss (with a reason: critiques can be wrong), then act on it with a check (hook, lint, test, CI) > an instruction (CLAUDE.md, a skill) > a procedure (a checklist). The fix is a commit or PR, recorded by URL.
- **Recurrences prove or disprove a fix**: a new signal can be linked to an earlier one as the same miss. If it comes back after the fix, the weekly brief shows the fix as one that did not hold.

## Interfaces

| Interface | For | Where |
| --- | --- | --- |
| MCP (Streamable HTTP) | agents | `/mcp` |
| CLI | you and agents, pipes (`--json`) | `cli/` (`signalbook`) |
| Web / PWA | you, on the phone | `/` |
| REST + JSON Schema | anything | `/api/*`, `/api/schema.json` |
| Claude Code plugin | skills for recording and the weekly review | `plugin/` |

All shapes come from one place: the zod schemas in [`src/core/schema.ts`](src/core/schema.ts). Routes validate with them, the CLI parses responses with them, MCP tools take their input schemas from them, and `/api/schema.json` publishes them as JSON Schema.

## Set up

signalbook runs on Cloudflare Workers with D1, built with [Void](https://void.cloud).

```sh
npm install
# three secrets: your token, the agents' token, the web password
npx void secret put SIGNALBOOK_TOKEN
npx void secret put SIGNALBOOK_AGENT_TOKEN
npx void secret put BASIC_AUTH_PASSWORD
npm run deploy            # void deploy: builds, creates D1, applies migrations
```

| Token                    | Can                                 |
| ------------------------ | ----------------------------------- |
| `SIGNALBOOK_TOKEN`       | everything (your CLI)               |
| `SIGNALBOOK_AGENT_TOKEN` | everything except deleting a signal |
| `BASIC_AUTH_PASSWORD`    | the web app (you; any user name)    |

### CLI

```sh
npm run build:cli
export SIGNALBOOK_URL=https://<your-worker>  SIGNALBOOK_TOKEN=<your token>
node cli/dist/signalbook.mjs --help
```

Or write `~/.config/signalbook/config.json` with `{"url": "...", "token": "..."}`.

```sh
signalbook add "the retry loop swallowed the timeout" --source review --url <comment URL> --artifact <PR URL>
signalbook similar "timeout swallowed"      # is this the same miss as an earlier one?
signalbook recur 12 4                       # #12 is the same miss as #4
signalbook accept 4
signalbook apply 4 <commit or PR URL> --kind check
signalbook brief                            # the weekly review
signalbook ls --status accepted --json | jq ...
signalbook export > signals.json            # everything, as JSON
```

### Claude Code plugin

```sh
export SIGNALBOOK_URL=https://<your-worker>  SIGNALBOOK_AGENT_TOKEN=<agent token>
claude plugin marketplace add ryo-morimoto/signalbook
claude plugin install signalbook@signalbook
```

The plugin adds the MCP server, a `signalbook` skill (what to record, how to sort and fix) and a `weekly-review` skill (run it when you ask for the week's signals, or with `/loop` or `/schedule`).

Any other MCP client: point it at `$SIGNALBOOK_URL/mcp` with `Authorization: Bearer <agent token>`.

### Phone

Open the web app and add it to the home screen. The home screen is the weekly brief: fixes that did not hold first, then signals to sort with one tap ("Act on it" / "Not this one", with a reason), then what is waiting for a fix and what came back.

## Develop

```sh
printf 'SIGNALBOOK_TOKEN=dev-human\nSIGNALBOOK_AGENT_TOKEN=dev-agent\nBASIC_AUTH_PASSWORD=dev\n' > .env
npx void db migrate
npx vp dev --port 5299
npm run check            # Ultracite (oxlint + oxfmt) with @cloudflare/oxlint-config
npm test                 # unit tests (src/core)
./scripts/smoke.sh       # REST, MCP, CLI and web against the dev server
```

## License

MIT
