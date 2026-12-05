// Groups of people a task can be assigned to as a whole. In a task's
// assignees a group is "@name"; it counts as assigned to each member.
// "all" is everyone with tracker access and is not listed here.
export const TEAMS = {
	tcb: ['jaibellare', 'pranavs9292', 'pooshan']
};

/** { all: [...everyone], tcb: [...] } for the client. */
export function teams(people) {
	return { all: people.map((p) => p.username), ...TEAMS };
}
