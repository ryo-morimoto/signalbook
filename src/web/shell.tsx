import { Link } from "@void/react";
import { useEffect } from "react";
import type { ReactNode } from "react";

import type { Signal } from "../core/schema";
import { authClient } from "./auth-client";

import "./style.css";

const signOut = async () => {
  await authClient.signOut();
  window.location.assign("/sign-in");
};

// Shared frame for every page: header, main, and the service worker for the PWA.
export const Shell = ({ children }: { children: ReactNode }) => {
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // Offline support is optional; the app works without it.
      });
    }
  }, []);
  return (
    <>
      <header className="bar">
        <Link href="/" className="brand">
          signalbook
        </Link>
        <nav>
          <Link href="/all">all signals</Link>
          <Link href="/account">account</Link>
          <button
            type="button"
            className="link"
            onClick={() => {
              signOut().catch(() => {
                // Stay on the page; the next request shows whether the session ended.
              });
            }}
          >
            sign out
          </button>
        </nav>
      </header>
      <main>{children}</main>
    </>
  );
};

// One line per signal: summary, then the facts that matter when skimming.
export const SignalRow = ({ s }: { s: Signal }) => (
  <li>
    <Link href={`/s/${s.id}`}>{s.summary}</Link>
    <span className="count">
      {s.recurrences > 0 ? `×${s.recurrences + 1} · ` : ""}
      {s.status} ·{s.source} · {s.createdAt.slice(0, 10)}
    </span>
  </li>
);
