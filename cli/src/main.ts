// signalbook CLI: a thin client over the REST API.
// Every command prints JSON with --json, so agents and pipes can use it.
// Exit codes: 0 ok, 1 usage or config, 2 API error, 3 not found.
import { spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";

import { z } from "zod";

import {
  AuthServerMetadata,
  CLI_SCOPES,
  CliConfig,
  ClientRegistration,
  DEVICE_CODE_GRANT,
  DeviceCode,
  OAuthError,
  ProtectedResourceMetadata,
  TokenResponse,
} from "../../src/core/auth";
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
  signalbook login <url>                     sign in through the browser (saves a token)
  signalbook logout                          forget the saved token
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
  signalbook rm <id>                         (you only, not agents)

Options:
  --json     print raw JSON
  -h --help  show this help

Config: \`signalbook login <url>\` saves ~/.config/signalbook/config.json (mode 0600).
SIGNALBOOK_URL and SIGNALBOOK_TOKEN (a static token, for CI) override it.`;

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

// What a command needs to call the API. `login` is set when the token came from
// `signalbook login`, so it can be refreshed.
interface Config {
  url: string;
  token: string;
  login: CliConfig | null;
}

const configFile = (): string =>
  path.join(
    process.env.XDG_CONFIG_HOME ?? path.join(homedir(), ".config"),
    "signalbook",
    "config.json"
  );

const readSavedConfig = (): CliConfig => {
  try {
    return CliConfig.parse(JSON.parse(readFileSync(configFile(), "utf8")));
  } catch {
    return {};
  }
};

// Only the owner can read it: it holds a refresh token.
const saveConfig = (config: CliConfig): void => {
  const file = configFile();
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
  chmodSync(file, 0o600);
};

const trimUrl = (url: string): string => url.replace(/\/+$/u, "");

const loadConfig = (): Config => {
  const saved = readSavedConfig();
  const rawUrl = process.env.SIGNALBOOK_URL ?? saved.url;
  if (!present(rawUrl)) {
    return fail("run `signalbook login <url>` first, or set SIGNALBOOK_URL");
  }
  const url = trimUrl(rawUrl);
  const fixed = process.env.SIGNALBOOK_TOKEN ?? saved.token;
  if (present(fixed)) {
    return { url, token: fixed, login: null };
  }
  const sameServer = saved.url === undefined || trimUrl(saved.url) === url;
  if (present(saved.accessToken) && sameServer) {
    return { url, token: saved.accessToken, login: saved };
  }
  return fail(`not signed in to ${url}: run \`signalbook login ${url}\``);
};

const parseText = (text: string): Json | string => {
  try {
    return JsonValue.parse(JSON.parse(text));
  } catch {
    return text;
  }
};

// ---- Signing in (OAuth 2.0 device authorization, RFC 8628, against Better Auth) ----

const getJson = async <S extends z.ZodType>(
  url: string,
  schema: S
): Promise<z.output<S>> => {
  const res = await fetch(url, { headers: { accept: "application/json" } });
  if (!res.ok) {
    return fail(`${res.status} from ${url}`);
  }
  const parsed = schema.safeParse(await res.json());
  return parsed.success
    ? parsed.data
    : fail(`unexpected response from ${url}: ${parsed.error.message}`);
};

// The REST API's resource metadata names its authorization server (RFC 9728), whose
// metadata sits at the issuer path inserted after /.well-known/ (RFC 8414 §3.1).
const discover = async (url: string) => {
  const resource = await getJson(
    `${url}/.well-known/oauth-protected-resource/api`,
    ProtectedResourceMetadata
  );
  const [issuer = url] = resource.authorization_servers;
  const { origin, pathname } = new URL(issuer);
  const suffix = pathname === "/" ? "" : trimUrl(pathname);
  const metadata = await getJson(
    `${origin}/.well-known/oauth-authorization-server${suffix}`,
    AuthServerMetadata
  );
  return { resource: resource.resource, metadata };
};

// POST a form, as the token and device endpoints expect.
const postForm = async (url: string, form: Record<string, string>) => {
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      accept: "application/json",
    },
    body: new URLSearchParams(form),
  });
  return { ok: res.ok, status: res.status, body: parseText(await res.text()) };
};

