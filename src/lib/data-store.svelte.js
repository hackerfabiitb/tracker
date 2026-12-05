// people: [{ username, name }] who can be assigned; teams: { name: [usernames] }
// (assigned as "@name"); me: the logged-in username; admin: whether me may
// take people off tasks
export const appState = $state({ groups: [], settings: {}, people: [], teams: {}, me: null, admin: false });

/** A username's display name, or a group's name. */
export function personName(username) {
	if (username.startsWith('@')) return username.slice(1);
	return appState.people.find((p) => p.username === username)?.name || username;
}

/** Whether the task is assigned to me, directly or through a group. */
export function isMine(task) {
	return (task.assignees ?? []).some((a) =>
		a.startsWith('@') ? appState.teams[a.slice(1)]?.includes(appState.me) : a === appState.me
	);
}
