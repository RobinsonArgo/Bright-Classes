// The Canvas data file and everything worked out from it. No Obsidian imports, so tests can run it directly.

export interface Course { id: number; name: string; code: string; score: number | null; grade: string | null; color: string | null; url: string; weighted?: boolean; syllabus?: string }
export interface GradeItem { id: number; name: string; points: number; due: string | null; score: number | null; excused: boolean }
export interface Group { id: number; course: number; name: string; weight: number; dropLowest: number; dropHighest: number; neverDrop: number[]; assignments: GradeItem[] }
export interface CourseFile { id: number; course: number; name: string; updated: string; url: string }
export interface Message { id: number; course: number | null; subject: string; from: string; date: string; text: string; url: string; unread: boolean }
export interface Email { id: string; from: string; subject: string; date: string; snippet: string; course: string | null; action: string | null; url: string }
export type Status = "open" | "submitted" | "late" | "graded" | "missing" | "excused";
export interface Assignment {
	id: number; course: number; name: string; due: string | null; points: number | null; url: string;
	status: Status; score: number | null; submitted: string | null; online: boolean;
}
export interface Announcement { id: number; course: number; title: string; posted: string; url: string; text: string }
export interface ClassEvent { id: number; course: number; title: string; start: string; end: string | null; where: string; url: string }
export interface CanvasData {
	version: number; synced: string; school: string;
	courses: Course[]; assignments: Assignment[]; announcements: Announcement[]; events: ClassEvent[];
	groups: Group[]; files: CourseFile[]; messages: Message[]; problems: string[];
}

/** One line of the "Your classes" setting: `CODE | short name | hub note | extra folders`, or `CODE | hide`. */
export interface CourseLink { code: string; short?: string; hub?: string; folders?: string[]; hide?: boolean }

export function parseData(text: string): CanvasData {
	const d = JSON.parse(text) as Partial<CanvasData>;
	if (!Array.isArray(d.courses) || !Array.isArray(d.assignments)) throw new Error("This doesn't look like a Bright Classes data file.");
	return {
		version: d.version ?? 1, synced: d.synced ?? "", school: d.school ?? "", courses: d.courses, assignments: d.assignments, announcements: d.announcements ?? [], events: d.events ?? [],
		groups: d.groups ?? [], files: d.files ?? [], messages: d.messages ?? [], problems: d.problems ?? [],
	};
}

export function parseLinks(text: string): CourseLink[] {
	return text.split("\n").map((l) => l.split("|").map((p) => p.trim())).filter((p) => p[0]).map(([code, a, b, f]) =>
		a?.toLowerCase() === "hide" ? { code, hide: true }
			: { code, short: a || undefined, hub: b || undefined, folders: f ? f.split(",").map((x) => x.trim().replace(/\/+$/, "")).filter(Boolean) : undefined });
}

/** The name a class goes by in notes: the short name from settings, or its course code. */
export function shortName(c: Course, links: CourseLink[]): string {
	return links.find((l) => l.code === c.code)?.short || c.code;
}

export function hidden(c: Course, links: CourseLink[]): boolean {
	return !!links.find((l) => l.code === c.code)?.hide;
}

/** Done means handed in, graded or excused on Canvas, or ticked off by the student. */
export function isDone(a: Assignment, ticked: Record<string, boolean>): boolean {
	return !!ticked[a.id] || a.status === "submitted" || a.status === "late" || a.status === "graded" || a.status === "excused";
}

export type Bucket = "Past due" | "Today" | "Tomorrow" | "This week" | "Later" | "No due date";
export const BUCKETS: Bucket[] = ["Past due", "Today", "Tomorrow", "This week", "Later", "No due date"];

/** Which heading an assignment goes under, by local calendar day. */
export function bucket(due: string | null, now: Date): Bucket {
	if (!due) return "No due date";
	const d = new Date(due);
	if (d.getTime() < now.getTime()) return "Past due";
	const days = Math.round((startOfDay(d) - startOfDay(now)) / 864e5);
	return days === 0 ? "Today" : days === 1 ? "Tomorrow" : days < 7 ? "This week" : "Later";
}

function startOfDay(d: Date): number { return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); }

/** Assignments grouped under their headings, soonest first. Done ones are left out unless asked for. */
export function upcoming(data: CanvasData, ticked: Record<string, boolean>, now: Date, opts: { showDone: boolean; course?: number; skip?: Set<number> }): Map<Bucket, Assignment[]> {
	const out = new Map<Bucket, Assignment[]>(BUCKETS.map((b) => [b, []]));
	const list = data.assignments
		.filter((a) => (opts.course === undefined || a.course === opts.course) && !opts.skip?.has(a.course))
		.filter((a) => opts.showDone || !isDone(a, ticked))
		.sort((x, y) => (x.due ?? "9999").localeCompare(y.due ?? "9999") || x.name.localeCompare(y.name));
	for (const a of list) out.get(bucket(a.due, now))!.push(a);
	return out;
}

