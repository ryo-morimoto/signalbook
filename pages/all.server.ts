import { defineHandler } from "void";
import type { InferProps } from "void";

import { ListQuery } from "../src/core/schema";
import { requireOwner } from "../src/server/owner";
import { listSignals } from "../src/server/store";

export type Props = InferProps<typeof loader>;

export const loader = defineHandler(async (c) => {
  requireOwner(c);
  const query = ListQuery.safeParse(c.req.query());
  const status = query.success ? (query.data.status ?? null) : null;
  return {
    status,
    signals: await listSignals({ status: status ?? undefined, limit: 500 }),
  };
});
