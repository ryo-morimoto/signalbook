import { defineConfig } from "void/config";

export default defineConfig({
  head: {
    title: "signalbook",
    meta: [
      {
        name: "viewport",
        content: "width=device-width, initial-scale=1, viewport-fit=cover",
      },
      { name: "theme-color", content: "#8a5a1f" },
      {
        name: "description",
        content:
          "Catch the feedback your work gets. Judge it. Fix the real misses. See what recurs.",
      },
    ],
    link: [
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "icon", href: "/icon.svg", type: "image/svg+xml" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
    ],
  },
  routing: {
    typedRoutes: true,
  },
  worker: {
    compatibility_date: "2026-02-24",
  },
});
