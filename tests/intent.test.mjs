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
  ],
};
for (const [name, list] of Object.entries(cases))
  for (const phrase of list)
    test(phrase, () => assert.equal(intent(phrase) ?? "none", name));
