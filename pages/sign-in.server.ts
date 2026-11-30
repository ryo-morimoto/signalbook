import { defineHandler } from "void";
import type { InferProps } from "void";
import { getUser } from "void/auth";

import { hasOwner, safeNext } from "../src/server/owner";

export type Props = InferProps<typeof loader>;

// With no owner yet, the page offers to create one (passkey-first); afterwards it only signs in.
export const loader = defineHandler(async (c) => ({
  hasOwner: await hasOwner(),
  signedIn: getUser() !== null,
  next: safeNext(c.req.query("next")),
}));
