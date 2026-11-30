import { defineHandler } from "void";

import { handleMcp } from "../src/server/mcp";

// Streamable HTTP MCP endpoint at /mcp. The auth middleware has already checked the token.
// Whoever calls through MCP is an agent, whatever the token's scope.
const handler = defineHandler(async (c) => await handleMcp(c.req.raw, "agent"));

export const POST = handler;
export const GET = handler;
export const DELETE = handler;
