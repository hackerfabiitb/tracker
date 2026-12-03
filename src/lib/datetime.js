// Every date the UI renders goes through here. Absolute dates are YYYY-MM-DD
// throughout; only the near-term relative wording differs.

const pad = (n) => String(n).padStart(2, '0');

export function fmtTime(d) {
	return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Absolute dates are always YYYY-MM-DD, in local time. */
export function fmtDate(d) {
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// A due or notify time is either a full ISO timestamp or, when no time of day
// was given, a bare local date "YYYY-MM-DD". new Date() would read the bare
// form as UTC midnight, so everything goes through toDate instead.
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export function isDateOnly(value) {
	return typeof value === 'string' && DATE_ONLY.test(value);
}

/** Local Date for either form; a bare date is that day's local midnight. */
export function toDate(value) {
	if (isDateOnly(value)) {
		const [y, m, d] = value.split('-').map(Number);
		return new Date(y, m - 1, d);
	}
	return new Date(value);
}

/** Milliseconds for sorting and overdue checks. A bare date lasts all day. */
export function dueTime(value) {
	if (!value) return Infinity;
	const d = toDate(value);
	if (isDateOnly(value)) d.setHours(23, 59, 59, 999);
	return d.getTime();
}

export function isOverdue(value) {
	return !!value && dueTime(value) < Date.now();
}

/** today / tmrw while that reads better, else YYYY-MM-DD; time only if set. */
export function formatDue(due) {
	if (!due) return '';
	const d = toDate(due);
	const t = isDateOnly(due) ? '' : ` ${fmtTime(d)}`;
	if (isOverdue(due)) return `${fmtDate(d)}${t}`;
	const now = new Date();
	now.setHours(0, 0, 0, 0);
	const diff = d.getTime() - now.getTime();
	if (diff >= 0 && diff < 86400000) return `today${t}`;
	if (diff >= 0 && diff < 172800000) return `tmrw${t}`;
	return `${fmtDate(d)}${t}`;
}

export function formatTS(iso) {
	if (!iso) return '';
	if (isDateOnly(iso)) return iso;
	const d = new Date(iso);
	return `${fmtDate(d)} ${fmtTime(d)}`;
}

/** The date half, for an <input type="date">. */
export function toDateInput(value) {
	if (!value) return '';
	const d = toDate(value);
	return Number.isNaN(d.getTime()) ? '' : fmtDate(d);
}

/** The time half, for an <input type="time">; empty for a bare date. */
export function toTimeInput(value) {
	if (!value || isDateOnly(value)) return '';
	const d = toDate(value);
	return Number.isNaN(d.getTime()) ? '' : fmtTime(d);
}

/** A date input and an optional time input back to the stored form. */
export function fromDateTimeInputs(date, time) {
	if (!date || !DATE_ONLY.test(date)) return null;
	if (!time) return date;
	const d = new Date(`${date}T${time}`);
	return Number.isNaN(d.getTime()) ? date : d.toISOString();
}
