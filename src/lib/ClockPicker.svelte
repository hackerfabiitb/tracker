<script>
	// A time picker in the style of Android's: a clock face where you pick the
	// hour, then the minute, with AM/PM beside the readout. Releasing on a
	// minute commits.
	//
	// value is "HH:MM" (24-hour, as stored) or ''; only the display is 12-hour. The dialog is moved to <body>, because the board
	// keeps its date fields in a container that hides when it loses hover or
	// focus, and a modal inside a hidden parent is not drawn.

	let { value = '', onchange = () => {}, disabled = false, compact = false, overdue = false, label = 'Time' } =
		$props();

	const pad = (n) => String(n).padStart(2, '0');
	const C = 120; // centre of the 240x240 face
	const R_OUT = 96;

	const pm = $derived(h >= 12);
	const h12 = $derived(h % 12 || 12);

	/** "14:05" -> "2:05 PM" */
	function display(v) {
		if (!v) return '--:--';
		const [hh, mm] = v.split(':').map(Number);
		return `${hh % 12 || 12}:${pad(mm)} ${hh >= 12 ? 'PM' : 'AM'}`;
	}

	function setPm(on) {
		if (on !== pm) h = (h + 12) % 24;
	}

	let dialog = $state(null);
	let svg = $state(null);
	let mode = $state('hour');
	let h = $state(9);
	let m = $state(0);
	let dragging = false;

	function portal(node) {
		document.body.appendChild(node);
		return { destroy: () => node.remove() };
	}

	function open() {
		if (disabled) return;
		if (value) [h, m] = value.split(':').map(Number);
		else [h, m] = [new Date().getHours(), 0];
		mode = 'hour';
		dialog.showModal();
	}

	function commit(v) {
		dialog.close();
		if (v !== value) onchange(v);
	}

	// Position i (0-11, 0 at twelve o'clock) at radius r.
	function at(i, r) {
		const a = (i * Math.PI) / 6;
		return [C + r * Math.sin(a), C - r * Math.cos(a)];
	}

	const hourMarks = Array.from({ length: 12 }, (_, i) => ({ v: i === 0 ? 12 : i, pos: at(i, R_OUT) }));
	const minuteMarks = Array.from({ length: 12 }, (_, i) => ({ v: i * 5, pos: at(i, R_OUT) }));

	const hand = $derived.by(() => {
		if (mode === 'minute') {
			const a = (m * Math.PI) / 30;
			return [C + R_OUT * Math.sin(a), C - R_OUT * Math.cos(a)];
		}
		return at(h % 12, R_OUT);
	});

	function pick(e, release) {
		const r = svg.getBoundingClientRect();
		const x = ((e.clientX - r.left) * 240) / r.width - C;
		const y = ((e.clientY - r.top) * 240) / r.height - C;
		let ang = Math.atan2(x, -y);
		if (ang < 0) ang += 2 * Math.PI;
		if (mode === 'hour') {
			const i = Math.round(ang / (Math.PI / 6)) % 12; // 0 is twelve o'clock
			h = i + (pm ? 12 : 0);
			if (release) mode = 'minute';
		} else {
			m = Math.round(ang / (Math.PI / 30)) % 60;
			if (release) commit(`${pad(h)}:${pad(m)}`);
		}
	}

	function down(e) {
		dragging = true;
		e.currentTarget.setPointerCapture(e.pointerId);
		pick(e, false);
	}
	function move(e) {
		if (dragging) pick(e, false);
	}
	function up(e) {
		if (!dragging) return;
		dragging = false;
		pick(e, true);
	}

	// Close on a click on the backdrop, which targets the dialog itself.
	function onDialogClick(e) {
		if (e.target === dialog) dialog.close();
	}
</script>

<button
	type="button"
	class="trigger"
	class:compact
	class:overdue
	class:empty={!value}
	{disabled}
	aria-label="{label}{value ? `: ${value}` : ''}"
	onclick={open}>{display(value)}</button
