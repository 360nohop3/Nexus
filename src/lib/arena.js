// Nexus asks for at most 4000 output tokens per response: that is the budget
// every request is clamped to, and longer plain answers continue across
// responses in core.mjs instead of asking for more. It is a choice, not a
// proven limit — another client of the same API finishes heavier tasks in one
// response — so a file that gets cut probes once for a bigger budget
// (RAISED_OUTPUT_CAP) and lets the provider's own rejection settle it.
export const OUTPUT_CAP = 4000;
// What a truncation probes for before giving up on a heavy task: Nexus asks
// for at most OUTPUT_CAP by default, so this is the largest budget it will
// ever try in one response. The provider's own rejection settles the true cap
// (see budgetFailure), and the probe runs only after a response was cut.
export const RAISED_OUTPUT_CAP = 16000;

function clean(value = '') {
  return value.trim().replace(/^(['"])(.*)\1$/s, '$2').trim();
}
export function credentials(res) {
  const key = clean(clean(process.env.ARENA_API_KEY).replace(/^Bearer\s+/i, ''));
  const target = process.env.VERCEL_ENV === 'preview' ? 'Preview' : process.env.VERCEL_ENV === 'production' ? 'Production' : 'the active environment';
  if (!key || /[^\x21-\x7e]|["'<>]/.test(key) || /^(ARENA_API_KEY=|Bearer$)/i.test(key)) {
    res.status(503).json({error: `${key ? 'Invalid' : 'Missing'} ARENA_API_KEY. In Vercel → Project → Settings → Environment Variables, set ARENA_API_KEY (server only) for ${target}. Save, then redeploy that environment. Preview and Production are separate. For local development use .env.local and restart.`});
    return null;
  }
  const host = clean(process.env.ARENA_BASE_URL).replace(/\/+$/, '') || 'https://api.arena.ai/v1';
  if (!/^https:\/\/api\.arena\.ai(?:\/v1)?$/i.test(host)) {
    res.status(503).json({error:'Remove ARENA_BASE_URL or set it to https://api.arena.ai/v1 and redeploy.'});
    return null;
  }
  return {key,base:'https://api.arena.ai/v1'};
}
export function arenaMessage(status) {
  const messages = {
    401:'Arena could not authenticate the key (401). Create a new API key at platform.arena.ai, replace ARENA_API_KEY in the matching Vercel environment and redeploy.',
    402:'Arena requires payment (402). Check billing and available credits.',
    403:'Arena denied access (403). Check account and model permissions. If the problem persists, contact Arena about access from Vercel.',
    429:'Arena request limit reached (429). Check your quota or retry later.'
  };
  return messages[status] || `Arena request failed (HTTP ${status}). Check model availability and try again.`;
}
export function failure(res,status) {
  return res.status([401,402,403,429].includes(status) ? status : 502).json({error:arenaMessage(status)});
}

// Parse only explicit parameter diagnostics. Never log or echo a provider body.
export function budgetFailure(error) {
  const message = String(error?.message || '').slice(0, 2048);
  const field = error?.param || message.match(/\bmax_(?:completion_)?tokens\b/i)?.[0];
  if (!['max_tokens', 'max_completion_tokens'].includes(field)) return;
  const alternate = field === 'max_tokens' && /(?:use|instead)[^\n]{0,24}max_completion_tokens/i.test(message);
  const cap = Number(message.match(/(?:at most|less than or equal to|maximum(?: allowed)?(?: (?:is|of|value|output tokens))?|<=|up to|between \d+ and)\s*[:=]?\s*(\d{2,7})\b/i)?.[1]);
  if (!alternate && !cap && !/too large|too high|exceed|unsupported|not supported/i.test(message)) return;
  return Object.assign(Error('The model rejected the output budget. Try a smaller file or a model with a larger output limit.'),
    { safe: true, code: 'OUTPUT_BUDGET', field, cap, alternate });
}
