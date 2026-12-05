<script>
	import { base } from '$app/paths';
	import { appState, personName } from '$lib/data-store.svelte.js';
	import { formatTS } from '$lib/datetime.js';
	import DateTimeField from '$lib/DateTimeField.svelte';
	import { checkpoint } from '$lib/history.svelte.js';

	// task === null creates a task, otherwise edits that one in place.
	let { task = null, onDone = () => {}, onCancel = null } = $props();

	const editing = !!task;

	function locate(taskId) {
		for (const g of appState.groups) {
			for (const p of g.projects) {
				if (p.tasks.some((t) => t.id === taskId)) return { groupId: g.id, projectId: p.id };
			}
		}
		return null;
	}

	// Every group has a MISC project (the server adds one), and that is where
	// a task lands unless another project is picked. A new task starts in
	// Org > MISC, or the first group's MISC if there is no Org.
	const named = (list, name) => list.find((x) => x.name.trim().toLowerCase() === name);
	const miscOf = (g) => (g ? (named(g.projects, 'misc') ?? g.projects[0]) : null);

	function defaultPlace() {
		const g = named(appState.groups, 'org') ?? appState.groups[0];
		return { groupId: g?.id ?? '', projectId: miscOf(g)?.id ?? '' };
	}

	const origin = task ? locate(task.id) : defaultPlace();

	let groupId = $state(origin?.groupId ?? '');
	let projectId = $state(origin?.projectId ?? '');
	let title = $state(task?.title ?? '');
	let notes = $state(task?.notes ?? '');
	let priority = $state(task?.priority ?? 'urgent');
	// In the stored form: ISO, a bare YYYY-MM-DD when no time was picked, or null.
	let due = $state(task?.due ?? null);
	let notifyAt = $state(task?.notifyAt ?? null);
	let assignees = $state([...(task?.assignees ?? [])]);
	// Anyone may add people; only an admin takes off someone already saved on
	// the task (the server enforces it too). Names added in this form can go.
	const saved = new Set(task?.assignees ?? []);
	const canRemove = (u) => appState.admin || !saved.has(u);
	const unassigned = $derived(appState.people.filter((p) => !assignees.includes(p.username)));
	const freeTeams = $derived(Object.keys(appState.teams).filter((t) => !assignees.includes('@' + t)));

	function addAssignee(e) {
		const u = e.currentTarget.value;
		e.currentTarget.value = '';
		if (u && !assignees.includes(u)) assignees.push(u);
	}
	let flash = $state('');
	let saving = $state(false);
	let form = $state(null);

	const projects = $derived(appState.groups.find((g) => g.id === groupId)?.projects ?? []);

	// Picking a group selects its MISC project rather than leaving a stale one
	// from the previous group. Deliberately not an $effect, which would also run
	// while an edit is initialising and throw away the task's own project.
	function selectGroup(id) {
		if (groupId === id) return;
		groupId = id;
		projectId = miscOf(appState.groups.find((g) => g.id === id))?.id ?? '';
	}

	function findLive(taskId) {
		for (const g of appState.groups) {
			for (const p of g.projects) {
				const idx = p.tasks.findIndex((t) => t.id === taskId);
				if (idx !== -1) return { project: p, idx };
			}
		}
		return null;
	}

	// Enter submits, as in a single-line input; Shift+Enter is a newline.
	function onTitleKey(e) {
		if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
			e.preventDefault();
			form?.requestSubmit();
		}
	}

	// Grow the one-row title textarea to fit its text.
	function autosize(node, _value) {
		const fit = () => {
			node.style.height = 'auto';
			node.style.height = node.scrollHeight + 2 + 'px';
		};
		fit();
		return { update: fit };
	}

	function payload() {
		return {
			title: title.trim(),
			priority,
			notes,
			due,
			notifyAt,
			assignees: [...assignees]
		};
	}

	async function submit(e) {
		e.preventDefault();
		if (!title.trim() || !projectId || saving) return;
		saving = true;
		try {
			await (editing ? saveTask() : createTask());
		} finally {
			saving = false;
		}
	}

	async function createTask() {
		const res = await fetch(`${base}/api/tasks`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ projectId, ...payload() })
		});
		if (!res.ok) {
			flash = 'Could not add that task';
			return;
		}
		const created = await res.json();
		checkpoint();
		const target = projects.find((p) => p.id === projectId);
		if (target) target.tasks.push(created);

		// Keep group, project and priority so a run of related tasks stays quick.
		title = '';
		notes = '';
		due = notifyAt = null;
		assignees = [];
		flash = 'Added!';
		setTimeout(() => (flash = ''), 1500);
		onDone(created);
	}

	// What the task looked like when the editor opened, so closing it without
	// a change sends nothing and leaves no empty step in the undo history.
	const initial = editing ? JSON.stringify({ ...payload(), projectId }) : null;

	async function saveTask() {
		if (JSON.stringify({ ...payload(), projectId }) === initial) {
			onDone(task);
			return;
		}
		const res = await fetch(`${base}/api/tasks/${task.id}`, {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ ...payload(), projectId })
		});
		if (!res.ok) {
			flash = 'Could not save that task';
			return;
		}
		const updated = await res.json();
		checkpoint();

		// Mirror the move locally so the board and table agree without a reload.
		const live = findLive(task.id);
		if (live) {
			if (live.project.id === projectId) {
				Object.assign(live.project.tasks[live.idx], updated);
			} else {
				live.project.tasks.splice(live.idx, 1);
				const target = projects.find((p) => p.id === projectId);
				if (target) target.tasks.push(updated);
			}
		}
		onDone(updated);
	}
