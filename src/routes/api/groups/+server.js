import { json } from '@sveltejs/kit';
import { store } from '$lib/server/store.js';

export async function POST({ request, locals }) {
	const { name } = await request.json();
	if (!name?.trim()) return json({ error: 'name required' }, { status: 400 });
	return json(await store.addGroup(locals.user, name.trim()), { status: 201 });
}
