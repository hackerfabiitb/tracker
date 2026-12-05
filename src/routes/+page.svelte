<script>
	import { base } from '$app/paths';
	import { appState, isMine, personName } from '$lib/data-store.svelte.js';
	import { formatDue, formatTS, dueTime, isOverdue } from '$lib/datetime.js';
	import { checkpoint } from '$lib/history.svelte.js';
	import TaskForm from '$lib/TaskForm.svelte';
	import { fuzzyMatch, segments } from '$lib/fuzzy.js';

	let sortCol = $state('priority');
	let sortDir = $state(1);
	let hideDone = $state(false);
	let editingTask = $state(null);
	let dialog = $state(null);
	let query = $state('');
	let searchEl = $state(null);

	const PRIORITY_ORDER = { urgent: 0, high: 1, low: 2 };

	function priorityRank(task) {
		if (task.completed) return 3;
		return PRIORITY_ORDER[task.priority] ?? 2;
	}

	const allTasks = $derived.by(() => {
		const tasks = [];
		for (const g of appState.groups) {
			for (const p of g.projects) {
				for (const t of p.tasks) {
					const people = (t.assignees ?? []).map(personName).join(', ');
					tasks.push({ ...t, projectId: p.id, projectName: p.name, groupId: g.id, groupName: g.name, people, mine: isMine(t) });
				}
			}
		}
		return tasks;
	});

	// Undated tasks sort last via Infinity. Subtracting would give NaN when both
	// are undated, which leaves the order of those rows undefined.
	const timeOf = dueTime;

	function byTime(a, b) {
		return a === b ? 0 : a < b ? -1 : 1;
	}

	let sorted = $derived.by(() => {
		let tasks = hideDone ? allTasks.filter((t) => !t.completed) : [...allTasks];
		tasks.sort((a, b) => {
			let cmp = 0;
			if (sortCol === 'title') cmp = a.title.localeCompare(b.title);
			else if (sortCol === 'priority') cmp = priorityRank(a) - priorityRank(b);
			else if (sortCol === 'project') cmp = a.projectName.localeCompare(b.projectName);
			else if (sortCol === 'group') cmp = a.groupName.localeCompare(b.groupName);
			// Unassigned rows last either way up
			else if (sortCol === 'people') cmp = !a.people - !b.people || a.people.localeCompare(b.people);
			else if (sortCol === 'due') cmp = byTime(timeOf(a.due), timeOf(b.due));
			else if (sortCol === 'notifyAt') cmp = byTime(timeOf(a.notifyAt), timeOf(b.notifyAt));
			else if (sortCol === 'createdAt')
				cmp = byTime(new Date(a.createdAt ?? 0).getTime(), new Date(b.createdAt ?? 0).getTime());

			if (cmp !== 0) return cmp * sortDir;

			// Rows tied on the chosen column fall back to the nearest deadline
			// first, undated last. Deliberately not multiplied by sortDir:
			// reversing the priority order should not also start listing the
			// furthest-off deadlines first.
			return sortCol === 'due' ? 0 : byTime(timeOf(a.due), timeOf(b.due));
		});
		return tasks;
	});

	// With a search typed, rows are filtered to the ones that match and listed
	// best match first; ties keep the column sort. hits says which characters
	// of the title, group and project matched, for highlighting.
	const shown = $derived.by(() => {
		if (!query.trim()) return sorted.map((task) => ({ task, hits: {} }));
		const rows = [];
		for (const task of sorted) {
			const m = fuzzyMatch(query, [
				['title', task.title, 1],
				['group', task.groupName, 0.8],
				['project', task.projectName, 0.8],
				['people', task.people, 0.8]
			]);
			if (m) rows.push({ task, hits: m.hits, score: m.score });
		}
		return rows.sort((a, b) => b.score - a.score); // stable, so ties keep order
	});

	// "/" jumps to the search from anywhere on the page, as in many tools.
	function onKey(e) {
		if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
		const t = e.target;
		if (t instanceof HTMLElement && (t.isContentEditable || t.closest('input, textarea, select'))) return;
		if (document.querySelector('dialog[open]')) return;
		e.preventDefault();
		searchEl?.focus();
	}

	function setSort(col) {
		if (sortCol === col) sortDir = -sortDir;
		else { sortCol = col; sortDir = 1; }
	}

	function arrow(col) {
		if (sortCol !== col) return '';
		return sortDir === 1 ? ' ▴' : ' ▾';
	}

	function findTaskInState(taskId) {
		for (const g of appState.groups) {
			for (const p of g.projects) {
				const t = p.tasks.find((t) => t.id === taskId);
				if (t) return t;
			}
		}
		return null;
	}

	function toggleComplete(task) {
		const t = findTaskInState(task.id);
		if (!t) return;
		checkpoint();
		t.completed = t.completed ? null : new Date().toISOString();
		fetch(`${base}/api/tasks/${t.id}`, {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ completed: t.completed })
		});
	}

	function deleteTask(id) {
		for (const g of appState.groups) {
			for (const p of g.projects) {
				const idx = p.tasks.findIndex((t) => t.id === id);
				if (idx !== -1) {
					checkpoint();
					p.tasks.splice(idx, 1);
					fetch(`${base}/api/tasks/${id}`, { method: 'DELETE' });
					return;
				}
			}
		}
	}

	// The row itself opens the editor, so anything already clickable inside it
	// has to keep its own behaviour: the done checkbox, delete, the project link.
	function onRowClick(e, id) {
		if (e.target.closest('input, button, a')) return;
		openEdit(id);
	}

	function onRowKey(e, id) {
		if (e.target !== e.currentTarget) return;
		if (e.key === 'Enter' || e.key === ' ') {
			e.preventDefault();
			openEdit(id);
		}
	}

	// Rows are flattened copies, so edit the live task from the store instead.
	function openEdit(id) {
		const live = findTaskInState(id);
		if (!live) return;
		editingTask = live;
		dialog?.showModal();
	}

	function closeEdit() {
		dialog?.close();
	}

	// A native dialog does not close on a backdrop click; the target is the
	// dialog itself only when the click misses the content inside it.
	// Clicking away saves, like the Save button; Escape and Cancel discard.
	function onDialogClick(e) {
		if (e.target !== dialog) return;
		const form = dialog.querySelector('form');
		if (form && form.checkValidity()) form.requestSubmit();
		else closeEdit();
	}
