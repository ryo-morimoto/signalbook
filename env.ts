import { defineEnv, string } from "void/env";

export default defineEnv({
  // Full access: the human's CLI.
  SIGNALBOOK_TOKEN: string(),
  // Everything except deleting a signal: agents (CLI and MCP).
  SIGNALBOOK_AGENT_TOKEN: string(),
  // Browser and PWA (user name is ignored).
  BASIC_AUTH_PASSWORD: string(),
});
