import { showNeedsArgoLink } from "./argo";
import { ItemView, type WorkspaceLeaf } from "obsidian";
import {
	BUCKETS, agoText, dueText, hidden, isDone, shortName, upcoming,
	type Assignment, type CanvasData, type Course, type GradeItem,
} from "./data";
import { computeGrade, letter, scoreNeeded, usesPoints, withRules } from "./grades";
import { termFor, type Meeting } from "./planning";
import { googleLink } from "./planner";
import type BrightClasses from "./main";

export const VIEW = "bright-classes";
const TABS: [string, string][] = [
	["today", "Today"], ["due", "Due"], ["schedule", "Schedule"], ["classes", "Classes"], ["notes", "Notes"], ["grades", "Grades"],
	["inbox", "Inbox"], ["plan", "Study plan"], ["years", "4-year plan"], ["tools", "Claude tools"],
];
const TOOLS: [string, string][] = [["work", "Do the work"], ["teach", "Teach me"], ["guide", "Guide me"], ["quiz", "Quiz me"], ["check", "Check my work"], ["more", "More"]];
const STATUS: Record<string, string> = { open: "", submitted: "Submitted", late: "Submitted late", graded: "Graded", missing: "Missing", excused: "Excused" };
const hhmm = (m: number) => new Date(2000, 0, 1, 0, m).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
const dayText = (d: Date) => d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });

export class ClassesView extends ItemView {
	private search = "";
	private whatIf: Record<string, number> = {};
	private openBoxes = new Set<string>();
	private term = "";
	constructor(leaf: WorkspaceLeaf, private plugin: BrightClasses) { super(leaf); }
	getViewType() { return VIEW; }
	getDisplayText() { return "Bright Classes"; }
	getIcon() { return "graduation-cap"; }
	async onOpen() { this.contentEl.addClass("bc-root"); this.draw(); }
	async onClose() { /* nothing to clean up */ }

	draw() {
		const el = this.contentEl, p = this.plugin, s = p.settings, data = p.data;
		const scroll = el.querySelector(".bc-body")?.scrollTop ?? 0;
		el.empty();
		if (!p.linked) { showNeedsArgoLink(el, "Bright Classes", () => void p.checkLink(), p.ai); return; }
		const top = el.createDiv("bc-top");
		top.createSpan({ cls: "bc-brand", text: "BRIGHT CLASSES" });
		const tabs = top.createDiv("bc-tabs");
		for (const [id, label] of TABS) {
			const b = tabs.createEl("button", { cls: "bc-chip", text: label.replace("Claude", p.ai.name) });
			b.toggleClass("is-on", s.tab === id);
			b.addEventListener("click", () => { s.tab = id; void p.saveSettings(); this.draw(); });
		}
		const sync = top.createDiv("bc-sync");
		sync.createSpan({ cls: "bc-muted", text: p.syncing ? "Syncing…" : p.needsSignIn ? "Sign in to sync" : data ? `Synced ${agoText(data.synced, new Date())}` : "Not synced yet" });
		const btn = sync.createEl("button", { cls: "bc-chip", text: p.needsSignIn ? "Sign in" : "Sync now" });
		btn.disabled = p.syncing;
		btn.addEventListener("click", () => void p.sync(true));

		const body = el.createDiv("bc-body");
		window.requestAnimationFrame(() => { body.scrollTop = scroll; });
		const courses = data ? data.courses.filter((c) => !hidden(c, p.links)) : [];
		const needsData: Record<string, (d: CanvasData) => void> = {
			due: (d) => this.due(body, d, courses), classes: (d) => this.classes(body, d, courses), grades: (d) => this.grades(body, d, courses),
		};
		if (needsData[s.tab]) { if (!data) this.empty(body); else needsData[s.tab](data); return; }
		const screens: Record<string, () => void> = {
			schedule: () => this.schedule(body), notes: () => this.notes(body, courses), inbox: () => this.inbox(body, courses),
			plan: () => this.plan(body), years: () => this.years(body), tools: () => this.tools(body, courses),
		};
		(screens[s.tab] ?? (() => this.today(body, courses)))();
	}

	// ---------- shared pieces ----------

	private empty(body: HTMLElement) {
		const p = this.plugin;
		const box = body.createDiv("bc-empty");
		box.createEl("h3", { text: "Connect your classes" });
		box.createEl("p", { text: "Sign in to Canvas once inside Bright Classes. After that it reads your classes on its own every 30 minutes. It only reads; it never changes anything on Canvas." });
		box.createEl("button", { cls: "mod-cta", text: "Sign in to Canvas" }).addEventListener("click", () => void p.sync(true));
		box.createEl("p", { cls: "bc-muted", text: `Using ${p.ai.app}? You can also say "Sync my classes" and ${p.ai.name} reads Canvas through your browser.` });
	}

	private colored(el: HTMLElement, color: string | null | undefined) { el.setCssProps({ "--bc-color": color ?? "var(--interactive-accent)" }); }
	private dot(parent: HTMLElement, color: string | null | undefined) { this.colored(parent.createSpan("bc-dot"), color); }
	private section(body: HTMLElement, title: string): HTMLElement {
		const sec = body.createDiv("bc-section");
		sec.createEl("h4", { text: title });
		return sec;
	}
	private button(parent: HTMLElement, text: string, onClick: () => void, cta = false): HTMLButtonElement {
		const b = parent.createEl("button", { cls: cta ? "bc-chip mod-cta" : "bc-chip", text });
		b.addEventListener("click", onClick);
		return b;
	}

