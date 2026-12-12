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
});
