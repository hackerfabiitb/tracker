import { json, error } from '@sveltejs/kit';
import { store } from '$lib/server/store.js';

export async function GET() {
	return json(await store.get());
}

// Undo/redo: replace every group with an earlier snapshot, provided nobody
// has changed the tree since the client last saw it (see store.replace).
export async function PUT({ request, locals }) {
	const body = await request.json().catch(() => null);
	const result = await store.replace(locals.user, body?.groups, body?.expected);
	if (result === 'invalid') error(400, 'groups and expected must be trees of groups, projects and tasks');
	if (result === 'conflict') error(409, 'changed by someone else since');
	return json({ ok: true });
}
