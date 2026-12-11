// Ported from the speech bot (src/services/geminiKeyErrors.ts). Keep the two in step.
/** Permanent key-level failures reported by the Gemini API. */
export type PermanentGeminiKeyFailure =
  | "CONSUMER_SUSPENDED"
  | "API_KEY_INVALID"
  | "API_KEY_EXPIRED"
  | "API_KEY_BLOCKED"
  | "SERVICE_ACCOUNT_DISABLED"
  | "PROJECT_DENIED"
  | "UNSUPPORTED_CREDENTIAL";

/** Lowercases whatever shape the SDK threw. */
function errorText(error: unknown): string {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : (() => {
            try {
              return JSON.stringify(error) ?? String(error);
            } catch {
              return String(error);
            }
          })();
  return message.toLowerCase();
}

/**
 * True when a 404 says this model is gone for THIS credential for good, rather
 * than being briefly unreachable.
 *
 * The distinction earns its keep. A model that is merely not deployed yet is
 * worth re-probing, so it gets the usual 20-second cooldown. A retired one
 * never comes back for that project, and re-probing it costs a full round trip
 * per key per request: the live log holds 828 such calls in 19 hours, all of
 * them `gemini-2.5-flash` returning "no longer available to new users" on the
 * same 40 keys, with 16 other keys succeeding every time and no key ever
 * appearing in both sets. That is a stable per-key fact, so it should be
 * remembered rather than rediscovered — and it hurts most on the last-resort
 * model, where the request is already in trouble.
 *
 * Kept deliberately narrow: only phrasings that name a durable condition. A
 * bare 404 stays transient.
 */
export function isRetiredModelForKey(error: unknown): boolean {
  const lower = errorText(error);
  return (
    // "This model models/X is no longer available to new users."
    lower.includes("no longer available") ||
    // The classic "the project cannot see this model at all" 404.
    lower.includes("not found for api version")
  );
}

/**
 * Return a stable reason only when the credential itself is unusable across
 * models. Generic 403s are deliberately excluded because they can instead mean
 * that one particular model or operation is unavailable to the project.
 */
export function getPermanentGeminiKeyFailure(
  error: unknown,
): PermanentGeminiKeyFailure | null {
  const lower = errorText(error);

  if (
    lower.includes("consumer_suspended") ||
    lower.includes("consumer has been suspended") ||
    lower.includes("has been suspended")
  ) {
    return "CONSUMER_SUSPENDED";
  }
  if (
    lower.includes("api_key_invalid") ||
    lower.includes("api key not valid") ||
    lower.includes("api key not found")
  ) {
    return "API_KEY_INVALID";
  }
  if (
    lower.includes("api_key_expired") ||
    lower.includes("api key expired") ||
    lower.includes("api key has expired")
  ) {
    return "API_KEY_EXPIRED";
  }
  if (
    lower.includes("api_key_service_blocked") ||
    lower.includes("api key was reported as leaked") ||
    lower.includes("requests from this api key are blocked")
  ) {
    return "API_KEY_BLOCKED";
  }
  if (
    // 401 UNAUTHENTICATED: the Google Cloud service account bound to the key
    // was deleted or disabled. It fails every model and every operation, and
    // left unrecognised it fell through to `fatal`, aborting the whole request
    // on the first attempt instead of rotating to the next key.
    lower.includes("account_state_invalid") ||
    lower.includes("bound service account is deleted or disabled")
  ) {
    return "SERVICE_ACCOUNT_DISABLED";
  }
  if (
    // 403 PERMISSION_DENIED "Your project has been denied access. Please
    // contact support." — Google blocked the whole project behind the key, so
    // unlike a generic 403 it holds for every model. Unrecognised, it aborted
    // each request on its first attempt, and let a dead key pass registration.
    lower.includes("project has been denied access")
  ) {
    return "PROJECT_DENIED";
  }
  if (
    // 401 UNAUTHENTICATED "Request had invalid authentication credentials.
    // Expected OAuth 2 access token..." — Google no longer accepts this
    // credential as an API key. Matched on the reason code only: the message
    // wording is shared with other 401s. Every key seen with it failed on every
    // model from the first occurrence on and never recovered.
    lower.includes("access_token_type_unsupported")
  ) {
    return "UNSUPPORTED_CREDENTIAL";
  }

  return null;
}
