import test from "node:test";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const dir = mkdtempSync(join(tmpdir(), "skill-"));
writeFileSync(join(dir, "obsidian.mjs"), "export const normalizePath = (p) => p;");
const build = (name) => buildSync({ entryPoints: [`src/${name}.ts`], outfile: join(dir, `${name}.mjs`), format: "esm", bundle: true, platform: "node", alias: { obsidian: join(dir, "obsidian.mjs") } });
build("skill");
build("argo");
const s = await import(join(dir, "skill.mjs"));
const { CLAUDE, CODEX } = await import(join(dir, "argo.mjs"));
const TEMPLATE = readFileSync("src/classes-skill.txt", "utf8");

// A vault folder in memory: paths that exist, and what the files hold.
function vault(files = {}) {
	const dirs = new Set(), made = [];
	const adapter = {
		exists: async (p) => p in files || dirs.has(p),
		read: async (p) => files[p],
		mkdir: async (p) => { dirs.add(p); made.push(p); },
		write: async (p, text) => { files[p] = text; },
	};
	return { app: { vault: { adapter } }, files, made };
}

test("the skill is written for the vault's assistant", () => {
	const claude = s.skillText(TEMPLATE, CLAUDE, 3), codex = s.skillText(TEMPLATE, CODEX, 3);
	assert.match(claude, /^---\nname: classes\n/);
	assert.match(claude, /runs \/classes,/);
	assert.match(codex, /runs \$classes,/);
	for (const text of [claude, codex]) {
		assert.doesNotMatch(text, /\{\{/, "no placeholder is left");
		assert.match(text, /\n<!-- bright-classes skill 3 -->\n$/);
		assert.match(text, /never submit, upload, change or mark anything on Canvas/);
	}
});

test("it goes where that assistant looks, once per version", async () => {
	const c = vault();
	assert.equal(await s.installSkill(c.app, CODEX, TEMPLATE, 1), true);
	assert.deepEqual(c.made, [".agents", ".agents/skills", ".agents/skills/classes"]);
	assert.equal(await s.installSkill(c.app, CODEX, TEMPLATE, 1), false, "the same version is left alone");
	assert.equal(await s.installSkill(c.app, CODEX, TEMPLATE, 2), true, "a newer version replaces it");
});

test("a copy Argo-Link installed, which has no version line, is replaced", async () => {
	const c = vault({ ".claude/skills/classes/SKILL.md": "---\nname: classes\n---\nold" });
	assert.equal(await s.installSkill(c.app, CLAUDE, TEMPLATE, 1), true);
	assert.match(c.files[".claude/skills/classes/SKILL.md"], /Study hours and grade weights/);
});
