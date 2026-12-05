import { COOKIE } from '$lib/server/auth.js';
import { people } from '$lib/server/people.js';
import { isAdmin, store } from '$lib/server/store.js';
import { teams } from '$lib/server/teams.js';

export async function load({ locals, cookies }) {
	const settings = store.getSettings();
	// Only logged-in requests get this far (hooks.server.js); kept as a guard.
	if (!locals.user) return { groups: [], settings, people: [], teams: {}, me: null, admin: false };
	const [data, list] = await Promise.all([store.get(), people(cookies.get(COOKIE))]);
	return { groups: data.groups, settings, people: list, teams: teams(list), me: locals.user, admin: isAdmin(locals.user) };
}
