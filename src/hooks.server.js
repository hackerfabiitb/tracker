import { error, redirect } from '@sveltejs/kit';
import { COOKIE, isSameOrigin, loginUrl, readAuth } from '$lib/server/auth.js';

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export async function handle({ event, resolve }) {
	if (MUTATING.has(event.request.method) && !isSameOrigin(event.request)) {
		throw error(403, 'Cross-site request forbidden');
	}

	// Logging in is the shared hackerfab login (auth.hackerfabiitb.org)
	const auth = await readAuth(event.cookies.get(COOKIE));
	event.locals.user = auth.kind === 'ok' ? auth.user : null;

	if (event.url.pathname === '/login') {
		// old links to this app's own login page
		const home = new URL('/', event.url).toString();
		throw redirect(303, auth.kind === 'ok' ? home : loginUrl(home, auth.kind === 'no-access'));
	}

	if (!event.locals.user) {
		if (event.url.pathname.startsWith('/api/')) throw error(401, 'Not logged in');
		throw redirect(303, loginUrl(event.url.href, auth.kind === 'no-access'));
	}

	return resolve(event);
}
