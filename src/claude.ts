// Hands a request to the vault's assistant (Claude Code or Codex): opens it in a new terminal in the vault, and always copies it too.
import { Notice, Platform } from "obsidian";

export function askClaude(vaultPath: string | null, prompt: string, command: string, app: string): void {
	void navigator.clipboard.writeText(prompt);
	if (!Platform.isDesktopApp || !vaultPath) { new Notice(`Copied. Paste it into ${app}.`, 5000); return; }
	const cp = (window as unknown as { require: (m: string) => typeof import("child_process") }).require("child_process");
	const fail = (e: Error | null) => { if (e) new Notice(`Couldn't open a terminal. The request is copied: paste it into ${app}.`, 7000); };
	const sh = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
	if (Platform.isMacOS) {
		const line = `cd ${sh(vaultPath)} && ${command} ${sh(prompt)}`;
		const apple = line.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
		cp.execFile("osascript", ["-e", `tell application "Terminal" to do script "${apple}"`, "-e", 'tell application "Terminal" to activate'], fail);
	} else if (Platform.isWin) {
		const p = cp.spawn("cmd.exe", ["/c", "start", app, "cmd", "/k", command, prompt.replace(/"/g, "'")], { cwd: vaultPath, detached: true });
		p.on("error", fail);
		p.unref();
	} else {
		new Notice(`Copied. Paste it into ${app}.`, 5000);
		return;
	}
	new Notice(`Opening ${app}. The request is on your clipboard too.`, 5000);
}
