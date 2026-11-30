import { defineHandler } from "void";
import { getAuth } from "void/auth";

// RFC 9728 metadata at the well-known root (for /mcp). The MCP plugin serves it; Void only forwards /api/auth/* to
// Better Auth, so this root path is forwarded here.
export const GET = defineHandler(
  async (c) => await getAuth(c).handler(c.req.raw)
);
