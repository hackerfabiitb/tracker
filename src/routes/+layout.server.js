import { store } from '$lib/server/store.js';

export async function load({ locals }) {
	// Only logged-in requests get this far (hooks.server.js); kept as a guard.
	if (!locals.user) return { groups: [], settings: store.getSettings() };
	return { groups: (await store.get()).groups, settings: store.getSettings() };
}
