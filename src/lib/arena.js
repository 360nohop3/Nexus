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
