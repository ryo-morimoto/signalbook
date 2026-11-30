import { defineHandler } from "void";
import type { InferProps } from "void";

import { IdInput, TriageInput } from "../src/core/schema";
import { requireOwner } from "../src/server/owner";
import { brief, triageSignal } from "../src/server/store";

export type Props = InferProps<typeof loader>;

export const loader = defineHandler(async (c) => {
  requireOwner(c);
  return await brief();
});

// The browser is the signed-in owner (checked by requireOwner).
export const actions = {
  triage: defineHandler.withValidator({
    body: TriageInput.extend(IdInput.shape),
  })(async (c, { body }) => {
    requireOwner(c);
    const { id, ...input } = body;
    await triageSignal(id, input, "human");
  }),
};
