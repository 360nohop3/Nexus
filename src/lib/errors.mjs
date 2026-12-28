// One error envelope, one request id, for every API route.
//
// Before this, a failure was whatever JSON the failing branch happened to
// write: sometimes {error, code}, sometimes a bare string, sometimes a stack
// echoed from a thrown object. Support had nothing to ask the user for. Now
// every response carries X-Request-Id (echoed back if the client sent a sane
// one), every error body is {error, code, requestId}, and an unexpected throw
// is logged against that id and answered with a plain sentence — never a stack.
import { randomUUID } from "node:crypto";

const ID_RE = /^[A-Za-z0-9._-]{8,64}$/;

export function codeFor(status) {
  if (status === 400) return "bad_request";
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 405) return "method_not_allowed";
  if (status === 413) return "too_large";
  if (status === 422) return "unprocessable";
  if (status === 429) return "rate_limited";
  if (status === 501) return "not_implemented";
  if (status === 503) return "unavailable";
  if (status >= 500) return "server_error";
  return "error";
}

// A request id is for correlation, not identity: accept the client's only if it
// is a short token, otherwise mint one. Either way it goes back on the response.
export function requestIdFor(req, res) {
  const headers = req?.headers || {};
  const offered = typeof headers["x-request-id"] === "string" ? headers["x-request-id"].trim() : "";
  const id = ID_RE.test(offered) ? offered : randomUUID();
  try {
    res?.setHeader?.("X-Request-Id", id);
    res?.setHeader?.("Cache-Control", "no-store");
  } catch {
    /* a response that cannot take headers is already gone */
  }
  return id;
}

export function envelope(status, message, { code, hint, requestId, ...rest } = {}) {
  return {
    error: String(message || "Request failed."),
    code: code || codeFor(status),
    ...(hint ? { hint: String(hint) } : {}),
    ...(requestId ? { requestId } : {}),
    ...rest,
  };
}

export function fail(req, res, status, message, options = {}) {
  const requestId = requestIdFor(req, res);
  if (status >= 500) logFailure(requestId, status, options.code, message);
  if (!res?.status || !res?.json) return requestId;
  res.status(status).json(envelope(status, message, { ...options, requestId }));
  return requestId;
}

function logFailure(requestId, status, code, detail) {
  try {
    console.error(`[${requestId}] ${status} ${code || "error"}: ${detail}`);
  } catch {
    /* logging must never be the thing that fails */
  }
}

const SAFE_STATUS = (value) => Number.isInteger(value) && value >= 400 && value <= 599;

// Wrap a handler so any throw becomes the envelope. Safe errors (created with
// http.mjs reject(), or carrying .safe) keep their status and wording; anything
// else is a 500 with a generic sentence, with the real message going to the log
// under the same id.
export function withErrors(handler) {
  return async function guarded(req, res) {
    const requestId = requestIdFor(req, res);
    try {
      return await handler(req, res);
    } catch (error) {
      const status = SAFE_STATUS(error?.status) ? error.status : 500;
      const safe = error?.safe === true && error?.message;
      const message = safe ? String(error.message) : status === 500 ? "Something went wrong on our side." : "Request failed.";
      logFailure(requestId, status, error?.code || codeFor(status), error?.stack || error?.message || String(error));
      // A stream may already own the socket; ending it is all that is honest.
      if (res?.headersSent || res?.writableEnded) {
        try {
          res.end?.();
        } catch {
          /* already closed */
        }
        return undefined;
      }
      try {
        res.status(status).json(envelope(status, message, { code: error?.code, requestId }));
      } catch {
        try {
          res.end?.();
        } catch {
          /* nothing left to say */
        }
      }
      return undefined;
    }
  };
}
