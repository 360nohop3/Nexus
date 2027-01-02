import test from "node:test";
import assert from "node:assert/strict";
import { intent } from "../src/lib/intent.mjs";

// "Don't deploy it" mentions deploy without asking for one, and "what does
// deploy mean" is a question. Both used to be read as action requests.
test("a negated verb is not a request", () => {
  for (const phrase of [
    "don't deploy this to vercel",
    "do not deploy to vercel",
    "don’t deploy to vercel",
    "never deploy this to netlify",
    "please don't commit to github",
    "don't commit this to github",
    "never push to github",
    "no need to push it to my repo",
    "don't deploy my API to Render",
    "don't commit this to GitLab",
  ])
    assert.equal(intent(phrase), undefined, phrase);
});

test("a question about a verb is not a request", () => {
  for (const phrase of [
    "what does deploy mean",
    "what does deploy to vercel mean",
    "what do commits do",
    "what is a GitHub repo",
    "how do I deploy to Vercel",
    "explain how to commit to GitHub",
    "what's the difference between commit and push",
  ])
    assert.equal(intent(phrase), undefined, phrase);
});

test("an unnegated request still routes", () => {
  const cases = {
    "deploy this to vercel": "deploy_to_vercel",
    "deploy this site to Netlify": "deploy_to_netlify",
    "deploy my API to Render": "deploy_to_render",
    "commit this to GitHub": "commit_to_github",
    "push it to my repo": "commit_to_github",
    "put this on GitHub": "commit_to_github",
    "commit this to GitLab": "commit_to_gitlab",
    "commit this zip to GitHub": "commit_zip_to_github",
  };
  for (const [phrase, want] of Object.entries(cases))
    assert.equal(intent(phrase), want, phrase);
});

test("negation only swallows the verb it negates", () => {
  // the deploy is refused, the commit is still asked for
  assert.equal(
    intent("don't deploy to vercel, just commit this to github"),
    "commit_to_github",
  );
});