	private courseFilter(body: HTMLElement, courses: Course[], extra?: (row: HTMLElement) => void) {
		const p = this.plugin, s = p.settings;
		const row = body.createDiv("bc-filter");
		this.button(row, "All classes", () => { s.course = null; void p.saveSettings(); this.draw(); }).toggleClass("is-on", s.course === null);
		for (const c of courses) {
			const b = row.createEl("button", { cls: "bc-chip" });
			this.dot(b, c.color);
			b.appendText(shortName(c, p.links));
			b.toggleClass("is-on", s.course === c.id);
			b.addEventListener("click", () => { s.course = c.id; void p.saveSettings(); this.draw(); });
		}
		extra?.(row);
	}

	private picked(courses: Course[]): Course[] {
		const id = this.plugin.settings.course;
		return id === null ? courses : courses.filter((c) => c.id === id);
	}

	private row(parent: HTMLElement, a: Assignment, data: CanvasData, work = false) {
		const p = this.plugin, c = data.courses.find((x) => x.id === a.course);
		if (!c) return;
		const done = isDone(a, p.settings.ticked);
		const r = parent.createDiv("bc-row");
		r.toggleClass("is-done", done);
		this.colored(r, c.color);
		if (!work) {
			const box = r.createEl("input", { type: "checkbox" });
			box.checked = done;
			box.disabled = done && !p.settings.ticked[a.id];
			box.setAttr("aria-label", "Done");
			box.addEventListener("change", () => {
				if (box.checked) p.settings.ticked[a.id] = true; else delete p.settings.ticked[a.id];
				void p.saveSettings(); this.draw();
			});
		}
		const main = r.createDiv("bc-main");
		const t = main.createDiv("bc-title");
		t.createSpan({ cls: "bc-code", text: shortName(c, p.links) });
		t.appendText(a.name);
		const meta = main.createDiv("bc-muted");
		meta.appendText(dueText(a.due));
		if (a.points) meta.appendText(` · ${a.points} pts`);
		if (!a.online) meta.appendText(" · on paper or in class");
		const note = p.noteFor(a, c);
		if (work && note) {
			const st: unknown = p.app.metadataCache.getFileCache(note)?.frontmatter?.status;
			if (typeof st === "string") meta.appendText(` · note: ${st}`);
		}
		const st = a.status === "graded" && a.score !== null ? `Graded ${a.score}/${a.points ?? "?"}` : STATUS[a.status];
		if (st) r.createSpan({ cls: `bc-badge bc-${a.status}`, text: st });
		if (work) this.button(r, `Start with ${p.ai.name}`, () => p.ask(p.workPrompt(a, c)), true);
		this.button(r, note ? "Open note" : "Make note", () => void p.openAssignment(a, c).then(() => this.draw()));
		this.button(r, "Canvas", () => window.open(a.url));
	}

	private meetingRow(parent: HTMLElement, m: Meeting, now: Date | null) {
		const p = this.plugin, r = parent.createDiv("bc-row bc-slim");
		this.colored(r, p.colorFor(m.course));
		const mins = now ? now.getHours() * 60 + now.getMinutes() : -1;
		if (now && mins >= m.start && mins < m.end) r.addClass("is-now");
		r.createSpan({ cls: "bc-time", text: `${hhmm(m.start)}–${hhmm(m.end)}` });
		const main = r.createDiv("bc-main");
		main.createDiv({ cls: "bc-title", text: m.course });
		const meta = [m.where, m.who].filter(Boolean).join(" · ");
		if (meta) main.createDiv({ cls: "bc-muted", text: meta });
		if (now && mins >= m.start && mins < m.end) r.createSpan({ cls: "bc-badge bc-graded", text: "Now" });
	}

	// ---------- Today ----------

