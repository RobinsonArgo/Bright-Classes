import { App, FileSystemAdapter, Notice, Platform, Plugin, PluginSettingTab, Setting, TFile, normalizePath } from "obsidian";
import { askClaude } from "./claude";
import {
	assignmentNote, assignmentTitle, belongsTo, classNote, dueText, hidden, isoDay, noteDate, noteKind, parseData, parseEmail, parseLinks, safeName, shortName, upcoming,
	type Assignment, type CanvasData, type Course, type CourseLink, type Email,
} from "./data";
import { planFrom, scheduleFrom, termFor } from "./planning";
import { kindOf, makePlan, parseHours, toIcs, type Block, type Task } from "./planner";
import { SignInModal, syncHidden } from "./sync";
import { CLAUDE, assistant, commandFor, hasArgoLink } from "./argo";
import { STARTER, newStarter } from "./starter";
import { installSkill } from "./skill";
import SKILL from "./classes-skill.txt";
import { ClassesView, VIEW } from "./view";
const SYNC_ASK = "Sync my classes";

interface Settings {
	dataPath: string;
	assignmentFolder: string;
	classFolder: string;
	lessonsFolder: string;
	scheduleNote: string;
	planNote: string;
	emailPath: string;
	studyHours: string;
	blockMinutes: number;
	maxPerDay: number;
	plan: { blocks: Block[]; unplanned: { title: string; missing: number }[]; made: number };
	inboxKind: string;
	rules: Record<string, { weight?: number; drop?: number }>;
	toolTab: string;
	starterMade?: string; // when Argo-Link setup's study hours and grade rules were last applied
	links: string;
	school: string;
	autoSync: boolean;
	minutes: number;
	claude: string;
	tab: string;
	showDone: boolean;
	course: number | null;
	ticked: Record<string, boolean>;
}
const DEFAULTS: Settings = {
	dataPath: "raw/Canvas/canvas.json",
	assignmentFolder: "output/Assignments",
	classFolder: "wiki/Courses",
	lessonsFolder: "output/Lessons",
	scheduleNote: "wiki/Planning/Class Schedule.md",
	planNote: "wiki/Planning/Four-Year Plan.md",
	emailPath: "raw/Canvas/email.json",
	studyHours: "Mon 13:00-17:00\nTue 13:00-17:00\nWed 13:00-17:00\nThu 13:00-17:00\nFri 13:00-17:00\nSun 13:00-16:00",
	blockMinutes: 60,
	maxPerDay: 3,
	plan: { blocks: [], unplanned: [], made: 0 },
	inboxKind: "all",
	rules: {},
	toolTab: "work",
	links: "",
	school: "",
	autoSync: true,
	minutes: 30,
	claude: "claude",
	tab: "today",
	showDone: false,
	course: null,
	ticked: {},
};

/** Raise this whenever classes-skill.txt changes, so vaults get the new text. */
const SKILL_VERSION = 1;

export default class BrightClasses extends Plugin {
	settings: Settings = DEFAULTS;
	data: CanvasData | null = null;
	email: { synced: string; emails: Email[] } | null = null;
	private scheduleText = "";
	private planText = "";
	links: CourseLink[] = [];
	syncing = false;
	linked = false; // Bright Classes runs only in an Argo-Link vault
	ai = CLAUDE; // Codex in a vault set up for Codex
	needsSignIn = false;
	private status: HTMLElement | null = null;

	async onload() {
		this.settings = { ...structuredClone(DEFAULTS), ...((await this.loadData()) as Partial<Settings> | null) };
		this.linked = await hasArgoLink(this.app);
		this.ai = await assistant(this.app);
		await this.putSkill();
		this.links = parseLinks(this.settings.links);
		await this.applyStarter();
		this.registerView(VIEW, (leaf) => new ClassesView(leaf, this));
		this.addRibbonIcon("graduation-cap", "Open Bright Classes", () => void this.open());
		this.addCommand({ id: "open", name: "Open", callback: () => void this.open() });
		this.addCommand({ id: "sync", name: "Sync with Canvas now", callback: () => void this.sync(true) });
		this.addSettingTab(new ClassesSettings(this.app, this));
		this.status = this.addStatusBarItem();
		this.status.addClass("mod-clickable");
		this.status.addEventListener("click", () => void this.open());
		this.app.workspace.onLayoutReady(() => { if (this.linked) void this.reload(); window.setTimeout(() => void this.autoSync(), 20000); });
		this.registerInterval(window.setInterval(() => void this.autoSync(), 5 * 60 * 1000));
		const mine = (path: string) => [this.settings.dataPath, this.settings.emailPath, this.settings.scheduleNote, this.settings.planNote].some((x) => path === normalizePath(x));
		this.registerEvent(this.app.vault.on("modify", (f) => { if (mine(f.path)) void this.reload(); }));
		this.registerEvent(this.app.vault.on("create", (f) => { if (mine(f.path)) void this.reload(); }));
		const fromSetup = (f: { path: string }) => { if (f.path === STARTER) void this.applyStarter().then(() => this.reload()); };
		this.registerEvent(this.app.vault.on("create", fromSetup));
		this.registerEvent(this.app.vault.on("modify", fromSetup));
	}

