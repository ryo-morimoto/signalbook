// signalbook CLI: a thin client over the REST API.
// Every command prints JSON with --json, so agents and pipes can use it.
// Exit codes: 0 ok, 1 usage or config, 2 API error, 3 not found.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";

import { z } from "zod";

import {
  ApiError,
  Brief,
  Export,
  KINDS,
  SOURCES,
  STATUSES,
  Signal,
  SignalDetail,
  Similar,
} from "../../src/core/schema";

const HELP = `signalbook — catch the feedback your work gets back, judge it, act on the real misses, see what recurs.

Usage:
  signalbook add <summary> --source ${SOURCES.join("|")}
                 [--url SOURCE_URL] [--artifact URL] [--context TEXT|-] [--tag T]...
  signalbook add --json < signal.json
  signalbook similar <text>                  earlier signals that read like the same claim
  signalbook ls [--status ${STATUSES.join("|")}] [--source S] [--tag T] [--since YYYY-MM-DD] [--limit N]
  signalbook show <id>                       with its recurrence chain and history
  signalbook edit <id> [--summary T] [--source S] [--url U] [--artifact U] [--context TEXT|-] [--tag T]...
                       (no flags: opens $EDITOR)
  signalbook accept <id> [--note TEXT]       it was off, and could happen again
  signalbook dismiss <id> --note TEXT        it was not off (or a one-off), and why
  signalbook defer <id> <question-url> [--note TEXT]
                                             can't tell yet; the brierbook question will settle it
  signalbook reset <id>                      back to triage
  signalbook apply <id> <url> --kind ${KINDS.join("|")} [--note TEXT]
  signalbook recur <id> <of>                 <id> is the same miss as <of>
  signalbook brief [--days N]                the weekly review
  signalbook export                          every signal, link and event as JSON
  signalbook rm <id>                         (human token only)

Options:
  --json     print raw JSON
  -h --help  show this help

Config: SIGNALBOOK_URL and SIGNALBOOK_TOKEN, or ~/.config/signalbook/config.json {"url", "token"}.`;

// Declared with an explicit type so TypeScript narrows after a call.
const fail: (msg: string, code?: number) => never = (msg, code = 1) => {
  process.stderr.write(`signalbook: ${msg}\n`);
  process.exit(code);
};

const present = (s: string | null | undefined): s is string =>
  s !== undefined && s !== null && s !== "";

const messageOf = (error: unknown): string =>
  typeof error === "object" &&
  error !== null &&
  "message" in error &&
  typeof error.message === "string"
    ? error.message
    : String(error);

const JsonValue = z.json();
type Json = z.infer<typeof JsonValue>;

interface Config {
  url: string;
  token: string;
}

const ConfigFile = z.object({
  url: z.string().optional(),
  token: z.string().optional(),
});

const readSavedConfig = (file: string): z.infer<typeof ConfigFile> => {
  try {
    return ConfigFile.parse(JSON.parse(readFileSync(file, "utf8")));
  } catch {
    return {};
  }
};

const loadConfig = (): Config => {
  const file = path.join(
    process.env.XDG_CONFIG_HOME ?? path.join(homedir(), ".config"),
    "signalbook",
    "config.json"
  );
  const saved = readSavedConfig(file);
  const url = process.env.SIGNALBOOK_URL ?? saved.url;
  const token = process.env.SIGNALBOOK_TOKEN ?? saved.token;
  if (!present(url) || !present(token)) {
    return fail(`set SIGNALBOOK_URL and SIGNALBOOK_TOKEN, or write ${file}`);
  }
  return { url: url.replace(/\/$/u, ""), token };
};

// The parsed reply, and the JSON as the server sent it (for --json).
interface Reply<T> {
  value: T;
  raw: Json;
}

const parseText = (text: string): Json | string => {
  try {
    return JsonValue.parse(JSON.parse(text));
  } catch {
    return text;
  }
};

