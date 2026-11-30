// Who is calling, as glue over Better Auth: the session cookie (the owner in the browser),
// an OAuth access token verified in-process, or an optional static token for CI.
import { createResourceServerChallenge } from "@better-auth/oauth-provider";
import { oauthProviderResourceClient } from "@better-auth/oauth-provider/resource-client";
import { APIError, isAPIError } from "better-auth/api";
import { createAuthClient } from "better-auth/client";
import { constantTimeEqual } from "better-auth/crypto";
import { createDpopReplayStore } from "better-auth/oauth2";
import type { CloudContext } from "void";
import { getAuth, getUser } from "void/auth";
import { env } from "void/env";

import { SIGNALS_SCOPE, resourcesFor, roleForScope } from "../core/auth";
import type { Role } from "../core/auth";

export type { Role } from "../core/auth";

// Set by the auth middleware for /api/* requests, read by the routes.
const roles = new WeakMap<Request, Role>();

export const roleOf = (c: CloudContext): Role | null =>
  roles.get(c.req.raw) ?? null;

export const setRole = (c: CloudContext, role: Role): void => {
  roles.set(c.req.raw, role);
};

export const resourcesOf = (c: CloudContext) =>
  resourcesFor(new URL(c.req.url).origin);

const matches = (token: string, expected: string | undefined): boolean =>
  expected !== undefined &&
  expected !== "" &&
  constantTimeEqual(token, expected);

// SIGNALBOOK_TOKEN / SIGNALBOOK_AGENT_TOKEN, when set (CI and tests only).
export const staticRole = (c: CloudContext): Role | null => {
  const header = c.req.header("authorization") ?? "";
  if (!header.startsWith("Bearer ")) {
    return null;
  }
  const token = header.slice("Bearer ".length).trim();
  if (matches(token, env.SIGNALBOOK_TOKEN)) {
    return "human";
  }
  return matches(token, env.SIGNALBOOK_AGENT_TOKEN) ? "agent" : null;
};

// A 401 or 403 with the RFC 6750 challenge Better Auth builds for the REST resource.
const challenge = (c: CloudContext, error: APIError): Response => {
  const { api } = resourcesOf(c);
  const built = createResourceServerChallenge(error, api.identifier, {
    request: c.req.raw,
  });
  const forbidden = (built?.statusCode ?? error.statusCode) === 403;
  return c.json(
    { error: forbidden ? "insufficient scope" : "unauthorized" },
    forbidden ? 403 : 401,
    Object.fromEntries(new Headers(built?.headers))
  );
};

// Either who is calling, or the response that refuses the request.
export type Authenticated =
  | { ok: true; role: Role }
  | { ok: false; response: Response };

const refused = (response: Response): Authenticated => ({
  ok: false,
  response,
});

// Tokens for /api (the CLI) or /mcp (MCP clients) are both accepted; the scope decides the role.
const verifyAccessToken = async (c: CloudContext): Promise<Authenticated> => {
  const auth = getAuth(c);
  const { api, mcp } = resourcesOf(c);
  const resourceServer = createAuthClient({
    plugins: [oauthProviderResourceClient(auth)],
  });
  try {
    const claims = await resourceServer.verifyAccessTokenRequest(c.req.raw, {
      verifyOptions: {
        audience: [api.identifier, mcp.identifier],
        typ: "at+jwt",
        requiredClaims: ["azp"],
      },
      requiredScopes: [SIGNALS_SCOPE],
      dpop: { replayStore: createDpopReplayStore(await auth.$context) },
    });
    return { ok: true, role: roleForScope(claims.scope) };
  } catch (error) {
    if (isAPIError(error)) {
      return refused(challenge(c, error));
    }
    throw error;
  }
};

// The role for a REST request, or the response that refuses it.
export const authenticateApi = async (
  c: CloudContext
): Promise<Authenticated> => {
  const fixed = staticRole(c);
  if (fixed !== null) {
    return { ok: true, role: fixed };
  }
  if (c.req.header("authorization") !== undefined) {
    return await verifyAccessToken(c);
  }
  if (getUser() !== null) {
    return { ok: true, role: "human" };
  }
  return refused(
    challenge(
      c,
      new APIError("UNAUTHORIZED", { message: "authentication required" })
    )
  );
};
