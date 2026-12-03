<script>
	// A due or notify field: the native calendar for the date, the clock for an
	// optional time, and a clear button. value is the stored form (an ISO
	// timestamp, a bare YYYY-MM-DD, or null); see datetime.js.
	import ClockPicker from './ClockPicker.svelte';
	import { toDateInput, toTimeInput, fromDateTimeInputs, isOverdue } from './datetime.js';

	let {
		value = $bindable(null),
		onchange = () => {},
		compact = false,
		strikeOverdue = false,
		label = 'Date'
	} = $props();

	const date = $derived(toDateInput(value));
	const time = $derived(toTimeInput(value));
	const overdue = $derived(strikeOverdue && isOverdue(value));

	function set(v) {
		if (v === value) return;
		value = v;
		onchange(v);
	}
</script>

<div class="dt" class:compact>
	<input
		type="date"
		class="date"
		class:overdue
		value={date}
		aria-label={label}
		onchange={(e) => set(fromDateTimeInputs(e.currentTarget.value, time))}
	/>
	<ClockPicker
		value={time}
		disabled={!date}
		{compact}
		{overdue}
		label="{label} time"
		onchange={(t) => set(fromDateTimeInputs(date, t))}
	/>
	<button type="button" class="clear" class:hidden={!value} aria-label="Clear {label}" onclick={() => set(null)}
		>×</button
	>
</div>

<style>
	.dt {
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
	}
	.date {
		flex: 1;
		min-width: 0;
		font: inherit;
		font-size: 15px;
		line-height: 1.4;
		padding: 7px 8px;
		border: 1px solid var(--border);
		border-radius: 6px;
		background: var(--surface);
		color: var(--text);
		outline: none;
	}
	.date:focus {
		border-color: var(--accent);
	}
	.dt :global(.trigger) {
		flex: 0 0 auto;
		width: 92px;
		white-space: nowrap;
	}
	.overdue {
		color: var(--c-urgent);
		text-decoration: line-through;
	}
	.clear {
		flex: none;
		width: 20px;
		background: none;
		border: none;
		color: var(--muted);
		font-size: 18px;
		line-height: 1;
		cursor: pointer;
	}
	.clear.hidden {
		visibility: hidden;
	}
	.clear:hover {
		color: var(--text);
	}

	/* On a board card: plain text until hovered, sized to the card's font. */
	.compact {
		gap: 2px;
		flex: 1;
	}
	.compact .date {
		flex: 0 1 auto;
		width: auto;
		font-size: inherit;
		padding: 1px 2px;
		border-color: transparent;
		border-radius: 3px;
		background: none;
		color: var(--muted);
	}
	.compact .date:hover {
		border-color: var(--border);
		color: var(--text);
	}
	.compact .date:focus {
		border-color: var(--accent);
	}
	.compact .date.overdue {
		color: var(--c-urgent);
	}
	.compact :global(.trigger) {
		width: auto;
	}
	.compact .clear {
		width: 14px;
		font-size: 14px;
	}
	.compact .date::-webkit-calendar-picker-indicator {
		margin-left: 0;
		padding: 0;
	}
</style>
