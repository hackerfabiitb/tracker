import { json } from '@sveltejs/kit';
import { store } from '$lib/server/store.js';

export async function PATCH({ params, request, locals }) {
	const patch = await request.json();
	const result = await store.updateProject(locals.user, params.id, patch);
	if (!result) return json({ error: 'not found' }, { status: 404 });
	return json(result);
}

export async function DELETE({ params, locals }) {
	const ok = await store.deleteProject(locals.user, params.id);
	if (!ok) return json({ error: 'not found' }, { status: 404 });
	return new Response(null, { status: 204 });
}
