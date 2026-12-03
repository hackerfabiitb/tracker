// fzf-style fuzzy matching. A term matches when its characters appear in
// order in the text, not necessarily together. Of all the ways it could match,
// the best-scoring one wins: characters that run together, that start a word,
// and that sit near the start count for more; gaps cost a little.
// Case is ignored unless the term has a capital in it (fzf's "smart case").

const SCORE_CHAR = 16;
const BONUS_CONSECUTIVE = 12;
const BONUS_BOUNDARY = 10;
const BONUS_FIRST = 6;
const PENALTY_GAP_START = 3;
const PENALTY_GAP_EXTEND = 1;

const isWordChar = (c) => /[\p{L}\p{N}]/u.test(c);

function boundaryAt(text, i) {
	if (i === 0) return true;
	const prev = text[i - 1];
	const cur = text[i];
	if (!isWordChar(prev)) return true;
	// camelCase and letter/digit changes start a new word too
	return (prev === prev.toLowerCase() && cur !== cur.toLowerCase()) || /\d/.test(prev) !== /\d/.test(cur);
}

function scorePositions(text, pos) {
	let score = 0;
	for (let k = 0; k < pos.length; k++) {
		const i = pos[k];
		score += SCORE_CHAR;
		if (boundaryAt(text, i)) score += BONUS_BOUNDARY;
		if (k > 0) {
			const gap = i - pos[k - 1] - 1;
			if (gap === 0) score += BONUS_CONSECUTIVE;
			else score -= PENALTY_GAP_START + PENALTY_GAP_EXTEND * (gap - 1);
		}
	}
	if (pos[0] === 0) score += BONUS_FIRST;
	return score;
}

/**
 * Best match of one term in text: { score, positions } or null.
 * Tries every place the first character occurs; for each, scans forward to
 * the end of the earliest match, then back again to pull the match as tight
 * as it will go, the way fzf does.
 */
export function matchTerm(term, text) {
	if (!term) return { score: 0, positions: [] };
	if (!text) return null;
	const smart = term !== term.toLowerCase();
	const t = smart ? text : text.toLowerCase();
	const q = smart ? term : term.toLowerCase();

	let best = null;
	for (let start = t.indexOf(q[0]); start !== -1; start = t.indexOf(q[0], start + 1)) {
		// forward: earliest end
		let j = 0;
		let end = -1;
		for (let i = start; i < t.length; i++) {
			if (t[i] === q[j] && ++j === q.length) {
				end = i;
				break;
			}
		}
		if (end === -1) break; // no later start can match either
		// backward: tightest positions ending at end
		const pos = new Array(q.length);
		j = q.length - 1;
		for (let i = end; i >= start && j >= 0; i--) {
			if (t[i] === q[j]) pos[j--] = i;
		}
		const score = scorePositions(text, pos);
		if (!best || score > best.score) best = { score, positions: pos };
	}
	return best;
}

/**
 * Match a whole query against several named fields. Terms are separated by
 * spaces and every one must match some field, as in fzf. Returns
 * { score, hits: { field: Set(positions) } } or null.
 */
export function fuzzyMatch(query, fields) {
	const terms = query.trim().split(/\s+/).filter(Boolean);
	if (!terms.length) return { score: 0, hits: {} };
	let total = 0;
	const hits = {};
	for (const term of terms) {
		let best = null;
		for (const [name, text, weight = 1] of fields) {
			const m = matchTerm(term, text);
			if (m && (!best || m.score * weight > best.score)) best = { name, score: m.score * weight, positions: m.positions };
		}
		if (!best) return null;
		total += best.score;
		const set = (hits[best.name] ??= new Set());
		for (const p of best.positions) set.add(p);
	}
	return { score: total, hits };
}

/** Split text into runs of [text, highlighted] for rendering. */
export function segments(text, set) {
	if (!text) return [];
	if (!set || !set.size) return [[text, false]];
	const out = [];
	for (let i = 0; i < text.length; i++) {
		const hit = set.has(i);
		const last = out[out.length - 1];
		if (last && last[1] === hit) last[0] += text[i];
		else out.push([text[i], hit]);
	}
	return out;
}
