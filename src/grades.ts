// Grade calculator, from Study Hub: the current grade with Canvas's weights and drop rules, "what if" scores,
// and the score needed on one assignment to reach a target.
import type { Group, GradeItem } from "./data";

export interface GroupResult { id: number; name: string; weight: number; earned: number; possible: number; percent: number | null; count: number }

export function computeGrade(groups: Group[], weighted: boolean, whatIf: Record<string, number> = {}): { percent: number | null; groups: GroupResult[] } {
	const results = groups.map((g) => {
		let graded = g.assignments.filter((a) => !a.excused).map((a) => ({ a, score: whatIf[a.id] ?? a.score })).filter((x): x is { a: GradeItem; score: number } => typeof x.score === "number" && x.score >= 0); // Canvas uses large negatives as placeholders
		const droppable = graded.filter((x) => !g.neverDrop.includes(x.a.id)).sort((p, q) => p.score / p.a.points - q.score / q.a.points);
		const drop = new Set([...droppable.slice(0, g.dropLowest), ...droppable.slice(droppable.length - g.dropHighest)].map((x) => x.a.id));
		if (graded.length - drop.size >= 1) graded = graded.filter((x) => !drop.has(x.a.id));
		const earned = graded.reduce((n, x) => n + x.score, 0), possible = graded.reduce((n, x) => n + x.a.points, 0);
		return { id: g.id, name: g.name, weight: g.weight, earned, possible, percent: possible ? (earned / possible) * 100 : null, count: graded.length };
	});
	let percent: number | null = null;
	if (weighted) {
		const live = results.filter((g) => g.possible > 0 && g.weight > 0), w = live.reduce((n, g) => n + g.weight, 0);
		if (w) percent = (live.reduce((n, g) => n + g.weight * (g.earned / g.possible), 0) / w) * 100;
	} else {
		const e = results.reduce((n, g) => n + g.earned, 0), p = results.reduce((n, g) => n + g.possible, 0);
		if (p) percent = (e / p) * 100;
	}
	return { percent, groups: results };
}

/** The grade is linear in one score, so a zero and full marks are enough to solve for the target. */
export function scoreNeeded(groups: Group[], weighted: boolean, item: GradeItem, target: number, whatIf: Record<string, number> = {}): { score: number; percent: number; possible: boolean; already: boolean } | null {
	const at = (s: number) => computeGrade(groups, weighted, { ...whatIf, [item.id]: s }).percent;
	const low = at(0), high = at(item.points);
	if (low === null || high === null || high === low) return null;
	const s = ((target - low) / (high - low)) * item.points;
	return { score: s, percent: (s / item.points) * 100, possible: s <= item.points, already: s <= 0 };
}

/** Mastery or pass/fail classes have point values but never scores. */
/** The syllabus's weights and drop rules, where the student typed them in, over Canvas's. */
export function withRules(groups: Group[], rules: Record<string, { weight?: number; drop?: number }>): Group[] {
	return groups.map((g) => ({ ...g, weight: rules[g.id]?.weight ?? g.weight, dropLowest: rules[g.id]?.drop ?? g.dropLowest }));
}

export const usesPoints = (groups: Group[]) => groups.some((g) => g.assignments.some((a) => typeof a.score === "number" && a.score >= 0));

const SCALE: [number, string][] = [[93, "A"], [90, "A-"], [87, "B+"], [83, "B"], [80, "B-"], [77, "C+"], [73, "C"], [70, "C-"], [67, "D+"], [63, "D"], [60, "D-"], [0, "F"]];
export const letter = (p: number | null) => (p === null ? "—" : SCALE.find(([min]) => p >= min)![1]);