const api = async <S extends z.ZodType>(
  cfg: Config,
  schema: S,
  method: string,
  route: string,
  body?: unknown
): Promise<Reply<z.output<S>>> => {
  const headers = new Headers({ authorization: `Bearer ${cfg.token}` });
  if (body !== undefined) {
    headers.set("content-type", "application/json");
  }
  const res = await fetch(cfg.url + route, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = res.status === 204 ? "null" : await res.text();
  const raw = parseText(text);
  if (!res.ok) {
    const err = ApiError.partial().safeParse(raw);
    const d = err.success ? err.data : {};
    const fields =
      d.fields === undefined
        ? ""
        : ` (${Object.entries(d.fields)
            .map(([k, v]) => `${k}: ${v}`)
            .join("; ")})`;
    return fail(
      `${res.status} ${d.error ?? text}${fields}`,
      res.status === 404 ? 3 : 2
    );
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return fail(
      `unexpected response from ${method} ${route}: ${parsed.error.message}`,
      2
    );
  }
  return { value: parsed.data, raw };
};

const readStdin = (): string => {
  try {
    return readFileSync(0, "utf8");
  } catch {
    return "";
  }
};

const line = (s: Signal): string => {
  const times = s.recurrences > 0 ? ` ×${s.recurrences + 1}` : "";
  const of = s.recursOf === null ? "" : ` (recurs #${s.recursOf})`;
  const tags = s.tags.length ? `  [${s.tags.join(" ")}]` : "";
  return `${String(s.id).padStart(4)}  ${s.status.padEnd(9)}  ${s.source.padEnd(9)}  ${s.summary}${times}${of}${tags}`;
};

const detail = (s: SignalDetail): string =>
  [
    `#${s.id} ${s.summary}`,
    `status:     ${s.status}${s.statusNote ? ` — ${s.statusNote}` : ""}`,
    s.questionUrl ? `question:   ${s.questionUrl}` : null,
    `source:     ${s.source}${s.sourceUrl ? `  ${s.sourceUrl}` : ""}`,
    s.artifactUrl ? `artifact:   ${s.artifactUrl}` : null,
    s.appliedAt === null
      ? null
      : `fixed:      ${s.appliedKind} on ${s.appliedAt.slice(0, 10)}  ${s.appliedUrl}`,
    s.recursOf === null ? null : `recurs:     #${s.recursOf}`,
    s.tags.length ? `tags:       ${s.tags.join(" ")}` : null,
    `created by: ${s.createdBy} at ${s.createdAt}`,
    s.context ? `\n${s.context}` : null,
    s.chain.length > 1
      ? `\nsame miss, ${s.chain.length} times:\n${s.chain.map(line).join("\n")}`
      : null,
    `\nhistory:\n${s.events.map((e) => `  ${e.at.slice(0, 16)}  ${e.action} by ${e.actor}`).join("\n")}`,
  ]
    .filter((x) => x !== null)
    .join("\n");

const section = (title: string, list: Array<Signal>): Array<string> =>
  list.length ? [`${title} (${list.length})`, ...list.map(line), ""] : [];

const briefText = (b: Brief): string => {
  const out = [
    ...section(
      "fixed, but it came back — make the fix stronger",
      b.ineffective
    ),
    ...section("to judge", b.triage),
    ...section("can't tell yet — check the linked question", b.pending),
    ...section("to act on (oldest first)", b.accepted),
    ...section(`came back in the last ${b.days} days`, b.recurred),
  ];
  return out.length ? out.join("\n").trimEnd() : "nothing to review";
};

const readJson = (text: string): Json => JsonValue.parse(JSON.parse(text));

const editInEditor = (s: Signal): Json => {
  const dir = mkdtempSync(path.join(tmpdir(), "signalbook-"));
  const file = path.join(dir, `signal-${s.id}.json`);
  const editable = {
    summary: s.summary,
    source: s.source,
    sourceUrl: s.sourceUrl,
    artifactUrl: s.artifactUrl,
    tags: s.tags,
    context: s.context,
  };
  writeFileSync(file, `${JSON.stringify(editable, null, 2)}\n`);
  const editor = process.env.VISUAL ?? process.env.EDITOR ?? "vi";
  const r = spawnSync(editor, [file], { stdio: "inherit", shell: true });
  if (r.status !== 0) {
    return fail("editor exited with an error");
  }
  try {
    return readJson(readFileSync(file, "utf8"));
  } catch (error) {
    return fail(`could not parse ${file}: ${messageOf(error)}`);
  }
};

const parse = (argv: Array<string>) =>
  parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      json: { type: "boolean" },
      help: { type: "boolean", short: "h" },
      summary: { type: "string" },
      source: { type: "string" },
      url: { type: "string" },
      artifact: { type: "string" },
      context: { type: "string" },
      tag: { type: "string", multiple: true },
      status: { type: "string" },
      since: { type: "string" },
      limit: { type: "string" },
      note: { type: "string" },
      kind: { type: "string" },
      days: { type: "string" },
    },
  });

