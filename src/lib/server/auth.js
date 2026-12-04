import { env } from '$env/dynamic/private';

// Logins come from the shared hackerfab login at auth.hackerfabiitb.org (served by
// the finances app; accounts are managed with `npm run users` there). It sets
// `hf_auth` on .hackerfabiitb.org: an ES256 JWT naming the user (`sub`, `name`)
// and their role in each app (`roles.tracker`: "member", or absent for no access).
// This app only verifies it, with the auth host's public key: HF_AUTH_PUBLIC_JWK,
// or else fetched from its /.well-known/jwks.json.

export const COOKIE = 'hf_auth';
const ISSUER = 'https://auth.hackerfabiitb.org';

export function authOrigin() {
	return env.HF_AUTH_ORIGIN || 'https://auth.hackerfabiitb.org';
}

/**
 * SvelteKit's built-in origin check only inspects form posts. Comparing the
 * Origin host against the Host header covers the JSON API too.
 */
export function isSameOrigin(request) {
	const origin = request.headers.get('origin');
	if (!origin) return false;
	const host = request.headers.get('host');
	if (!host) return false;
	try {
		return new URL(origin).host === host;
	} catch {
		return false;
	}
}

/** @type {Map<string, Promise<CryptoKey>>} kid -> key */
const keys = new Map();
let fetchedAt = 0;

async function loadKeys() {
	keys.clear();
	let jwks;
	if (env.HF_AUTH_PUBLIC_JWK) {
		jwks = [JSON.parse(env.HF_AUTH_PUBLIC_JWK)];
	} else {
		const res = await fetch(new URL('/.well-known/jwks.json', authOrigin()));
		if (!res.ok) throw new Error(`jwks: ${res.status}`);
		jwks = (await res.json()).keys ?? [];
	}
	for (const jwk of jwks) {
		const { kty, crv, x, y } = jwk;
		keys.set(
			jwk.kid ?? '',
			crypto.subtle.importKey('jwk', { kty, crv, x, y }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
		);
	}
	fetchedAt = Date.now();
}

async function keyFor(kid) {
	// An unknown key id (a rotated key): look again, at most once a minute
	if (!keys.size || (!keys.has(kid) && Date.now() - fetchedAt > 60_000)) await loadKeys();
	return keys.get(kid) ?? (keys.size === 1 && env.HF_AUTH_PUBLIC_JWK ? [...keys.values()][0] : undefined);
}

const b64url = (s) => Buffer.from(s, 'base64url');

/**
 * What the hf_auth cookie says:
 *   { kind: 'none' }                  no valid login
 *   { kind: 'no-access', user }       logged in, but no tracker role
 *   { kind: 'ok', user, name }
 */
export async function readAuth(token) {
	try {
		const [h, p, s] = String(token ?? '').split('.');
		if (!h || !p || !s) return { kind: 'none' };
		const header = JSON.parse(b64url(h).toString('utf8'));
		if (header.alg !== 'ES256') return { kind: 'none' };
		const key = await keyFor(header.kid ?? '');
		if (!key) return { kind: 'none' };
		const ok = await crypto.subtle.verify(
			{ name: 'ECDSA', hash: 'SHA-256' },
			await key,
			b64url(s),
			new TextEncoder().encode(`${h}.${p}`)
		);
		if (!ok) return { kind: 'none' };
		const claims = JSON.parse(b64url(p).toString('utf8'));
		const now = Date.now() / 1000;
		if (claims.iss !== ISSUER || typeof claims.sub !== 'string' || !(claims.exp > now)) return { kind: 'none' };
		if (claims.roles?.tracker !== 'member') return { kind: 'no-access', user: claims.sub };
		return { kind: 'ok', user: claims.sub, name: typeof claims.name === 'string' ? claims.name : claims.sub };
	} catch (err) {
		console.error('hf_auth check failed:', err instanceof Error ? err.message : err);
		return { kind: 'none' };
	}
}

/** The shared login page, coming back to `returnTo` (a full URL) afterwards. */
export function loginUrl(returnTo, noAccess = false) {
	const url = new URL('/login', authOrigin());
	url.searchParams.set('next', returnTo);
	if (noAccess) url.searchParams.set('error', 'no-access');
	return url.toString();
}