</script>

{#if appState.groups.length === 0}
	<p class="empty">No groups yet, create one from the nav first.</p>
{:else}
	<form onsubmit={submit} bind:this={form}>
		{#if flash}
			<div class="flash">{flash}</div>
		{/if}

		<!-- A one-row textarea rather than an input: Chrome on Android puts its
		     password/card/address bar above the keyboard for text inputs, never
		     for textareas. A long title also wraps instead of scrolling. -->
		<!-- svelte-ignore a11y_autofocus -->
		<textarea
			class="input title"
			bind:value={title}
			use:autosize={title}
			rows="1"
			placeholder="Task: what needs doing?"
			aria-label="Task"
			autocomplete="off"
			enterkeyhint="done"
			onkeydown={onTitleKey}
			autofocus={!editing}
			required
		></textarea>

		<textarea
			class="input notes"
			bind:value={notes}
			use:autosize={notes}
			rows="1"
			placeholder="Notes: **bold**, *italic*, [link](url)"
			aria-label="Notes (optional)"
		></textarea>

		<div class="row">
			<span class="label">Priority</span>
			<div class="priority-row">
				{#each ['urgent', 'high', 'low'] as p}
					<label class="priority-opt priority-{p}" class:selected={priority === p}>
						<input type="radio" bind:group={priority} value={p} />
						{p}
					</label>
				{/each}
			</div>
		</div>

		<div class="row">
			<span class="label">Group</span>
			<div class="chips">
				{#each appState.groups as g (g.id)}
					<button
						type="button"
						class="chip"
						class:selected={groupId === g.id}
						onclick={() => selectGroup(g.id)}>{g.name}</button
					>
				{/each}
			</div>
		</div>

		<div class="row">
			<span class="label">Project</span>
			{#if projects.length === 0}
				<p class="hint">That group has no projects yet.</p>
			{:else}
				<div class="chips">
					{#each projects as p (p.id)}
						<button
							type="button"
							class="chip"
							class:selected={projectId === p.id}
							onclick={() => (projectId = p.id)}>{p.name}</button
						>
					{/each}
				</div>
			{/if}
		</div>

		<div class="row">
			<span class="label">For</span>
			<div class="chips">
				{#each assignees as u (u)}
					<span class="chip selected person" class:team={u.startsWith('@')}>
						{personName(u)}
						{#if canRemove(u)}
							<button
								type="button"
								class="unassign"
								aria-label="Take {personName(u)} off this task"
								onclick={() => (assignees = assignees.filter((x) => x !== u))}>×</button
							>
						{/if}
					</span>
				{/each}
				{#if appState.me && !assignees.includes(appState.me)}
					<button type="button" class="chip" onclick={() => assignees.push(appState.me)}>+ me</button>
				{/if}
				{#if unassigned.length || freeTeams.length}
					<select class="chip add-person" onchange={addAssignee} aria-label="Assign someone">
						<option value="">+ person</option>
						{#if freeTeams.length}
							<optgroup label="Groups">
								{#each freeTeams as t (t)}
									<option value="@{t}">{t} ({appState.teams[t].length})</option>
								{/each}
							</optgroup>
						{/if}
						<optgroup label="People">
							{#each unassigned as p (p.username)}
								<option value={p.username}>{p.name}</option>
							{/each}
						</optgroup>
					</select>
				{/if}
			</div>
		</div>

		<div class="row">
			<span class="label">Due</span>
			<DateTimeField bind:value={due} label="Due" />
		</div>

		<div class="row">
			<span class="label">Notify</span>
			<DateTimeField bind:value={notifyAt} label="Notify" />
		</div>

		<div class="actions">
			{#if editing && task.createdAt}
				<span class="created">made {formatTS(task.createdAt)}</span>
			{/if}
			{#if onCancel}
				<button class="cancel" type="button" onclick={onCancel}>Cancel</button>
			{/if}
			<button class="submit" type="submit" disabled={saving || !projectId}>
				{editing ? 'Save' : 'Add task'}
			</button>
		</div>
	</form>
{/if}

<style>
	.empty,
	.hint {
		color: var(--muted);
		font-size: 14px;
		margin: 0;
		padding-top: 6px;
	}
	.flash {
		background: color-mix(in srgb, var(--c-done) 15%, transparent);
		color: var(--c-done);
		padding: 6px 12px;
		border-radius: 6px;
		font-size: 14px;
	}
	/* Compact enough to fit a phone screen or the edit dialog without
	   scrolling: labels sit beside their controls, not above them, and the
	   two text fields carry theirs as placeholders. */
	form {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.row {
		display: flex;
		align-items: flex-start;
		gap: 8px;
	}
	.label {
		flex: 0 0 58px;
		padding-top: 5px;
		font-size: 11px;
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: var(--muted);
	}
	.row > :not(.label) {
		flex: 1;
		min-width: 0;
	}
	.input {
		font: inherit;
		font-size: 15px;
		line-height: 1.4;
		padding: 6px 10px;
		border: 1px solid var(--border);
		border-radius: 6px;
		background: var(--surface);
		color: var(--text);
		outline: none;
		width: 100%;
	}
	.input:focus {
		border-color: var(--accent);
	}
	.input:disabled {
		opacity: 0.4;
	}
	.title {
		display: block;
		resize: none;
		overflow: hidden;
	}
	/* One line until there is more to show; it grows as notes are typed. */
	.notes {
		display: block;
		resize: none;
		overflow: hidden;
	}

	/* Group and project pickers: one tap, with no dropdown to open first. */
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
	}
	.chip {
		padding: 3px 10px;
		border: 1px solid var(--border);
		border-radius: 999px;
		background: var(--surface);
		color: var(--muted);
		font: inherit;
		font-size: 14px;
		line-height: 1.4;
		cursor: pointer;
		white-space: nowrap;
	}
	.chip:hover {
		color: var(--text);
		border-color: var(--muted);
	}
	.chip.selected {
		border-color: var(--accent);
		color: var(--text);
		background: color-mix(in srgb, var(--accent) 18%, transparent);
	}

	.person {
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}
	.team {
		font-weight: 600;
	}
	.unassign {
		background: none;
		border: none;
		padding: 0 0 0 2px;
		font: inherit;
		color: var(--muted);
		cursor: pointer;
		line-height: 1;
	}
	.unassign:hover {
		color: var(--c-urgent);
	}
	.add-person {
		appearance: none;
		max-width: 10em;
	}

	.priority-row {
		display: flex;
		gap: 6px;
	}
	.priority-opt {
		flex: 1;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 4px 4px;
		border: 1px solid var(--border);
		border-radius: 6px;
		font-size: 13px;
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		cursor: pointer;
		color: var(--muted);
	}
	.priority-opt input {
		display: none;
	}
	.priority-urgent.selected {
		border-color: var(--c-urgent);
		color: var(--c-urgent);
		background: color-mix(in srgb, var(--c-urgent) 12%, transparent);
	}
	.priority-high.selected {
		border-color: var(--c-high);
		color: var(--c-high);
		background: color-mix(in srgb, var(--c-high) 12%, transparent);
	}
	.priority-low.selected {
		border-color: var(--border);
		color: var(--text);
		background: var(--border);
	}

	/* Pinned to the bottom of the visible area, so a tall keyboard on a
	   phone never hides the button however much of the form it covers. */
	.actions {
		position: sticky;
		bottom: 0;
		z-index: 1;
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 8px;
		padding: 6px 0;
		background: var(--bg);
	}
	.created {
		margin-right: auto;
		font-size: 12px;
		color: var(--muted);
	}
	.submit {
		flex: 1;
		padding: 9px;
		background: var(--accent);
		color: white;
		border: none;
		border-radius: 6px;
		font-size: 15px;
		font-weight: 600;
		cursor: pointer;
	}
	.submit:disabled {
		opacity: 0.5;
		cursor: default;
	}
	.submit:active {
		opacity: 0.85;
	}
	.cancel {
		padding: 10px 16px;
		background: none;
		border: 1px solid var(--border);
		border-radius: 6px;
		color: var(--muted);
		font-size: 15px;
		cursor: pointer;
	}
	.cancel:hover {
		color: var(--text);
	}
</style>
