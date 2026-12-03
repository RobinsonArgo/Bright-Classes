// Study planner, from Study Hub: open work and exams become study blocks in the student's own study hours.
export interface Task { id: string; title: string; course: string; due: Date; url: string; kind: "exam" | "quiz" | "big" | "work" }
export interface Block { id: string; title: string; course: string; url: string; start: number; end: number }

const HOUR = 3600e3;
export const HORIZON_DAYS = 14;

export function kindOf(title: string): Task["kind"] {
	if (/\b(final|midterm|exam)\b/i.test(title)) return "exam";
	if (/\b(quiz|test)\b/i.test(title)) return "quiz";
	if (/\b(essay|paper|lab|report|project|presentation|commonplace)\b/i.test(title)) return "big";
	return "work";
}
const BLOCKS: Record<Task["kind"], number> = { exam: 4, quiz: 2, big: 3, work: 1 };

/** "Mon 13:00-17:00, 18:00-19:00" per line → weekday → [start, end] minute ranges. */
export function parseHours(text: string): Map<number, [number, number][]> {
	const days: Record<string, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
	const out = new Map<number, [number, number][]>();
	for (const line of text.split("\n")) {
		const d = days[line.trim().slice(0, 3).toLowerCase()];
		if (d === undefined) continue;
		const ranges = [...line.matchAll(/(\d{1,2}):?(\d{2})?\s*[-–]\s*(\d{1,2}):?(\d{2})?/g)].map((m) => [Number(m[1]) * 60 + Number(m[2] ?? 0), Number(m[3]) * 60 + Number(m[4] ?? 0)] as [number, number]);
		out.set(d, [...(out.get(d) ?? []), ...ranges]);
	}
	return out;
}

export function freeSlots(hours: Map<number, [number, number][]>, blockMin: number, now: Date): number[] {
	const slots: number[] = [];
	for (let d = 0; d < HORIZON_DAYS; d++) {
		const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + d);
		for (const [from, to] of hours.get(day.getDay()) ?? []) {
			for (let m = from; m + blockMin <= to; m += blockMin) {
				const t = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, m).getTime();
				if (t > now.getTime() + 15 * 60e3) slots.push(t);
			}
		}
	}
	return slots.sort((a, b) => a - b);
}

/** Soonest deadline picks first; each task spreads its blocks over different days; nothing in the 2 hours before it's due. */
export function makePlan(tasks: Task[], hours: Map<number, [number, number][]>, blockMin: number, maxPerDay: number, now: Date): { blocks: Block[]; unplanned: { title: string; missing: number }[] } {
	const len = blockMin * 60e3, horizon = now.getTime() + HORIZON_DAYS * 24 * HOUR;
	const slots = freeSlots(hours, blockMin, now), taken = new Set<number>(), perDay: Record<string, number> = {};
	const key = (t: number) => new Date(t).toDateString();
	const blocks: Block[] = [], unplanned: { title: string; missing: number }[] = [];
	for (const t of tasks.filter((x) => x.due.getTime() > now.getTime() && x.due.getTime() < horizon).sort((a, b) => a.due.getTime() - b.due.getTime())) {
		const latest = t.due.getTime() - 2 * HOUR, want = BLOCKS[t.kind], mine: number[] = [];
		for (const pass of [0, 1]) {
			for (const start of slots) {
				if (mine.length >= want) break;
				if (taken.has(start) || start + len > latest || (perDay[key(start)] ?? 0) >= maxPerDay) continue;
				if (pass === 0 && mine.some((b) => key(b) === key(start))) continue;
				mine.push(start); taken.add(start); perDay[key(start)] = (perDay[key(start)] ?? 0) + 1;
			}
		}
		mine.sort((a, b) => a - b).forEach((start, k) => blocks.push({ id: `${t.id}-${k}`, title: `Study: ${t.title}${mine.length > 1 ? ` (${k + 1}/${mine.length})` : ""}`, course: t.course, url: t.url, start, end: start + len }));
		if (mine.length < want) unplanned.push({ title: t.title, missing: want - mine.length });
	}
	return { blocks: blocks.sort((a, b) => a.start - b.start), unplanned };
}

const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const icsText = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

export function googleLink(b: Block): string {
	const q = new URLSearchParams({ action: "TEMPLATE", text: b.title, dates: `${stamp(b.start)}/${stamp(b.end)}`, details: [b.course, b.url, "Planned by Bright Classes"].filter(Boolean).join("\n") });
	return `https://calendar.google.com/calendar/render?${q.toString()}`;
}

export function toIcs(blocks: Block[], now: Date): string {
	const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Bright Classes//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"];
	for (const b of blocks) {
		lines.push("BEGIN:VEVENT", `UID:${b.id}@bright-classes`, `DTSTAMP:${stamp(now.getTime())}`, `DTSTART:${stamp(b.start)}`, `DTEND:${stamp(b.end)}`,
			`SUMMARY:${icsText(b.title)}`, `DESCRIPTION:${icsText([b.course, b.url].filter(Boolean).join("\n"))}`,
			"BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsText(b.title)}`, "TRIGGER:-PT10M", "END:VALARM", "END:VEVENT");
	}
	lines.push("END:VCALENDAR");
	return lines.join("\r\n") + "\r\n";
}
