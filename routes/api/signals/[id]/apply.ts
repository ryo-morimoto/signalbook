import { defineHandler } from "void";

import { ApplyInput } from "../../../../src/core/schema";
import { roleOf } from "../../../../src/server/auth";
import {
  fromResult,
  idParam,
  invalid,
  notFound,
  parseBody,
} from "../../../../src/server/http";
import { applySignal } from "../../../../src/server/store";

// Body: { "url": commit or PR URL, "kind": "check" | "instruction" | "procedure", "note": "" }.
// 409 when the signal recurs another one: apply to the root.
export const POST = defineHandler(async (c) => {
  const id = idParam(c);
  if (id === null) {
    return notFound(c);
  }
  const input = await parseBody(c, ApplyInput);
  if (!input.success) {
    return invalid(c, input.error);
  }
  return fromResult(c, await applySignal(id, input.data, roleOf(c) ?? "agent"));
});