	private today(body: HTMLElement, courses: Course[]) {
		const p = this.plugin, now = new Date(), data = p.data;
		const head = body.createDiv("bc-hello");
		head.createEl("h2", { text: now.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" }) });
		head.createSpan({ cls: "bc-muted", text: termFor(now) });

		const sched = p.schedule();
		const term = sched.meetings.get(termFor(now)) ?? [];
		const todays = term.filter((m) => m.days.includes(now.getDay())).sort((a, b) => a.start - b.start);
		const sec = this.section(body, `Classes today · ${todays.length}`);
		if (!todays.length) sec.createDiv({ cls: "bc-muted", text: sched.terms.length ? "No classes today." : "Add your class times to see them here: Schedule tab → Make my schedule note." });
		for (const m of todays) this.meetingRow(sec, m, now);

		const soon = sched.exams.filter((e) => e.date.getTime() >= new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() && e.date.getTime() - now.getTime() < 21 * 864e5);
		if (soon.length) {
			const ex = this.section(body, `Exams in the next 3 weeks · ${soon.length}`);
			for (const e of soon) {
				const r = ex.createDiv("bc-row bc-slim");
				this.colored(r, p.colorFor(e.course));
				const days = Math.round((new Date(e.date.getFullYear(), e.date.getMonth(), e.date.getDate()).getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 864e5);
				r.createSpan({ cls: "bc-time", text: days === 0 ? "Today" : days === 1 ? "Tomorrow" : `In ${days} days` });
				const main = r.createDiv("bc-main");
				main.createDiv({ cls: "bc-title", text: e.course });
				main.createDiv({ cls: "bc-muted", text: [dayText(e.date), e.time, e.where].filter(Boolean).join(" · ") });
			}
		}

		if (data) {
			const skip = new Set(data.courses.filter((c) => hidden(c, p.links)).map((c) => c.id));
			const g = upcoming(data, p.settings.ticked, now, { showDone: false, skip });
			const due = [...(g.get("Today") ?? []), ...(g.get("Tomorrow") ?? [])];
			const d = this.section(body, `Due today and tomorrow · ${due.length}`);
			if (!due.length) d.createDiv({ cls: "bc-muted", text: "Nothing due today or tomorrow." });
			for (const a of due) this.row(d, a, data);
			const late = g.get("Past due")?.length ?? 0;
			if (late) this.button(d, `${late} past due: see the Due tab`, () => { p.settings.tab = "due"; void p.saveSettings(); this.draw(); });
		} else this.empty(body);

		const blocks = p.settings.plan.blocks.filter((b) => new Date(b.start).toDateString() === now.toDateString());
		if (blocks.length) {
			const st = this.section(body, `Study blocks today · ${blocks.length}`);
			for (const b of blocks) {
				const r = st.createDiv("bc-row bc-slim");
				this.colored(r, p.colorFor(b.course));
				r.createSpan({ cls: "bc-time", text: `${new Date(b.start).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}` });
				r.createDiv({ cls: "bc-main bc-title", text: b.title });
			}
		}

		const items = p.inboxItems(courses).filter((i) => i.action || now.getTime() - new Date(i.date).getTime() < 2 * 864e5).slice(0, 6);
		if (items.length) {
			const ib = this.section(body, "New and needs action");
			for (const i of items) this.inboxRow(ib, i);
			this.button(ib, "Open the inbox", () => { p.settings.tab = "inbox"; void p.saveSettings(); this.draw(); });
		}
	}

	// ---------- Due ----------

	private due(body: HTMLElement, data: CanvasData, courses: Course[]) {
		const p = this.plugin, s = p.settings;
		this.courseFilter(body, courses, (row) => {
			const done = row.createEl("label", { cls: "bc-toggle" });
			const box = done.createEl("input", { type: "checkbox" });
			box.checked = s.showDone;
			box.addEventListener("change", () => { s.showDone = box.checked; void p.saveSettings(); this.draw(); });
			done.appendText(" Show done");
		});
		const skip = new Set(data.courses.filter((c) => hidden(c, p.links)).map((c) => c.id));
		const groups = upcoming(data, s.ticked, new Date(), { showDone: s.showDone, course: s.course ?? undefined, skip });
		let any = false;
		for (const b of BUCKETS) {
			const list = groups.get(b)!;
			if (!list.length) continue;
			any = true;
			const sec = this.section(body, `${b} · ${list.length}`);
			if (b === "Past due") sec.createDiv({ cls: "bc-muted bc-hint", text: "Not handed in on Canvas. Paper work never shows as handed in, so tick it off yourself once it's in." });
			for (const a of list) this.row(sec, a, data);
		}
		if (!any) body.createDiv({ cls: "bc-empty", text: s.showDone ? "Nothing in this window." : "Nothing left to do. Nice." });
	}

	// ---------- Schedule ----------

	private schedule(body: HTMLElement) {
		const p = this.plugin, sched = p.schedule(), now = new Date();
		if (!sched.terms.length && !sched.exams.length) {
			const box = body.createDiv("bc-empty");
			box.createEl("h3", { text: "No class schedule yet" });
			box.createEl("p", { text: `Bright Classes reads your class times from a note (${p.settings.scheduleNote}): a table per term with Class, Days, Time and Where, and an Exams table.` });
			this.button(box, "Make my schedule note", () => void p.makeScheduleNote(), true);
			this.button(box, `Ask ${p.ai.name} to fill it in`, () => p.ask(`Fill in my class schedule note (${p.settings.scheduleNote}) from my registration, syllabi and calendar: a "## <Term>" table per term with Class | Days | Time | Where | Instructor, and an "## Exams" table with Date | Time | Class | Where. Check each time against an official source.`));
			return;
		}
		const cur = termFor(now);
		if (!this.term || !sched.terms.includes(this.term)) this.term = sched.terms.includes(cur) ? cur : sched.terms[0] ?? "";
		const row = body.createDiv("bc-filter");
		for (const t of sched.terms) this.button(row, t, () => { this.term = t; this.draw(); }).toggleClass("is-on", this.term === t);
		this.button(row, "Edit", () => void p.openPath(p.settings.scheduleNote));

		const meetings = sched.meetings.get(this.term) ?? [];
		const days = [1, 2, 3, 4, 5, 6, 0].filter((d) => d < 6 && d > 0 || meetings.some((m) => m.days.includes(d)));
		const first = Math.min(8 * 60, ...meetings.map((m) => m.start)), last = Math.max(17 * 60, ...meetings.map((m) => m.end));
		const startH = Math.floor(first / 60), endH = Math.ceil(last / 60), px = 48;
		const grid = body.createDiv("bc-week");
		grid.setCssProps({ "--bc-cols": String(days.length), "--bc-height": `${(endH - startH) * px}px` });
		const times = grid.createDiv("bc-week-times");
		times.createDiv("bc-week-head");
		const col = times.createDiv("bc-week-col");
		for (let h = startH; h < endH; h++) col.createDiv({ cls: "bc-week-hour", text: hhmm(h * 60) }).setCssProps({ top: `${(h - startH) * px}px` });
		const isThisTerm = this.term === cur;
		const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
		for (const d of days) {
			const c = grid.createDiv("bc-week-day");
			const date = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + ((d + 6) % 7));
			const head = c.createDiv({ cls: "bc-week-head", text: date.toLocaleDateString(undefined, { weekday: "short" }) + (isThisTerm ? ` ${date.getDate()}` : "") });
			if (isThisTerm && date.toDateString() === now.toDateString()) head.addClass("is-today");
			const lane = c.createDiv("bc-week-col");
			for (let h = startH; h < endH; h++) lane.createDiv("bc-week-line").setCssProps({ top: `${(h - startH) * px}px` });
			const place = (start: number, end: number, cls: string, title: string, sub: string, color: string | null | undefined, onClick?: () => void) => {
				const b = lane.createDiv(`bc-week-block ${cls}`);
				this.colored(b, color);
				const h = Math.max(((end - start) / 60) * px - 2, 18);
				b.setCssProps({ top: `${((start - startH * 60) / 60) * px}px`, height: `${h}px` });
				b.createDiv({ cls: "bc-week-title", text: title });
				if (sub && h >= 34) b.createDiv({ cls: "bc-week-sub", text: sub });
				b.setAttr("title", [title, sub].filter(Boolean).join(" · "));
				if (onClick) b.addEventListener("click", onClick);
			};
			for (const m of meetings.filter((x) => x.days.includes(d))) place(m.start, m.end, "", m.course, `${hhmm(m.start)} ${m.where}`.trim(), p.colorFor(m.course));
			if (isThisTerm) {
				for (const b of p.settings.plan.blocks.filter((x) => new Date(x.start).toDateString() === date.toDateString())) {
					const s0 = new Date(b.start), mins = s0.getHours() * 60 + s0.getMinutes();
					if (mins >= startH * 60 && mins < endH * 60) place(mins, mins + (b.end - b.start) / 6e4, "is-study", b.title.replace(/^Study: /, ""), "study", p.colorFor(b.course), () => window.open(googleLink(b)));
				}
				for (const e of sched.exams.filter((x) => x.date.toDateString() === date.toDateString() && x.start !== null)) place(e.start!, e.end ?? e.start! + 120, "is-exam", /exam|quiz|test|final/i.test(e.course) ? e.course : `${e.course} exam`, e.time, p.colorFor(e.course));
			}
		}

		if (sched.exams.length) {
			const ex = this.section(body, "Exams");
			for (const e of sched.exams) {
				const r = ex.createDiv("bc-row bc-slim");
				this.colored(r, p.colorFor(e.course));
				r.toggleClass("is-done", e.date.getTime() < new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime());
				r.createSpan({ cls: "bc-time", text: dayText(e.date) });
				const main = r.createDiv("bc-main");
				main.createDiv({ cls: "bc-title", text: e.course });
				main.createDiv({ cls: "bc-muted", text: [e.time, e.where].filter(Boolean).join(" · ") });
			}
		}
	}

	// ---------- Classes ----------

	private classes(body: HTMLElement, data: CanvasData, courses: Course[]) {
		const p = this.plugin, now = new Date();
		const grid = body.createDiv("bc-grid");
		for (const c of courses) {
			const card = grid.createDiv("bc-card");
			this.colored(card, c.color);
			const h = card.createDiv("bc-card-head");
			h.createDiv({ cls: "bc-card-code", text: shortName(c, p.links) });
			h.createDiv({ cls: "bc-muted", text: c.name });
			if (c.grade || c.score !== null) h.createDiv({ cls: "bc-grade", text: [c.grade, c.score !== null ? `${c.score}%` : ""].filter(Boolean).join(" · ") });
			const meets = (p.schedule().meetings.get(termFor(now)) ?? []).filter((m) => p.sameCourse(m.course, c));
			if (meets.length) h.createDiv({ cls: "bc-muted", text: meets.map((m) => `${m.days.map((d) => "UMTWRFS"[d]).join("")} ${hhmm(m.start)}${m.where ? ` · ${m.where}` : ""}`).join(" · ") });
			const next = data.assignments.filter((a) => a.course === c.id && a.due && new Date(a.due) > now && !isDone(a, p.settings.ticked))
				.sort((x, y) => x.due!.localeCompare(y.due!)).slice(0, 3);
			const list = card.createDiv("bc-card-list");
			if (!next.length) list.createDiv({ cls: "bc-muted", text: "Nothing due soon" });
			for (const a of next) {
				const li = list.createDiv("bc-card-item");
				li.createSpan({ text: a.name });
				li.createSpan({ cls: "bc-muted", text: dueText(a.due) });
				li.addEventListener("click", () => void p.openAssignment(a, c));
			}
			const news = data.announcements.filter((n) => n.course === c.id).sort((x, y) => y.posted.localeCompare(x.posted))[0];
			if (news) card.createDiv({ cls: "bc-muted bc-news-line", text: `📣 ${news.title}` });
			const files = data.files.filter((f) => f.course === c.id).slice(0, 5);
			if (files.length) {
				const det = card.createEl("details", { cls: "bc-files" });
				det.createEl("summary", { cls: "bc-muted", text: `Recent files · ${files.length}` });
				for (const f of files) {
					const a = det.createDiv({ cls: "bc-card-item", text: f.name });
					a.addEventListener("click", () => window.open(f.url));
				}
			}
			const btns = card.createDiv("bc-card-btns");
			this.button(btns, "Class note", () => void p.openHub(c));
			this.button(btns, "Today's notes", () => void p.openClassNote(c));
			this.button(btns, `All notes · ${p.classNotes(c).length}`, () => { p.settings.tab = "notes"; p.settings.course = c.id; void p.saveSettings(); this.draw(); });
			if (c.syllabus) this.button(btns, "Syllabus", () => window.open(c.syllabus));
			this.button(btns, "Canvas", () => window.open(c.url));
		}
	}

	// ---------- Notes ----------

	private notes(body: HTMLElement, courses: Course[]) {
		const p = this.plugin;
		if (!courses.length) { body.createDiv({ cls: "bc-empty", text: "Sync your classes first, so Bright Classes knows which classes to group notes by." }); return; }
		this.courseFilter(body, courses, (row) => {
			const box = row.createEl("input", { type: "search", cls: "bc-search", placeholder: "Search note names" });
			box.value = this.search;
			box.addEventListener("input", () => {
				this.search = box.value;
				const q = this.search.toLowerCase();
				body.querySelectorAll<HTMLElement>(".bc-note").forEach((n) => n.toggle(!q || (n.dataset.name ?? "").includes(q)));
			});
		});
		const q = this.search.toLowerCase();
		for (const c of this.picked(courses)) {
			const list = p.classNotes(c);
			const sec = body.createEl("details", { cls: "bc-section bc-notes" });
			sec.open = true;
			this.colored(sec, c.color);
			const h = sec.createEl("summary");
			this.dot(h, c.color);
			h.appendText(`${shortName(c, p.links)} · ${list.length} notes`);
			if (!list.length) { sec.createDiv({ cls: "bc-muted", text: "No notes for this class yet. Add the class's folder in settings if its notes live somewhere else." }); continue; }
			let month = "";
			for (const n of list) {
				const m = n.date.slice(0, 7);
				if (m !== month) { month = m; sec.createDiv({ cls: "bc-month", text: new Date(`${m}-15T12:00`).toLocaleDateString(undefined, { month: "long", year: "numeric" }) }); }
				const r = sec.createDiv("bc-note");
				r.dataset.name = n.file.basename.toLowerCase();
				r.toggle(!q || r.dataset.name.includes(q));
				r.createSpan({ cls: "bc-muted bc-note-date", text: new Date(`${n.date}T12:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" }) });
				r.createSpan({ cls: "bc-note-name", text: n.file.basename });
				r.createSpan({ cls: "bc-badge", text: n.kind });
				r.addEventListener("click", () => void p.app.workspace.getLeaf("tab").openFile(n.file));
			}
		}
	}

	/** Keeps a fold-out box open or closed the way you left it, even when the view redraws. */
	private keepOpen(det: HTMLDetailsElement, key: string) {
		det.open = this.openBoxes.has(key);
		det.addEventListener("toggle", () => { if (det.open) this.openBoxes.add(key); else this.openBoxes.delete(key); });
	}

	// ---------- Grades ----------

	private grades(body: HTMLElement, data: CanvasData, courses: Course[]) {
		const p = this.plugin;
		body.createDiv({ cls: "bc-muted bc-hint", text: "Worked out from Canvas's scores with each category's weight and drop rules. Type pretend scores to see what happens; they're never saved. Canvas sometimes leaves weights out, so check them against the syllabus." });
		for (const c of courses) {
			const rules = p.settings.rules;
			const groups = withRules(data.groups.filter((g) => g.course === c.id), rules);
			const card = body.createDiv("bc-card bc-grade-card");
			this.colored(card, c.color);
			const h = card.createDiv("bc-card-head");
			h.createDiv({ cls: "bc-card-code", text: `${shortName(c, p.links)} · ${c.name}` });
			if (!usesPoints(groups)) {
				h.createDiv({ cls: "bc-muted", text: c.grade ? `Canvas: ${c.grade}${c.score !== null ? ` (${c.score}%)` : ""}` : "No points on Canvas: this class is probably graded by mastery or pass/fail, so there's no percentage to work out." });
				continue;
			}
			const weighted = !!c.weighted || groups.some((g) => rules[g.id]?.weight !== undefined);
			const big = h.createDiv("bc-grade");
			if (c.score !== null) h.createDiv({ cls: "bc-muted", text: `Canvas shows ${c.score}%${c.grade ? ` (${c.grade})` : ""}${weighted ? " · weighted by category" : " · total points"}` });
			const table = card.createDiv("bc-groups");
			// Redraws only the grade and the category bars, so pretend scores don't rebuild the boxes you're typing in.
			const paint = () => {
				const res = computeGrade(groups, weighted, this.whatIf);
				big.setText(res.percent === null ? "Nothing graded yet" : `${res.percent.toFixed(1)}% · ${letter(res.percent)}`);
				big.toggleClass("is-whatif", Object.keys(this.whatIf).some((k) => groups.some((g) => g.assignments.some((a) => String(a.id) === k))));
				table.empty();
				for (const g of res.groups) {
					const r = table.createDiv("bc-grade-row");
					r.createSpan({ text: `${g.name}${weighted ? ` · ${g.weight}%` : ""}` });
					const bar = r.createDiv("bc-bar");
					bar.createDiv("bc-bar-fill").setCssProps({ width: `${Math.min(g.percent ?? 0, 100)}%` });
					r.createSpan({ cls: "bc-muted", text: g.percent === null ? "—" : `${g.earned}/${g.possible} · ${g.percent.toFixed(0)}%` });
				}
			};
			paint();
			const sw = card.createEl("details", { cls: "bc-files" });
			this.keepOpen(sw, `${c.id}:weights`);
			sw.createEl("summary", { text: weighted ? "Weights and drops" : "Canvas has no weights: add the syllabus's" });
			sw.createDiv({ cls: "bc-muted", text: "Percent of the grade for each category, and how many of the lowest scores get dropped. Categories the syllabus counts but Canvas doesn't list (like participation) are left out, so the rest scale up to 100%." });
			for (const g of groups.filter((x) => x.assignments.length)) {
				const r = sw.createDiv("bc-whatif");
				r.createSpan({ text: g.name });
				const w = r.createEl("input", { type: "number", placeholder: "%" });
				w.value = rules[g.id]?.weight !== undefined ? String(rules[g.id].weight) : g.weight ? String(g.weight) : "";
				r.createSpan({ cls: "bc-muted", text: "% · drop" });
				const d = r.createEl("input", { type: "number", placeholder: "0" });
				d.value = String(g.dropLowest || "");
				const save = () => {
					const rule = { ...rules[g.id] };
					if (w.value === "") delete rule.weight; else rule.weight = Number(w.value);
					if (d.value === "") delete rule.drop; else rule.drop = Number(d.value);
					if (Object.keys(rule).length) rules[g.id] = rule; else delete rules[g.id];
					void p.saveSettings(); this.draw();
				};
				w.addEventListener("change", save);
				d.addEventListener("change", save);
			}
			const open: GradeItem[] = groups.flatMap((g) => g.assignments.filter((a) => a.score === null && !a.excused));
			if (!open.length) continue;
			const det = card.createEl("details", { cls: "bc-files" });
			this.keepOpen(det, `${c.id}:whatif`);
			det.createEl("summary", { text: `What if… and what do I need? · ${open.length} not graded yet` });
			for (const a of open) {
				const r = det.createDiv("bc-whatif");
				r.createSpan({ text: a.name });
				const inp = r.createEl("input", { type: "number", placeholder: `of ${a.points}` });
				inp.value = this.whatIf[a.id] !== undefined ? String(this.whatIf[a.id]) : "";
				inp.addEventListener("input", () => { if (inp.value === "") delete this.whatIf[a.id]; else this.whatIf[a.id] = Number(inp.value); paint(); solve(); });
			}
			const need = det.createDiv("bc-need");
			need.createSpan({ text: "To finish with" });
			const target = need.createEl("input", { type: "number", value: "87" });
			need.createSpan({ text: "%, I need on" });
			const pick = need.createEl("select", { cls: "dropdown" });
			for (const a of open) pick.createEl("option", { text: a.name, value: String(a.id) });
			const out = det.createDiv("bc-muted");
			const solve = () => {
				const item = open.find((a) => String(a.id) === pick.value)!;
				const r = scoreNeeded(groups, weighted, item, Number(target.value), this.whatIf);
				out.setText(!r ? "Can't work that out: nothing else is graded in a way that changes with it." : r.already ? "You're already there, even with a zero on it." : r.possible ? `${r.score.toFixed(1)} of ${item.points} (${r.percent.toFixed(0)}%)` : `${r.score.toFixed(1)} of ${item.points}: more than full marks, so not possible on this one alone.`);
			};
			target.addEventListener("input", solve);
			pick.addEventListener("change", solve);
			solve();
		}
	}

	// ---------- Inbox ----------

	private inboxRow(parent: HTMLElement, i: ReturnType<BrightClasses["inboxItems"]>[number]) {
		const card = parent.createDiv("bc-news");
		this.colored(card, i.color);
		const h = card.createDiv("bc-title");
		if (i.course) h.createSpan({ cls: "bc-code", text: i.course });
		h.appendText(i.title);
		card.createDiv({ cls: "bc-muted", text: [i.kind, i.from, new Date(i.date).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })].filter(Boolean).join(" · ") });
		if (i.action) card.createDiv({ cls: "bc-action", text: `To do: ${i.action}` });
		if (i.text) card.createDiv({ cls: "bc-news-text", text: i.text });
		if (i.url) this.button(card, i.kind === "Email" ? "Open in Gmail" : "Open on Canvas", () => window.open(i.url));
	}

	private inbox(body: HTMLElement, courses: Course[]) {
		const p = this.plugin, s = p.settings;
		const kinds: [string, string][] = [["all", "Everything"], ["action", "Needs action"], ["Announcement", "Announcements"], ["Canvas message", "Canvas messages"], ["Email", "School email"]];
		const row = body.createDiv("bc-filter");
		for (const [k, label] of kinds) this.button(row, label, () => { s.inboxKind = k; void p.saveSettings(); this.draw(); }).toggleClass("is-on", s.inboxKind === k);
		const all = p.inboxItems(courses);
		const list = all.filter((i) => s.inboxKind === "all" || (s.inboxKind === "action" ? !!i.action : i.kind === s.inboxKind));
		if (!p.email) body.createDiv({ cls: "bc-muted bc-hint", text: `School email comes from ${p.ai.name}: say "Sync my classes" in ${p.ai.app} and it adds class emails from Gmail here (Obsidian can't read Gmail itself).` });
		else body.createDiv({ cls: "bc-muted bc-hint", text: `School email saved ${agoText(p.email.synced, new Date())}.` });
		if (!list.length) body.createDiv({ cls: "bc-empty", text: "Nothing here." });
		for (const i of list) this.inboxRow(body, i);
	}

	// ---------- Study plan ----------

	private plan(body: HTMLElement) {
		const p = this.plugin, s = p.settings, plan = s.plan;
		body.createDiv({ cls: "bc-muted bc-hint", text: "Puts your open work and exams into your study hours for the next 2 weeks. Soonest deadlines go first; exams get 4 review blocks on different days, quizzes 2, labs, essays and projects 3; nothing in the 2 hours before something's due." });
		const row = body.createDiv("bc-filter");
		this.button(row, plan.blocks.length ? "Plan again" : "Plan my study time", () => { p.makeStudyPlan(); this.draw(); }, true);
		if (plan.blocks.length) {
			this.button(row, "Add all to my calendar (.ics)", () => void p.exportPlan());
			row.createSpan({ cls: "bc-muted", text: `Planned ${agoText(new Date(plan.made).toISOString(), new Date())}` });
		}
		const hrs = body.createEl("details", { cls: "bc-files" });
		hrs.createEl("summary", { text: "My study hours" });
		hrs.createDiv({ cls: "bc-muted", text: "One line per day, like: Mon 13:00-17:00, 18:00-19:00" });
		const ta = hrs.createEl("textarea", { cls: "bc-settings-area" });
		ta.rows = 7;
		ta.value = s.studyHours;
		ta.addEventListener("change", () => { s.studyHours = ta.value; void p.saveSettings(); });
		if (plan.unplanned.length) {
			const u = this.section(body, "Didn't fit");
			for (const x of plan.unplanned) u.createDiv({ cls: "bc-muted", text: `${x.title}: ${x.missing} block${x.missing > 1 ? "s" : ""} short. Add study hours or start sooner.` });
		}
		let day = "";
		let sec: HTMLElement | null = null;
		for (const b of plan.blocks.filter((x) => x.end > Date.now())) {
			const d = new Date(b.start);
			if (d.toDateString() !== day) { day = d.toDateString(); sec = this.section(body, d.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })); }
			const r = sec!.createDiv("bc-row bc-slim");
			this.colored(r, p.colorFor(b.course));
			r.createSpan({ cls: "bc-time", text: `${d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}` });
			const main = r.createDiv("bc-main");
			main.createDiv({ cls: "bc-title", text: b.title });
			if (b.course) main.createDiv({ cls: "bc-muted", text: b.course });
			this.button(r, "+ Google Calendar", () => window.open(googleLink(b)));
		}
	}

	// ---------- 4-year plan ----------

	private years(body: HTMLElement) {
		const p = this.plugin, plan = p.fourYear();
		const row = body.createDiv("bc-filter");
		if (!plan.terms.length) {
			const box = body.createDiv("bc-empty");
			box.createEl("h3", { text: "No 4-year plan yet" });
			box.createEl("p", { text: `Bright Classes reads your plan from a note (${p.settings.planNote}): a table per term (Course, Name, Units, Status, Counts for) and a Requirements checklist.` });
			this.button(box, "Make my plan note", () => void p.makePlanNote(), true);
			this.button(box, `Ask ${p.ai.name} to build it`, () => p.ask(p.planPrompt()));
			return;
		}
		this.button(row, "Edit the plan", () => void p.openPath(p.settings.planNote));
		this.button(row, `Ask ${p.ai.name} to check it`, () => p.ask(p.planPrompt()));
		const total = plan.terms.reduce((n, t) => n + t.units, 0), done = plan.terms.flatMap((t) => t.courses).filter((c) => c.status.startsWith("done")).reduce((n, c) => n + c.units, 0);
		row.createSpan({ cls: "bc-muted", text: `${done} of ${total} planned units done` });
		const years = new Map<string, typeof plan.terms>();
		for (const t of plan.terms) {
			const y = Number(t.term.match(/\d{4}/)?.[0] ?? 0), fall = /fall/i.test(t.term);
			const key = fall ? `${y}–${String(y + 1).slice(2)}` : `${y - 1}–${String(y).slice(2)}`;
			years.set(key, [...(years.get(key) ?? []), t]);
		}
		for (const [y, terms] of years) {
			const sec = this.section(body, `School year ${y}`);
			const grid = sec.createDiv("bc-grid");
			for (const t of terms) {
				const card = grid.createDiv("bc-card bc-term");
				card.toggleClass("is-current", t.term === termFor(new Date()));
				const h = card.createDiv("bc-card-head");
				h.createDiv({ cls: "bc-card-code", text: t.term });
				h.createDiv({ cls: "bc-muted", text: `${t.units} units` });
				for (const c of t.courses) {
					const r = card.createDiv(`bc-course bc-st-${c.status.split(/\W/)[0] || "planned"}`);
					r.createSpan({ cls: "bc-code", text: c.code });
					r.createSpan({ text: c.name });
					if (c.units) r.createSpan({ cls: "bc-muted", text: `${c.units}` });
					if (c.counts) r.setAttr("title", c.counts);
				}
			}
		}
		if (plan.requirements.length) {
			const done2 = plan.requirements.filter((r) => r.done).length;
			const sec = this.section(body, `Requirements · ${done2} of ${plan.requirements.length}`);
			const bar = sec.createDiv("bc-bar bc-bar-wide");
			bar.createDiv("bc-bar-fill").setCssProps({ width: `${(done2 / plan.requirements.length) * 100}%` });
			for (const r of plan.requirements) sec.createDiv({ cls: r.done ? "bc-req is-done" : "bc-req", text: `${r.done ? "✓" : "○"} ${r.text}` });
		}
	}

	// ---------- Claude tools ----------

	private tool(body: HTMLElement, courses: Course[], o: { intro: string; label: string; placeholder: string; button: string; prompt: (c: Course | null, text: string) => string }) {
		const p = this.plugin;
		if (o.intro) body.createDiv({ cls: "bc-hint bc-tool-intro", text: o.intro });
		const form = body.createDiv("bc-tool");
		const pick = form.createEl("select", { cls: "dropdown" });
		pick.createEl("option", { text: "Any class", value: "" });
		for (const c of courses) {
			const opt = pick.createEl("option", { text: `${shortName(c, p.links)} · ${c.name}`, value: String(c.id) });
			if (p.settings.course === c.id) opt.selected = true;
		}
		form.createEl("label", { cls: "bc-muted", text: o.label });
		const box = form.createEl("textarea", { cls: "bc-tool-text", placeholder: o.placeholder });
		box.rows = 4;
		form.createEl("button", { cls: "mod-cta", text: o.button }).addEventListener("click", () => {
			if (!box.value.trim()) { box.focus(); return; }
			p.ask(o.prompt(courses.find((x) => String(x.id) === pick.value) ?? null, box.value.trim()));
		});
	}

	private tools(body: HTMLElement, courses: Course[]) {
		const p = this.plugin, s = p.settings, data = p.data;
		const row = body.createDiv("bc-filter");
		for (const [id, label] of TOOLS) this.button(row, label, () => { s.toolTab = id; void p.saveSettings(); this.draw(); }).toggleClass("is-on", s.toolTab === id);
		body.createDiv({ cls: "bc-muted bc-hint", text: `Each one opens ${p.ai.app} in a new terminal in your vault with the request ready (and copies it too). ${p.ai.name} checks each class's AI rules first and never submits anything.` });
		const cls = (c: Course | null) => (c ? `${shortName(c, p.links)}: ` : "");
		if (s.toolTab === "teach") {
			this.tool(body, courses, { intro: `A lesson: ${p.ai.name} finds where your understanding runs out, plans the shortest path, then teaches with quizzes and problems on paper. It saves the lesson as a note.`, label: "What do you want to learn?", placeholder: "e.g. flux integrals, for the final", button: "Teach me", prompt: (c, t) => `${p.ai.skill}teach ${cls(c)}${t}` });
			const lessons = p.lessons();
			const sec = this.section(body, `Your lessons · ${lessons.length}`);
			for (const f of lessons) {
				const r = sec.createDiv("bc-note");
				r.createSpan({ cls: "bc-muted bc-note-date", text: f.parent?.name ?? "" });
				r.createSpan({ cls: "bc-note-name", text: f.basename });
				r.addEventListener("click", () => void p.app.workspace.getLeaf("tab").openFile(f));
			}
		} else if (s.toolTab === "guide") {
			this.tool(body, courses, { intro: `${p.ai.name} walks you through one problem step by step, with the reason for each step, and leaves the last step for you.`, label: "The problem: paste it, or say where it is (a page, a PDF in the vault, a textbook number).", placeholder: "e.g. Find the flux of F = <x, y, z> through the sphere of radius 2, outward", button: "Guide me", prompt: (c, t) => `${p.ai.skill}guide ${cls(c)}${t}` });
		} else if (s.toolTab === "quiz") {
			this.tool(body, courses, { intro: `${p.ai.name} writes a practice quiz from your class notes, with the answers hidden, and saves it next to your study guides. Missed questions are worth quizzing again in a few days.`, label: "What should the quiz cover?", placeholder: "e.g. angular momentum, Ch 11", button: "Quiz me", prompt: (c, t) => `Make me a practice quiz ${c ? `for ${shortName(c, p.links)} ` : ""}on ${t}, from my class notes in this vault: 8 new questions (not my graded problems), mixed multiple choice and short answer, each answer and why hidden in a folded callout. Save it in my study guides folder for that class and link it from the class note.` });
		} else if (s.toolTab === "check") {
			this.tool(body, courses, { intro: `Paste your answer, draft or working. ${p.ai.name} tells you what's right, where it goes wrong and gives a hint, never the answer.`, label: "Your work (and the question, if it helps)", placeholder: "Paste your work here", button: "Check my work", prompt: (c, t) => `Check my work ${c ? `for ${shortName(c, p.links)} ` : ""}(first check this class's AI rules; if it bans AI for this work, say so and stop). Tell me what's right, where it goes wrong and give a hint for each mistake, but don't give me the answer:\n\n${t}` });
		} else if (s.toolTab === "more") {
			const sec = this.section(body, "More");
			const btn = (label: string, text: string, prompt: string) => {
				const r = sec.createDiv("bc-row bc-slim");
				const main = r.createDiv("bc-main");
				main.createDiv({ cls: "bc-title", text: label });
				main.createDiv({ cls: "bc-muted", text });
				this.button(r, "Start", () => p.ask(prompt), true);
			};
			btn("Sync classes and school email", `${p.ai.name} reads Canvas in your browser and saves class emails from Gmail to the Inbox tab.`, `${p.ai.skill}classes`);
			btn("Process my lectures", "Transcribes new class recordings and adds notes to each class.", "Process my lectures");
			btn("Make a study guide", "An exam guide from your class notes: what's on it, key ideas, practice with hidden answers.", "Make me a study guide for my next exam, from my class notes and the syllabus; check the exam's date and topics first.");
			btn("Plan my week", `${p.ai.name} looks at what's due, your schedule and your calendar, and plans the week.`, "Plan my week: what's due, my class schedule, exams and my calendar. Put study time in my free hours and tell me what to start first.");
			btn("Update my grades", `${p.ai.name} reads every score and recomputes each class with the syllabus weights.`, "Update my grades");
		} else {
			if (!data) { this.empty(body); return; }
			this.courseFilter(body, courses);
			const skip = new Set(data.courses.filter((c) => hidden(c, p.links)).map((c) => c.id));
			const open = [...upcoming(data, s.ticked, new Date(), { showDone: false, course: s.course ?? undefined, skip }).values()].flat();
			const sec = this.section(body, `Still to do · ${open.length}`);
			for (const a of open) this.row(sec, a, data, true);
			if (!open.length) sec.createDiv({ cls: "bc-muted", text: "Nothing open right now." });
			const other = this.section(body, "Something else");
			this.tool(other, courses, { intro: "", label: "What's the work? Paste the instructions, or name the reading, lab or problem set.", placeholder: "e.g. Lab report 9: write the analysis section from my data in the lab note", button: `Start with ${p.ai.name}`, prompt: (c, t) => `${c ? `For ${shortName(c, p.links)}: ` : ""}${t}\n\nCheck this class's AI rules first and only do what they allow; never submit anything.` });
		}
	}
}
