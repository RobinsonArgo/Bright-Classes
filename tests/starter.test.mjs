import test from "node:test";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const dir = mkdtempSync(join(tmpdir(), "starter-"));
writeFileSync(join(dir, "obsidian.mjs"), "export const normalizePath = (p) => p;");
buildSync({ entryPoints: ["src/starter.ts"], outfile: join(dir, "s.mjs"), format: "esm", bundle: true, platform: "node", alias: { obsidian: join(dir, "obsidian.mjs") } });
const s = await import(join(dir, "s.mjs"));
const app = (text) => ({ vault: { adapter: { exists: async () => text !== null, read: async () => text } } });

test("reads its own section once per setup run", async () => {
	const file = JSON.stringify({ made: "2026-12-05T10:00", career: { profile: { degree: "BS Physics" } }, markets: { watch: ["LMT"] } });
	assert.deepEqual(await s.newStarter(app(file), "career", undefined), { made: "2026-12-05T10:00", data: { profile: { degree: "BS Physics" } } });
	assert.equal(await s.newStarter(app(file), "career", "2026-12-05T10:00"), null); // already applied: the student's edits stay
	assert.equal(await s.newStarter(app(file), "anatomy", undefined), null); // no section for this add-on
	assert.equal(await s.newStarter(app(null), "career", undefined), null); // no file
	assert.equal(await s.newStarter(app("{not json"), "career", undefined), null); // broken file is ignored
});

test("merges lists with setup's items first", () => {
	assert.deepEqual(s.mergeList(["LMT", " NVDA "], ["SPY", "NVDA"]), ["LMT", "NVDA", "SPY"]);
});
