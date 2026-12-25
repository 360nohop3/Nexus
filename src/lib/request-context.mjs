import { AsyncLocalStorage } from "node:async_hooks";

// Per-request context (currently: the visitor's own connected GitHub
// token, decrypted from their httpOnly cookie by the route handler).
// Connector token getters consult this before falling back to shared
// server env vars, so one deployment can serve many people, each
// acting through their own connected account.
const storage = new AsyncLocalStorage();

export function runWithRequestContext(ctx, fn) {
  return storage.run(ctx || {}, fn);
}

export function requestContext() {
  return storage.getStore() || null;
}

export function requestGithubToken() {
  return requestContext()?.githubToken || "";
}

// Pasted per-request connector credentials (see request-tokens.mjs).
// Connector token getters consult these before env fallbacks.
export function requestConnectorToken(id) {
  const tokens = requestContext()?.connectorTokens;
  const value = tokens && typeof tokens === "object" ? tokens[id] : "";
  return typeof value === "string" ? value : "";
}
