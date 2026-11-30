import { defineHandler } from "void";

import { TriageInput } from "../../../../src/core/schema";
import { roleOf } from "../../../../src/server/auth";
import {
  idParam,
  invalid,
  jsonOr404,
  notFound,
  parseBody,
} from "../../../../src/server/http";
import { triageSignal } from "../../../../src/server/store";

// Body: { "decision": "accept" | "dismiss" | "reset", "note": "why" }. dismiss needs a note.
export const POST = defineHandler(async (c) => {
  const id = idParam(c);
  if (id === null) {
    return notFound(c);
  }
  const input = await parseBody(c, TriageInput);
  if (!input.success) {
    return invalid(c, input.error);
  }
  return jsonOr404(c, await triageSignal(id, input.data, roleOf(c) ?? "agent"));
});
