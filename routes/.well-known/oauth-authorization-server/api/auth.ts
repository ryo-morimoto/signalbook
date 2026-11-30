import { oauthProviderAuthServerMetadata } from "@better-auth/oauth-provider";
import { defineHandler } from "void";
import { getAuth } from "void/auth";

// RFC 8414 metadata for the issuer <origin>/api/auth, at the root path clients look for first.
export const GET = defineHandler(
  async (c) => await oauthProviderAuthServerMetadata(getAuth(c))(c.req.raw)
);
