// The reporting line as a tree, from the users the Admin Portal already has. user.manager = who they report to, worked out by the
// backend (chosen by an admin, or automatic for an Account Manager).

// Levels of the reporting line (the backend's userService uses the same): "Section Manager" is the Manager level.
export const SENIOR_LEVELS = { 'DGM': 2, 'GM': 3, 'Chief Officer': 4 };
export const levelOf = u => SENIOR_LEVELS[u.designation] || (/section/i.test(u.designation || '') || /section manager/i.test(u.userType || '') ? 1 : 0);

const byRank = (a, b) => levelOf(b) - levelOf(a) || String(a.name || a.email).localeCompare(String(b.name || b.email));

// { tree: [{ user, children }], notSet: [user] }
// notSet: people with nobody above and nobody below. A GM or Chief Officer needs nobody above them, so they are always in the tree.
export function buildHierarchy(users) {
  const bossIds = new Set(users.map(u => u.manager && u.manager.id));
  const people = users.filter(u => u.status === 'approved' && (u.role !== 'admin' || bossIds.has(u.id))).sort(byRank);
  const known = new Set(people.map(u => u.id));
  const placed = new Set();
  const node = user => {
    placed.add(user.id);
    const children = people.filter(u => u.manager && u.manager.id === user.id && !placed.has(u.id));
    return { user, children: children.map(node) };
  };
  const tree = [];
  const notSet = [];
  const place = user => {
    const n = node(user);
    if (n.children.length || levelOf(user) >= SENIOR_LEVELS.GM) tree.push(n); else notSet.push(user);
  };
  people.filter(u => !u.manager || !known.has(u.manager.id)).forEach(place);
  people.forEach(u => { if (!placed.has(u.id)) place(u); }); // a loop in old data: show it rather than lose the people in it
  return { tree, notSet };
}
