import type { CloudContext } from "void";
import { env } from "void/env";

export type Role = "human" | "agent";

// Constant-time comparison: the work does not depend on where the strings differ.
const safeEqual = (a: string, b: string): boolean => {
  if (!a || !b) {
    return false;
  }
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = Math.abs(x.length - y.length);
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) {
    diff += Math.abs((x[i] ?? 0) - (y[i] ?? 0));
  }
  return diff === 0;
};

// Who is calling: a bearer token decides human or agent; Basic auth (the browser) is the human.
export const roleOf = (c: CloudContext): Role | null => {
  const h = c.req.header("authorization") ?? "";
  if (h.startsWith("Bearer ")) {
    const t = h.slice(7).trim();
    if (safeEqual(t, env.SIGNALBOOK_TOKEN)) {
      return "human";
    }
    if (safeEqual(t, env.SIGNALBOOK_AGENT_TOKEN)) {
      return "agent";
    }
    return null;
  }
  if (h.startsWith("Basic ")) {
    try {
      const decoded = atob(h.slice(6).trim());
      const password = decoded.slice(decoded.indexOf(":") + 1);
      return safeEqual(password, env.BASIC_AUTH_PASSWORD) ? "human" : null;
    } catch {
      return null;
    }
  }
  return null;
};