	async saveSettings() { await this.saveData(this.settings); }

	/** The classes skill goes into an Argo-Link vault, where its assistant looks for skills. */
	async putSkill() {
		if (!this.linked) return;
		try { await installSkill(this.app, this.ai, SKILL, SKILL_VERSION); } catch (e) { console.error("Bright Classes couldn't write its skill", e); }
	}

	/** Study hours, block size and grade rules from raw/Profile/Add-ons.json, which the classes skill writes. Rules the student already set are kept. */
	async applyStarter() {
		type Starter = Partial<Pick<Settings, "studyHours" | "blockMinutes" | "maxPerDay" | "rules">>;
		const st = await newStarter<Starter>(this.app, "classes", this.settings.starterMade);
		if (!st) return;
		const q = st.data, s = this.settings;
		if (q.studyHours?.trim() && parseHours(q.studyHours).size) s.studyHours = q.studyHours.trim();
		if (q.blockMinutes && q.blockMinutes >= 15) s.blockMinutes = q.blockMinutes;
		if (q.maxPerDay && q.maxPerDay >= 1) s.maxPerDay = q.maxPerDay;
		s.rules = { ...(q.rules ?? {}), ...s.rules };
		s.starterMade = st.made;
		await this.saveSettings();
		new Notice("Bright Classes: study hours and grade weights set from your vault.");
	}

	async checkLink() {
		this.linked = await hasArgoLink(this.app);
		this.ai = await assistant(this.app);
		await this.putSkill();
		if (this.linked) await this.reload();
		else new Notice("Argo-Link isn't set up in this vault yet.");
		this.redraw();
	}

	school(): string { return (this.settings.school || this.data?.school || "").replace(/\/+$/, ""); }

	/** Every 5 minutes: sync if it's been longer than the chosen number of minutes. */
	async autoSync() {
		if (!this.linked || !this.settings.autoSync || !Platform.isDesktopApp || this.syncing || this.needsSignIn || !this.school()) return;
		const age = this.data?.synced ? Date.now() - new Date(this.data.synced).getTime() : Infinity;
		if (age >= this.settings.minutes * 60e3) await this.sync(false);
	}

	/** Reads Canvas in a hidden page. If Canvas wants a sign-in, a manual sync opens the sign-in window. */
	async sync(manual: boolean): Promise<boolean> {
		if (!this.linked) { if (manual) new Notice("Bright Classes needs Argo-Link in this vault."); return false; }
		if (!Platform.isDesktopApp) { new Notice(`Syncing runs on the desktop app. In ${this.ai.app}, say "${SYNC_ASK}".`); return false; }
		const school = this.school();
		if (!school) { new Notice("Add your school's Canvas address in Settings → Bright Classes first."); return false; }
		if (this.syncing) return false;
		this.syncing = true;
		this.redraw();
		try {
			const got = await syncHidden(school);
			if (got === "sign-in") {
				this.needsSignIn = true;
				if (manual) new SignInModal(this.app, school, async () => { this.needsSignIn = false; return this.sync(false); }).open();
				return false;
			}
			const data = parseData(JSON.stringify(got));
			const path = normalizePath(this.settings.dataPath), folder = path.split("/").slice(0, -1).join("/");
			if (folder && !(await this.app.vault.adapter.exists(folder))) await this.app.vault.createFolder(folder);
			await this.app.vault.adapter.write(path, JSON.stringify(data));
			this.needsSignIn = false;
			if (manual) new Notice(`Synced ${data.courses.length} classes and ${data.assignments.length} assignments.`);
			await this.reload();
			return true;
		} catch (e) {
			if (manual) new Notice(`Bright Classes couldn't sync: ${(e as Error).message}`, 8000);
			return false;
		} finally {
			this.syncing = false;
			this.redraw();
		}
	}

