import { defineHandler } from "void";

import { ListQuery, NewSignal } from "../../../src/core/schema";
import { roleOf } from "../../../src/server/auth";
import { invalid, invalidQuery, parseBody } from "../../../src/server/http";
import { createSignal, listSignals } from "../../../src/server/store";

export const GET = defineHandler(async (c) => {
  const query = ListQuery.safeParse(c.req.query());
  if (!query.success) {
    return invalidQuery(c, query.error);
  }
  return c.json(await listSignals(query.data));
});

export const POST = defineHandler(async (c) => {
  const input = await parseBody(c, NewSignal);
  if (!input.success) {
    return invalid(c, input.error);
  }
  return c.json(await createSignal(input.data, roleOf(c) ?? "agent"), 201);
});
