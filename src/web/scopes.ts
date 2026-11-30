// What each OAuth scope lets a client do, in the words the consent and device pages show.
const SCOPE_TEXT = new Map([
  [
    "signals",
    "record, edit, judge and link signals, and record fixes (not delete them)",
  ],
  ["delete", "delete signals as you"],
  ["offline_access", "stay signed in (refresh token)"],
  ["openid", "know it is you"],
  ["profile", "read your name"],
]);

export const describeScope = (scope: string): string =>
  SCOPE_TEXT.get(scope) ?? scope;