	private async readText(p: string): Promise<string | null> {
		const path = normalizePath(p);
		return (await this.app.vault.adapter.exists(path)) ? this.app.vault.adapter.read(path) : null;
	}

	async reload() {
		try {
			const t = await this.readText(this.settings.dataPath);
			this.data = t ? parseData(t) : null;
		} catch (e) {
			this.data = null;
			new Notice(`Bright Classes couldn't read ${this.settings.dataPath}: ${(e as Error).message}`);
		}
		try {
			const t = await this.readText(this.settings.emailPath);
			this.email = t ? parseEmail(t) : null;
		} catch { this.email = null; }
		this.scheduleText = (await this.readText(this.settings.scheduleNote)) ?? "";
		this.planText = (await this.readText(this.settings.planNote)) ?? "";
		this.redraw();
	}

	schedule() { return scheduleFrom(this.scheduleText, new Date()); }
	fourYear() { return planFrom(this.planText); }

	/** Does a name from a note ("BIO 101", "Writing", "[[CHEM 120 - Chemistry]]") mean this Canvas course? */
	sameCourse(name: string, c: Course): boolean {
		const n = name.toLowerCase().replace(/\s+/g, " ");
		return [shortName(c, this.links), c.code].some((x) => n.startsWith(x.toLowerCase()) || n.includes(` ${x.toLowerCase()} `));
	}

	colorFor(name: string): string | null {
		return this.data?.courses.find((c) => this.sameCourse(name, c))?.color ?? null;
	}

	/** Announcements, Canvas messages and school email, newest first. */
	inboxItems(courses: Course[]) {
		const items: { kind: string; title: string; course: string; color: string | null; from: string; date: string; text: string; action: string | null; url: string }[] = [];
		const by = (id: number | null) => courses.find((c) => c.id === id);
		for (const n of this.data?.announcements ?? []) {
			const c = by(n.course);
			if (c) items.push({ kind: "Announcement", title: n.title, course: shortName(c, this.links), color: c.color, from: "", date: n.posted, text: n.text, action: null, url: n.url });
		}
		for (const m of this.data?.messages ?? []) {
			const c = by(m.course);
			items.push({ kind: "Canvas message", title: m.subject, course: c ? shortName(c, this.links) : "", color: c?.color ?? null, from: m.from, date: m.date, text: m.text, action: null, url: m.url });
		}
		for (const e of this.email?.emails ?? []) {
			const c = courses.find((x) => e.course && this.sameCourse(e.course, x));
			items.push({ kind: "Email", title: e.subject, course: c ? shortName(c, this.links) : e.course ?? "", color: c?.color ?? null, from: e.from, date: e.date, text: e.snippet, action: e.action, url: e.url });
		}
		return items.sort((a, b) => b.date.localeCompare(a.date));
	}

	/** Open Canvas work and upcoming exams become study blocks in the study hours. */
	makeStudyPlan() {
		const now = new Date(), tasks: Task[] = [];
		if (this.data) {
			const skip = new Set(this.data.courses.filter((c) => hidden(c, this.links)).map((c) => c.id));
			for (const a of [...upcoming(this.data, this.settings.ticked, now, { showDone: false, skip }).values()].flat()) {
				const c = this.data.courses.find((x) => x.id === a.course);
				if (a.due && c) tasks.push({ id: String(a.id), title: a.name, course: shortName(c, this.links), due: new Date(a.due), url: a.url, kind: kindOf(a.name) });
			}
		}
		for (const e of this.schedule().exams) {
			const due = new Date(e.date.getFullYear(), e.date.getMonth(), e.date.getDate(), 0, e.start ?? 8 * 60);
			const title = /exam|quiz|test|final|midterm/i.test(e.course) ? e.course : `${e.course} exam`;
			tasks.push({ id: `exam-${isoDay(e.date)}-${safeName(e.course)}`, title, course: e.course, due, url: "", kind: kindOf(`${title} exam`) === "quiz" ? "quiz" : "exam" });
		}
		const p = makePlan(tasks, parseHours(this.settings.studyHours), this.settings.blockMinutes, this.settings.maxPerDay, now);
		this.settings.plan = { ...p, made: Date.now() };
		void this.saveSettings();
		new Notice(p.blocks.length ? `Planned ${p.blocks.length} study blocks.` : "Nothing to plan in the next 2 weeks.");
	}

