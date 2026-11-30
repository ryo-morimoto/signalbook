// The single owner, read from Better Auth's user table.
import { userTable } from "@auth-schema";
import type { CloudContext } from "void";
import { requireAuth } from "void/auth";
import { count, db } from "void/db";

export const hasOwner = async (): Promise<boolean> => {
  const [row] = await db.select({ n: count() }).from(userTable);
  return (row?.n ?? 0) > 0;
};

// Only same-site paths, so a crafted link cannot send the owner elsewhere after sign-in.
export const safeNext = (next: string | undefined): string =>
  next !== undefined &&
  next.startsWith("/") &&
  !next.startsWith("//") &&
  !next.startsWith("/\\")
    ? next
    : "/";

// Pages and their actions: the owner's session, or the sign-in page and then back here.
export const requireOwner = (c: CloudContext): void => {
  const { pathname, search } = new URL(c.req.url);
  requireAuth(c, {
    throwRedirect: `/sign-in?next=${encodeURIComponent(pathname + search)}`,
  });
};
