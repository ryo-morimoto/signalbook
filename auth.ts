// Better Auth for signalbook: one owner who signs in with a passkey, and an OAuth
// provider for MCP clients (authorization code + PKCE) and the CLI (device flow).
// Everything here is plugin configuration; the OAuth, token and WebAuthn logic is Better Auth's.
import { mcp } from "@better-auth/mcp";
import { oauthDeviceAuthorization } from "@better-auth/oauth-provider";
import { passkey } from "@better-auth/passkey";
import { APIError } from "better-auth/api";
import { jwt } from "better-auth/plugins";
import { defineAuth } from "void/auth";

import { resourcesFor } from "./src/core/auth";

// The one user. Passkey-only accounts still need a unique email in Better Auth's user table.
const OWNER = { name: "owner", email: "owner@signalbook.invalid" } as const;

const ownerExists = async (ctx: {
  context: {
    adapter: { count: (args: { model: string }) => Promise<number> };
  };
}): Promise<boolean> =>
  (await ctx.context.adapter.count({ model: "user" })) > 0;

const refuse = (): never => {
  throw new APIError("FORBIDDEN", {
    message: "signalbook already has an owner; sign in with your passkey",
  });
};

export default defineAuth(({ defaults, request }) => {
  const { origin } = new URL(request.url);
  const { api, mcp: mcpResource, scopes } = resourcesFor(origin);
  return {
    ...defaults,
    // Passkey only: no email and password.
    emailAndPassword: { enabled: false },
    // The JWT plugin's own /token would hand session JWTs signed with the access-token key.
    disabledPaths: ["/token"],
    plugins: [
      jwt({ disableSettingJwtHeader: true }),
      passkey({
        rpName: "signalbook",
        registration: {
          // Passkey-first: the owner creates the account with the first passkey.
          requireSession: false,
          resolveUser: async ({ ctx }) => {
            if (await ownerExists(ctx)) {
              refuse();
            }
            // A placeholder handle for the ceremony; the user is created after it succeeds.
            const id = ctx.context.generateId({ model: "user" });
            return { id: id === false ? OWNER.name : id, name: OWNER.name };
          },
          // Create the user only after the WebAuthn ceremony succeeded (as the docs recommend).
          afterVerification: async ({ ctx, user }) => {
            if (await ctx.context.internalAdapter.findUserById(user.id)) {
              // The signed-in owner adding another passkey.
              return { userId: user.id };
            }
            if (await ownerExists(ctx)) {
              refuse();
            }
            const created = await ctx.context.internalAdapter.createUser(
              { ...OWNER, emailVerified: false },
              { method: "passkey" }
            );
            return { userId: created.id };
          },
        },
      }),
      mcp({
        loginPage: "/sign-in",
        consentPage: "/consent",
        resource: mcpResource.identifier,
        scopes: [...scopes.all],
        // Advertise only what MCP clients should ask for; `delete` is for the human's CLI.
        advertisedMetadata: { scopes_supported: [...scopes.advertised] },
        resources: [mcpResource, api],
        // Better Auth builds per request on Workers; remember the seeded resources per process.
        resourceSeedScope: "process",
        // Dynamic registration for MCP clients and the CLI. Anyone can register a client, but
        // nothing happens until the owner approves it on /consent or /device.
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        clientRegistrationDefaultApplicationType: "infer",
        clientRegistrationDefaultScopes: [...scopes.registrationDefault],
        // The CLI registers for the REST resource and asks for `delete` there.
        // MCP tokens can never carry it: the MCP resource's allowedScopes leave it out.
        clientRegistrationAllowedScopes: [...scopes.registrationAllowed],
        clientRegistrationAllowedResources: [api.identifier],
        // Strict refresh-token rotation (the MCP plugin defaults to a 30 s reuse window).
        refreshTokenReuseInterval: 0,
      }),
      oauthDeviceAuthorization({ verificationUri: "/device" }),
    ],
  };
});
