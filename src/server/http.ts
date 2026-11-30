import type { CloudContext } from "void";
import type { z } from "zod";

import type { ApiError } from "../core/schema";
import { roleOf } from "./auth";
import type { Result } from "./store";

export const idParam = (c: CloudContext): number | null => {
  const n = Number(c.req.param("id"));
  return Number.isInteger(n) && n > 0 ? n : null;
};

// A body that is missing, not JSON or not an object is read as {}.
export const parseBody = async <S extends z.ZodType>(
  c: CloudContext,
  schema: S
): Promise<z.ZodSafeParseResult<z.output<S>>> => {
  try {
    const raw = await c.req.json<unknown>();
    return schema.safeParse(typeof raw === "object" && raw !== null ? raw : {});
  } catch {
    return schema.safeParse({});
  }
};

// 400 with the first message for each field.
export const invalid = (c: CloudContext, error: z.ZodError): Response => {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const [key = "body"] = issue.path;
    fields[String(key)] ??= issue.message;
  }
  const out: ApiError = { error: "invalid input", fields };
  return c.json(out, 400);
};

// 400 for a broken query string: the first message only.
export const invalidQuery = (c: CloudContext, error: z.ZodError): Response => {
  const [first] = error.issues;
  return c.json({ error: first?.message ?? "invalid query" }, 400);
};

export const notFound = (c: CloudContext): Response =>
  c.json({ error: "not found" }, 404);

export const forbiddenUnlessHuman = (c: CloudContext): Response | null =>
  roleOf(c) === "human"
    ? null
    : c.json({ error: "only the human deletes signals" }, 403);

// null becomes 404, anything else is sent as JSON with status 200.
export const jsonOr404 = (c: CloudContext, value: unknown): Response =>
  value === null ? notFound(c) : c.json(value);

// A store Result as a response: the value with 200, or the error with its status.
export const fromResult = (c: CloudContext, r: Result<unknown>): Response =>
  r.ok ? c.json(r.value) : c.json({ error: r.error }, r.status);
