// The skill the vault's assistant follows for this add-on. The add-on carries it and puts it in the vault,
// so a vault needs nothing but the add-on, and an add-on update brings the skill's update.
import { type App, normalizePath } from "obsidian";
import type { Assistant } from "./argo";

/** The skill's text for this vault's assistant, ending in a line that says which version it is. */
export function skillText(template: string, ai: Assistant, version: number): string {
	return `${template.replaceAll("{{CMD}}", `${ai.skill}classes`).trimEnd()}\n\n${mark(version)}\n`;
}
const mark = (version: number) => `<!-- bright-classes skill ${version} -->`;

/** Writes the skill unless this version is already there. An older or unmarked copy (one Argo-Link installed) is replaced. */
export async function installSkill(app: App, ai: Assistant, template: string, version: number): Promise<boolean> {
	const a = app.vault.adapter, dir = normalizePath(`${ai.skills}/classes`), path = `${dir}/SKILL.md`;
	if ((await a.exists(path)) && (await a.read(path)).includes(mark(version))) return false;
	let at = "";
	for (const part of dir.split("/")) { at = at ? `${at}/${part}` : part; if (!(await a.exists(at))) await a.mkdir(at); }
	await a.write(path, skillText(template, ai, version));
	return true;
}
