const decode = (part) =>
	Uint8Array.from(atob(part.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const json = (part) => JSON.parse(new TextDecoder().decode(decode(part)));

export async function sha256(text) {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
	return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function bearer(request) {
	return /^Bearer (\S+)$/.exec(request.headers.get('authorization') ?? '')?.[1] ?? null;
}

/** True only for a Google-signed token issued to this service's own Pub/Sub push identity. */
export async function fromPubSub(request, env, fetcher = fetch, now = Date.now()) {
	try {
		const [head, body, signature] = bearer(request).split('.');
		const { kid, alg } = json(head);
		if (alg !== 'RS256') return false;
		const { keys } = await (await fetcher('https://www.googleapis.com/oauth2/v3/certs')).json();
		const jwk = keys.find((k) => k.kid === kid);
		if (!jwk) return false;
		const rsa = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
		const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e }, rsa, false, [
			'verify'
		]);
		const signed = new TextEncoder().encode(`${head}.${body}`);
		if (!(await crypto.subtle.verify(rsa, key, decode(signature), signed))) return false;
		const claims = json(body);
		return (
			['https://accounts.google.com', 'accounts.google.com'].includes(claims.iss) &&
			claims.aud === env.PUSH_AUDIENCE &&
			claims.email === env.PUSH_IDENTITY &&
			claims.email_verified === true &&
			claims.exp * 1000 > now
		);
	} catch {
		return false;
	}
}
