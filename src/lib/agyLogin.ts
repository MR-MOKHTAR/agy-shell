/**
 * Reads what `agy acp --login` prints after the authorization code is pasted, so the sign-in
 * dialog can say why it failed. A code Google refuses and a network that cannot reach Google
 * need different advice: with a network failure the code itself was fine.
 *
 * Seen in practice (agy 1.5.x) when oauth2.googleapis.com is blocked:
 *   Error: couldn't log in: token exchange failed: Post "https://oauth2.googleapis.com/token":
 *   dial tcp 74.125.143.95:443: i/o timeout
 */

export type LoginFailure =
  | { kind: "network"; host: string }
  | { kind: "rejected" }
  | { kind: "error"; detail: string };

/** Any sign that the login run reported a problem; the full text is classified a moment later. */
export const LOGIN_ERROR_HINT_RE = /(?:\binvalid\b|\berror\b|\bfailed\b|expired|denied|mismatch|rejected)/i;

const NETWORK_RE =
  /(?:network\s+error|i\/o\s+timeout|dial\s+tcp|no\s+such\s+host|connection\s+(?:refused|reset|timed\s+out)|network\s+is\s+unreachable|tls\s+handshake|deadline\s+exceeded|proxyconnect|client\.timeout)/i;
const REJECTED_RE = /(?:invalid_grant|invalid_request|\binvalid\b|expired|denied|mismatch|rejected|bad\s+request)/i;
const HOST_RE = /https?:\/\/([a-z0-9.-]+\.[a-z]{2,})/i;
const DEFAULT_TOKEN_HOST = "oauth2.googleapis.com";

/** The last line that reports the problem, for the "Details" text. */
function errorLine(output: string): string {
  const lines = output
    .split(/\r?\n|\r/)
    .map((l) => l.trim())
    .filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    if (LOGIN_ERROR_HINT_RE.test(lines[i])) return lines[i];
  }
  return lines[lines.length - 1] ?? "";
}

/** Classifies the output printed after the code was sent; null when it reports no problem. */
export function classifyLoginFailure(output: string): LoginFailure | null {
  if (!output || !LOGIN_ERROR_HINT_RE.test(output)) return null;
  if (NETWORK_RE.test(output)) {
    const line = errorLine(output);
    const host = HOST_RE.exec(line)?.[1] ?? HOST_RE.exec(output)?.[1] ?? DEFAULT_TOKEN_HOST;
    return { kind: "network", host };
  }
  if (REJECTED_RE.test(output)) return { kind: "rejected" };
  return { kind: "error", detail: errorLine(output) };
}
