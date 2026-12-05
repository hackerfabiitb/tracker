import { env } from '$env/dynamic/private';
import { error } from '@sveltejs/kit';
import { Redis } from '@upstash/redis';
import { diffTrees, removedAssignees } from './changes.js';

// The whole tree is one JSON document under one key, so an export is still a
// single file. Keys are prefixed so the app can share a Redis database with
// another app without colliding.
const prefix = () => env.REDIS_PREFIX || 'tracker:';
const dataKey = () => `${prefix()}data`;
const versionKey = () => `${prefix()}version`;
const logKey = () => `${prefix()}log`;

// The change log keeps this many entries, newest first. An entry is a few
// hundred bytes (a deleted task with long notes, a few KB), so this is some
// 10 MB at most, well inside Upstash's free 256 MB.
const LOG_MAX = 20000;

// Only these people may take someone off a task. Anyone may add.
export function isAdmin(user) {
	const admins = (env.TRACKER_ADMINS || 'jaibellare').split(',').map((s) => s.trim());
	return admins.includes(user);
}

// Serverless instances come and go, so nothing is cached between requests:
// Redis is the only copy of the data.
let _redis = null;
function redis() {
	if (!_redis) {
		_redis = new Redis({
			url: env.UPSTASH_REDIS_REST_URL,
			token: env.UPSTASH_REDIS_REST_TOKEN,
			automaticDeserialization: false
		});
	}
	return _redis;
}

// Several people edit at once, so a plain read-modify-write would let one
// person's save silently overwrite another's. Each write only lands if the
// version is unchanged since the read; otherwise the edit is replayed on
// fresh data. The change log entry (if any) goes in the same script, so the
// log never misses a change or records one that did not land.
const COMPARE_AND_SET = `
if (redis.call('GET', KEYS[2]) or '0') ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[1], ARGV[2])
redis.call('INCR', KEYS[2])
if ARGV[3] ~= '' then
  redis.call('LPUSH', KEYS[3], ARGV[3])
  redis.call('LTRIM', KEYS[3], 0, tonumber(ARGV[4]) - 1)
end
return 1
`;
const MAX_ATTEMPTS = 12;

async function read() {
	const [raw, version] = await redis().mget(dataKey(), versionKey());
	return { raw, data: raw ? JSON.parse(raw) : { groups: [] }, version: version ?? '0' };
}

/**
 * Runs `fn` against the current tree and saves the result, logging what
 * changed as done by `user`. `fn` returns null or false to signal "not
 * found", in which case nothing is written. `undo` marks the log entry.
 */
async function mutate(user, fn, { undo = false } = {}) {
	for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
		const { raw, data, version } = await read();
		const before = raw ? JSON.parse(raw).groups : [];
		const result = fn(data);
		if (result === null || result === false) return result;

		// One rule covers edits and undo alike: only an admin takes people off
		// a task. (Deleting the whole task is allowed.)
		if (!isAdmin(user) && removedAssignees(before, data.groups)) {
			throw error(403, 'Only an admin can take people off a task');
		}

		const changes = diffTrees(before, data.groups);
		const entry = changes.length
			? JSON.stringify({ at: new Date().toISOString(), user, ...(undo ? { undo: true } : {}), changes })
			: '';
		const ok = await redis().eval(
			COMPARE_AND_SET,
			[dataKey(), versionKey(), logKey()],
			[String(version), JSON.stringify(data), entry, String(LOG_MAX)]
		);
		if (Number(ok) === 1) return result;
		// Random backoff, so colliding writers stop retrying in lockstep
		await new Promise((r) => setTimeout(r, Math.random() * 50 * (attempt + 1)));
	}
	throw error(503, 'Too many simultaneous edits, try again');
}

function findProject(data, projectId) {
	for (const g of data.groups) {
		const p = g.projects.find((p) => p.id === projectId);
		if (p) return p;
	}
	return null;
}

// Every group has a MISC project, where a task lands when the group is picked
// without a project. Missing ones are added first in the group, so the
// default is also the first column of its board.
function hasMisc(group) {
	return group.projects.some((p) => p.name.trim().toLowerCase() === 'misc');
}
function ensureMisc(group) {
	if (hasMisc(group)) return false;
	group.projects.unshift({ id: crypto.randomUUID(), name: 'MISC', tasks: [] });
	return true;
}

function slugify(name) {
	return name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
}

// Group ids double as board URLs, so two groups with the same name need
// distinct ids.
function uniqueGroupId(data, name) {
	const base = slugify(name) || 'group';
	let id = base;
	for (let n = 2; data.groups.some((g) => g.id === id); n++) id = `${base}-${n}`;
	return id;
}

const SETTINGS = { notesMaxLines: 3 };

// Usernames from the shared login, or @group (teams.js); anything else is dropped.
function cleanAssignees(list) {
	if (!Array.isArray(list)) return null;
	const names = list.filter((u) => typeof u === 'string' && /^@?[a-z0-9._-]{1,64}$/.test(u));
	return [...new Set(names)];
}

function validTree(groups) {
	if (!Array.isArray(groups)) return false;
	return groups.every(
		(g) =>
			g &&
			typeof g.id === 'string' &&
			Array.isArray(g.projects) &&
			g.projects.every((p) => p && typeof p.id === 'string' && Array.isArray(p.tasks))
	);
}