const oauthErrorText = (body: unknown, status: number): string => {
  const err = OAuthError.safeParse(body);
  return err.success
    ? `${err.data.error}${err.data.error_description === undefined ? "" : `: ${err.data.error_description}`}`
    : `HTTP ${status}`;
};

// A public native client for this CLI, registered once per server (RFC 7591).
const registerClient = async (
  metadata: AuthServerMetadata,
  resource: string
): Promise<string> => {
  if (metadata.registration_endpoint === undefined) {
    return fail("this server does not allow client registration");
  }
  const res = await fetch(metadata.registration_endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: "signalbook CLI",
      application_type: "native",
      token_endpoint_auth_method: "none",
      grant_types: [DEVICE_CODE_GRANT, "refresh_token"],
      scope: CLI_SCOPES.join(" "),
      resources: [resource],
    }),
  });
  const body = parseText(await res.text());
  const parsed = ClientRegistration.safeParse(body);
  return res.ok && parsed.success
    ? parsed.data.client_id
    : fail(`could not register the CLI: ${oauthErrorText(body, res.status)}`);
};

const toSaved = (
  url: string,
  clientId: string,
  tokens: TokenResponse,
  previous?: CliConfig
): CliConfig => ({
  url,
  clientId,
  accessToken: tokens.access_token,
  refreshToken: tokens.refresh_token ?? previous?.refreshToken,
  expiresAt:
    tokens.expires_in === undefined
      ? undefined
      : Date.now() + tokens.expires_in * 1000,
});

const OPENERS = new Map([
  ["darwin", "open"],
  ["win32", "explorer"],
]);

const openBrowser = (url: string): void => {
  const opener = OPENERS.get(process.platform) ?? "xdg-open";
  try {
    const child = spawn(opener, [url], { stdio: "ignore", detached: true });
    child.on("error", () => {
      // No browser here: the printed URL is enough.
    });
    child.unref();
  } catch {
    // Same: the user opens the URL themselves.
  }
};

const sleep = async (seconds: number): Promise<void> => {
  await delay(seconds * 1000);
};

interface Poll {
  tokenEndpoint: string;
  clientId: string;
  code: DeviceCode;
  // Seconds between requests, and when the code expires (epoch ms).
  interval: number;
  deadline: number;
}

// Poll the token endpoint until the owner approves or denies (RFC 8628 §3.4, §3.5).
const pollForToken = async (poll: Poll): Promise<TokenResponse> => {
  if (Date.now() >= poll.deadline) {
    return fail("the code expired; run `signalbook login` again");
  }
  await sleep(poll.interval);
  const res = await postForm(poll.tokenEndpoint, {
    grant_type: DEVICE_CODE_GRANT,
    device_code: poll.code.device_code,
    client_id: poll.clientId,
  });
  const tokens = TokenResponse.safeParse(res.body);
  if (res.ok && tokens.success) {
    return tokens.data;
  }
  const err = OAuthError.safeParse(res.body);
  const kind = err.success ? err.data.error : "";
  if (kind === "authorization_pending") {
    return await pollForToken(poll);
  }
  if (kind === "slow_down") {
    return await pollForToken({ ...poll, interval: poll.interval + 5 });
  }
  if (kind === "access_denied") {
    return fail("the request was denied");
  }
  if (kind === "expired_token") {
    return fail("the code expired; run `signalbook login` again");
  }
  return fail(`sign-in failed: ${oauthErrorText(res.body, res.status)}`);
};

