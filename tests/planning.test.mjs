import test from "node:test";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const dir = mkdtempSync(join(tmpdir(), "bc-"));
const load = async (name) => { const out = join(dir, `${name}.mjs`); buildSync({ entryPoints: [`src/${name}.ts`], outfile: out, format: "esm", bundle: true }); return import(out); };
const p = await load("planning"), g = await load("grades"), pl = await load("planner");

test("days and times", () => {
	assert.deepEqual(p.parseDays("MTThF").sort(), [1, 2, 4, 5]);
	assert.deepEqual(p.parseDays("MTWRF").sort(), [1, 2, 3, 4, 5]);
	assert.deepEqual(p.parseDays("Mon/Thu").sort(), [1, 4]);
	assert.deepEqual(p.parseDays("MWTh").sort(), [1, 3, 4]);
	assert.deepEqual(p.parseTimes("9:00–9:50"), { start: 540, end: 590 });
	assert.deepEqual(p.parseTimes("2:00–3:15"), { start: 840, end: 915 });
	assert.deepEqual(p.parseTimes("11:00am–1:50pm"), { start: 660, end: 830 });
	assert.deepEqual(p.parseTimes("12:00"), { start: 720, end: 770 });
	assert.deepEqual(p.parseTimes("7:30–10:00am"), { start: 450, end: 600 });
	assert.deepEqual(p.parseTimes("4:30–7:00pm"), { start: 990, end: 1140 });
});

const schedule = `# Class Schedule
## Fall 2026
| Class | Days | Time | Where |
| --- | --- | --- | --- |
| [[PHYS 210 - General Physics I\\|PHYS 210]] | MTRF | 9:00–9:50 | KSC |
| MATH 250 | MTWRF | 12:00–12:50 | |

## Spring 2027
| Class | Days | Time | Where | Instructor |
| --- | --- | --- | --- | --- |
| PHYS 240 | Mon/Thu | 2:00–3:15 | KSC 230 | Mann |

## Exams (Fall 2026)
| Date | Time | Class | Where |
| --- | --- | --- | --- |
| **Tue Dec 15** | 10:30am–1:00pm | MATH 250 | |
| Mon Dec 14 | 7:30–10:00am | PHYS 210 | |
`;

test("schedule note: terms, meetings and exams", () => {
	const s = p.scheduleFrom(schedule, new Date(2026, 11, 3));
	assert.deepEqual(s.terms, ["Fall 2026", "Spring 2027"]);
	assert.equal(s.meetings.get("Fall 2026")[0].course, "PHYS 210");
	assert.equal(s.meetings.get("Spring 2027")[0].who, "Mann");
	assert.equal(s.exams.length, 2);
	assert.equal(s.exams[0].course, "PHYS 210");
	assert.equal(s.exams[1].date.getDate(), 15);
	assert.equal(s.exams[1].start, 630);
	assert.equal(p.termFor(new Date(2026, 11, 3)), "Fall 2026");
	assert.equal(p.termFor(new Date(2027, 1, 3)), "Spring 2027");
});

test("four-year plan note", () => {
	const r = p.planFrom(`## Fall 2026\n| Course | Name | Units | Status |\n|---|---|---|---|\n| MATH 250 | Calc III | 4 | done |\n| PHYS 210 | Physics I | 5 | now |\n\n## Requirements\n- [x] MATH 250\n- [ ] MATH 340\n`);
	assert.equal(r.terms.length, 1);
	assert.equal(r.terms[0].units, 9);
	assert.equal(r.requirements.filter((x) => x.done).length, 1);
});

const group = (over) => ({ id: 1, course: 1, name: "HW", weight: 50, dropLowest: 0, dropHighest: 0, neverDrop: [], assignments: [], ...over });
const item = (id, points, score) => ({ id, name: `A${id}`, points, due: null, score, excused: false });

test("grades: weights, drops and what you need", () => {
	const groups = [group({ assignments: [item(1, 10, 10), item(2, 10, 5)] }), group({ id: 2, name: "Exams", weight: 50, assignments: [item(3, 100, 80), item(4, 100, null)] })];
	assert.equal(Math.round(g.computeGrade(groups, true).percent), 78); // 75% and 80%, weighted equally
	assert.equal(Math.round(g.computeGrade(groups, false).percent), 79); // 95/120
	assert.equal(Math.round(g.computeGrade([group({ dropLowest: 1, assignments: [item(1, 10, 10), item(2, 10, 5)] })], true).percent), 100);
	// 85% overall with homework at 75% needs exams at 95%: (80 + x) / 200 = 0.95, so x = 110 of 100, which can't happen.
	const need = g.scoreNeeded(groups, true, groups[1].assignments[1], 85);
	assert.equal(Math.round(need.score), 110); assert.equal(need.possible, false);
	// 80% overall needs exams at 85%: x = 90.
	assert.equal(Math.round(g.scoreNeeded(groups, true, groups[1].assignments[1], 80).score), 90);
	assert.equal(g.letter(87.2), "B+");
});

test("planner: spreads work over days and respects deadlines", () => {
	const hours = pl.parseHours("Mon 13:00-17:00\nTue 10:00-12:00, 13:00-15:00\nWed 10-11\nThu 13:00-17:00\nFri 13:00-17:00");
	assert.deepEqual(hours.get(2), [[600, 720], [780, 900]]);
	assert.deepEqual(hours.get(3), [[600, 660]]);
	const now = new Date(2026, 11, 7, 8, 0); // Monday morning
	const exam = { id: "e", title: "PHYS 210 Final", course: "PHYS 210", due: new Date(2026, 11, 14, 7, 30), url: "", kind: pl.kindOf("PHYS 210 Final") };
	const hw = { id: "h", title: "Homework 23", course: "MATH 250", due: new Date(2026, 11, 7, 17, 0), url: "", kind: "work" };
	const { blocks, unplanned } = pl.makePlan([exam, hw], hours, 60, 4, now);
	const days = new Set(blocks.filter((b) => b.id.startsWith("e")).map((b) => new Date(b.start).toDateString()));
	assert.equal(days.size, 4, "exam review on 4 different days");
	const h = blocks.find((b) => b.id.startsWith("h"));
	assert.ok(h.end <= hw.due.getTime() - 2 * 3600e3, "homework block ends 2h before it's due");
	assert.equal(unplanned.length, 0);
	assert.match(pl.toIcs(blocks, now), /BEGIN:VEVENT[\s\S]*SUMMARY:Study: PHYS 210 Final \(1\/4\)/);
});

test("grades: placeholders, mastery classes and syllabus rules", () => {
	const quizzes = group({ id: 7, weight: 0, assignments: [item(1, 30, 29), item(2, 30, -100000), item(3, 30, 22)] });
	assert.equal(Math.round(g.computeGrade([quizzes], false).percent), 85); // 51/60: the -100000 placeholder isn't a score
	assert.equal(g.usesPoints([group({ assignments: [item(1, 3, null)] })]), false);
	const ruled = g.withRules([quizzes], { 7: { weight: 24, drop: 1 } });
	assert.equal(ruled[0].weight, 24);
	assert.equal(Math.round(g.computeGrade(ruled, true).percent), 97); // drops the 22, leaving 29/30
});
