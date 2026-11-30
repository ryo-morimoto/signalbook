#!/usr/bin/env node
// Sign-in end to end in a real browser, against a local dev server whose database has no
// owner yet (`npx void db reset --yes`, then `npx vp dev --port 5299`). Uses Playwright's
// Chromium with a CDP virtual authenticator for passkeys. Checks:
// the passkey-first owner, sign out and in, no second account, the web triage buttons,
// MCP OAuth (discovery from the 401, dynamic registration, PKCE, consent, token, tools),
// an authorization started while signed out, and the CLI's device login, refresh and logout.
// Exits non-zero on the first failure.
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { chromium } from "playwright-core";

const B = process.env.SIGNALBOOK_URL ?? "http://localhost:5299";
const ROOT = path.resolve(import.meta.dirname, "..");
const CLI = path.join(ROOT, "cli/dist/signalbook.mjs");
const H = { authorization: "Bearer dev-human" };
const CALLBACK = "http://127.0.0.1:9/callback";

if (!/^http:\/\/(?:localhost|127\.0\.0\.1):/u.test(B)) {
  process.stderr.write(`refusing to run against ${B}: local dev server only\n`);
  process.exit(1);
}

let failed = 0;
const expect = (name, want, got) => {
  if (want === got) {
    process.stdout.write(`ok   ${name} (${got})\n`);
  } else {
    process.stdout.write(`FAIL ${name} (want ${want}, got ${got})\n`);
    failed = 1;
  }
};

const json = async (url, init) => {
  const res = await fetch(url, init);
  return { status: res.status, headers: res.headers, body: await res.json() };
};

// A browser context with a virtual passkey authenticator (user verification always passes).
const withAuthenticator = async (browser) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  return { context, page };
};

const browser = await chromium.launch();
const { page } = await withAuthenticator(browser);

// ---- Passkey-first owner ----
await page.goto(`${B}/`);
await page.waitForLoadState("networkidle");
expect("a page sends you to sign in", true, page.url().includes("/sign-in"));
expect(
  "with no owner, it offers to create a passkey",
  "Create your passkey",
  await page.locator("h1").textContent()
);
await page.getByRole("button", { name: "Create your passkey" }).click();
await page.waitForURL(`${B}/`);
await page.waitForLoadState("networkidle");
expect(
  "the new owner lands on the brief",
  true,
  await page.getByRole("heading", { name: "Was it off?" }).isVisible()
);

// ---- No second account ----
const other = await withAuthenticator(browser);
await other.page.goto(`${B}/sign-in`);
await other.page.waitForLoadState("networkidle");
expect(
  "after that, the page only signs in",
  "Sign in",
  await other.page.locator("h1").textContent()
);
const second = await other.page.evaluate(async () => {
  const res = await fetch("/api/auth/passkey/generate-register-options");
  return res.status;
});
expect("a second account is refused", true, second >= 400);
await other.context.close();

// ---- Sign out and in ----
await page.getByRole("button", { name: "sign out" }).click();
await page.waitForURL(/\/sign-in/u);
await page.waitForLoadState("networkidle");
await page.goto(`${B}/all`);
await page.waitForLoadState("networkidle");
expect("signed out, pages need sign-in", true, page.url().includes("/sign-in"));
await page.getByRole("button", { name: "Sign in with passkey" }).click();
await page.waitForURL(`${B}/all`);
await page.waitForLoadState("networkidle");
expect("signing in returns to the page", `${B}/all`, page.url());

// ---- The web triage buttons ----
const add = async (summary) => {
  const created = await json(`${B}/api/signals`, {
    method: "POST",
    headers: { ...H, "content-type": "application/json" },
    body: JSON.stringify({ summary, source: "review" }),
  });
  return created.body.id;
};
const statusOf = async (id) => {
  const got = await json(`${B}/api/signals/${id}`, { headers: H });
  return got.body;
};
const offId = await add("e2e: the review says the retry loop swallows errors");
const unsureId = await add("e2e: the review says this will not scale");
await page.goto(`${B}/`);
await page.waitForLoadState("networkidle");
const card = (summary) => page.locator("article.card", { hasText: summary });
await card("swallows errors")
  .getByRole("button", { name: "It was off" })
  .click();
