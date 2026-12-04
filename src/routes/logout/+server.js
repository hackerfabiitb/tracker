import { redirect } from '@sveltejs/kit';
import { authOrigin } from '$lib/server/auth.js';

// The shared login's logout ends the session in every hackerfab app
export function GET() {
	throw redirect(303, `${authOrigin()}/logout`);
}
