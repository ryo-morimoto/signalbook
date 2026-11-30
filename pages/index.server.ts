import { defineHandler } from "void";
import type { InferProps } from "void";

import { IdInput, TriageInput } from "../src/core/schema";
import { brief, triageSignal } from "../src/server/store";

export type Props = InferProps<typeof loader>;

export const loader = defineHandler(async () => await brief());

// The browser is the human (Basic auth).
export const actions = {
  triage: defineHandler.withValidator({
    body: TriageInput.extend(IdInput.shape),
  })(async (_c, { body }) => {
    const { id, ...input } = body;
    await triageSignal(id, input, "human");
  }),
};