const login = async (rawUrl: string | undefined): Promise<void> => {
  if (!present(rawUrl) || !URL.canParse(rawUrl)) {
    return fail(
      "give the URL of your signalbook, e.g. signalbook login https://signalbook.example.workers.dev"
    );
  }
  const url = trimUrl(rawUrl);
  const { resource, metadata } = await discover(url);
  if (metadata.device_authorization_endpoint === undefined) {
    return fail("this server does not support device sign-in");
  }
  const saved = readSavedConfig();
  const clientId =
    saved.url !== undefined &&
    trimUrl(saved.url) === url &&
    present(saved.clientId)
      ? saved.clientId
      : await registerClient(metadata, resource);
  const started = await postForm(metadata.device_authorization_endpoint, {
    client_id: clientId,
    scope: CLI_SCOPES.join(" "),
    resource,
  });
  const code = DeviceCode.safeParse(started.body);
  if (!started.ok || !code.success) {
    return fail(
      `could not start sign-in: ${oauthErrorText(started.body, started.status)}`
    );
  }
  const link =
    code.data.verification_uri_complete ?? code.data.verification_uri;
  process.stderr.write(
    `Open ${code.data.verification_uri} and enter the code ${code.data.user_code}\n(opening ${link})\nWaiting for approval...\n`
  );
  openBrowser(link);
  const tokens = await pollForToken({
    tokenEndpoint: metadata.token_endpoint,
    clientId,
    code: code.data,
    interval: code.data.interval ?? 5,
    deadline: Date.now() + code.data.expires_in * 1000,
  });
  saveConfig(toSaved(url, clientId, tokens));
  process.stderr.write(`Signed in to ${url}. Saved ${configFile()}\n`);
};

const logout = (): void => {
  rmSync(configFile(), { force: true });
  process.stderr.write(`Removed ${configFile()}\n`);
};

// Trade the refresh token for a new access token and save both.
const refresh = async (cfg: Config): Promise<Config> => {
  const saved = cfg.login;
  if (
    saved === null ||
    !present(saved.refreshToken) ||
    !present(saved.clientId)
  ) {
    return fail(
      `signed out of ${cfg.url}: run \`signalbook login ${cfg.url}\``
    );
  }
  const { resource, metadata } = await discover(cfg.url);
  const res = await postForm(metadata.token_endpoint, {
    grant_type: "refresh_token",
    refresh_token: saved.refreshToken,
    client_id: saved.clientId,
    resource,
  });
  const tokens = TokenResponse.safeParse(res.body);
  if (!res.ok || !tokens.success) {
    return fail(
      `session expired (${oauthErrorText(res.body, res.status)}): run \`signalbook login ${cfg.url}\``
    );
  }
  const next = toSaved(cfg.url, saved.clientId, tokens.data, saved);
  saveConfig(next);
  return { url: cfg.url, token: tokens.data.access_token, login: next };
};

// Refresh a minute before the access token expires.
const EXPIRY_MARGIN_MS = 60_000;

const fresh = async (cfg: Config): Promise<Config> => {
  const expiresAt = cfg.login?.expiresAt;
  return expiresAt !== undefined && expiresAt - EXPIRY_MARGIN_MS < Date.now()
    ? await refresh(cfg)
    : cfg;
};

const send = async (
  cfg: Config,
  method: string,
  route: string,
  body?: unknown
): Promise<Response> => {
  const headers = new Headers({ authorization: `Bearer ${cfg.token}` });
  if (body !== undefined) {
    headers.set("content-type", "application/json");
  }
  return await fetch(cfg.url + route, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
};

// Sends with a fresh token; on a 401 refreshes once and retries.
const authorizedFetch = async (
  cfg: Config,
  method: string,
  route: string,
  body?: unknown
): Promise<Response> => {
  const current = await fresh(cfg);
  const res = await send(current, method, route, body);
  if (res.status !== 401 || current.login === null) {
    return res;
  }
  return await send(await refresh(current), method, route, body);
};

// The parsed reply, and the JSON as the server sent it (for --json).
interface Reply<T> {
  value: T;
  raw: Json;
}

const api = async <S extends z.ZodType>(
  cfg: Config,
  schema: S,
  method: string,
  route: string,
  body?: unknown
): Promise<Reply<z.output<S>>> => {
  const res = await authorizedFetch(cfg, method, route, body);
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
  if (cmd === "login") {
    await login(args[0]);
    return;
  }
  if (cmd === "logout") {
    logout();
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