	async exportPlan() {
		const path = normalizePath(`${this.settings.dataPath.split("/").slice(0, -1).join("/") || "."}/Study plan.ics`);
		await this.app.vault.adapter.write(path, toIcs(this.settings.plan.blocks, new Date()));
		new Notice(`Saved ${path}. Open it from Finder or Explorer to add every block to your calendar (Google Calendar: Settings → Import).`, 10000);
	}

	async openPath(p: string) {
		const f = this.app.vault.getAbstractFileByPath(normalizePath(p));
		if (f instanceof TFile) await this.show(f);
	}

	async makeScheduleNote() {
		const term = termFor(new Date()), courses = (this.data?.courses ?? []).filter((c) => !hidden(c, this.links));
		const rows = courses.length ? courses.map((c) => `| ${shortName(c, this.links)} | | | | |`) : ["| | | | | |"];
		const text = ["---", "type: schedule", "---", "# Class Schedule", "", "Days: M T W R(Thu) F, or Mon/Thu. Times like 9:00–9:50 or 2:00–3:15 (1–7 o'clock means afternoon).", "",
			`## ${term}`, "| Class | Days | Time | Where | Instructor |", "| --- | --- | --- | --- | --- |", ...rows, "",
			`## Exams (${term})`, "| Date | Time | Class | Where |", "| --- | --- | --- | --- |", "| | | | |", ""].join("\n");
		await this.show(await this.write(normalizePath(this.settings.scheduleNote), text));
	}

	async makePlanNote() {
		const term = termFor(new Date());
		const text = ["---", "type: plan", "---", "# Four-Year Plan", "", "Status: done, now, enrolled or planned.", "",
			`## ${term}`, "| Course | Name | Units | Status | Counts for |", "| --- | --- | --- | --- | --- |", "| | | | now | |", "",
			"## Requirements", "- [ ] ", ""].join("\n");
		await this.show(await this.write(normalizePath(this.settings.planNote), text));
	}

	planPrompt(): string {
		return `Check my four-year plan (${this.settings.planNote}) against my degree requirements, the catalog and prerequisites: a "## <Term> <Year>" table per term (Course | Name | Units | Status | Counts for) and a "## Requirements" checklist. Fix what's missing, flag anything that doesn't fit, and tell me what to ask my advisor.`;
	}

	redraw() {
		for (const leaf of this.app.workspace.getLeavesOfType(VIEW)) (leaf.view as ClassesView).draw();
		if (!this.status) return;
		if (this.needsSignIn) { this.status.setText("🎓 Sign in to sync"); return; }
		if (!this.data) { this.status.setText(""); return; }
		const skip = new Set(this.data.courses.filter((c) => hidden(c, this.links)).map((c) => c.id));
		const g = upcoming(this.data, this.settings.ticked, new Date(), { showDone: false, skip });
		const n = (["Today", "Tomorrow", "This week"] as const).reduce((s, b) => s + (g.get(b)?.length ?? 0), 0);
		const late = g.get("Past due")?.length ?? 0;
		this.status.setText(`🎓 ${n} due this week${late ? ` · ${late} past due` : ""}`);
	}

	async open() {
		const { workspace } = this.app;
		const leaf = workspace.getLeavesOfType(VIEW)[0] ?? workspace.getLeaf("tab");
		await leaf.setViewState({ type: VIEW, active: true });
		await workspace.revealLeaf(leaf);
	}

	ask(prompt: string) {
		const a = this.app.vault.adapter;
		askClaude(a instanceof FileSystemAdapter ? a.getBasePath() : null, prompt, commandFor(this.ai, this.settings.claude), this.ai.app);
	}

	workPrompt(a: Assignment, c: Course): string {
		const short = shortName(c, this.links);
		return `Start my ${short} assignment "${a.name}" (due ${dueText(a.due)}, ${a.url}). Make or open its note in ${this.settings.assignmentFolder}/${safeName(short)}, read the instructions on Canvas, and do the work as far as this class's AI rules allow (check them first; never do work they ban). Never submit anything.`;
	}

	private find(title: string): TFile | null {
		return this.app.vault.getMarkdownFiles().find((f) => f.basename === title) ?? null;
	}

