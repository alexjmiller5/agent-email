const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const IGNORED = ['SENT', 'DRAFT', 'SPAM', 'TRASH', 'CHAT'];

export class GmailError extends Error {
	constructor(status, detail) {
		super(`Gmail ${status}: ${detail}`);
		this.status = status;
	}
}

export class Gmail {
	constructor(env, fetcher = fetch) {
		this.env = env;
		this.fetch = (...args) => fetcher(...args);
		this.token = null;
	}

	async accessToken() {
		if (this.token) return this.token;
		const reply = await this.fetch('https://oauth2.googleapis.com/token', {
			method: 'POST',
			body: new URLSearchParams({
				grant_type: 'refresh_token',
				client_id: this.env.GOOGLE_CLIENT_ID,
				client_secret: this.env.GOOGLE_CLIENT_SECRET,
				refresh_token: this.env.GOOGLE_REFRESH_TOKEN
			})
		});
		const body = await reply.json().catch(() => ({}));
		if (!reply.ok || !body.access_token) throw new GmailError(reply.status, body.error ?? 'no access token');
		return (this.token = body.access_token);
	}

	async call(path, { params, json } = {}) {
		const url = new URL(API + path);
		for (const [key, value] of params ?? []) url.searchParams.append(key, value);
		const reply = await this.fetch(url.toString(), {
			method: json ? 'POST' : 'GET',
			headers: {
				authorization: `Bearer ${await this.accessToken()}`,
				...(json && { 'content-type': 'application/json' })
			},
			...(json && { body: JSON.stringify(json) })
		});
		if (!reply.ok) throw new GmailError(reply.status, (await reply.text()).slice(0, 200));
		return reply.json();
	}

	async pages(path, params, pick) {
		const found = [];
		let page, body;
		do {
			body = await this.call(path, { params: [...params, ...(page ? [['pageToken', page]] : [])] });
			found.push(...pick(body));
			page = body.nextPageToken;
		} while (page);
		return { found, body };
	}

	watch() {
		return this.call('/watch', { json: { topicName: this.env.PUBSUB_TOPIC } });
	}

	profile() {
		return this.call('/profile');
	}

	/** New message IDs since a history ID; throws a 404 GmailError when Google has expired that ID. */
	async since(historyId) {
		const { found, body } = await this.pages(
			'/history',
			[
				['startHistoryId', historyId],
				['historyTypes', 'messageAdded'],
				['maxResults', '500']
			],
			(b) => (b.history ?? []).flatMap((h) => (h.messagesAdded ?? []).map((m) => m.message.id))
		);
		return { ids: [...new Set(found)], historyId: body.historyId };
	}

	async search(query) {
		const { found } = await this.pages(
			'/messages',
			[
				['q', query],
				['maxResults', '500']
			],
			(b) => (b.messages ?? []).map((m) => m.id)
		);
		return found;
	}

	/** Metadata of one message, or null when it is gone, is not incoming mail, or fails sender checks. */
	async incoming(id) {
		let message;
		try {
			message = await this.call(`/messages/${id}`, {
				params: [
					['format', 'metadata'],
					...['From', 'Subject', 'Authentication-Results'].map((h) => ['metadataHeaders', h])
				]
			});
		} catch (error) {
			if (error.status === 404) return null;
			throw error;
		}
		if ((message.labelIds ?? []).some((l) => IGNORED.includes(l))) return null;
		const headers = message.payload?.headers ?? [];
		const header = (name) => headers.find((h) => h.name.toLowerCase() === name)?.value ?? '';
		if (!authentic(headers)) return null;
		return {
			id: message.id,
			thread: message.threadId,
			sender: header('from').slice(0, 300),
			subject: header('subject').slice(0, 500),
			snippet: (message.snippet ?? '').slice(0, 500),
			received_at: Number(message.internalDate)
		};
	}
}

/** Gmail's own verdict only: a sender can add a forged Authentication-Results of its own. */
export function authentic(headers) {
	const own = headers.find(
		(h) => h.name.toLowerCase() === 'authentication-results' && /^\s*mx\.google\.com\s*;/i.test(h.value)
	);
	if (!own) return false;
	const dmarc = /\bdmarc=(\w+)/i.exec(own.value)?.[1]?.toLowerCase();
	if (dmarc) return dmarc === 'pass';
	return /\bdkim=pass\b/i.test(own.value) || /\bspf=pass\b/i.test(own.value);
}
