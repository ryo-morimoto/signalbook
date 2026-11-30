import { voidReact } from "@void/react/plugin";
import { defineConfig } from "vite-plus";
import { voidPlugin } from "void";

// Lint and format live in oxlint.config.ts and oxfmt.config.ts (run `npm run check` / `npm run fix`).
export default defineConfig({
  plugins: [voidPlugin(), voidReact({ react: { compiler: true } })],
});
