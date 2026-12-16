import { describe, expect, it } from "vitest";

import { agyErrorMessage, parseAgyError } from "./agyErrors";
import { isApiKeyModeError, isNotSignedInError } from "./quota";

describe("agy error codes", () => {
  it("splits the code from the English detail", () => {
    expect(parseAgyError("not_found: `agy` was not found in PATH.")).toEqual({
      code: "not_found",
      detail: "`agy` was not found in PATH.",
    });
    expect(parseAgyError("Error: cwd_missing: the working folder does not exist: /x").code).toBe("cwd_missing");
  });

  it("leaves text without a code as it is", () => {
    expect(parseAgyError("something else broke")).toEqual({ code: null, detail: "something else broke" });
    expect(agyErrorMessage("something else broke")).toBe("something else broke");
  });

  it("translates known codes", () => {
    expect(agyErrorMessage("timeout: the command did not finish in time")).toBe(
      "The command took too long and was stopped.",
    );
  });

  it("keeps the API-key and sign-in matchers working", () => {
    const apiKey = "api_key_mode: this account is connected with an API key and has no account quota";
    expect(isApiKeyModeError(apiKey)).toBe(true);
    expect(isApiKeyModeError("این حساب با کلید API وصل است")).toBe(true);
    expect(isNotSignedInError(apiKey)).toBe(false);
    expect(isNotSignedInError("AUTH_REQUIRED: agy is not signed in (Authentication required)")).toBe(true);
    expect(isApiKeyModeError("quota_failed: could not read agy's quota output")).toBe(false);
  });

  it("does not read a network failure as signed out", () => {
    const blocked =
      'couldn\'t refresh token: Post "https://oauth2.googleapis.com/token": dial tcp 142.251.127.95:443: i/o timeout';
    expect(isNotSignedInError(blocked)).toBe(false);
    expect(isNotSignedInError("oauth: context deadline exceeded")).toBe(false);
    expect(isNotSignedInError("You are not logged into Antigravity. Please sign in.")).toBe(true);
  });
});

describe("agyPathLabel", () => {
  it("translates the browser preview path when shown, not when stored", async () => {
    const { BROWSER_PREVIEW_AGY_PATH, agyPathLabel } = await import("@/lib/agy");
    const { default: i18n } = await import("@/i18n");
    await i18n.changeLanguage("en");
    expect(agyPathLabel(BROWSER_PREVIEW_AGY_PATH)).toContain("browser preview");
    await i18n.changeLanguage("fa");
    expect(agyPathLabel(BROWSER_PREVIEW_AGY_PATH)).not.toContain("browser preview");
    expect(agyPathLabel("/usr/bin/agy")).toBe("/usr/bin/agy");
    await i18n.changeLanguage("en");
  });
});

describe("i18n fallback", () => {
  it("falls back to English for a missing key", async () => {
    const { default: i18n } = await import("@/i18n");
    expect(i18n.options.fallbackLng).toEqual(["en"]);
  });
});
