import { defineHandler } from "void";

import { exportAll } from "../../src/server/store";

// Every signal, link and event as JSON: the book does not depend on this server.
export const GET = defineHandler(async (c) => c.json(await exportAll()));
