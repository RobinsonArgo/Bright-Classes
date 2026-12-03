import test from "node:test";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const out = join(mkdtempSync(join(tmpdir(), "bc-")), "data.mjs");
buildSync({ entryPoints: ["src/data.ts"], outfile: out, format: "esm" });
const d = await import(out);

const course = { id: 1, name: "Calculus III", code: "MATH 250", score: null, grade: null, color: "#91349B", url: "https://x/courses/1" };
const a = (over) => ({ id: 9, course: 1, name: "Homework 1", due: null, points: 1, url: "https://x/a", status: "open", score: null, submitted: null, online: false, ...over });

test("buckets follow the local calendar day", () => {
	const now = new Date(2026, 11, 3, 12, 0);
	assert.equal(d.bucket(new Date(2026, 11, 3, 11, 0).toISOString(), now), "Past due");
	assert.equal(d.bucket(new Date(2026, 11, 3, 23, 59).toISOString(), now), "Today");
	assert.equal(d.bucket(new Date(2026, 11, 4, 0, 30).toISOString(), now), "Tomorrow");
	assert.equal(d.bucket(new Date(2026, 11, 9, 12, 0).toISOString(), now), "This week");
	assert.equal(d.bucket(new Date(2026, 11, 10, 12, 0).toISOString(), now), "Later");
	assert.equal(d.bucket(null, now), "No due date");
});

test("done = handed in, graded, excused or ticked", () => {
	assert.equal(d.isDone(a({ status: "submitted" }), {}), true);
	assert.equal(d.isDone(a({ status: "missing" }), {}), false);
	assert.equal(d.isDone(a({}), { 9: true }), true);
});

test("upcoming hides done work, keeps order, skips hidden classes", () => {
	const data = { courses: [course], assignments: [a({ id: 1, due: "2026-12-05T20:00:00Z" }), a({ id: 2, due: "2026-12-04T20:00:00Z" }), a({ id: 3, due: "2026-12-04T21:00:00Z", status: "graded" })], announcements: [], events: [] };
	const g = d.upcoming(data, {}, new Date(2026, 11, 3, 12), { showDone: false });
	const all = [...g.values()].flat().map((x) => x.id);
	assert.deepEqual(all, [2, 1]);
	assert.equal([...d.upcoming(data, {}, new Date(2026, 11, 3, 12), { showDone: false, skip: new Set([1]) }).values()].flat().length, 0);
});

test("course links: short names, hubs and hiding", () => {
	const links = d.parseLinks("ENGL 110 | Writing | Writing Seminar\nCHPL 100 | hide\n\n");
	assert.equal(links.length, 2);
	assert.equal(d.shortName({ ...course, code: "ENGL 110" }, links), "Writing");
	assert.equal(d.shortName(course, links), "MATH 250");
	assert.equal(d.hidden({ ...course, code: "CHPL 100" }, links), true);
});

test("note names are safe and match the Assignments convention", () => {
	assert.equal(d.assignmentTitle(a({ name: "Lab 3: Forces/Motion #2" }), course, []), "MATH 250 Lab 3 Forces Motion 2");
	const note = d.assignmentNote(a({ due: "2026-12-04T20:00:00Z", name: "Homework Report 22" }), course, [], "MATH 250 - Calc 3");
	assert.match(note, /^---\ntype: assignment\ncourse: MATH 250\ndue: 2026-12-0\d\nstatus: new/);
	assert.match(note, /Course: \[\[MATH 250 - Calc 3\]\]/);
});

test("grade summary adds graded points only", () => {
	const data = { courses: [course], assignments: [a({ status: "graded", score: 7, points: 10 }), a({ id: 2, status: "graded", score: null, points: 10 }), a({ id: 3, status: "open", points: 5 })], announcements: [], events: [] };
	const s = d.gradeSummary(data, 1);
	assert.equal(s.earned, 7); assert.equal(s.possible, 10);
});

test("parseData rejects files that aren't class data", () => {
	assert.throws(() => d.parseData('{"hello":1}'));
	assert.equal(d.parseData('{"courses":[],"assignments":[]}').events.length, 0);
});

test("notes are matched to their class", () => {
	const links = d.parseLinks("ENGL 110 | Writing | Writing Seminar | Notes/Essays/\nMATH 250 | MATH 250");
	const gb = { ...course, code: "ENGL 110" };
	assert.equal(links[0].folders[0], "Notes/Essays");
	assert.equal(d.belongsTo("Notes/Essays/Drafts/Essay 2.md", "Writing", gb, links), true);
	assert.equal(d.belongsTo("Notes/Essays/Sources/Orwell.md", undefined, gb, links), true);
	assert.equal(d.belongsTo("wiki/Courses/MATH 250 Tasks/S09.md", undefined, course, links), true);
	assert.equal(d.belongsTo("raw/Sources/Lectures/2026-12-03 MATH 250 2 (transcript).md", undefined, course, links), true);
	assert.equal(d.belongsTo("wiki/Courses/MATH 2500 notes.md", undefined, course, links), false);
	assert.equal(d.belongsTo("x/Writings of Orwell.md", undefined, gb, links), false);
	assert.equal(d.belongsTo("wiki/Courses/MATH 250 Tasks/S09.md", "PHYS 210", course, links), false, "the course property wins");
});

test("note dates and kinds", () => {
	assert.equal(d.noteDate({ class: "2026-12-03" }, "Essay 2 notes", 0), "2026-12-03");
	assert.equal(d.noteDate({}, "2026-12-01 MATH 250 (transcript)", 0), "2026-12-01");
	assert.equal(d.noteDate(undefined, "Notes", new Date(2026, 0, 5).getTime()), "2026-01-05");
	assert.equal(d.noteKind({ type: "reading" }, "a/b.md"), "reading");
	assert.equal(d.noteKind(undefined, "wiki/Courses/PHYS 210 Chapters/Ch11.md"), "PHYS 210 Chapters");
});

test("the Canvas reader is one self-contained function", async () => {
	const { readFileSync } = await import("node:fs");
	const src = readFileSync("canvas/pull.txt", "utf8");
	const fn = new Function(`return (${src})`)();
	assert.equal(typeof fn, "function");
	assert.equal(fn.constructor.name, "AsyncFunction");
});
