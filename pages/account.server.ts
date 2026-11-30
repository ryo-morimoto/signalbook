import { defineHandler } from "void";

import { requireOwner } from "../src/server/owner";

export const loader = defineHandler((c) => {
  requireOwner(c);
  return {};
});
