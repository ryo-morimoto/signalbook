import { defineHandler } from "void";

import { SignalPatch } from "../../../src/core/schema";
import { roleOf } from "../../../src/server/auth";
import {
  forbiddenUnlessHuman,
  idParam,
  invalid,
  jsonOr404,
  notFound,
  parseBody,
} from "../../../src/server/http";
import {
  deleteSignal,
  getSignal,
  updateSignal,
} from "../../../src/server/store";

// The signal with its recurrence chain and its history.
export const GET = defineHandler(async (c) => {
  const id = idParam(c);
  return id === null ? notFound(c) : jsonOr404(c, await getSignal(id));
});

// summary, source, sourceUrl, artifactUrl, context, tags.
// Status, application and recurrence have their own endpoints.
export const PATCH = defineHandler(async (c) => {
  const id = idParam(c);
  if (id === null) {
    return notFound(c);
  }
  const patch = await parseBody(c, SignalPatch);
  if (!patch.success) {
    return invalid(c, patch.error);
  }
  return jsonOr404(c, await updateSignal(id, patch.data, roleOf(c) ?? "agent"));
});

export const DELETE = defineHandler(async (c) => {
  const denied = forbiddenUnlessHuman(c);
  if (denied !== null) {
    return denied;
  }
  const id = idParam(c);
  return id !== null && (await deleteSignal(id))
    ? new Response(null, { status: 204 })
    : notFound(c);
});
