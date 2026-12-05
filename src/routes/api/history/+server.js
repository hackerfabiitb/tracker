import { json } from '@sveltejs/kit';
import { store } from '$lib/server/store.js';

// The change log, newest first: GET /api/history?offset=0&limit=100
export async function GET({ url }) {
	const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);
	const limit = Math.min(500, Math.max(1, Number(url.searchParams.get('limit')) || 100));
	return json(await store.log(offset, limit));
}
