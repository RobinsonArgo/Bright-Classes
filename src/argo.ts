// Bright Classes and Bright Career are add-ons to Argo-Link: they run only in an Argo-Link vault.
import type { App } from "obsidian";

export const ARGO_LINK = "https://github.com/RobinsonArgo/Argo-Link";

// Argo-Link's installer writes install.json into the vault's scripts folder (.claude for Claude Code, .codex for Codex).
// A vault that runs Argo-Link's scripts from somewhere else can mark itself with argo-link.json instead.
const MARKERS = [".claude/scripts/install.json", ".codex/scripts/install.json", ".claude/argo-link.json", ".codex/argo-link.json"];

export async function hasArgoLink(app: App): Promise<boolean> {
	for (const p of MARKERS) if (await app.vault.adapter.exists(p)) return true;
	return false;
}

/** The AI assistant this vault is set up for: what to call it, the command that opens it and how its skills are typed. */
export interface Assistant { name: string; app: string; command: string; skill: string; skills: string }
export const CLAUDE: Assistant = { name: "Claude", app: "Claude Code", command: "claude", skill: "/", skills: ".claude/skills" };
export const CODEX: Assistant = { name: "Codex", app: "Codex", command: "codex", skill: "$", skills: ".agents/skills" };

/** Codex in a vault with a .codex folder and no .claude folder; Claude everywhere else. */
export async function assistant(app: App): Promise<Assistant> {
	const a = app.vault.adapter;
	return (await a.exists(".codex")) && !(await a.exists(".claude")) ? CODEX : CLAUDE;
}

/** The command to open: the student's own if they typed one, else this vault's assistant ("claude" is the untouched default). */
export function commandFor(ai: Assistant, saved: string): string {
	return !saved || saved === "claude" ? ai.command : saved;
}

/** What the view shows instead of itself in a vault without Argo-Link. */
export function showNeedsArgoLink(el: HTMLElement, name: string, recheck: () => void, ai: Assistant): void {
	const box = el.createDiv("argo-needed");
	box.createEl("h3", { text: `${name} works with Argo-Link` });
	box.createEl("p", { text: `${name} is an add-on to Argo-Link, which sets up this vault with ${ai.name} and brings in your classes, chats and documents. Install Argo-Link for this vault first, then come back.` });
	const row = box.createDiv("argo-needed-buttons");
	const get = row.createEl("button", { cls: "mod-cta", text: "Get Argo-Link" });
	get.addEventListener("click", () => window.open(ARGO_LINK));
	const again = row.createEl("button", { text: "I installed it: check again" });
	again.addEventListener("click", recheck);
}