</script>

<svelte:window onkeydown={onKey} />

{#snippet hl(text, set)}{#each segments(text, set) as [t, hit]}{#if hit}<mark>{t}</mark>{:else}{t}{/if}{/each}{/snippet}

<main>
	<div class="toolbar">
		<h2 class="page-title">Table</h2>
		<label class="hide-done">
			<input type="checkbox" bind:checked={hideDone} />
			hide done
		</label>
	</div>

	<input
		class="search"
		type="search"
		bind:this={searchEl}
		bind:value={query}
		placeholder="Search tasks (fuzzy, like fzf). Press / to focus"
		aria-label="Search tasks"
		autocomplete="off"
		spellcheck="false"
		onkeydown={(e) => {
			if (e.key === 'Escape') {
				query = '';
				e.currentTarget.blur();
			}
		}}
	/>

	{#if shown.length === 0}
		<p class="empty">{query.trim() ? 'No matches.' : 'No tasks.'}</p>
	{:else}
		<div class="table-wrap">
		<table>
			<thead>
				<tr>
					<th class="col-check"></th>
					<th class="col-priority sortable" onclick={() => setSort('priority')}
						><span class="th-full">Priority</span><span class="th-short">Pri</span>{arrow('priority')}</th
					>
					<th class="col-due sortable" onclick={() => setSort('due')}>Due{arrow('due')}</th>
					<th class="col-group sortable" onclick={() => setSort('group')}
						><span class="th-full">Group</span><span class="th-short">Grp/Proj</span>{arrow('group')}</th
					>
					<th class="col-project sortable" onclick={() => setSort('project')}>Project{arrow('project')}</th>
					<th class="col-title sortable" onclick={() => setSort('title')}>Title{arrow('title')}</th>
					<th class="col-people sortable" onclick={() => setSort('people')}>For{arrow('people')}</th>
					<th class="col-ts sortable" onclick={() => setSort('notifyAt')}>Notify{arrow('notifyAt')}</th>
					<th class="col-ts">Completed</th>
					<th class="col-ts sortable" onclick={() => setSort('createdAt')}>Created{arrow('createdAt')}</th>
					<th class="col-actions"></th>
				</tr>
			</thead>
			<tbody>
				{#each shown as { task, hits } (task.id)}
					<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions, a11y_no_noninteractive_tabindex -->
					<tr
						class:done={!!task.completed}
						class:mine={task.mine}
						class="pri-{task.completed ? 'done' : task.priority}"
						tabindex="0"
						onclick={(e) => onRowClick(e, task.id)}
						onkeydown={(e) => onRowKey(e, task.id)}
					>
						<td class="col-check">
							<input
								type="checkbox"
								checked={!!task.completed}
								onchange={() => toggleComplete(task)}
							/>
						</td>
						<td class="col-priority">
							{#if !task.completed}
								<span class="badge badge-{task.priority}" title={task.priority}
									><span class="badge-text">{task.priority}</span></span
								>
							{/if}
						</td>
						<td
							class="col-due"
							class:overdue={!task.completed && isOverdue(task.due)}
						><!-- Date and time each stay whole if a narrow cell wraps them. -->{#each formatDue(task.due).split(' ') as part, i}{i ? ' ' : ''}<span
									class="nowrap">{part}</span
								>{/each}</td>
						<td class="col-group">
							{@render hl(task.groupName, hits.group)}
							<!-- Phones fold the project column in under the group. -->
							<a class="group-project" href="{base}/board/{task.groupId}"
								>{@render hl(task.projectName, hits.project)}</a
							>
						</td>
						<td class="col-project">
							<a href="{base}/board/{task.groupId}">{@render hl(task.projectName, hits.project)}</a>
						</td>
						<td class="col-title">{@render hl(task.title, hits.title)}</td>
						<td class="col-people">{@render hl(task.people, hits.people)}</td>
						<td class="col-ts">{formatTS(task.notifyAt)}</td>
						<td class="col-ts">{formatTS(task.completed)}</td>
						<td class="col-ts">{formatTS(task.createdAt)}</td>
						<td class="col-actions">
							<button
								class="row-btn"
								title="Delete task"
								aria-label="Delete task"
								onclick={() => deleteTask(task.id)}>×</button
							>
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
		</div>
	{/if}

	<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
	<dialog bind:this={dialog} class="edit-dialog" onclose={() => (editingTask = null)} onclick={onDialogClick}>
		{#if editingTask}
			<h3 class="dialog-title">Edit task</h3>
			{#key editingTask.id}
				<TaskForm task={editingTask} onDone={closeEdit} onCancel={closeEdit} />
			{/key}
		{/if}
	</dialog>
</main>

<style>
	main {
		padding: 16px;
	}
	.toolbar {
		display: flex;
		align-items: baseline;
		gap: 16px;
		margin-bottom: 12px;
	}
	.page-title {
		font-size: 18px;
		font-weight: 600;
	}
	.search {
		display: block;
		width: 100%;
		max-width: 520px;
		margin-bottom: 10px;
		font: inherit;
		font-size: 14px;
		padding: 7px 10px;
		border: 1px solid var(--border);
		border-radius: 6px;
		background: var(--surface);
		color: var(--text);
		outline: none;
	}
	.search:focus {
		border-color: var(--accent);
	}
	mark {
		background: color-mix(in srgb, var(--accent) 35%, transparent);
		color: inherit;
		border-radius: 2px;
	}
	.hide-done {
		font-size: 13px;
		color: var(--muted);
		display: flex;
		align-items: center;
		gap: 5px;
		cursor: pointer;
	}
	.empty {
		color: var(--muted);
	}
	.table-wrap {
		overflow-x: auto;
		-webkit-overflow-scrolling: touch;
	}
	table {
		border-collapse: collapse;
		width: 100%;
		min-width: 500px;
		font-size: 14px;
	}
	thead th {
		text-align: left;
		padding: 5px 10px;
		font-size: 11px;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: var(--muted);
		border-bottom: 1px solid var(--border);
		white-space: nowrap;
	}
	th.sortable {
		cursor: pointer;
		user-select: none;
	}
	th.sortable:hover {
		color: var(--text);
	}
	tbody tr {
		border-bottom: 1px solid var(--border);
		cursor: pointer;
	}
	tbody tr:hover {
		background: var(--surface);
	}
	/* Assigned to whoever is looking: an accent bar down the left, and a tint */
	tr.mine:not(.done) {
		background: color-mix(in srgb, var(--accent) 9%, transparent);
	}
	tr.mine td:first-child {
		box-shadow: inset 3px 0 var(--accent);
	}
	tr.mine .col-people {
		color: var(--text);
	}
	tbody tr:focus-visible {
		outline: 1px solid var(--accent);
		outline-offset: -1px;
	}
	tbody tr:hover .row-btn {
		visibility: visible;
	}
	tbody td {
		padding: 5px 10px;
		vertical-align: middle;
		/* Everything but the title is context, so let the title carry the row. */
		color: var(--muted);
	}
	tbody .col-title {
		color: var(--text);
	}
	tr.done td {
		color: var(--muted);
	}
	tr.done .col-title {
		text-decoration: line-through;
	}
	.col-check {
		width: 24px;
		padding-right: 4px;
	}
	.col-check input {
		cursor: pointer;
	}
	/* Each column shrinks to its own content and the title column absorbs the
	   slack. Under automatic table layout, width:1% on a nowrap cell means
	   "as narrow as the text allows". */
	.col-priority,
	.col-due,
	.col-ts,
	.col-group,
	.col-project {
		width: 1%;
		white-space: nowrap;
	}
	.col-title {
		width: auto;
	}
	.col-people {
		font-size: 12px;
		min-width: 70px;
	}
	.col-due,
	.col-ts {
		font-size: 12px;
	}
	.nowrap {
		white-space: nowrap;
	}
	/* Past due: the date itself, struck through, rather than a word for it. */
	.col-due.overdue {
		color: var(--c-urgent);
		text-decoration: line-through;
	}
	.col-actions {
		width: 1%;
		white-space: nowrap;
		padding-left: 4px;
		text-align: right;
	}
	.row-btn {
		visibility: hidden;
		background: none;
		border: none;
		cursor: pointer;
		color: var(--muted);
		font-size: 15px;
		padding: 0 3px;
		line-height: 1;
	}
	.row-btn:hover {
		color: var(--text);
	}
	@media (hover: none) {
		.row-btn { visibility: visible; }
	}

	/* The global margin reset strips a dialog's own margin:auto, which is what
	   centres it, so it is put back here. */
	.edit-dialog {
		margin: auto;
		width: min(560px, calc(100vw - 16px));
		max-width: none;
		max-height: calc(100dvh - 16px);
		overflow-y: auto;
		padding: 14px 14px 16px;
		border: 1px solid var(--border);
		border-radius: 10px;
		background: var(--bg);
		color: var(--text);
	}
	.edit-dialog::backdrop {
		background: rgb(0 0 0 / 0.6);
	}
	.dialog-title {
		font-size: 16px;
		font-weight: 600;
		margin-bottom: 10px;
	}
	.col-project a,
	.group-project {
		color: inherit;
		text-decoration: none;
	}
	.group-project {
		display: none;
	}
	.col-project a:hover,
	.group-project:hover {
		color: var(--accent);
	}
	.badge {
		display: inline-block;
		font-size: 11px;
		font-weight: 600;
		padding: 1px 6px;
		border-radius: 3px;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--badge-color);
		background: color-mix(in srgb, var(--badge-color) 12%, transparent);
	}
	.badge-urgent {
		--badge-color: var(--c-urgent);
	}
	.badge-high {
		--badge-color: var(--c-high);
	}
	.badge-low {
		--badge-color: var(--muted);
	}
	.th-short {
		display: none;
	}

	/* Narrow screens: the priority reads as a colour alone, which costs a
	   fraction of the width the word needs. The title attribute keeps it
	   readable on long press and to a screen reader. */
	@media (max-width: 600px) {
		/* The nav already says where you are; the rows get the space. */
		.toolbar {
			display: none;
		}
		/* The priority is the row's tint instead of a column of its own, and
		   delete lives on the boards, so both columns go. */
		.col-priority,
		.col-actions {
			display: none;
		}
		tr.pri-urgent {
			background: color-mix(in srgb, var(--c-urgent) 24%, transparent);
		}
		tr.pri-high {
			background: color-mix(in srgb, var(--c-high) 16%, transparent);
		}

		.th-full {
			display: none;
		}
		.th-short {
			display: inline;
		}
		.badge-text {
			display: none;
		}
		.badge {
			width: 11px;
			height: 11px;
			padding: 0;
			background: var(--badge-color);
		}

		/* Every pixel goes to the title: tighter padding, the project under
		   its group, and the timestamp columns left to the edit dialog. */
		main {
			padding: 12px 6px;
		}
		table {
			min-width: 0;
		}
		thead th,
		tbody td {
			padding: 5px 4px;
		}
		.col-project,
		.col-ts {
			display: none;
		}
		.group-project {
			display: block;
		}
		.col-group {
			white-space: normal;
			font-size: 12px;
			line-height: 1.3;
			min-width: 64px;
		}
		.col-due {
			white-space: normal;
			min-width: 0;
		}
	}
</style>
