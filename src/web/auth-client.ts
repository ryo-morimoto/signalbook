// The browser's Better Auth client: passkeys, the OAuth sign-in/consent flow, and device approval.
// oauthProviderClient forwards the signed `oauth_query` of the current page on sign-in and consent.
import {
  oauthDeviceAuthorizationClient,
  oauthProviderClient,
} from "@better-auth/oauth-provider/client";
import { passkeyClient } from "@better-auth/passkey/client";
import { createAuthClient } from "void/client";

export const authClient = createAuthClient({
  basePath: "/api/auth",
  plugins: [
    passkeyClient(),
    oauthProviderClient(),
    oauthDeviceAuthorizationClient(),
  ],
});

// The message Better Auth sent with a failed call, if any.
export const errorText = (
  error: { message?: string | undefined; statusText?: string } | null
): string | null =>
  error === null ? null : (error.message ?? error.statusText ?? "failed");
