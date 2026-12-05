<script>
	import { base } from '$app/paths';
	import '../app.css';
	import { page } from '$app/state';
	import { appState } from '$lib/data-store.svelte.js';
	import { checkpoint, clearHistory, history, onUndoKey } from '$lib/history.svelte.js';
	import { onMount } from 'svelte';

	let { data, children } = $props();

	// Initialize store from SSR data on first load
	appState.groups = data.groups;
	appState.settings = data.settings;
	appState.people = data.people;
	appState.teams = data.teams;
	appState.me = data.me;
	appState.admin = data.admin;

	// Others edit the same data, and a long-open tab goes stale: reload the
	// tree every 5 minutes, and
	// whenever the tab comes back into view (a background tab's timers are
	// throttled, so returning to it is when staleness shows). Skipped while
	// something is being edited, so a reload never throws away typing.
	const REFRESH_MS = 5 * 60 * 1000;
	let lastLoad = Date.now();

	function busy() {
		const a = document.activeElement;
		const typing =
			a instanceof HTMLElement &&
			(a.isContentEditable || a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit'].includes(a.type)));
		return typing || !!document.querySelector('dialog[open]');
	}

	async function reload() {
		if (document.visibilityState !== 'visible' || busy()) return;
		try {
			const res = await fetch(`${base}/api/data`, { cache: 'no-store' });
			if (!res.ok || res.redirected || !res.headers.get('content-type')?.includes('json')) return;
			const fresh = await res.json();
			lastLoad = Date.now();
			if (busy() || !Array.isArray(fresh.groups)) return;
			if (JSON.stringify(fresh.groups) === JSON.stringify($state.snapshot(appState.groups))) return;
			appState.groups = fresh.groups;
			clearHistory();
		} catch {
			// offline or asleep: try again next time
		}
	}

	onMount(() => {
		const timer = setInterval(reload, REFRESH_MS);
		const onVisible = () => {
			if (document.visibilityState === 'visible' && Date.now() - lastLoad > 30_000) reload();
		};
		document.addEventListener('visibilitychange', onVisible);
		window.addEventListener('focus', onVisible);
		return () => {
			clearInterval(timer);
			document.removeEventListener('visibilitychange', onVisible);
			window.removeEventListener('focus', onVisible);
		};
	});

	let addingGroup = $state(false);
	let newGroupName = $state('');
	let renamingGroup = $state(null); // group id being renamed
	let renameDraft = $state('');

	// Double click renames. The first of the two clicks still follows the link,
	// so you land on the group you are renaming, which is where you want to be.
	function startRename(e, group) {
		e.preventDefault(); // stops the dblclick selecting the label text
		renamingGroup = group.id;
		renameDraft = group.name;
	}

	async function commitRename(id) {
		const name = renameDraft.trim();
		renamingGroup = null;
		const group = appState.groups.find((g) => g.id === id);
		if (!group || !name || name === group.name) return;

		checkpoint();
		group.name = name;
		await fetch(`${base}/api/groups/${id}`, {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ name })
		});
	}


	async function submitGroup(e) {
		e.preventDefault();
		const name = newGroupName.trim();
		if (!name) {
			addingGroup = false;
			return;
		}
		const res = await fetch(`${base}/api/groups`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ name })
		});
		const newGroup = await res.json();
		checkpoint();
		appState.groups.push(newGroup);
		newGroupName = '';
		addingGroup = false;
	}
</script>

{#if page.url.pathname !== `${base}/login`}
<nav>
	<a href="{base}/" class:active={page.url.pathname === `${base}/`}>Table</a>
	{#each appState.groups as group (group.id)}
		{#if renamingGroup === group.id}
			<!-- svelte-ignore a11y_autofocus -->
			<input
				class="nav-input"
				bind:value={renameDraft}
				onblur={() => commitRename(group.id)}
				onkeydown={(e) => {
					if (e.key === 'Enter') e.currentTarget.blur();
					if (e.key === 'Escape') { renamingGroup = null; }
				}}
				autofocus
			/>
		{:else}
			<a
				href="{base}/board/{group.id}"
				class:active={page.params.groupId === group.id}
				ondblclick={(e) => startRename(e, group)}
				title="Double click to rename">{group.name}</a
			>
		{/if}
	{/each}
	{#if addingGroup}
		<form class="nav-form" onsubmit={submitGroup}>
			<!-- svelte-ignore a11y_autofocus -->
			<input
				class="nav-input"
				bind:value={newGroupName}
				placeholder="Group name…"
				onkeydown={(e) => { if (e.key === 'Escape') addingGroup = false; }}
				onblur={() => (addingGroup = false)}
				autofocus
			/>
		</form>
	{:else}
		<button class="nav-btn" onclick={() => { addingGroup = true; newGroupName = ''; }}>+ group</button>
	{/if}
	<span class="spacer"></span>
	<a href="{base}/history" class="nav-btn" class:active={page.url.pathname === `${base}/history`}>history</a>
	<a href="{base}/add" class="nav-add">+ Add</a>
	<a href="{base}/api/backup" class="nav-btn" download>⬇ backup</a>
	<a href="{base}/logout" class="nav-btn">logout</a>
</nav>
{/if}

<svelte:window onkeydown={onUndoKey} />

{@render children()}

{#if history.toast}
	<div class="toast" role="status">{history.toast}</div>
{/if}
