// The reporting line as a tree, from the users the Admin Portal already has. user.manager = who they report to, worked out by the
// backend (chosen by an admin, or automatic for an Account Manager).

// Levels of the reporting line (the backend's userService uses the same): "Section Manager" is the Manager level.
export const SENIOR_LEVELS = { 'DGM': 2, 'GM': 3, 'Chief Officer': 4 };
export const levelOf = u => SENIOR_LEVELS[u.designation] || (/section/i.test(u.designation || '') || /section manager/i.test(u.userType || '') ? 1 : 0);

// How an extra-access entry reads; subSection '*' is the whole section
export const accessName = a => (a.subSection === '*' ? `${a.section} (whole section)` : `${a.section} - ${a.subSection}`);

// The three businesses, in the order their columns are drawn (the backend's segmentOf uses the same)
export const SEGMENTS = ['Government', 'Enterprise', 'SME'];
export const segmentOf = section => (/^Enterprise /.test(section || '') ? 'Enterprise' : section === 'Government' || section === 'SME' ? section : '');
const column = u => (segmentOf(u.section) ? SEGMENTS.indexOf(segmentOf(u.section)) : SEGMENTS.length);

const byRank = (a, b) => levelOf(b) - levelOf(a) || column(a) - column(b) || String(a.name || a.email).localeCompare(String(b.name || b.email));

// { tree: [{ user, children }], notSet: [user], sectionAdmins: [user] }
// sectionAdmins: admins of a business who are not in the reporting line themselves (drawn under their GM)
// notSet: people with nobody above and nobody below. A GM or Chief Officer needs nobody above them, so they are always in the tree.
export function buildHierarchy(users) {
  const bossIds = new Set(users.map(u => u.manager && u.manager.id));
  const approved = users.filter(u => u.status === 'approved' && (u.role !== 'admin' || bossIds.has(u.id))).sort(byRank);
  const sectionAdmins = approved.filter(u => u.sectionAdmin && levelOf(u) === 0 && !bossIds.has(u.id));
  const people = approved.filter(u => !sectionAdmins.includes(u));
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
  return { tree, notSet, sectionAdmins };
}
