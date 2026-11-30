import { requireMcpAuth } from "@better-auth/mcp";
import { defineHandler } from "void";
import { getAuth } from "void/auth";

import { SIGNALS_SCOPE } from "../src/core/auth";
import { resourcesOf, staticRole } from "../src/server/auth";
import { handleMcp } from "../src/server/mcp";

// Streamable HTTP MCP endpoint at /mcp. Better Auth verifies the OAuth access token (bound to
// this resource, scope `signals`) and answers 401 with the protected resource metadata link.
// Whoever calls through MCP is an agent, whatever the token's scope.
const serve = async (request: Request) => await handleMcp(request, "agent");

const handler = defineHandler(async (c) => {
  if (staticRole(c) !== null) {
    return await serve(c.req.raw);
  }
  const { mcp } = resourcesOf(c);
  return await requireMcpAuth(getAuth(c), serve, {
    resource: mcp.identifier,
    requiredScopes: [SIGNALS_SCOPE],
    challengeScopes: [SIGNALS_SCOPE, "offline_access"],
  })(c.req.raw);
});

export const POST = handler;
export const GET = handler;
export const DELETE = handler;
