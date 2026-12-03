// Reads the student's own planning notes: the class schedule (a table per term, plus an Exams table)
// and the four-year plan (a table per term, plus a Requirements checklist). Plain Markdown in, data out.

export interface Row { [column: string]: string }
export interface Section { heading: string; rows: Row[]; checks: { done: boolean; text: string }[] }

/** Every "## heading" with the first table under it and any checklist lines. */
export function sections(md: string): Section[] {
	const out: Section[] = [];
	let cur: Section | null = null, head: string[] | null = null;
	for (const line of md.split("\n")) {
		const h = line.match(/^##\s+(.+?)\s*$/);
		if (h) { cur = { heading: h[1], rows: [], checks: [] }; out.push(cur); head = null; continue; }
		if (!cur) continue;
		const c = line.match(/^\s*[-*]\s+\[([ xX])\]\s+(.*)$/);
		if (c) { cur.checks.push({ done: c[1] !== " ", text: c[2].trim() }); continue; }
		if (!line.trim().startsWith("|")) { if (line.trim()) head = null; continue; }
		// "\|" inside [[Note\|Name]] isn't a column break, so swap it for ¦ while splitting.
		const cells = line.trim().replace(/^\||\|$/g, "").split("\\|").join("¦").split("|").map((x) => x.trim().split("¦").join("\\|"));
		if (cells.every((x) => /^:?-{2,}:?$/.test(x))) continue;
		if (!head) { head = cells.map((x) => x.toLowerCase().replace(/\*/g, "")); continue; }
		const row: Row = {};
		head.forEach((k, i) => { row[k] = clean(cells[i] ?? ""); });
		cur.rows.push(row);
	}
	return out;
}

/** Table cell text without Markdown: [[Note|Name]] → Name, **bold** → bold. */
export function clean(s: string): string {
	return s.replace(/\[\[([^\]|]+)\\?\|([^\]]+)\]\]/g, "$2").replace(/\[\[([^\]]+)\]\]/g, "$1").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/\*\*|__/g, "").trim();
}

const DAYCODE: Record<string, number> = { M: 1, T: 2, W: 3, R: 4, F: 5, S: 6, U: 0 };
/** "MTWRF", "MTThF", "Mon/Thu", "MWTh" → weekday numbers (0 = Sunday). */
export function parseDays(s: string): number[] {
	const t = s.replace(/\s/g, "");
	const words: Record<string, number> = { mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6, sun: 0 };
	const named = [...t.toLowerCase().matchAll(/mon|tue|wed|thu|fri|sat|sun/g)].map((m) => words[m[0]]);
	if (named.length && /[a-z]{3}/i.test(t) && !/^[MTWRFSU]+$/.test(t.replace(/Th/g, "R"))) return [...new Set(named)];
	return [...new Set([...t.replace(/Th/g, "R").replace(/Su/g, "U").replace(/Sa/g, "S")].map((ch) => DAYCODE[ch]).filter((d) => d !== undefined))];
}

/** "9:00–9:50", "2:00-3:15pm", "11:00am–1:50pm", "12:00" → minutes from midnight. Bare 1–7 o'clock means afternoon. */
export function parseTimes(s: string): { start: number; end: number } | null {
	const m = [...s.toLowerCase().matchAll(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/g)].filter((x) => x[0].trim()).slice(0, 2);
	if (!m.length) return null;
	const tail = m[m.length - 1][3];
	const mins = (x: RegExpMatchArray, ap: string | undefined, prev?: number) => {
		let h = Number(x[1]) % 24; const mm = Number(x[2] ?? 0);
		const a = x[3] ?? ap;
		if (a === "pm" && h < 12) h += 12; else if (a === "am" && h === 12) h = 0; else if (!a && h >= 1 && h <= 7) h += 12;
		let v = h * 60 + mm;
		if (prev !== undefined && v <= prev && !x[3]) v += 12 * 60;
		return v;
	};
	const start = mins(m[0], m[0][3] ?? (m.length > 1 && !m[0][3] && tail === "am" ? "am" : undefined));
	const end = m.length > 1 ? mins(m[1], tail, start) : start + 50;
	return { start, end: end > start ? end : start + 50 };
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** "Mon Dec 14", "Dec 14, 2026" or "2026-12-14" → a local date (year from the text, or the given one). */
export function parseDate(s: string, year: number): Date | null {
	const iso = s.match(/(\d{4})-(\d{2})-(\d{2})/);
	if (iso) return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
	const m = s.toLowerCase().match(/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?/);
	if (!m) return null;
	return new Date(m[3] ? Number(m[3]) : year, MONTHS.indexOf(m[1]), Number(m[2]));
}

/** "Fall 2026" → its year; terms run Spring (Jan–May), Summer (Jun–Jul), Fall (Aug–Dec). */
export function termFor(d: Date): string {
	const m = d.getMonth();
	return `${m <= 4 ? "Spring" : m <= 6 ? "Summer" : "Fall"} ${d.getFullYear()}`;
}

export interface Meeting { course: string; days: number[]; start: number; end: number; where: string; who: string }
export interface Exam { course: string; date: Date; time: string; where: string; start: number | null; end: number | null }

export function scheduleFrom(md: string, today: Date): { terms: string[]; meetings: Map<string, Meeting[]>; exams: Exam[] } {
	const meetings = new Map<string, Meeting[]>(), exams: Exam[] = [];
	const year = today.getFullYear();
	for (const sec of sections(md)) {
		if (/exam/i.test(sec.heading)) {
			const y = Number(sec.heading.match(/\d{4}/)?.[0] ?? year);
			for (const r of sec.rows) {
				const date = parseDate(r.date ?? r.day ?? "", y);
				const t = parseTimes(r.time ?? "");
				if (date) exams.push({ course: r.class ?? r.course ?? "", date, time: r.time ?? "", where: r.where ?? r.room ?? "", start: t?.start ?? null, end: t?.end ?? null });
			}
			continue;
		}
		const list: Meeting[] = [];
		for (const r of sec.rows) {
			const t = parseTimes(r.time ?? ""), days = parseDays(r.days ?? "");
			if (t && days.length) list.push({ course: r.class ?? r.course ?? "", days, ...t, where: r.where ?? r.room ?? "", who: r.instructor ?? r.who ?? "" });
		}
		if (list.length) meetings.set(sec.heading, list);
	}
	exams.sort((a, b) => a.date.getTime() - b.date.getTime() || (a.start ?? 0) - (b.start ?? 0));
	return { terms: [...meetings.keys()], meetings, exams };
}

export interface PlanTerm { term: string; courses: { code: string; name: string; units: number; status: string; counts: string }[]; units: number }

export function planFrom(md: string): { terms: PlanTerm[]; requirements: { done: boolean; text: string }[] } {
	const terms: PlanTerm[] = [], requirements: { done: boolean; text: string }[] = [];
	for (const sec of sections(md)) {
		requirements.push(...sec.checks);
		if (!/(fall|spring|summer|winter|j-?term)\s*\d{4}/i.test(sec.heading)) continue;
		const courses = sec.rows.map((r) => ({
			code: r.course ?? r.class ?? "", name: r.name ?? r.title ?? "", units: Number.parseFloat(r.units ?? "") || 0,
			status: (r.status ?? "").toLowerCase(), counts: r["counts for"] ?? r.counts ?? "",
		})).filter((c) => c.code);
		terms.push({ term: sec.heading, courses, units: courses.reduce((n, c) => n + c.units, 0) });
	}
	return { terms, requirements };
}
