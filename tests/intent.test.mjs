import test from "node:test";
import assert from "node:assert/strict";
import { intent } from "../src/lib/intent.mjs";
const cases = {
  create_zip: [
    "make me a zip",
    "create an archive",
    "build a zip",
    "give me a zip",
    "package a zip",
    "bundle the zip",
    "export an archive",
    "zip these files",
    "put that chart and the data CSV in a zip",
    "crea un zip",
    "haz un zip",
    "crée un zip",
    "bundle files into a zip",
  ],
  generate_image: [
    "generate an image of a fox",
    "create a picture of trees",
    "draw a logo for Nexus",
    "make an illustration of a kite",
    "please draw an image of Saturn",
    "genera una imagen de nieve",
    "dessine une image de chat",
  ],
  create_file: [
    "Create me a sample website html",
    "Create a sample website html",
    "make a simple web page",
    "build a landing page in HTML",
    "Make me a simple saas",
    "make me a simple saas app",
    "create a web dashboard",
    "build a web app for tracking habits",
    "develop an app for scheduling",
    "Can you make me a simple saas html",
    "Can you make html",
    "can you make a game in html",
    "could you build a landing page in html",
    "please can you create a dashboard html",
    "Make a game which is actually enjoyable",
    "make a game in html",
    "code a snake game",
    "create a timer in javascript",
    "design a portfolio website",
    "build a quiz app",
  ],
  text_to_speech: ["read this aloud", "text to speech: test", "read it aloud"],
  fetch_url: [
    "read https://example.org",
    "summarise http://example.org",
    "summarize this link https://example.org",
    "résume https://example.org",
  ],
  none: [
    "how do I zip files in Python",
    "zip commands",
    "what is a zip",
    "create a zip command",
    "how to create a zip",
    "give me a zip tutorial",
    "give me a zip format explanation",
    "is it an archive?",
    "why zip these files",
    "describe an image",
    "image of a fox",
    "make a logo?",
    "how do you draw a logo",
    "explain text to speech",
    "read this book",
    "https://example.org",
    "cómo crear un zip",
    "comment créer un zip",
    "no hagas un zip",
    "do not generate an image of a dog",
    "read the docs",
    "what is an image format",
    "create a python script to zip files",
    "how do I build a saas app",
    "what is a saas dashboard?",
    "explain saas applications",
    "make an apple pie",
    "Can you explain how to build a saas app",
    "Can you see this html",
    "can you make a logo?",
    "make a game plan for friday",
    "how do games save progress",
  ],
};
for (const [name, list] of Object.entries(cases))
  for (const phrase of list)
    test(phrase, () => assert.equal(intent(phrase) ?? "none", name));

test("connector intents: commit/push to GitHub and deploy to Vercel", () => {
  assert.equal(intent("commit this to GitHub"), "commit_to_github");
  assert.equal(intent("push it to my repo"), "commit_to_github");
  assert.equal(intent("put this on GitHub"), "commit_to_github");
  assert.equal(intent("save to github repo octo/site"), "commit_to_github");
  assert.equal(intent("deploy this to vercel"), "deploy_to_vercel");
  assert.equal(intent("deploy site to Vercel please"), "deploy_to_vercel");
  assert.equal(intent("deploy this site to Netlify"), "deploy_to_netlify");
  assert.equal(intent("Netlify deploy please"), "deploy_to_netlify");
  assert.equal(intent("deploy my API to Render"), "deploy_to_render");
  assert.equal(intent("commit this to GitLab"), "commit_to_gitlab");
  assert.equal(intent("push it to GitLab please"), "commit_to_gitlab");
  // Questions about the services are not action requests.
  assert.equal(intent("how do I deploy to Vercel"), undefined);
  assert.equal(intent("explain how to commit to GitHub"), undefined);
  assert.equal(intent("what is a GitHub repo"), undefined);
});
