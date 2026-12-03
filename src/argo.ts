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

/** What the view shows instead of itself in a vault without Argo-Link. */
export function showNeedsArgoLink(el: HTMLElement, name: string, recheck: () => void): void {
	const box = el.createDiv("argo-needed");
	box.createEl("h3", { text: `${name} works with Argo-Link` });
	box.createEl("p", { text: `${name} is an add-on to Argo-Link, which sets up this vault with Claude and brings in your classes, chats and documents. Install Argo-Link for this vault first, then come back.` });
	const row = box.createDiv("argo-needed-buttons");
	const get = row.createEl("button", { cls: "mod-cta", text: "Get Argo-Link" });
	get.addEventListener("click", () => window.open(ARGO_LINK));
	const again = row.createEl("button", { text: "I installed it: check again" });
	again.addEventListener("click", recheck);
}
