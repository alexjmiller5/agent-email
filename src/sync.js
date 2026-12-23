import { DAY } from './store.js';

const covers = (r, m) => m.received_at >= r.starts_at && m.received_at < r.ends_at;

/** Which of `ids` each registration's saved searches find. Gmail runs the search, so its syntax applies. */
async function searchHits(gmail, registrations, ids, after) {
	const wanted = new Set(ids);
	const hits = new Map();
	const cache = new Map();
	for (const r of registrations) {
		for (const search of r.searches) {
			if (search.startsWith('thread:')) continue; // Gmail cannot search by thread ID: compared directly.
			if (!cache.has(search)) cache.set(search, await gmail.search(`(${search}) after:${after}`));
			for (const id of cache.get(search)) {
				if (wanted.has(id)) hits.set(id, (hits.get(id) ?? new Set()).add(r.id));
			}
		}
	}
	return hits;
}

async function consider(gmail, store, ids, after, now, { describe }) {
	const live = await store.live(now);
	if (!live.length || !ids.length) return;
	const hits = await searchHits(gmail, live, ids, after);
	const threads = live.some((r) => r.searches.some((s) => s.startsWith('thread:')));
	for (const id of ids) {
		// Nothing can match it: do not even look at who sent it.
		if (!hits.has(id) && !threads && !describe) continue;
		if (await store.known(id)) {
			if (!hits.has(id)) continue;
		}
		const message = await gmail.incoming(id);
		if (!message) continue;
		const open = live.filter((r) => covers(r, message));
		const exact = open.filter(
			(r) => hits.get(id)?.has(r.id) || r.searches.includes(`thread:${message.thread}`)
		);
		if (exact.length) {
			await store.save(message, false);
			for (const r of exact) await store.match(r, id, 'search', now);
			await store.run('UPDATE messages SET needs_check = 0 WHERE id = ?', id);
		} else if (describe && open.length) {
			await store.save(message, true);
		}
	}
}

/** Everything new since the saved position. Safe to repeat: matches are unique per task and message. */
export async function sync(gmail, store, now = Date.now()) {
	const from = await store.get('history_id');
	if (!from) {
		await store.advance((await gmail.profile()).historyId);
		return;
	}
	let ids, historyId;
	let after = Math.floor((now - DAY) / 1000);
	try {
		({ ids, historyId } = await gmail.since(from));
	} catch (error) {
		if (error.status !== 404) throw error;
		// Google keeps history for about a week. Restart from now and look back over the gap by date.
		historyId = (await gmail.profile()).historyId;
		const last = Number((await store.get('synced_at')) ?? now - 7 * DAY);
		after = Math.floor((last - DAY / 24) / 1000);
		ids = await gmail.search(`after:${after}`);
	}
	await consider(gmail, store, ids, after, now, { describe: true });
	await store.advance(historyId);
	await store.set('synced_at', now);
}

/** Gmail's search index can lag a new message, so saved searches run again over recent mail. */
export async function rescan(gmail, store, now = Date.now()) {
	const live = await store.live(now);
	const after = Math.floor((now - 3 * 3_600_000) / 1000);
	const searches = [...new Set(live.flatMap((r) => r.searches))].filter((s) => !s.startsWith('thread:'));
	const ids = new Set();
	for (const s of searches) for (const id of await gmail.search(`(${s}) after:${after}`)) ids.add(id);
	await consider(gmail, store, [...ids], after, now, { describe: false });
}

export async function hourly(gmail, store, now = Date.now()) {
	const expires = Number((await store.get('watch_expires')) ?? 0);
	if (expires - now < 6 * DAY) {
		const watch = await gmail.watch();
		await store.set('watch_expires', watch.expiration);
		if (!(await store.get('history_id'))) await store.advance(watch.historyId);
	}
	await sync(gmail, store, now);
	await rescan(gmail, store, now);
	await store.prune(now);
}
