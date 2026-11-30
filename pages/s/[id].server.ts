import { defineHandler } from "void";
import type { InferProps } from "void";

import {
  ApplyInput,
  IdInput,
  SignalForm,
  TriageInput,
} from "../../src/core/schema";
import { requireOwner } from "../../src/server/owner";
import {
  applySignal,
  getSignal,
  triageSignal,
  updateSignal,
} from "../../src/server/store";

export type Props = InferProps<typeof loader>;

const idOf = (params: Record<string, string>): number =>
  IdInput.parse(params).id;

export const loader = defineHandler(async (c) => {
  requireOwner(c);
  const s = await getSignal(idOf(c.req.param()));
  if (s === null) {
    return c.notFound();
  }
  return { s };
});

// The browser is the signed-in owner (checked by requireOwner).
export const actions = {
  triage: defineHandler.withValidator({ body: TriageInput })(
    async (c, { body }) => {
      requireOwner(c);
      await triageSignal(idOf(c.req.param()), body, "human");
    }
  ),
  apply: defineHandler.withValidator({ body: ApplyInput })(
    async (c, { body }) => {
      requireOwner(c);
      const r = await applySignal(idOf(c.req.param()), body, "human");
      return r.ok ? c.json(r.value) : c.json({ error: r.error }, r.status);
    }
  ),
  update: defineHandler.withValidator({ body: SignalForm })(
    async (c, { body }) => {
      requireOwner(c);
      await updateSignal(idOf(c.req.param()), body, "human");
    }
  ),
};
