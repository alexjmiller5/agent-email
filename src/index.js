import { bearer, fromPubSub, sha256 } from './auth.js';
import { Gmail } from './gmail.js';
import { DAY, Store } from './store.js';
import { hourly, sync } from './sync.js';

const reply = (body, status = 200) => Response.json(body, { status });
const bad = (message) => reply({ error: message }, 400);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

export function parseRegistration(input, now) {
	const { task, about, searches = [], starts_at = now, ends_at = now + 30 * DAY } = input ?? {};
	if (typeof task !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(task)) return 'task must be a task ID';
	if (typeof about !== 'string' || about.trim().length < 10 || about.length > 1000)
		return 'about must describe the expected email in 10 to 1000 characters';
	if (!Array.isArray(searches) || searches.length > 20) return 'searches must be a list of at most 20';
	for (const s of searches) {
		if (typeof s !== 'string' || s.length > 300) return 'each search must be text of at most 300 characters';
		// A search without a sender or thread could sweep in unrelated personal mail.
		if (!/^thread:[0-9a-f]+$/.test(s) && !/(^|[\s(])from:\S/.test(s))
			return `search needs from: or must be thread:<id>: ${s}`;
	}
	if (!Number.isInteger(starts_at) || !Number.isInteger(ends_at) || ends_at <= starts_at || ends_at <= now)
		return 'the date range must end after it starts, in the future';
	if (ends_at - now > 366 * DAY) return 'a registration can last at most a year';
	return {
		id: crypto.randomUUID().slice(0, 8),
		task,
		about: about.trim(),
		searches,
		starts_at,
		ends_at,
		created_at: now
	};
}

async function work(store, now) {
	const [checks, waiting, live] = await Promise.all([store.checks(), store.waiting(), store.live(now)]);
	return {
		checks: checks.map((m) => ({
			id: m.id,
			sender: m.sender,
			subject: m.subject,
			snippet: m.snippet,
			registrations: live
				.filter((r) => m.received_at >= r.starts_at && m.received_at < r.ends_at)
				.map((r) => ({ id: r.id, about: r.about }))
		})),
		tasks: waiting.map((t) => ({ task: t.task, seqs: String(t.seqs).split(',').map(Number) }))
	};
}

async function api(request, url, store) {
	const now = Date.now();
	const route = `${request.method} ${url.pathname}`;
	const input = request.method === 'POST' ? await request.json().catch(() => null) : null;
	const part = url.pathname.split('/').at(-1);
	if (route === 'GET /v1/work') {
		// shortcut: reads D1 every 2 s while a worker waits, move to a Durable Object if workers multiply
		const until = now + Math.min(Number(url.searchParams.get('wait')) || 0, 25) * 1000;
		for (;;) {
			const found = await work(store, Date.now());
			if (found.checks.length || found.tasks.length || Date.now() >= until) return reply(found);
			await sleep(2000);
		}
	}
	if (route === 'POST /v1/registrations') {
		const parsed = parseRegistration(input, now);
		return typeof parsed === 'string' ? bad(parsed) : reply(await store.register(parsed), 201);
	}
	if (route === 'GET /v1/registrations') {
		const task = url.searchParams.get('task');
		return reply((await store.live(now)).filter((r) => !task || r.task === task));
	}
	if (request.method === 'DELETE' && /^\/v1\/registrations\/[\w-]+$/.test(url.pathname)) {
		const { meta } = await store.end('id', part, 'canceled', now);
		return meta.changes ? reply({ ended: part }) : reply({ error: 'no live registration with that ID' }, 404);
	}
	if (request.method === 'POST' && /^\/v1\/tasks\/[\w-]+\/end$/.test(url.pathname)) {
		const task = url.pathname.split('/')[3];
		await store.end('task', task, String(input?.reason ?? 'task closed').slice(0, 200), now);
		await store.run('UPDATE matches SET read_at = ? WHERE task = ? AND read_at IS NULL', now, task);
		return reply({ ended: task });
	}
	if (request.method === 'POST' && /^\/v1\/checks\/\w+$/.test(url.pathname)) {
		if (!Array.isArray(input?.registrations)) return bad('registrations must be a list');
		const message = await store.first('SELECT * FROM messages WHERE id = ? AND needs_check = 1', part);
		if (!message) return reply({ matched: 0 });
		const chosen = (await store.live(now)).filter(
			(r) =>
				input.registrations.includes(r.id) &&
				message.received_at >= r.starts_at &&
				message.received_at < r.ends_at
		);
		for (const r of chosen) await store.match(r, message.id, 'description', now);
		await store.checked(message.id);
		return reply({ matched: chosen.length });
	}
	if (route === 'GET /v1/inbox') return reply(await store.inbox(url.searchParams.get('task') ?? ''));
	if (route === 'POST /v1/handed' || route === 'POST /v1/read') {
		if (typeof input?.task !== 'string' || !Array.isArray(input.seqs))
			return bad('task and seqs are required');
		const { meta } = await store.mark(part === 'read' ? 'read_at' : 'handed_at', input.task, input.seqs, now);
		return reply({ marked: meta.changes });
	}
	if (route === 'GET /v1/status') {
		const names = ['synced_at', 'watch_expires', 'error', 'error_at'];
		const values = await Promise.all(names.map((n) => store.get(n)));
		return reply({
			...Object.fromEntries(names.map((n, i) => [n, values[i]])),
			registrations: (await store.live(now)).length
		});
	}
	return reply({ error: 'not found' }, 404);
}

/** Records the outcome so `agent-email status` can show a dead Google login. */
async function recorded(store, job) {
	try {
		await job();
		await store.set('error', '');
	} catch (error) {
		await store.set('error', String(error.message).slice(0, 300));
		await store.set('error_at', Date.now());
		throw error;
	}
}

export default {
	async fetch(request, env) {
		const url = new URL(request.url);
		const store = new Store(env.DB);
		if (url.pathname === '/gmail/push' && request.method === 'POST') {
			if (!(await fromPubSub(request, env))) return reply({ error: 'unauthorized' }, 401);
			await sleep(3000); // Gmail's history and search can trail its own notification.
			await recorded(store, () => sync(new Gmail(env), store)); // A failure returns 500 and Pub/Sub retries.
			return new Response(null, { status: 204 });
		}
		if (!url.pathname.startsWith('/v1/')) return reply({ error: 'not found' }, 404);
		const token = bearer(request);
		if (!token || !(await store.client(await sha256(token)))) return reply({ error: 'unauthorized' }, 401);
		return api(request, url, store);
	},

	async scheduled(_event, env) {
		const store = new Store(env.DB);
		await recorded(store, () => hourly(new Gmail(env), store));
		if (env.HEALTHCHECK_URL)
			await fetch(env.HEALTHCHECK_URL, { signal: AbortSignal.timeout(10_000) }).catch(() => {});
	}
};