export const store = {
	// Groups made before the MISC rule get theirs the first time anyone loads
	// the tree after it; every later read finds nothing to add and writes nothing.
	async get() {
		const { data } = await read();
		if (data.groups.every(hasMisc)) return data;
		let fixed = data;
		await mutate('system', (d) => {
			for (const g of d.groups) ensureMisc(g);
			fixed = d;
			return true;
		});
		return fixed;
	},
	getSettings: () => SETTINGS,

	/** Change log entries, newest first. */
	async log(offset = 0, limit = 100) {
		const rows = await redis().lrange(logKey(), offset, offset + limit - 1);
		return rows.map((r) => (typeof r === 'string' ? JSON.parse(r) : r));
	},

	/**
	 * Undo and redo: put back a whole earlier tree, but only if the tree is
	 * still exactly what the client last saw (`expected`). Anything else means
	 * someone changed it meanwhile, and restoring would undo their work too.
	 * Resolves to 'ok', 'invalid' or 'conflict'.
	 */
	async replace(user, groups, expected) {
		if (!validTree(groups) || !validTree(expected)) return 'invalid';
		const result = await mutate(
			user,
			(data) => {
			if (JSON.stringify(data.groups) !== JSON.stringify(expected)) return false;
			data.groups = groups;
			for (const g of data.groups) ensureMisc(g);
			return true;
			},
			{ undo: true }
		);
		return result ? 'ok' : 'conflict';
	},

	// Groups
	addGroup(user, name) {
		return mutate(user, (data) => {
			const group = { id: uniqueGroupId(data, name), name, projects: [] };
			ensureMisc(group);
			data.groups.push(group);
			return group;
		});
	},
	updateGroup(user, id, patch) {
		return mutate(user, (data) => {
			const g = data.groups.find((g) => g.id === id);
			if (!g) return null;
			if (patch.name !== undefined) g.name = patch.name;
			// Reordering the board: accepted only as a permutation of what is there.
			if (Array.isArray(patch.projectOrder)) {
				const byId = new Map(g.projects.map((p) => [p.id, p]));
				const order = patch.projectOrder;
				if (
					order.length === byId.size &&
					new Set(order).size === order.length &&
					order.every((id) => byId.has(id))
				) {
					g.projects = order.map((id) => byId.get(id));
				}
			}
			return g;
		});
	},
	deleteGroup(user, id) {
		return mutate(user, (data) => {
			const idx = data.groups.findIndex((g) => g.id === id);
			if (idx === -1) return false;
			data.groups.splice(idx, 1);
			return true;
		});
	},

	// Projects
	addProject(user, groupId, name) {
		return mutate(user, (data) => {
			const g = data.groups.find((g) => g.id === groupId);
			if (!g) return null;
			const project = { id: crypto.randomUUID(), name, tasks: [] };
			g.projects.push(project);
			return project;
		});
	},
	updateProject(user, id, patch) {
		return mutate(user, (data) => {
			const p = findProject(data, id);
			if (!p) return null;
			if (patch.name !== undefined) p.name = patch.name;
			return p;
		});
	},
	deleteProject(user, id) {
		return mutate(user, (data) => {
			for (const g of data.groups) {
				const idx = g.projects.findIndex((p) => p.id === id);
				if (idx !== -1) {
					g.projects.splice(idx, 1);
					return true;
				}
			}
			return false;
		});
	},

	// Tasks
	addTask(user, projectId, fields) {
		return mutate(user, (data) => {
			const p = findProject(data, projectId);
			if (!p) return null;
			const task = {
				id: crypto.randomUUID(),
				title: fields.title ?? '',
				priority: fields.priority ?? 'low',
				due: fields.due ?? null,
				notifyAt: fields.notifyAt ?? null,
				createdAt: new Date().toISOString(),
				completed: null,
				notes: fields.notes ?? '',
				assignees: cleanAssignees(fields.assignees) ?? [],
				createdBy: user
			};
			p.tasks.push(task);
			return task;
		});
	},
	updateTask(user, id, patch) {
		return mutate(user, (data) => {
			for (const g of data.groups) {
				for (const p of g.projects) {
					const idx = p.tasks.findIndex((t) => t.id === id);
					if (idx === -1) continue;
					const t = p.tasks[idx];
					const allowed = ['title', 'priority', 'due', 'notifyAt', 'completed', 'notes'];
					for (const key of allowed) {
						if (patch[key] !== undefined) t[key] = patch[key];
					}
					const assignees = cleanAssignees(patch.assignees);
					if (assignees) t.assignees = assignees;
					// The edit form can reassign a task, so a projectId that differs
					// from where it currently sits means move it rather than edit it.
					if (patch.projectId !== undefined && patch.projectId !== p.id) {
						const target = findProject(data, patch.projectId);
						if (!target) return null;
						p.tasks.splice(idx, 1);
						target.tasks.push(t);
					}
					return t;
				}
			}
			return null;
		});
	},
	deleteTask(user, id) {
		return mutate(user, (data) => {
			for (const g of data.groups) {
				for (const p of g.projects) {
					const idx = p.tasks.findIndex((t) => t.id === id);
					if (idx !== -1) {
						p.tasks.splice(idx, 1);
						return true;
					}
				}
			}
			return false;
		});
	}
};
