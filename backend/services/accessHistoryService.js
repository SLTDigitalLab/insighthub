// Access history (Privileged Assignments, step 3): who changed a user's access, when, and what it was before.
// One JSON line per change in DATA_DIR/access_history.jsonl, only ever added to. Names are kept as they were at that moment, so the
// history still reads well after a user is renamed or deleted.
const fs = require('fs');
const path = require('path');
const userService = require('./userService');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'access_history.jsonl');

const placeName = (section, subSection) => [section, subSection].filter(Boolean).join(' - ');
const STATUS = { approved: 'Approved', declined: 'Declined', pending_approval: 'Waiting for approval' };

function accessOf(user) {
  if (user.status === 'declined' && user.declineReason === 'Access revoked by administrator') return 'Revoked'; // set by revokeAccess
  return STATUS[user.status] || String(user.status || '');
}

function bossName(user) {
  const id = String(user.managerId || '');
  if (id === 'none') return 'Nobody';
  if (!id) return userService.levelOf(user) === 0 ? 'Automatic' : 'Not set';
  const boss = userService.getUserById(id);
  return boss ? boss.name || boss.email : 'Unknown user';
}

const find = idOrEmail => userService.getUserById(idOrEmail) || userService.getUserByEmail(String(idOrEmail || ''));

// What the history compares, copied out because the services change the user object itself
function snapshot(user) {
  if (!user) return null;
  return {
    id: user.id, name: user.name || user.email, email: user.email,
    bossId: String(user.managerId || ''), boss: bossName(user), segment: userService.segmentOf(user.section),
    values: {
      'Access': accessOf(user),
      'Role': user.role === 'admin' ? 'Administrator' : 'Standard user',
      'Designation': user.designation || '',
      'Section': placeName(user.section, user.subSection || user.rebmArea),
      'Extra access': (user.extraAccess || []).map(a => a.subSection === '*' ? `${a.section} (all)` : placeName(a.section, a.subSection)).join(', '),
      'Section admin': user.sectionAdmin ? userService.segmentOf(user.section) : '',
    },
  };
}

function changesBetween(before, after) {
  if (before && !after) return [{ field: 'Access', from: before.values.Access, to: 'Deleted' }];
  const changes = Object.keys(after.values)
    .map(field => ({ field, from: before ? before.values[field] : '', to: after.values[field] }))
    .filter(c => c.from !== c.to);
  // by id: a new designation alone turns "Automatic" into "Not set", which nobody chose
  if ((before ? before.bossId : '') !== after.bossId) changes.push({ field: 'Reports to', from: before ? before.boss : '', to: after.boss });
  return changes;
}

/**
 * Runs `change` and keeps what it changed about one user. A change that throws, or changes nothing, is not kept.
 * by: the email of who did it; idOrEmail: the user (an email when the change may create them). Returns what `change` returns.
 */
function track(by, idOrEmail, change) {
  const before = snapshot(find(idOrEmail));
  const result = change();
  try {
    const after = snapshot(find(before ? before.id : idOrEmail));
    const changes = before || after ? changesBetween(before, after) : [];
    if (changes.length) {
      const { id, name, email } = after || before;
      // the business(es) the change concerns, so a section admin can be shown their own
      const segments = [...new Set([before && before.segment, after && after.segment].filter(Boolean))];
      fs.appendFileSync(FILE, JSON.stringify({ at: new Date().toISOString(), by: by || 'Unknown', user: { id, name, email }, segments, changes }) + '\n', 'utf8');
    }
  } catch (err) {
    console.error('[AccessHistory] The change was made but could not be added to the history:', err.message);
  }
  return result;
}

// Newest first. segment: only the changes about that business (a section admin's view)
function list(limit = 500, segment = '') {
  if (!fs.existsSync(FILE)) return [];
  const entries = [];
  fs.readFileSync(FILE, 'utf8').split('\n').forEach(line => {
    if (!line.trim()) return;
    try { entries.push(JSON.parse(line)); } catch { console.warn('[AccessHistory] Skipped a damaged line.'); }
  });
  return entries.filter(e => !segment || (e.segments || []).includes(segment)).reverse().slice(0, limit);
}

module.exports = { track, list };
