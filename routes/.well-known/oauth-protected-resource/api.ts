import { metadataResponse } from "@better-auth/oauth-provider";
import { oauthProviderResourceClient } from "@better-auth/oauth-provider/resource-client";
import { createAuthClient } from "better-auth/client";
import { defineHandler } from "void";
import { getAuth } from "void/auth";

import { DELETE_SCOPE, SIGNALS_SCOPE } from "../../../src/core/auth";
import { resourcesOf } from "../../../src/server/auth";

// RFC 9728 metadata for the REST API, linked from its 401 challenges.
export const GET = defineHandler(async (c) => {
  const { api } = resourcesOf(c);
  const client = createAuthClient({
    plugins: [oauthProviderResourceClient(getAuth(c))],
  });
  return metadataResponse(
    await client.getProtectedResourceMetadata({
      resource: api.identifier,
      scopes_supported: [SIGNALS_SCOPE, DELETE_SCOPE],
    })
  );
});