	hubFor(c: Course): TFile | null {
		const link = this.links.find((l) => l.code === c.code);
		if (link?.hub) return this.find(link.hub);
		const short = shortName(c, this.links);
		return this.app.vault.getMarkdownFiles().find((f) => f.basename === short || f.basename.startsWith(`${short} - `) || f.basename.startsWith(`${c.code} - `)) ?? null;
	}

	noteFor(a: Assignment, c: Course): TFile | null { return this.find(assignmentTitle(a, c, this.links)); }

	/** Every note that belongs to a class, newest first. */
	classNotes(c: Course): { file: TFile; date: string; kind: string }[] {
		const data = normalizePath(this.settings.dataPath);
		return this.app.vault.getMarkdownFiles()
			.filter((f) => f.path !== data)
			.map((f) => ({ f, fm: this.app.metadataCache.getFileCache(f)?.frontmatter }))
			.filter(({ f, fm }) => belongsTo(f.path, fm?.course, c, this.links))
			.map(({ f, fm }) => ({ file: f, date: noteDate(fm, f.basename, f.stat.ctime), kind: noteKind(fm, f.path) }))
			.sort((x, y) => y.date.localeCompare(x.date) || x.file.basename.localeCompare(y.file.basename));
	}

	lessons(): TFile[] {
		const root = normalizePath(this.settings.lessonsFolder) + "/";
		return this.app.vault.getMarkdownFiles().filter((f) => f.path.startsWith(root)).sort((x, y) => y.basename.localeCompare(x.basename));
	}

	private async write(path: string, text: string): Promise<TFile> {
		const folder = path.split("/").slice(0, -1).join("/");
		if (folder && !this.app.vault.getAbstractFileByPath(folder)) await this.app.vault.createFolder(folder);
		return this.app.vault.create(path, text);
	}

	private async show(f: TFile) { await this.app.workspace.getLeaf("tab").openFile(f); }

	async openAssignment(a: Assignment, c: Course) {
		const existing = this.noteFor(a, c);
		if (existing) return this.show(existing);
		const short = safeName(shortName(c, this.links));
		const path = normalizePath(`${this.settings.assignmentFolder}/${short}/${assignmentTitle(a, c, this.links)}.md`);
		await this.show(await this.write(path, assignmentNote(a, c, this.links, this.hubFor(c)?.basename ?? null)));
	}

	async openHub(c: Course) {
		const hub = this.hubFor(c);
		if (hub) return this.show(hub);
		const short = safeName(shortName(c, this.links));
		const text = ["---", "type: course", `course: ${short}`, "---", `# ${short}`, "", c.name, "", `[Open on Canvas](${c.url})`, "", "## Notes", ""].join("\n");
		await this.show(await this.write(normalizePath(`${this.settings.classFolder}/${short}.md`), text));
	}

	async openClassNote(c: Course) {
		const short = safeName(shortName(c, this.links)), day = new Date();
		const path = normalizePath(`${this.settings.classFolder}/${short} Class Notes/${isoDay(day)} ${short}.md`);
		const f = this.app.vault.getAbstractFileByPath(path);
		if (f instanceof TFile) return this.show(f);
		await this.show(await this.write(path, classNote(c, this.links, this.hubFor(c)?.basename ?? null, day)));
	}
}

