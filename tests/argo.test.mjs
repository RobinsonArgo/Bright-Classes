import test from "node:test";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const dir = mkdtempSync(join(tmpdir(), "argo-"));
buildSync({ entryPoints: ["src/argo.ts"], outfile: join(dir, "a.mjs"), format: "esm", bundle: true, platform: "node" });
const a = await import(join(dir, "a.mjs"));
const app = (...folders) => ({ vault: { adapter: { exists: async (p) => folders.includes(p) } } });

test("Codex only in a vault with .codex and no .claude", async () => {
	assert.equal((await a.assistant(app(".claude"))).name, "Claude");
	assert.equal((await a.assistant(app())).name, "Claude");
	assert.equal((await a.assistant(app(".claude", ".codex"))).name, "Claude");
	assert.deepEqual(await a.assistant(app(".codex")), a.CODEX);
	assert.deepEqual([a.CODEX.command, a.CODEX.skill, a.CODEX.skills], ["codex", "$", ".agents/skills"]);
});

test("the untouched default command follows the vault; a typed one is kept", () => {
	assert.equal(a.commandFor(a.CLAUDE, "claude"), "claude");
	assert.equal(a.commandFor(a.CODEX, "claude"), "codex");
	assert.equal(a.commandFor(a.CODEX, ""), "codex");
	assert.equal(a.commandFor(a.CODEX, "codex --model gpt-5"), "codex --model gpt-5");
	assert.equal(a.commandFor(a.CLAUDE, "/opt/bin/claude"), "/opt/bin/claude");
});
