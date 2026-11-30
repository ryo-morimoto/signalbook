import { defineHandler } from "void";

import { SimilarQuery } from "../../src/core/schema";
import { invalidQuery } from "../../src/server/http";
import { similarSignals } from "../../src/server/store";

// GET /api/similar?q=TEXT: the first signal of each chain that reads like TEXT.
export const GET = defineHandler(async (c) => {
  const query = SimilarQuery.safeParse(c.req.query());
  if (!query.success) {
    return invalidQuery(c, query.error);
  }
  return c.json(await similarSignals(query.data.q, query.data.limit));
});