interface Run {
  cmd: string;
  args: Array<string>;
  o: ReturnType<typeof parse>["values"];
  cfg: Config;
}

const print = (run: Run, data: unknown, human: () => string): void => {
  process.stdout.write(
    `${run.o.json === true ? JSON.stringify(data, null, 2) : human()}\n`
  );
};

const contextOption = (run: Run) =>
  run.o.context === "-" ? readStdin() : run.o.context;

const idAt = (run: Run, i: number, what = "a signal id"): number => {
  const n = Number(run.args[i]);
  if (!Number.isInteger(n) || n <= 0) {
    return fail(`give ${what}`);
  }
  return n;
};

const addCommand = async (run: Run): Promise<void> => {
  const input =
    run.o.json === true && run.args.length === 0
      ? readJson(readStdin())
      : {
          summary: run.args.join(" "),
          source: run.o.source,
          sourceUrl: run.o.url,
          artifactUrl: run.o.artifact,
          context: contextOption(run),
          tags: run.o.tag,
        };
  const { value: s, raw } = await api(
    run.cfg,
    Signal,
    "POST",
    "/api/signals",
    input
  );
  print(run, raw, () => `recorded #${s.id}  (to judge)`);
};

const similarCommand = async (run: Run): Promise<void> => {
  const q = run.args.join(" ");
  if (!present(q)) {
    return fail("give some text to compare");
  }
  const { value: list, raw } = await api(
    run.cfg,
    z.array(Similar),
    "GET",
    `/api/similar?q=${encodeURIComponent(q)}`
  );
  print(run, raw, () =>
    list.length
      ? list
          .map((s) => `${s.score.toFixed(2)}  ${line(s).trimStart()}`)
          .join("\n")
      : "(none)"
  );
};

const listCommand = async (run: Run): Promise<void> => {
  const qs = new URLSearchParams();
  const { o } = run;
  for (const [k, v] of [
    ["status", o.status],
    ["source", o.source],
    ["tag", o.tag?.[0]],
    ["since", o.since],
    ["limit", o.limit],
  ] as const) {
    if (present(v)) {
      qs.set(k, v);
    }
  }
  const { value: list, raw } = await api(
    run.cfg,
    z.array(Signal),
    "GET",
    `/api/signals?${qs}`
  );
  print(run, raw, () => (list.length ? list.map(line).join("\n") : "(none)"));
};

const showCommand = async (run: Run): Promise<void> => {
  const { value: s, raw } = await api(
    run.cfg,
    SignalDetail,
    "GET",
    `/api/signals/${idAt(run, 0)}`
  );
  print(run, raw, () => detail(s));
};

const editCurrent = async (run: Run, n: number): Promise<Json> => {
  const { value: current } = await api(
    run.cfg,
    Signal,
    "GET",
    `/api/signals/${n}`
  );
  return editInEditor(current);
};

