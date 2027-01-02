import { withErrors } from "../../../lib/errors.mjs";
import { previousFiles } from "../../../lib/artifacts.mjs";
import { intent } from "../../../lib/intent.mjs";
import { invalid } from "../../../lib/http.mjs";
import { limited } from "../../../lib/http.mjs";
// Image data URLs make requests larger than the 1 MB default; Vercel allows 4.5 MB.
export const config = {
  maxDuration: 240,
  api: { bodyParser: { sizeLimit: "4mb" } },
};
import { allowed } from "../../../lib/access.mjs";
import { LIVE, complete, turn } from "../../../lib/core.mjs";
import { registry } from "../../../lib/tools.mjs";
import { validateMessages } from "../../../lib/messages.mjs";
import { credentials, failure, arenaMessage, OUTPUT_CAP } from "../../../lib/arena.js";
import { requestGithubTokenFromRequest } from "../../../lib/github-oauth.mjs";
import { runWithRequestContext } from "../../../lib/request-context.mjs";
import { requestContextFromRequest } from "../../../lib/request-tokens.mjs";
import { enrichContextWithVault } from "../../../lib/accounts.mjs";
import { createRun, getRun, pushRunEvent } from "../../../lib/runs.mjs";
// Seeding prior outputs must never break a turn: connector/zip intents
// get whatever valid prior files exist, everyone else an empty map.
function safePrevious(outputs) {
  try {
    return previousFiles(outputs);
  } catch {
    return new Map();
  }
}
const validNumber = (value, min, max) =>
  value == null ||
  (typeof value === "number" &&
    Number.isFinite(value) &&
    value >= min &&
    value <= max);

async function handler(req, res) {
  if (!allowed(req, res)) return;
  if (invalid(req, res)) return;
  if (await limited(req, res, "chat")) return;
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST")
    return res.status(405).json({ error: "Method not allowed" });
  // The visitor's own connected GitHub token (encrypted cookie) is
  // preferred over the shared env token for this whole turn.
  return runWithRequestContext(
    await enrichContextWithVault(
      req,
      requestContextFromRequest(req, requestGithubTokenFromRequest(req)),
    ),
    () => chatTurn(req, res),
  );
}

