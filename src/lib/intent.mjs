export function intent(text) {
  if (typeof text !== "string") return;
  const q = text
    .trim()
    .toLowerCase()
    .replace(/^please\s+/, "")
    // Conversational openers ("Can you make me a simple saas html") must not
    // hide the imperative verb the patterns below anchor on; without this the
    // request was treated as plain chat (small output budget, no file retry).
    .replace(/^(?:can|could|will|would)\s+you\s+/, "");
  if (
    /\?|\b(?:how to|how do|what (?:does|do|is|are)|what's|commands?|tutorial|explain|format|example of|instructions for|meaning of|difference between)\b/.test(
      q,
    )
  )
    return;
  // "don't deploy it", "do not commit yet" and "never push to github" mention
  // the verb without asking for it. The verb has to be unnegated for a pattern
  // below to count, and a negated verb never becomes an action request.
  const denies = (verb) =>
    new RegExp(
      `\\b(?:don['\u2019]?t|do not|does not|never|no need to|without|avoid)\\b[^,.;!?\\n]{0,24}\\b(?:${verb})\\b`,
    ).test(q);
  if (
    /^(?:(?:make|create|build|give me|package|bundle|export|put|crea|crée|haz)(?: me)? (?:an? |un |the |this |these |my )?(?:zip|archive)\b|zip (?:these|those|the|my|all) files\b|(?:put|bundle|package|export) .{1,160} (?:in|into|as) (?:a |an )?(?:zip|archive)\b)/.test(
      q,
    )
  )
    return "create_zip";
  if (
    /\b(?:zip|archive)\b/.test(q) &&
    /\b(?:commit|push|upload|save|put)\b.{0,80}\bgithub\b|\bgithub\b.{0,80}\b(?:commit|push|upload|save|put)\b|\bto my (?:github )?repo(?:sitory)?\b|\bunpack(?:ed)?\b.{0,60}\b(?:github|repo)/.test(
      q,
    )
  )
    return "commit_zip_to_github";
  if (
    !denies("commit|push|upload|save") &&
    /\b(?:commit|push|upload|save)\b.{0,60}\bgithub\b|\bgithub\b.{0,60}\b(?:commit|push|upload|save)\b|\bput\b.{0,40}\bon github\b|\bto my (?:github )?repo(?:sitory)?\b/.test(
      q,
    )
  )
    return "commit_to_github";
  if (
    !denies("deploy") &&
    /\bdeploy\b.{0,60}\bvercel\b|\bvercel\b.{0,60}\bdeploy(?:ment)?\b/.test(q)
  )
    return "deploy_to_vercel";
  if (
    !denies("deploy") &&
    /\bdeploy\b.{0,60}\bnetlify\b|\bnetlify\b.{0,60}\bdeploy(?:ment)?\b/.test(q)
  )
    return "deploy_to_netlify";
  if (
    !denies("deploy") &&
    /\bdeploy\b.{0,60}\brender\b|\brender\b.{0,60}\bdeploy(?:ment)?\b/.test(q)
  )
    return "deploy_to_render";
  if (
    !denies("commit|push|upload|save") &&
    /\b(?:commit|push|upload|save)\b.{0,60}\bgitlab\b|\bgitlab\b.{0,60}\b(?:commit|push|upload|save)\b|\bput\b.{0,40}\bon gitlab\b/.test(
      q,
    )
  )
    return "commit_to_gitlab";
  if (
    /^(?:(?:generate|make|create|draw)(?: me)? (?:an? |the )?(?:image|picture|logo|illustration) (?:of|for|showing|depicting|with) |(?:crea|genera) (?:una imagen|un logo) de |dessine une image de )\S/.test(
      q,
    )
  )
    return "generate_image";
  if (/^(?:read (?:this|it) aloud|text[- ]to[- ]speech)\b/.test(q))
    return "text_to_speech";
  if (
    /^(?:read|summari[sz]e|resume|résume) (?:this (?:link |url )?:?\s*)?https?:\/\/\S+/.test(
      q,
    )
  )
    return "fetch_url";
  if (
    /^(?:make|create|draw|generate|yes[, ]+make)(?: me)? (?:an? |the )?svg\b/.test(
      q,
    )
  )
    return "create_file";
  if (
    /^(?:make|create|build|write|generate|develop|design|code|program|produce|craft)\b/.test(q) &&
    /\b(?:html|website|web\s?page|web\s?site|landing\s?page|saas|web[ -]?app|web[ -]?platform|dashboard|app|application|games?(?!\s+plan)|quiz|timers?|clocks?|calculator|portfolio|blog|to[ -]?do(?:\s+list)?|interactive|demo|prototype|mockup|clone|javascript|typescript|css|react|vue|downloadable (?:file|script)|(?:text|csv|json|markdown|code) file|[\w-]+\.(?:txt|csv|json|md|js|ts|py|css))\b/.test(q)
  )
    return "create_file";
}
