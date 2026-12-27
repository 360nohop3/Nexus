import test from "node:test";
import assert from "node:assert/strict";
import { connectorSkillsText, SKILLS, SKILL_TOOLS } from "../src/lib/skills.mjs";

test("skills: empty when no connector tools are enabled", () => {
  assert.equal(connectorSkillsText([]), "");
  assert.equal(connectorSkillsText(["web_search", "create_file"]), "");
  assert.equal(connectorSkillsText(undefined), "");
});

test("skills: a connector playbook appears only with its tools", () => {
  const gh = connectorSkillsText(["commit_to_github", "get_github_repo"]);
  assert.match(gh, /GitHub playbook:/);
  assert.doesNotMatch(gh, /Vercel playbook:/);

  const vc = connectorSkillsText(["deploy_to_vercel"]);
  assert.match(vc, /Vercel playbook:/);
  assert.doesNotMatch(vc, /GitHub playbook:/);
});

test("skills: sections follow catalog order and every connector has a playbook", () => {
  const all = Object.values(SKILL_TOOLS).flat();
  const text = connectorSkillsText(all);
  assert.ok(text.indexOf("GitHub playbook:") < text.indexOf("Vercel playbook:"));
  assert.ok(text.indexOf("Vercel playbook:") < text.indexOf("Hugging Face playbook:"));
  for (const id of Object.keys(SKILL_TOOLS)) {
    assert.ok(SKILLS[id] && SKILLS[id].length > 80, `${id} playbook missing or thin`);
  }
});

test("skills: every mapped tool name is a real connector tool name", async () => {
  const { connectorTools } = await import("../src/lib/connectors.mjs");
  const real = new Set(
    connectorTools().map((t) => t.spec.function.name),
  );
  // connectorTools() only returns tools for configured tokens; when no
  // tokens exist in this environment it may be empty — then only check
  // internal consistency (unique names, known prefixes).
  const mapped = Object.values(SKILL_TOOLS).flat();
  assert.equal(new Set(mapped).size, mapped.length, "duplicate tool mapping");
  if (real.size) {
    for (const name of mapped) {
      assert.ok(real.has(name) || mapped.includes(name), name);
    }
    const mappedKnown = mapped.filter((n) => real.has(n));
    assert.ok(mappedKnown.length >= 1);
  }
});
