const LIVE = 'ended_at IS NULL AND ends_at > ?';
export const DAY = 86_400_000;

export class Store {
	constructor(db) {
		this.db = db;
	}

	all(sql, ...args) {
		return this.db
			.prepare(sql)
			.bind(...args)
			.all()
			.then((r) => r.results);
	}
	run(sql, ...args) {
		return this.db
			.prepare(sql)
			.bind(...args)
			.run();
	}
	async first(sql, ...args) {
		return (await this.all(sql, ...args))[0] ?? null;
	}

	async get(key) {
		return (await this.first('SELECT value FROM meta WHERE key = ?', key))?.value ?? null;
	}
	set(key, value) {
		return this.run(
			'INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
			key,
			String(value)
		);
	}
	/** Overlapping notifications may finish out of order: never move the cursor back. */
	advance(historyId) {
		return this.run(
			`INSERT INTO meta(key, value) VALUES('history_id', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value
			 WHERE CAST(excluded.value AS INTEGER) > CAST(meta.value AS INTEGER)`,
			String(historyId)
		);
	}

	async live(now) {
		const rows = await this.all(`SELECT * FROM registrations WHERE ${LIVE}`, now);
		return rows.map((r) => ({ ...r, searches: JSON.parse(r.searches) }));
	}

	async register(r) {
		await this.run(
			'INSERT INTO registrations(id, task, about, searches, starts_at, ends_at, created_at) VALUES(?,?,?,?,?,?,?)',
			r.id,
			r.task,
			r.about,
			JSON.stringify(r.searches),
			r.starts_at,
			r.ends_at,
			r.created_at
		);
		return r;
	}

	end(column, value, reason, now) {
		return this.run(
			`UPDATE registrations SET ended_at = ?, end_reason = ? WHERE ${column === 'id' ? 'id' : 'task'} = ? AND ended_at IS NULL`,
			now,
			reason,
			value
		);
	}

	async known(id) {
		return !!(await this.first('SELECT id FROM messages WHERE id = ?', id));
	}

	save(m, needsCheck) {
		return this.run(
			`INSERT INTO messages(id, thread, sender, subject, snippet, received_at, needs_check) VALUES(?,?,?,?,?,?,?)
			 ON CONFLICT(id) DO NOTHING`,
			m.id,
			m.thread,
			m.sender,
			m.subject,
			m.snippet,
			m.received_at,
			needsCheck ? 1 : 0
		);
	}

	match(registration, message, how, now) {
		return this.run(
			'INSERT INTO matches(registration, task, message, how, created_at) VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING',
			registration.id,
			registration.task,
			message,
			how,
			now
		);
	}

	/** Ends a description check. Mail that matched nothing is forgotten. */
	async checked(id) {
		await this.run('UPDATE messages SET needs_check = 0 WHERE id = ?', id);
		await this.run('DELETE FROM messages WHERE id = ? AND id NOT IN (SELECT message FROM matches)', id);
	}

	checks() {
		return this.all('SELECT * FROM messages WHERE needs_check = 1 ORDER BY received_at LIMIT 20');
	}

	waiting() {
		return this.all(
			`SELECT task, group_concat(seq) seqs FROM matches WHERE handed_at IS NULL AND read_at IS NULL GROUP BY task`
		);
	}

	mark(column, task, seqs, now) {
		return this.run(
			`UPDATE matches SET ${column === 'read_at' ? 'read_at' : 'handed_at'} = ? WHERE task = ?
			 AND seq IN (SELECT value FROM json_each(?))`,
			now,
			task,
			JSON.stringify(seqs)
		);
	}

	inbox(task) {
		return this.all(
			`SELECT m.seq, m.how, m.registration, e.id message, e.thread, e.sender, e.subject, e.received_at
			 FROM matches m JOIN messages e ON e.id = m.message
			 WHERE m.task = ? AND m.read_at IS NULL ORDER BY e.received_at`,
			task
		);
	}

	async client(hash) {
		return this.first('SELECT name FROM clients WHERE token_hash = ? AND revoked_at IS NULL', hash);
	}

	async prune(now) {
		await this.run('DELETE FROM matches WHERE read_at < ?', now - 90 * DAY);
		await this.run(
			'UPDATE messages SET needs_check = 0 WHERE needs_check = 1 AND received_at < ?',
			now - 14 * DAY
		);
		await this.run('DELETE FROM messages WHERE needs_check = 0 AND id NOT IN (SELECT message FROM matches)');
	}
}