>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog bind:this={dialog} use:portal class="clock" onclick={onDialogClick} aria-label={label}>
	<div class="readout">
		<button type="button" class:on={mode === 'hour'} onclick={() => (mode = 'hour')}>{pad(h12)}</button>
		<span>:</span>
		<button type="button" class:on={mode === 'minute'} onclick={() => (mode = 'minute')}>{pad(m)}</button>
		<div class="ampm">
			<button type="button" class:on={!pm} onclick={() => setPm(false)}>AM</button>
			<button type="button" class:on={pm} onclick={() => setPm(true)}>PM</button>
		</div>
	</div>

	<svg
		bind:this={svg}
		viewBox="0 0 240 240"
		role="slider"
		aria-label={mode === 'hour' ? 'Hour' : 'Minute'}
		aria-valuenow={mode === 'hour' ? h : m}
		tabindex="-1"
		onpointerdown={down}
		onpointermove={move}
		onpointerup={up}
	>
		<circle cx={C} cy={C} r="118" class="face" />
		<line x1={C} y1={C} x2={hand[0]} y2={hand[1]} class="hand" />
		<circle cx={C} cy={C} r="3" class="pin" />
		<circle cx={hand[0]} cy={hand[1]} r="17" class="knob" />
		{#if mode === 'hour'}
			{#each hourMarks as n}
				<text x={n.pos[0]} y={n.pos[1]} class:sel={n.v === h12}>{n.v}</text>
			{/each}
		{:else}
			{#each minuteMarks as n}
				<text x={n.pos[0]} y={n.pos[1]} class:sel={n.v === m}>{pad(n.v)}</text>
			{/each}
		{/if}
	</svg>

	<div class="buttons">
		{#if value}
			<button type="button" class="plain clear" onclick={() => commit('')}>Clear</button>
		{/if}
		<button type="button" class="plain" onclick={() => dialog.close()}>Cancel</button>
		<button type="button" class="plain ok" onclick={() => commit(`${pad(h)}:${pad(m)}`)}>OK</button>
	</div>
</dialog>

<style>
	.trigger {
		font: inherit;
		font-size: 15px;
		line-height: 1.4;
		padding: 7px 8px;
		border: 1px solid var(--border);
		border-radius: 6px;
		background: var(--surface);
		color: var(--text);
		cursor: pointer;
		text-align: left;
		min-width: 0;
	}
	.trigger:hover:not(:disabled) {
		border-color: var(--muted);
	}
	.trigger:disabled {
		opacity: 0.4;
		cursor: default;
	}
	.trigger.empty {
		color: var(--muted);
	}
	/* The board's version reads as plain text until hovered. */
	.trigger.compact {
		font-size: inherit;
		padding: 1px 2px;
		border-color: transparent;
		border-radius: 3px;
		background: none;
		color: var(--muted);
	}
	.trigger.compact:hover:not(:disabled) {
		border-color: var(--border);
		color: var(--text);
	}
	.trigger.compact:disabled {
		opacity: 0.3;
	}
	.trigger.overdue {
		color: var(--c-urgent);
		text-decoration: line-through;
	}

	.clock {
		margin: auto;
		padding: 16px;
		width: min(300px, calc(100vw - 32px));
		max-width: none;
		border: 1px solid var(--border);
		border-radius: 14px;
		background: var(--bg);
		color: var(--text);
		font-family: 'Segoe UI', system-ui, -apple-system, sans-serif;
	}
	.clock::backdrop {
		background: rgb(0 0 0 / 0.6);
	}
	.readout {
		display: flex;
		justify-content: center;
		align-items: center;
		gap: 2px;
		font-size: 40px;
		line-height: 1;
		margin-bottom: 14px;
	}
	.readout button {
		font: inherit;
		background: var(--surface);
		border: none;
		border-radius: 8px;
		padding: 6px 10px;
		color: var(--muted);
		cursor: pointer;
	}
	.readout button.on {
		color: var(--accent);
		background: color-mix(in srgb, var(--accent) 18%, transparent);
	}
	.ampm {
		display: flex;
		flex-direction: column;
		gap: 4px;
		margin-left: 10px;
	}
	.readout .ampm button {
		font-size: 14px;
		font-weight: 600;
		padding: 5px 10px;
		border: 1px solid var(--border);
		border-radius: 8px;
		background: none;
	}
	.readout .ampm button.on {
		border-color: var(--accent);
		background: color-mix(in srgb, var(--accent) 18%, transparent);
	}
	svg {
		display: block;
		width: 100%;
		touch-action: none;
		user-select: none;
		cursor: pointer;
		outline: none;
	}
	.face {
		fill: var(--surface);
	}
	.hand {
		stroke: var(--accent);
		stroke-width: 2;
	}
	.pin,
	.knob {
		fill: var(--accent);
	}
	text {
		fill: var(--text);
		font-size: 15px;
		text-anchor: middle;
		dominant-baseline: central;
		pointer-events: none;
	}
	text.sel {
		fill: #fff;
	}
	.buttons {
		display: flex;
		justify-content: flex-end;
		gap: 4px;
		margin-top: 12px;
	}
	.plain {
		background: none;
		border: none;
		color: var(--accent);
		font: inherit;
		font-size: 15px;
		font-weight: 600;
		padding: 8px 12px;
		border-radius: 6px;
		cursor: pointer;
	}
	.plain:hover {
		background: var(--surface);
	}
	.plain.clear {
		margin-right: auto;
		color: var(--muted);
	}
</style>