async function chatTurn(req, res) {
  const auth = credentials(res);
  if (!auth) return;
  const body = req.body || {};
  const { model, messages, temperature, top_p, max_tokens } = body;
  // The reasoning-depth pill sends Instant / Think / Deep. It used to be read
  // nowhere, so the control changed the waiting animation and nothing else. It
  // is now a real instruction to the model (see MODE_BRIEF in core.mjs) and,
  // for the two ends of the scale, a default temperature. An explicit
  // temperature from the client always wins.
  const MODES = new Set(["Instant", "Think", "Deep"]);
  const mode = MODES.has(body.mode) ? body.mode : null;
  const modeTemperature = mode === "Instant" ? 0.4 : mode === "Deep" ? 0.5 : undefined;
  if (typeof model !== "string" || !model.trim() || model.length > 200)
    return res.status(400).json({ error: "Choose a valid model." });
  const checked = validateMessages(messages);
  if (checked.error) return res.status(400).json({ error: checked.error });
  if (
    !validNumber(temperature, 0, 2) ||
    !validNumber(top_p, 0, 1) ||
    (max_tokens != null &&
      (!Number.isInteger(max_tokens) || max_tokens < 128 || max_tokens > 16000))
  )
    return res
      .status(400)
      .json({ error: "Invalid chat settings or request size." });
  const streaming = body.stream === true;
  const artifacts = [];
  let text = "";
  // Notices that arrived before any content. Writing one immediately would
  // commit the response body, and a request that then fails outright could no
  // longer answer with its JSON status (502). They are sent ahead of the first
  // delta instead, so the waiting line still explains a retry.
  const pendingNotices = [];
  // Resumable run: when the shell passes its run id, every event is
  // buffered server-side (lib/runs.mjs) and the turn keeps executing
  // after the browser disconnects — leaving the page no longer stops
  // generation. Only an explicit cancel stops it (see
  // POST /api/runs/<id>/cancel); non-run requests keep the old
  // disconnect-throws behavior exactly.
  const runId =
    streaming &&
    typeof body.runId === "string" &&
    /^[A-Za-z0-9][A-Za-z0-9:_-]{7,99}$/.test(body.runId)
      ? body.runId
      : null;
  const run = runId ? createRun(runId) : null;
  if (run) res.on?.("error", () => {});
  function emit(event) {
    if (run) {
      if (run.aborted && !event.done && !event.error) {
        const err = Error("Aborted");
        err.code = "USER_ABORTED";
        throw err;
      }
      pushRunEvent(run, event);
    }
    if (res.destroyed) {
      if (run) return;
      throw Error("Cancelled");
    }
    if (!streaming && event.artifact) artifacts.push(event.artifact);
    if (event.delta) text += event.delta;
    if (streaming) {
      if (event.notice && !res.headersSent) {
        pendingNotices.push(event.notice);
        return;
      }
      try {
        for (const notice of pendingNotices.splice(0))
          res.write(JSON.stringify({ notice }) + "\n");
        res.write(JSON.stringify(event) + "\n");
      } catch {
        if (!run) throw Error("Cancelled");
      }
    }
  }
  try {
    const archiveEdit = body.archiveEdit === true && checked.messages.some(m=>m.content?.startsWith?.("Previously attached ZIP data"));
    const intentName = intent(checked.text);
    const FILE_INTENTS = ["create_file", "create_zip", "commit_to_github", "commit_zip_to_github", "commit_to_gitlab", "deploy_to_vercel", "deploy_to_netlify", "deploy_to_render"];
    // Follow-ups like "now deploy it" carry no platform intent() can lock
    // onto, but the model still needs the conversation files to act.
    const wantsFiles =
      FILE_INTENTS.includes(intentName) ||
      /\b(commit|deploy|push|publish|ship|upload)\b/i.test(checked.text || "");
    const fileTask = archiveEdit || FILE_INTENTS.includes(intentName);
    const payload = {
      model,
      messages: checked.messages,
      ...(archiveEdit ? {archiveEdit} : {}),
      // Arena caps one response at OUTPUT_CAP tokens, so asking for more
      // only truncates earlier. Request the cap (or any explicit smaller
      // setting); core.mjs continues long plain answers across responses.
      max_tokens: Math.min(
        fileTask ? OUTPUT_CAP : max_tokens || OUTPUT_CAP,
        OUTPUT_CAP,
      ),
      ...(mode ? { mode } : {}),
      ...(temperature == null
        ? modeTemperature == null ? {} : { temperature: modeTemperature }
        : { temperature }),
      ...(top_p == null ? {} : { top_p }),
    };
    if (streaming) res.setHeader("Content-Type", "application/x-ndjson");
    // a streaming client can consume narration as it arrives; a plain JSON
    // client must not, or the error envelope would land after half a sentence
    payload[LIVE] = streaming;
    const usage = await turn(
      payload,
      registry(checked.text, {
        archiveFiles: Array.isArray(body.archiveFiles) ? body.archiveFiles : [],
      }),
      (p, e) => complete(auth, p, e),
      emit,
      wantsFiles ? safePrevious(body.outputs)
        : new Map(),
    );
    if (streaming) {
      emit({ done: true, usage, model });
      res.end();
    } else res.json({ text, usage, model, ...(artifacts.length ? { artifacts } : {}) });
  } catch (e) {
    if (run && getRun(run.id)?.status === "running")
      pushRunEvent(run, {
        error: run.aborted
          ? "Stopped."
          : e.safe
            ? e.message
            : "Nexus could not finish the chat. Please retry.",
      });
    if (res.destroyed) return;
    const code =
      typeof e.code === "string" && /^[A-Z0-9_]{1,48}$/.test(e.code)
        ? e.code
        : Number.isInteger(e.status)
          ? `HTTP_${e.status}`
          : e.name === "SyntaxError"
            ? "INVALID_PROVIDER_JSON"
            : "UNEXPECTED_CHAT_FAILURE";
    console.error(
      JSON.stringify({
        event: "chat_failure",
        code,
        ...(Number.isInteger(e.status) ? { status: e.status } : {}),
        // the provider's own enum (e.g. context_length_exceeded) — never its text
        ...(/^[A-Za-z0-9_.:-]{1,60}$/.test(String(e.providerCode || ""))
          ? { providerCode: String(e.providerCode) }
          : {}),
        responseStarted: !!res.headersSent,
      }),
    );
    if (!res.headersSent && checked.images && [400, 422].includes(e.status))
      return res.status(422).json({
        error:
          "The model rejected the image. Choose a model that supports images, or remove the attachment.",
      });
    if (Number.isInteger(e.status) && e.status >= 400 && e.status <= 599) {
      if (!res.headersSent) return failure(res, e.status);
      return res.end(JSON.stringify({ error: arenaMessage(e.status), code }) + "\n");
    }
    const error = e.safe
      ? e.message
      : "Nexus could not finish the chat. Please retry.";
    if (res.headersSent) res.end(JSON.stringify({ error, code }) + "\n");
    else res.status(502).json({ error, code });
  }
}

export default withErrors(handler);
