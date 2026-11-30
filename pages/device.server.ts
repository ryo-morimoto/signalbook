import { isAPIError } from "better-auth/api";
import { defineHandler } from "void";
import type { InferProps } from "void";
import { getAuth } from "void/auth";

import { requireOwner } from "../src/server/owner";

export type Props = InferProps<typeof loader>;

// Codes are shown as XXXX-XXXX; Better Auth stores them without the dash.
const normalize = (code: string): string =>
  code.replaceAll("-", "").replaceAll(" ", "").trim().toUpperCase();

const asList = (value: unknown): Array<string> => {
  if (typeof value === "string") {
    return value === "" ? [] : [value];
  }
  return Array.isArray(value)
    ? value.filter((v): v is string => typeof v === "string")
    : [];
};

// Looking the code up binds it to this session (Better Auth's GET /device); only this
// session can then approve or deny it.
export const loader = defineHandler(async (c) => {
  requireOwner(c);
  const userCode = normalize(c.req.query("user_code") ?? "");
  if (userCode === "") {
    return { userCode, request: null, error: null };
  }
  const auth = getAuth(c);
  try {
    const found = await auth.api.deviceVerify({
      query: { user_code: userCode },
      headers: c.req.raw.headers,
    });
    if (found.client_id === undefined) {
      return {
        userCode,
        request: null,
        error: "This code belongs to another session.",
      };
    }
    const client = await auth.api.getOAuthClientPublic({
      query: { client_id: found.client_id },
      headers: c.req.raw.headers,
    });
    return {
      userCode,
      error: null,
      request: {
        status: found.status,
        clientId: found.client_id,
        // Chosen by whoever registered the client: shown as a claim, never as proof.
        clientName: client.client_name ?? null,
        scopes: (found.scope ?? "").split(" ").filter((s) => s !== ""),
        resources: asList("resource" in found ? found.resource : undefined),
      },
    };
  } catch (error) {
    if (isAPIError(error)) {
      return { userCode, request: null, error: "Invalid or expired code." };
    }
    throw error;
  }
});
