import { defineMiddleware } from "void";

import { authenticateApi, setRole } from "../src/server/auth";

// The REST API: a session cookie, an OAuth access token, or a static token decides the role.
// Better Auth's own endpoints (/api/auth/*) authenticate themselves; /mcp checks its token in
// its route, and pages check the session in their loaders and actions (requireOwner).
const API = /^\/api\/(?!auth(?:\/|$))/u;

export default defineMiddleware(async (c, next) => {
  if (!API.test(c.req.path)) {
    return await next();
  }
  const caller = await authenticateApi(c);
  if (!caller.ok) {
    return caller.response;
  }
  setRole(c, caller.role);
  return await next();
});