await page.waitForTimeout(500);
const off = await statusOf(offId);
expect("web: It was off", "accepted", off.status);
await card("will not scale")
  .getByRole("button", { name: "Can't tell yet" })
  .click();
await card("will not scale")
  .getByLabel("Question URL")
  .fill("https://brierbook.example/q/1");
await card("will not scale")
  .getByRole("button", { name: "Wait for it" })
  .click();
await page.waitForTimeout(500);
const unsure = await statusOf(unsureId);
expect("web: Can't tell yet", "pending", unsure.status);
expect(
  "web: keeps the question",
  "https://brierbook.example/q/1",
  unsure.questionUrl
);

// ---- MCP OAuth, as an MCP client does it ----
const challenge = await fetch(`${B}/mcp`, {
  method: "POST",
  headers: {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
  },
  body: "{}",
});
const wwwAuth = challenge.headers.get("www-authenticate") ?? "";
const resourceMetadataUrl = /resource_metadata="(?<url>[^"]+)"/u.exec(wwwAuth)
  ?.groups?.url;
expect(
  "mcp 401 points at its metadata",
  true,
  resourceMetadataUrl !== undefined
);
const resourceReply = await json(resourceMetadataUrl);
const resource = resourceReply.body;
const issuer = new URL(resource.authorization_servers[0]);
const issuerPath = issuer.pathname === "/" ? "" : issuer.pathname;
const asReply = await json(
  `${issuer.origin}/.well-known/oauth-authorization-server${issuerPath}`
);
const as = asReply.body;
const registered = await json(as.registration_endpoint, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    client_name: "e2e MCP client",
    redirect_uris: [CALLBACK],
    token_endpoint_auth_method: "none",
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
  }),
});
expect("dynamic client registration", true, registered.status < 300);
const clientId = registered.body.client_id;

const pkce = () => {
  const verifier = randomBytes(32).toString("base64url");
  const challengeValue = createHash("sha256")
    .update(verifier)
    .digest("base64url");
  return { verifier, challenge: challengeValue };
};

// Authorize in the browser, allow on /consent, and catch the redirect to the client.
const authorize = async (signInFirst) => {
  const { verifier, challenge: codeChallenge } = pkce();
  const url = new URL(as.authorization_endpoint);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: CALLBACK,
    scope: "openid offline_access signals",
    state: randomBytes(8).toString("hex"),
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
    resource: resource.resource,
  }).toString();
  let callback = null;
  await page.route(`${CALLBACK}**`, async (route) => {
    callback = route.request().url();
    await route.fulfill({ status: 200, body: "ok" });
  });
  await page.goto(url.toString());
  await page.waitForLoadState("networkidle");
  if (signInFirst === true) {
    expect(
      "signed out, authorize asks to sign in",
      true,
      page.url().includes("/sign-in")
    );
    await page.getByRole("button", { name: "Sign in with passkey" }).click();
  }
  // Consent is asked once per client; a second authorization goes straight back.
  await page.waitForURL(
    (u) => u.pathname === "/consent" || u.href.startsWith(CALLBACK)
  );
  if (!String(page.url()).startsWith(CALLBACK)) {
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Allow" }).click();
    await page.waitForURL(`${CALLBACK}**`);
  }
  await page.unroute(`${CALLBACK}**`);
  const code = new URL(callback ?? "http://x").searchParams.get("code");
  const token = await json(as.token_endpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: code ?? "",
      redirect_uri: CALLBACK,
      client_id: clientId,
      code_verifier: verifier,
      resource: resource.resource,
    }),
  });
  return token.body.access_token;
};

