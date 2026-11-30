// Shapes and names for signing in: OAuth resources and scopes, and what the CLI reads
// from the authorization server and keeps on disk. Better Auth does the OAuth itself.
import { z } from "zod";

// What a caller may do. "human" may also delete signals.
export const Role = z.enum(["human", "agent"]);
export type Role = z.infer<typeof Role>;

// `signals`: record, edit, judge and link signals, and record fixes. `delete`: delete signals.
const OIDC = ["openid", "profile", "offline_access"] as const;
export const SIGNALS_SCOPE = "signals";
export const DELETE_SCOPE = "delete";

// RFC 8628 grant type the CLI polls with.
export const DEVICE_CODE_GRANT = "urn:ietf:params:oauth:grant-type:device_code";

// The scopes the CLI asks for: everything the human can do, plus a refresh token.
export const CLI_SCOPES = [
  "offline_access",
  SIGNALS_SCOPE,
  DELETE_SCOPE,
] as const;

// Resource identifiers (RFC 8707) are the deployment's own URLs: tokens for /mcp can only
// carry `signals`; tokens for the REST API (/api) may also carry `delete`.
export const resourcesFor = (origin: string) => {
  const agentScopes = [...OIDC, SIGNALS_SCOPE];
  const humanScopes = [...OIDC, SIGNALS_SCOPE, DELETE_SCOPE];
  return {
    mcp: {
      identifier: `${origin}/mcp`,
      name: "signalbook MCP",
      allowedScopes: agentScopes,
    },
    api: {
      identifier: `${origin}/api`,
      name: "signalbook REST API",
      allowedScopes: humanScopes,
    },
    scopes: {
      all: humanScopes,
      advertised: agentScopes,
      registrationDefault: agentScopes,
      registrationAllowed: [DELETE_SCOPE],
    },
  };
};

// A token whose scope includes `delete` acts for the human; anything else is an agent.
export const roleForScope = (scope: unknown): Role =>
  typeof scope === "string" && scope.split(" ").includes(DELETE_SCOPE)
    ? "human"
    : "agent";

// RFC 9728 protected resource metadata: where to find the authorization server.
export const ProtectedResourceMetadata = z.object({
  resource: z.string(),
  authorization_servers: z.array(z.string()).min(1),
});

// RFC 8414 authorization server metadata: only the fields the CLI uses.
export const AuthServerMetadata = z.object({
  issuer: z.string(),
  token_endpoint: z.string(),
  registration_endpoint: z.string().optional(),
  device_authorization_endpoint: z.string().optional(),
});
export type AuthServerMetadata = z.infer<typeof AuthServerMetadata>;

// RFC 7591 registration response.
export const ClientRegistration = z.object({ client_id: z.string() });

// RFC 8628 §3.2 device authorization response.
export const DeviceCode = z.object({
  device_code: z.string(),
  user_code: z.string(),
  verification_uri: z.string(),
  verification_uri_complete: z.string().optional(),
  expires_in: z.number(),
  interval: z.number().optional(),
});
export type DeviceCode = z.infer<typeof DeviceCode>;

// RFC 6749 §5.1 token response.
export const TokenResponse = z.object({
  access_token: z.string(),
  token_type: z.string(),
  expires_in: z.number().optional(),
  refresh_token: z.string().optional(),
  scope: z.string().optional(),
});
export type TokenResponse = z.infer<typeof TokenResponse>;

// RFC 6749 §5.2 error response, also used while polling (RFC 8628 §3.5).
export const OAuthError = z.object({
  error: z.string(),
  error_description: z.string().optional(),
});

// ~/.config/signalbook/config.json. `token` is a static token (CI); the rest comes from `login`.
export const CliConfig = z.object({
  url: z.string().optional(),
  token: z.string().optional(),
  clientId: z.string().optional(),
  accessToken: z.string().optional(),
  refreshToken: z.string().optional(),
  // Epoch milliseconds.
  expiresAt: z.number().optional(),
});
export type CliConfig = z.infer<typeof CliConfig>;
