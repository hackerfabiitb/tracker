import { authOrigin } from './auth.js';

// Who can be assigned a task: everyone with a tracker role at the shared
// login, which lists them at /session/people for anyone holding a tracker
// token. Asked with the visitor's own token, and remembered for 5 minutes
// per server instance. On failure, the last list (or none): assigning by
// hand still works from the names already on tasks.
const TTL = 5 * 60 * 1000;
let cache = { at: 0, list: [] };

export async function people(token) {
	if (Date.now() - cache.at < TTL && cache.list.length) return cache.list;
	try {
		const res = await fetch(new URL('/session/people?app=tracker', authOrigin()), {
			headers: { authorization: `Bearer ${token}` },
			signal: AbortSignal.timeout(3000)
		});
		if (!res.ok) throw new Error(`people: ${res.status}`);
		const list = await res.json();
		if (Array.isArray(list)) cache = { at: Date.now(), list };
	} catch (err) {
		console.error(err instanceof Error ? err.message : err);
	}
	return cache.list;
}