const editCommand = async (run: Run): Promise<void> => {
  const n = idAt(run, 0);
  const { o } = run;
  const any =
    o.summary ?? o.source ?? o.url ?? o.artifact ?? o.context ?? o.tag;
  const patch =
    any === undefined
      ? await editCurrent(run, n)
      : {
          summary: o.summary,
          source: o.source,
          sourceUrl: o.url,
          artifactUrl: o.artifact,
          context: contextOption(run),
          tags: o.tag,
        };
  const { value: s, raw } = await api(
    run.cfg,
    Signal,
    "PATCH",
    `/api/signals/${n}`,
    patch
  );
  print(run, raw, () => line(s));
};

const DECISIONS = new Set(["accept", "dismiss", "defer", "reset"]);

const triageCommand = async (run: Run): Promise<void> => {
  const decision = DECISIONS.has(run.cmd) ? run.cmd : fail("unknown decision");
  const { value: s, raw } = await api(
    run.cfg,
    Signal,
    "POST",
    `/api/signals/${idAt(run, 0)}/triage`,
    {
      decision,
      note: run.o.note ?? "",
      questionUrl: decision === "defer" ? (run.args[1] ?? "") : "",
    }
  );
  print(run, raw, () => `#${s.id} ${s.status}`);
};

const applyCommand = async (run: Run): Promise<void> => {
  const n = idAt(run, 0);
  const [, url] = run.args;
  if (!present(url)) {
    return fail("give the commit or PR URL that acts on the signal");
  }
  const { value: s, raw } = await api(
    run.cfg,
    Signal,
    "POST",
    `/api/signals/${n}/apply`,
    { url, kind: run.o.kind, note: run.o.note ?? "" }
  );
  print(run, raw, () => `#${s.id} applied (${s.appliedKind})`);
};

const recurCommand = async (run: Run): Promise<void> => {
  const n = idAt(run, 0);
  const of = idAt(run, 1, "the id of the earlier signal");
  const { value: s, raw } = await api(
    run.cfg,
    Signal,
    "POST",
    `/api/signals/${n}/recur`,
    { of }
  );
  print(run, raw, () => `#${s.id} recurs #${s.recursOf}`);
};

const briefCommand = async (run: Run): Promise<void> => {
  const qs = present(run.o.days)
    ? `?days=${encodeURIComponent(run.o.days)}`
    : "";
  const { value: b, raw } = await api(run.cfg, Brief, "GET", `/api/brief${qs}`);
  print(run, raw, () => briefText(b));
};

const exportCommand = async (run: Run): Promise<void> => {
  const { raw } = await api(run.cfg, Export, "GET", "/api/export");
  process.stdout.write(`${JSON.stringify(raw, null, 2)}\n`);
};

const removeCommand = async (run: Run): Promise<void> => {
  await api(run.cfg, z.null(), "DELETE", `/api/signals/${idAt(run, 0)}`);
  print(run, { deleted: Number(run.args[0]) }, () => `deleted #${run.args[0]}`);
};

const COMMANDS = new Map<string, (run: Run) => Promise<void>>([
  ["add", addCommand],
  ["similar", similarCommand],
  ["ls", listCommand],
  ["show", showCommand],
  ["edit", editCommand],
  ["accept", triageCommand],
  ["dismiss", triageCommand],
  ["defer", triageCommand],
  ["reset", triageCommand],
  ["apply", applyCommand],
  ["recur", recurCommand],
  ["brief", briefCommand],
  ["export", exportCommand],
  ["rm", removeCommand],
]);

const main = async (argv: Array<string>): Promise<void> => {
  const { values: o, positionals } = parse(argv);
  const [cmd, ...args] = positionals;
  if (o.help === true || cmd === undefined || cmd === "") {
    process.stdout.write(`${HELP}\n`);
    return;
  }
  const command = COMMANDS.get(cmd);
  if (command === undefined) {
    return fail(`unknown command: ${cmd}\n\n${HELP}`);
  }
  await command({ cmd, args, o, cfg: loadConfig() });
};

try {
  await main(process.argv.slice(2));
} catch (error) {
  fail(messageOf(error));
}
