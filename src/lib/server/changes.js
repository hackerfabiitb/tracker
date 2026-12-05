// What changed between two trees, for the change log (the History page).
//
// Every write goes through store.mutate, which diffs the tree before and
// after, so one function covers every kind of edit, undo included, and no
// route has to describe its own change. Only what changed is stored: an edit
// keeps the fields it touched (before and after); an add or delete keeps the
// whole task, so a deleted one can be recovered from the log.

const TASK_FIELDS = ['title', 'priority', 'due', 'notifyAt', 'completed', 'notes', 'assignees'];

function index(groups) {
	const g = new Map();
	const p = new Map();
	const t = new Map();
	for (const group of groups ?? []) {
		g.set(group.id, { name: group.name, order: group.projects.map((x) => x.name) });
		for (const project of group.projects) {
			p.set(project.id, { name: project.name, group: group.name, groupId: group.id });
			for (const task of project.tasks) {
				t.set(task.id, { task, projectId: project.id, where: `${group.name} / ${project.name}` });
			}
		}
	}
	return { g, p, t };
}

// Tasks from before assignees existed have none at all, which is the same as []
const value = (task, f) => (f === 'assignees' ? task.assignees ?? [] : task[f] ?? null);
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export function diffTrees(beforeGroups, afterGroups) {
	const a = index(beforeGroups);
	const b = index(afterGroups);
	const out = [];

	for (const [id, x] of a.g) {
		const y = b.g.get(id);
		if (!y) out.push({ kind: 'group', op: 'delete', id, name: x.name });
		else {
			if (x.name !== y.name) out.push({ kind: 'group', op: 'rename', id, name: y.name, from: x.name });
			// Column order, when only the order changed (adds and deletes say so themselves)
			else if (!same(x.order, y.order) && same([...x.order].sort(), [...y.order].sort()))
				out.push({ kind: 'group', op: 'reorder', id, name: y.name, from: x.order, to: y.order });
		}
	}
	for (const [id, y] of b.g) if (!a.g.has(id)) out.push({ kind: 'group', op: 'add', id, name: y.name });

	for (const [id, x] of a.p) {
		const y = b.p.get(id);
		if (!y) out.push({ kind: 'project', op: 'delete', id, name: x.name, group: x.group });
		else if (x.name !== y.name) out.push({ kind: 'project', op: 'rename', id, name: y.name, from: x.name, group: y.group });
	}
	for (const [id, y] of b.p) if (!a.p.has(id)) out.push({ kind: 'project', op: 'add', id, name: y.name, group: y.group });

	for (const [id, x] of a.t) {
		const y = b.t.get(id);
		if (!y) {
			out.push({ kind: 'task', op: 'delete', id, title: x.task.title, where: x.where, task: x.task });
			continue;
		}
		const fields = {};
		for (const f of TASK_FIELDS) {
			const was = value(x.task, f);
			const now = value(y.task, f);
			if (!same(was, now)) fields[f] = [was, now];
		}
		// A rename of the project or group is logged once, there, not for every task in it
		if (x.projectId !== y.projectId) fields.where = [x.where, y.where];
		if (Object.keys(fields).length) out.push({ kind: 'task', op: 'edit', id, title: y.task.title, where: y.where, fields });
	}
	for (const [id, y] of b.t) {
		if (!a.t.has(id)) out.push({ kind: 'task', op: 'add', id, title: y.task.title, where: y.where, task: y.task });
	}
	return out;
}

/** Whether anyone was taken off a task that still exists. */
export function removedAssignees(beforeGroups, afterGroups) {
	const b = index(afterGroups).t;
	for (const [id, x] of index(beforeGroups).t) {
		const y = b.get(id);
		if (!y) continue;
		const now = new Set(y.task.assignees ?? []);
		if ((x.task.assignees ?? []).some((u) => !now.has(u))) return true;
	}
	return false;
}
