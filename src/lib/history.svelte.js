// App-wide undo/redo. Every change to the task tree calls checkpoint() just
// before it mutates appState, which stores a copy of the tree as it was. Undo
// puts that copy back and sends the whole tree to PUT /api/data, so one
// mechanism covers every kind of edit (add, delete, move, rename, complete)
// without each needing its own inverse.
//
// Several people edit the same tree, so a restore also sends the tree it
// expects to replace. If someone else has changed anything since, the server
// refuses (409) rather than undo their work too; this tab then reloads and
// forgets its history.

import { base } from '$app/paths';
import { appState } from '$lib/data-store.svelte.js';

const LIMIT = 100;
const undoStack = [];
const redoStack = [];

export const history = $state({ canUndo: false, canRedo: false, toast: '' });

function snapshot() {
	return $state.snapshot(appState.groups);
}

function refresh() {
	history.canUndo = undoStack.length > 0;
	history.canRedo = redoStack.length > 0;
}

/**
 * Forget all history. Called when the tree is reloaded from the server with
 * changes made elsewhere: undoing past them would put back a stale tree.
 */
export function clearHistory() {
	undoStack.length = 0;
	redoStack.length = 0;
	refresh();
}

/** Call immediately before changing appState.groups. */
export function checkpoint() {
	undoStack.push(snapshot());
	if (undoStack.length > LIMIT) undoStack.shift();
	redoStack.length = 0;
	refresh();
}

// Restores are chained so two quick undos reach the server in order.
let pending = Promise.resolve();

function restore(groups, label, expected) {
	appState.groups = groups;
	refresh();
	history.toast = label;
	setTimeout(() => {
		if (history.toast === label) history.toast = '';
	}, 1500);
	pending = pending
		.then(() =>
			fetch(`${base}/api/data`, {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ groups, expected })
			})
		)
		.then(async (res) => {
			// 409: someone else changed things meanwhile. 403: the undo would take
			// someone off a task, which only an admin may do.
			if (res.status === 409 || res.status === 403) {
				const fresh = await (await fetch(`${base}/api/data`, { cache: 'no-store' })).json();
				appState.groups = fresh.groups;
				clearHistory();
				history.toast =
					res.status === 409
						? 'Someone else changed things meanwhile, so that was not undone'
						: 'That would take someone off a task, which only an admin can do';
				setTimeout(() => (history.toast = ''), 4000);
			} else if (!res.ok) history.toast = 'Undo could not be saved';
		})
		.catch(() => (history.toast = 'Undo could not be saved'));
}

export function undo() {
	if (!undoStack.length) return;
	const current = snapshot();
	redoStack.push(current);
	restore(undoStack.pop(), 'Undone', current);
}

export function redo() {
	if (!redoStack.length) return;
	const current = snapshot();
	undoStack.push(current);
	restore(redoStack.pop(), 'Redone', current);
}

// A focused checkbox or button should not swallow the shortcut, only fields
// that have text of their own to undo.
const NON_TEXT = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file']);

function isTextField(t) {
	if (!(t instanceof HTMLElement)) return false;
	if (t.isContentEditable || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return true;
	return t.tagName === 'INPUT' && !NON_TEXT.has(t.type);
}

/**
 * Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y (Cmd on a Mac). Inside a text field the
 * browser's own text undo wins, and an open dialog is left alone so its form
 * does not end up editing a task the undo just removed.
 */
export function onUndoKey(e) {
	if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
	const key = e.key.toLowerCase();
	const isUndo = key === 'z' && !e.shiftKey;
	const isRedo = (key === 'z' && e.shiftKey) || (key === 'y' && !e.shiftKey);
	if (!isUndo && !isRedo) return;
	if (isTextField(e.target)) return;
	if (document.querySelector('dialog[open]')) return;
	e.preventDefault();
	isUndo ? undo() : redo();
}
