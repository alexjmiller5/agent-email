import { Database } from 'bun:sqlite';
import { readFileSync } from 'node:fs';

/** D1's prepared-statement surface over real SQLite, so the real SQL runs. */
export function d1() {
	const db = new Database(':memory:');
	db.exec(readFileSync(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8'));
	return {
		prepare: (sql) => ({
			bind: (...args) => ({
				all: async () => ({ results: db.query(sql).all(...args) }),
				run: async () => ({ meta: { changes: db.query(sql).run(...args).changes } })
			})
		})
	};
}

export const PASS = 'mx.google.com; dkim=pass header.i=@x; spf=pass; dmarc=pass (p=REJECT) header.from=x';

export function mail(
	id,
	{ from = 'a@example.com', subject = 's', at = 1000, auth = PASS, labels = ['INBOX'], thread = 'aa' } = {}
) {
	return {
		id,
		threadId: thread,
		internalDate: String(at),
		snippet: 'snip',
		labelIds: labels,
		payload: {
			headers: [
				...(auth ? [{ name: 'Authentication-Results', value: auth }] : []),
				{ name: 'From', value: from },
				{ name: 'Subject', value: subject }
			]
		}
	};
}

/** Fake Gmail server. `searches` maps the text inside the parentheses to message IDs. */
export function google({
	messages = [],
	history = [],
	historyId = '50',
	searches = {},
	gone = false,
	broken = false,
	down = false
}) {
	const calls = [];
	const fetcher = async (address, init) => {
		const url = new URL(address);
		calls.push(url.pathname.split('/').slice(5).join('/') || 'token');
		if (url.hostname === 'oauth2.googleapis.com')
			return down
				? Response.json({ error: 'invalid_grant' }, { status: 400 })
				: Response.json({ access_token: 't' });
		const path = url.pathname.replace('/gmail/v1/users/me', '');
		if (path === '/watch')
			return Response.json({ historyId, expiration: String(Date.now() + 7 * 86_400_000) });
		if (path === '/profile') return Response.json({ historyId });
		if (path === '/history') {
			if (broken) return Response.json({}, { status: 500 });
			if (gone) return Response.json({}, { status: 404 });
			return Response.json({
				historyId,
				history: [{ messagesAdded: history.map((id) => ({ message: { id } })) }]
			});
		}
		if (path === '/messages') {
			const q = url.searchParams.get('q');
			const inner = /^\((.*)\) after:/.exec(q)?.[1];
			const ids = inner === undefined ? messages.map((m) => m.id) : (searches[inner] ?? []);
			return Response.json({ messages: ids.map((id) => ({ id })) });
		}
		const found = messages.find((m) => path === `/messages/${m.id}`);
		return found ? Response.json(found) : Response.json({}, { status: 404 });
	};
	return { fetcher, calls };
}