/** A file name Obsidian accepts: no slashes, colons or link characters. */
export function safeName(s: string): string {
	return s.replace(/[\\/:*?"<>|#^[\]]/g, " ").replace(/\s+/g, " ").trim();
}

export function assignmentTitle(a: Assignment, c: Course, links: CourseLink[]): string {
	return safeName(`${shortName(c, links)} ${a.name}`);
}

const pad = (n: number) => String(n).padStart(2, "0");
export function isoDay(d: Date): string { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }

/** "Fri Dec 4, 12:00 PM" in the student's own time zone; midnight-ish deadlines read as "end of day". */
export function dueText(due: string | null): string {
	if (!due) return "no due date";
	const d = new Date(due);
	const day = d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
	if (d.getHours() === 23 && d.getMinutes() === 59) return `${day}, end of day`;
	return `${day}, ${d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
}

export function agoText(iso: string, now: Date): string {
	if (!iso) return "never";
	const m = Math.round((now.getTime() - new Date(iso).getTime()) / 6e4);
	if (m < 1) return "just now";
	if (m < 60) return `${m} min ago`;
	const h = Math.round(m / 60);
	return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}

/** The front matter and body of a new assignment note. */
export function assignmentNote(a: Assignment, c: Course, links: CourseLink[], hub: string | null): string {
	const short = shortName(c, links);
	return [
		"---", "type: assignment", `course: ${short}`, a.due ? `due: ${isoDay(new Date(a.due))}` : "due:", "status: new", "ai: unknown", `canvas: ${a.url}`, "---",
		`# ${safeName(`${short} ${a.name}`)}`, "",
		`Due **${dueText(a.due)}**${a.points ? ` · ${a.points} points` : ""} · [Open on Canvas](${a.url})`,
		hub ? `Course: [[${hub}]]` : `Course: ${short}`, "",
		"## Instructions", "", "## Work", "", "## My notes", "",
	].join("\n");
}

/** The front matter and body of a new class note for today. */
export function classNote(c: Course, links: CourseLink[], hub: string | null, day: Date): string {
	const short = shortName(c, links);
	return [
		"---", "type: class-note", `course: ${short}`, `date: ${isoDay(day)}`, "---",
		`# ${short} · ${day.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}`, "",
		hub ? `Course: [[${hub}]]` : `Course: ${short}`, "",
		"## Notes", "", "## Questions to ask", "", "## To do", "",
	].join("\n");
}

/** Per course: how many points are graded and the percent earned on them, from the synced assignments. */
export function gradeSummary(data: CanvasData, courseId: number): { graded: Assignment[]; earned: number; possible: number } {
	const graded = data.assignments.filter((a) => a.course === courseId && a.status === "graded" && a.score !== null && (a.points ?? 0) > 0);
	return { graded, earned: graded.reduce((s, a) => s + (a.score ?? 0), 0), possible: graded.reduce((s, a) => s + (a.points ?? 0), 0) };
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whether a note belongs to a class: its `course:` property, a folder named for the class, one of the class's
 *  extra folders, or the class's name as a whole word in the note's name. */
export function belongsTo(path: string, fmCourse: unknown, c: Course, links: CourseLink[]): boolean {
	const short = shortName(c, links), names = [short, c.code];
	const fm = (Array.isArray(fmCourse) ? fmCourse as unknown[] : [fmCourse]).filter((x): x is string => typeof x === "string" && x !== "");
	if (fm.length) return fm.some((x) => names.includes(x.replace(/^\[\[|\]\]$/g, "").trim()));
	const parts = path.split("/"), file = parts.pop()!.replace(/\.md$/, "");
	const folders = links.find((l) => l.code === c.code)?.folders ?? [];
	if (folders.some((f) => path.startsWith(`${f}/`))) return true;
	if (parts.some((p) => names.some((n) => p === n || p.startsWith(`${n} `)))) return true;
	return names.some((n) => new RegExp(`(^|[^\\w])${esc(n)}($|[^\\w])`).test(file));
}

/** The date a note is about: date-like properties first, then a date at the start of its name, then when it was made. */
export function noteDate(fm: Record<string, unknown> | undefined, name: string, created: number): string {
	for (const k of ["date", "class", "recorded", "due", "created"]) {
		const v = fm?.[k];
		const m = typeof v === "string" ? v.match(/^\d{4}-\d{2}-\d{2}/) : null;
		if (m) return m[0];
	}
	const m = name.match(/^(\d{4}-\d{2}-\d{2})/);
	return m ? m[1] : isoDay(new Date(created));
}

/** What kind of note it is, for the label: its `type`, or else the folder it's in. */
export function noteKind(fm: Record<string, unknown> | undefined, path: string): string {
	if (typeof fm?.type === "string" && fm.type) return fm.type;
	const parts = path.split("/");
	return parts.length > 1 ? parts[parts.length - 2] : "note";
}

/** School email saved by Claude (the /classes skill or a daily job), since Gmail can't be read from inside Obsidian. */
export function parseEmail(text: string): { synced: string; emails: Email[] } {
	const d = JSON.parse(text) as { synced?: string; emails?: Email[] };
	return { synced: d.synced ?? "", emails: Array.isArray(d.emails) ? d.emails : [] };
}
