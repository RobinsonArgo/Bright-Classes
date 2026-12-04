// Syncing without Claude: a hidden Canvas page inside Obsidian, signed in once through the sign-in window.
import { Modal, type App } from "obsidian";
import PULL from "../canvas/pull.txt";

export type WebView = HTMLElement & { executeJavaScript(code: string): Promise<unknown>; getURL(): string };
const PARTITION = "persist:bright-classes"; // its own cookie jar, kept between restarts

export function webview(parent: HTMLElement, url: string, cls: string): WebView {
	const w = parent.ownerDocument.createElement("webview") as WebView;
	w.setAttribute("partition", PARTITION);
	w.setAttribute("src", url);
	w.addClass(cls);
	parent.appendChild(w);
	return w;
}

const wait = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

/** Resolves once the page has stopped loading and stayed put for a moment (sign-in pages redirect a lot). */
async function settled(w: WebView, timeout = 45000): Promise<void> {
	const end = Date.now() + timeout;
	let last = "";
	await new Promise<void>((res, rej) => {
		const t = window.setTimeout(() => rej(new Error("Canvas took too long to load.")), timeout);
		w.addEventListener("did-stop-loading", () => { window.clearTimeout(t); res(); }, { once: true });
	});
	while (Date.now() < end) {
		await wait(1500);
		const now = w.getURL();
		if (now === last) return;
		last = now;
	}
}

export function signedIn(url: string, school: string): boolean {
	try {
		const u = new URL(url);
		return u.host === new URL(school).host && !u.pathname.startsWith("/login");
	} catch { return false; }
}

/** Reads Canvas in a hidden page. Returns the data, or "sign-in" if Canvas wants a login first. */
export async function syncHidden(school: string): Promise<unknown> {
	const host = activeDocument.body.createDiv("bc-hidden-web");
	try {
		const w = webview(host, `${school}/`, "bc-web");
		await settled(w);
		if (!signedIn(w.getURL(), school)) return "sign-in";
		return await w.executeJavaScript(`(${PULL})()`);
	} finally {
		host.remove();
	}
}

export class SignInModal extends Modal {
	constructor(app: App, private school: string, private done: () => Promise<boolean>) { super(app); }
	onOpen() {
		this.modalEl.addClass("bc-signin-modal");
		this.titleEl.setText("Sign in to Canvas");
		this.contentEl.createEl("p", { cls: "bc-muted", text: "Sign in the way you normally do. Bright Classes keeps this sign-in only inside Obsidian and uses it to read your classes every 30 minutes. It never changes anything on Canvas." });
		const w = webview(this.contentEl, `${this.school}/`, "bc-web-visible");
		const row = this.contentEl.createDiv("bc-card-btns");
		const go = row.createEl("button", { cls: "mod-cta", text: "I'm signed in: sync now" });
		go.addEventListener("click", () => {
			if (!signedIn(w.getURL(), this.school)) { go.setText("Not signed in yet: finish signing in, then try again"); return; }
			go.setText("Syncing…");
			void this.done().then((ok) => { if (ok) this.close(); else go.setText("Sync didn't work: try again"); });
		});
	}
	onClose() { this.contentEl.empty(); }
}
