import { describe, expect, it } from "vitest";

import { classifyLoginFailure } from "./agyLogin";

describe("classifyLoginFailure", () => {
  it("reports a blocked token host as a network failure, not a rejected code", () => {
    const out =
      "4/0Abco6UkpN_eQy7f\r\n" +
      'Error: couldn\'t log in: token exchange failed: Post "https://oauth2.googleapis.com/token": ' +
      "dial tcp 74.125.143.95:443: i/o timeout\r\n";
    expect(classifyLoginFailure(out)).toEqual({ kind: "network", host: "oauth2.googleapis.com" });
  });

  it("names the host from the message", () => {
    const out = 'Error: Post "https://example.googleapis.com/x": dial tcp: lookup example.googleapis.com: no such host';
    expect(classifyLoginFailure(out)).toEqual({ kind: "network", host: "example.googleapis.com" });
  });

  it("falls back to the Google token host when no URL is printed", () => {
    expect(classifyLoginFailure("Error: network error: connection refused")).toEqual({
      kind: "network",
      host: "oauth2.googleapis.com",
    });
  });

  it("reports a code Google refused", () => {
    expect(classifyLoginFailure('Error: couldn\'t log in: oauth2: "invalid_grant" "Bad Request"')).toEqual({
      kind: "rejected",
    });
  });

  it("keeps other failures with their line", () => {
    expect(classifyLoginFailure("starting\nError: couldn't log in: keyring unavailable\n")).toEqual({
      kind: "error",
      detail: "Error: couldn't log in: keyring unavailable",
    });
  });

  it("returns null when nothing went wrong", () => {
    expect(classifyLoginFailure("")).toBeNull();
    expect(classifyLoginFailure("Signed in as someone\n")).toBeNull();
  });
});
