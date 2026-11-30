import { defineMiddleware } from "void";

import { roleOf } from "../src/server/auth";

// Files in public/ the browser fetches without credentials (manifest) or before login (icons, service worker).
// In production Cloudflare serves them without running the Worker; this keeps dev the same.
const PUBLIC =
  /^\/(?:manifest\.webmanifest|sw\.js|offline\.html|icon[\w.-]*|apple-touch-icon\.png)$/u;

export default defineMiddleware(async (c, next) => {
  if (PUBLIC.test(c.req.path) || roleOf(c) !== null) {
    return await next();
  }
  const api = c.req.path.startsWith("/api/") || c.req.path === "/mcp";
  return c.json(
    { error: "unauthorized" },
    401,
    api ? {} : { "WWW-Authenticate": 'Basic realm="signalbook"' }
  );
});