const mcpToken = await authorize(false);
expect("consent gives an access token", true, typeof mcpToken === "string");
const tools = await json(`${B}/mcp`, {
  method: "POST",
  headers: {
    authorization: `Bearer ${mcpToken}`,
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
  },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
});
expect("mcp tools with the OAuth token", 9, tools.body.result?.tools?.length);
const mcpDelete = await fetch(`${B}/api/signals/${offId}`, {
  method: "DELETE",
  headers: { authorization: `Bearer ${mcpToken}` },
});
expect("an MCP token cannot delete", 403, mcpDelete.status);

// ---- Authorization started while signed out continues after sign-in ----
await page.goto(`${B}/`);
await page.waitForLoadState("networkidle");
await page.getByRole("button", { name: "sign out" }).click();
await page.waitForURL(/\/sign-in/u);
await page.waitForLoadState("networkidle");
const resumed = await authorize(true);
expect(
  "signed-out authorize continues after sign-in",
  true,
  typeof resumed === "string"
);

// ---- CLI: device login, refresh, logout ----
const config = mkdtempSync(path.join(tmpdir(), "signalbook-e2e-"));
const fakeBin = path.join(config, "bin");
// The CLI opens a browser; here a stand-in xdg-open does nothing.
mkdirSync(fakeBin, { recursive: true });
writeFileSync(path.join(fakeBin, "xdg-open"), "#!/bin/sh\nexit 0\n");
chmodSync(path.join(fakeBin, "xdg-open"), 0o755);
const cliEnv = {
  ...process.env,
  XDG_CONFIG_HOME: config,
  PATH: `${fakeBin}:${process.env.PATH}`,
};
delete cliEnv.SIGNALBOOK_TOKEN;
delete cliEnv.SIGNALBOOK_URL;
// The CLI's exit code.
const cli = (...args) =>
  spawnSync("node", [CLI, ...args], { env: cliEnv, encoding: "utf8" }).status;

await page.goto(`${B}/sign-in`);

await page.waitForLoadState("networkidle");
await page.getByRole("button", { name: "Sign in with passkey" }).click();
await page.waitForURL(`${B}/`);
await page.waitForLoadState("networkidle");
const login = spawn("node", [CLI, "login", B], { env: cliEnv });
// Read the user code from the CLI's output as it arrives.
const codes = new EventTarget();
let stderr = "";
login.stderr.on("data", (chunk) => {
  stderr += String(chunk);
  const found = /enter the code (?<code>\S+)/u.exec(stderr);
  if (found !== null) {
    codes.dispatchEvent(
      new CustomEvent("code", { detail: found.groups?.code ?? "" })
    );
  }
});
const [codeEvent] = await once(codes, "code");
const userCode = codeEvent.detail;
await page.goto(`${B}/device?user_code=${encodeURIComponent(userCode)}`);
await page.waitForLoadState("networkidle");
await page.getByRole("button", { name: "Approve" }).click();
const [loginCode] = await once(login, "exit");
expect("cli login through /device", 0, loginCode);
const file = path.join(config, "signalbook/config.json");
expect(
  "the saved token is private",
  "600",
  statSync(file).mode.toString(8).slice(-3)
);
expect("cli lists with the login", 0, cli("ls", "--json"));
expect("cli (the human) can delete", 0, cli("rm", String(offId)));

const saved = () => JSON.parse(readFileSync(file, "utf8"));
const before = saved().accessToken;
writeFileSync(file, JSON.stringify({ ...saved(), expiresAt: Date.now() - 1 }));
expect("cli refreshes an expired token", 0, cli("ls"));
expect("the refreshed token is saved", true, saved().accessToken !== before);
writeFileSync(
  file,
  JSON.stringify({
    ...saved(),
    accessToken: "not-a-token",
    expiresAt: Date.now() + 3_600_000,
  })
);
expect("cli refreshes after a 401", 0, cli("ls"));
expect("cli logout", 0, cli("logout"));
expect("signed out, the cli asks to log in", 1, cli("ls"));

await fetch(`${B}/api/signals/${unsureId}`, { method: "DELETE", headers: H });
rmSync(config, { recursive: true, force: true });
await browser.close();
process.exit(failed);