class ClassesSettings extends PluginSettingTab {
	constructor(app: App, private plugin: BrightClasses) { super(app, plugin); }
	display() {
		const el = this.containerEl, p = this.plugin, s = p.settings;
		el.empty();
		new Setting(el).setName("Syncing").setHeading();
		new Setting(el).setName("Canvas address").setDesc("Your school's Canvas, for example https://canvas.yourschool.edu").addText((t) => t.setValue(s.school || p.data?.school || "").setPlaceholder("https://canvas.yourschool.edu").onChange(async (v) => { s.school = v.trim(); await p.saveSettings(); }));
		new Setting(el).setName("Sign in to Canvas").setDesc("Opens Canvas inside Obsidian so Bright Classes can read your classes. Do it again if syncing asks you to.").addButton((b) => b.setButtonText("Sign in").onClick(() => void p.sync(true)));
		new Setting(el).setName("Sync on its own").setDesc("While Obsidian is open, read Canvas again when the data is older than the minutes below.").addToggle((t) => t.setValue(s.autoSync).onChange(async (v) => { s.autoSync = v; await p.saveSettings(); }));
		new Setting(el).setName("Minutes between syncs").addSlider((sl) => sl.setLimits(15, 240, 15).setValue(s.minutes).onChange(async (v) => { s.minutes = v; await p.saveSettings(); }));
		new Setting(el).setName("Data file").setDesc(`Where the synced data is saved (${p.ai.name}'s ${p.ai.skill}classes skill writes the same file).`).addText((t) => t.setValue(s.dataPath).onChange(async (v) => { s.dataPath = v.trim() || DEFAULTS.dataPath; await p.saveSettings(); await p.reload(); }));

		new Setting(el).setName("Notes").setHeading();
		new Setting(el).setName("Assignment notes folder").setDesc("New assignment notes go in a folder per class inside this one.").addText((t) => t.setValue(s.assignmentFolder).onChange(async (v) => { s.assignmentFolder = v.trim() || DEFAULTS.assignmentFolder; await p.saveSettings(); }));
		new Setting(el).setName("Class notes folder").setDesc("Where class notes and new class hub notes go.").addText((t) => t.setValue(s.classFolder).onChange(async (v) => { s.classFolder = v.trim() || DEFAULTS.classFolder; await p.saveSettings(); }));
		new Setting(el).setName("Class schedule note").setDesc("A table per term (Class, Days, Time, Where) and an Exams table. The Schedule and Today tabs read it.").addText((t) => t.setValue(s.scheduleNote).onChange(async (v) => { s.scheduleNote = v.trim() || DEFAULTS.scheduleNote; await p.saveSettings(); await p.reload(); }));
		new Setting(el).setName("Four-year plan note").setDesc("A table per term (Course, Name, Units, Status) and a Requirements checklist.").addText((t) => t.setValue(s.planNote).onChange(async (v) => { s.planNote = v.trim() || DEFAULTS.planNote; await p.saveSettings(); await p.reload(); }));
		new Setting(el).setName("School email file").setDesc(`${p.ai.name}'s ${p.ai.skill}classes skill saves class emails here, since Obsidian can't read Gmail.`).addText((t) => t.setValue(s.emailPath).onChange(async (v) => { s.emailPath = v.trim() || DEFAULTS.emailPath; await p.saveSettings(); await p.reload(); }));
		new Setting(el).setName("Study block length (minutes)").addSlider((sl) => sl.setLimits(30, 120, 15).setValue(s.blockMinutes).onChange(async (v) => { s.blockMinutes = v; await p.saveSettings(); }));
		new Setting(el).setName("Most study blocks a day").addSlider((sl) => sl.setLimits(1, 8, 1).setValue(s.maxPerDay).onChange(async (v) => { s.maxPerDay = v; await p.saveSettings(); }));
		new Setting(el).setName("Lessons folder").setDesc(`Where ${p.ai.skill}teach saves lessons; listed on the Teach me tab.`).addText((t) => t.setValue(s.lessonsFolder).onChange(async (v) => { s.lessonsFolder = v.trim() || DEFAULTS.lessonsFolder; await p.saveSettings(); }));
		new Setting(el).setName("Your classes").setDesc("One per line: course code | the name you use | its main note | extra folders (comma-separated). Or: course code | hide. Notes count for a class if their course property matches, they sit in a folder named for the class or one of its extra folders, or the class name is in their name.")
			.addTextArea((t) => {
				t.setValue(s.links).setPlaceholder("ENGL 110 | Writing | Writing Seminar | Notes/Essays\nCHPL 100 | hide").onChange(async (v) => { s.links = v; p.links = parseLinks(v); await p.saveSettings(); p.redraw(); });
				t.inputEl.rows = 8;
				t.inputEl.addClass("bc-settings-area");
			});
		if (p.data) el.createEl("p", { cls: "setting-item-description", text: `Course codes in your synced data: ${p.data.courses.map((c) => `${c.code} (${c.name})`).join(", ")}` });

		new Setting(el).setName(p.ai.name).setHeading();
		new Setting(el).setName(`${p.ai.app} command`).setDesc("The Do the work, Teach me and Guide me tabs open this in a new terminal in your vault, and copy the request too.").addText((t) => t.setValue(commandFor(p.ai, s.claude)).onChange(async (v) => { s.claude = v.trim() || "claude"; await p.saveSettings(); }));
		new Setting(el).setName("Clear ticked-off items").setDesc("Untick everything you marked done by hand.").addButton((b) => b.setButtonText("Clear").onClick(async () => { s.ticked = {}; await p.saveSettings(); p.redraw(); }));
	}
}
