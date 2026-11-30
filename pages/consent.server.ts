import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import { defineHandler } from "void";
import type { InferProps } from "void";
import { getAuth } from "void/auth";

import { requireOwner } from "../src/server/owner";

export type Props = InferProps<typeof loader>;

// Where the authorization response goes: the host, or the whole URI for a private-use scheme.
const destination = (redirectUri: string | null): string => {
  if (redirectUri === null || !URL.canParse(redirectUri)) {
    return "(unknown)";
  }
  const url = new URL(redirectUri);
  return url.host === "" ? redirectUri : url.host;
};

// Only the signed parameters of the page URL, checked with Better Auth's helper (as in its docs).
const verifiedQuery = async (
  url: string,
  secret: string
): Promise<URLSearchParams | null> => {
  const params = new URL(url).searchParams;
  const signed = new Set(["sig", "ba_param", ...params.getAll("ba_param")]);
  const query = new URLSearchParams(
    [...params].filter(([key]) => signed.has(key))
  ).toString();
  return (await verifyOAuthQueryParams(query, secret))
    ? new URLSearchParams(query)
    : null;
};

export const loader = defineHandler(async (c) => {
  requireOwner(c);
  const auth = getAuth(c);
  const { secret } = await auth.$context;
  const query = await verifiedQuery(c.req.url, secret);
  const clientId = query?.get("client_id") ?? null;
  if (query === null || clientId === null) {
    return { request: null };
  }
  const client = await auth.api.getOAuthClientPublic({
    query: { client_id: clientId },
    headers: c.req.raw.headers,
  });
  return {
    request: {
      clientId,
      // Chosen by whoever registered the client: shown as a claim, never as proof.
      clientName: client.client_name ?? null,
      destination: destination(query.get("redirect_uri")),
      scopes: (query.get("scope") ?? "").split(" ").filter((s) => s !== ""),
      resources: query.getAll("resource"),
    },
  };
});
