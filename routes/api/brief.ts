import { defineHandler } from "void";

import { brief } from "../../src/server/store";

const DEFAULT_DAYS = 7;

// The weekly review. ?days=N changes the recurrence window.
export const GET = defineHandler(async (c) => {
  const n = Number(c.req.query("days"));
  const days = Number.isInteger(n) && n > 0 ? n : DEFAULT_DAYS;
  return c.json(await brief(days));
});
