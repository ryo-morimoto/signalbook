import { defineHandler } from "void";

import { RecurInput } from "../../../../src/core/schema";
import { roleOf } from "../../../../src/server/auth";
import {
  fromResult,
  idParam,
  invalid,
  notFound,
  parseBody,
} from "../../../../src/server/http";
import { recurSignal } from "../../../../src/server/store";

// Body: { "of": <id> }: this signal is the same miss as signal `of`.
// 409 when both are already in the same chain.
export const POST = defineHandler(async (c) => {
  const id = idParam(c);
  if (id === null) {
    return notFound(c);
  }
  const input = await parseBody(c, RecurInput);
  if (!input.success) {
    return invalid(c, input.error);
  }
  return fromResult(
    c,
    await recurSignal(id, input.data.of, roleOf(c) ?? "agent")
  );
});
