<script>
	import { base } from '$app/paths';
	import { personName } from '$lib/data-store.svelte.js';
	import { formatDue, formatTS } from '$lib/datetime.js';
	import { onMount } from 'svelte';

	// Every change anyone made, newest first, from the change log the server
	// writes with each save (src/lib/server/changes.js).
	const PAGE = 100;
	let entries = $state([]);
	let loading = $state(false);
	let done = $state(false);
	let failed = $state(false);

	async function more() {
		if (loading || done) return;
		loading = true;
		try {
			const res = await fetch(`${base}/api/history?offset=${entries.length}&limit=${PAGE}`, { cache: 'no-store' });
			if (!res.ok) throw new Error();
			const page = await res.json();
			entries.push(...page);
			if (page.length < PAGE) done = true;
		} catch {
			failed = true;
		} finally {
			loading = false;
		}
	}
	onMount(more);

	const FIELD = { title: 'title', priority: 'priority', due: 'due', notifyAt: 'notify', completed: 'done', notes: 'notes', assignees: 'for', where: 'moved' };

	function show(field, v) {
		if (v === null || v === undefined || v === '') return '—';
		if (field === 'assignees') return v.length ? v.map(personName).join(', ') : '—';
		if (field === 'due' || field === 'notifyAt') return formatDue(v);
		if (field === 'completed') return formatTS(v);
		const s = String(v);
		return s.length > 120 ? s.slice(0, 120) + '…' : s;
	}

	// Assignee edits read better as who came and went than as two lists.
	function assigneeDelta([a, b]) {
		const was = new Set(a ?? []);
		const now = new Set(b ?? []);
		const added = [...now].filter((u) => !was.has(u)).map(personName);
		const removed = [...was].filter((u) => !now.has(u)).map(personName);
		return [added.length ? `+ ${added.join(', ')}` : '', removed.length ? `− ${removed.join(', ')}` : ''].filter(Boolean).join('  ');
	}

	function headline(c) {
		const verb = { add: 'added', delete: 'deleted', rename: 'renamed', reorder: 'reordered columns of', edit: 'edited' }[c.op];
		if (c.kind === 'group') return `${verb} group ${c.name}${c.op === 'rename' ? ` (was ${c.from})` : ''}`;
		if (c.kind === 'project')
			return `${verb} project ${c.group} / ${c.name}${c.op === 'rename' ? ` (was ${c.from})` : ''}`;
		if (c.op === 'edit' && c.fields.completed && Object.keys(c.fields).length === 1)
			return c.fields.completed[1] ? 'completed' : 'reopened';
		return `${verb} task`;
	}

	function dayOf(iso) {
		return new Date(iso).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
	}
	function timeOf(iso) {
		return new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
	}
</script>

<main>
	<h2 class="page-title">History</h2>

	{#each entries as e, i (i)}
		{#if i === 0 || dayOf(e.at) !== dayOf(entries[i - 1].at)}
			<h3 class="day">{dayOf(e.at)}</h3>
		{/if}
		<div class="entry">
			<div class="meta">
				<span class="time">{timeOf(e.at)}</span>
				<span class="who">{personName(e.user)}</span>
				{#if e.undo}<span class="tag">undo/redo</span>{/if}
			</div>
			<ul>
				{#each e.changes as c}
					<li>
						<span class="what">{headline(c)}</span>
						{#if c.kind === 'task'}
							<span class="title">{c.title}</span>
							<span class="where">{c.where}</span>
						{/if}
						{#if c.op === 'edit'}
							<div class="fields">
								{#each Object.entries(c.fields) as [f, pair]}
									{#if !(f === 'completed' && Object.keys(c.fields).length === 1)}
										<div>
											<span class="field">{FIELD[f] ?? f}</span>
											{#if f === 'assignees'}
												{assigneeDelta(pair)}
											{:else}
												<s>{show(f, pair[0])}</s> → {show(f, pair[1])}
											{/if}
										</div>
									{/if}
								{/each}
							</div>
						{:else if c.op === 'reorder'}
							<div class="fields">{c.to.join(' · ')}</div>
						{/if}
					</li>
				{/each}
			</ul>
		</div>
	{/each}

	{#if failed}
		<p class="empty">Could not load the history.</p>
	{:else if loading}
		<p class="empty">Loading…</p>
	{:else if !entries.length}
		<p class="empty">No changes recorded yet.</p>
	{:else if !done}
		<button class="more" onclick={more}>Load more</button>
	{/if}
</main>

<style>
	main {
		padding: 16px;
		max-width: 820px;
	}
	.page-title {
		font-size: 18px;
		font-weight: 600;
		margin-bottom: 8px;
	}
	.day {
		font-size: 11px;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: var(--muted);
		margin: 16px 0 4px;
		padding-bottom: 4px;
		border-bottom: 1px solid var(--border);
	}
	.entry {
		display: flex;
		gap: 12px;
		padding: 6px 0;
		font-size: 14px;
		border-bottom: 1px solid var(--border);
	}
	.meta {
		flex: 0 0 130px;
		display: flex;
		flex-wrap: wrap;
		gap: 2px 6px;
		color: var(--muted);
		font-size: 12px;
		padding-top: 2px;
	}
	.who {
		color: var(--text);
	}
	.tag {
		font-size: 11px;
		padding: 0 4px;
		border: 1px solid var(--border);
		border-radius: 3px;
	}
	ul {
		list-style: none;
		padding: 0;
		margin: 0;
		flex: 1;
		min-width: 0;
	}
	li + li {
		margin-top: 4px;
	}
	.what {
		color: var(--muted);
	}
	.title {
		font-weight: 600;
	}
	.where {
		color: var(--muted);
		font-size: 12px;
	}
	.fields {
		font-size: 13px;
		color: var(--muted);
		padding-left: 10px;
		overflow-wrap: anywhere;
	}
	.field {
		display: inline-block;
		min-width: 56px;
		font-size: 11px;
		text-transform: uppercase;
		letter-spacing: 0.04em;
	}
	s {
		opacity: 0.7;
	}
	.empty {
		color: var(--muted);
		margin-top: 12px;
	}
	.more {
		margin-top: 12px;
		padding: 6px 14px;
		background: none;
		border: 1px solid var(--border);
		border-radius: 6px;
		color: var(--text);
		cursor: pointer;
	}
	@media (max-width: 600px) {
		main {
			padding: 12px 8px;
		}
		.entry {
			flex-direction: column;
			gap: 2px;
		}
		.meta {
			flex: none;
		}
	}
</style>
