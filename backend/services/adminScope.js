// What a section admin may do in the Admin Portal: everything stays inside their own business (Government / Enterprise / SME).
// The main administrator is not limited and never goes through here.
const userService = require('./userService');

const { segmentOf, levelOf } = userService;
const CHIEF = 4; // levelOf: a Chief Officer is above every business

// Someone a section admin of `segment` may change
const manages = (segment, user) => !!user && user.role !== 'admin' && !user.sectionAdmin && levelOf(user) < CHIEF && segmentOf(user.section) === segment;

// The users they see: their business, and the Chief Officer (so a GM can be set to report to them)
const usersFor = (segment, users) => users
  .filter(u => u.role !== 'admin' && (segmentOf(u.section) === segment || levelOf(u) === CHIEF))
  .map(u => ({ ...u, manageable: manages(segment, u) }));

const OTHER_BUSINESS = 'That section is outside your business.';
const NOT_YOURS = 'You can only change people in your own business.';
const NO_CHIEF = 'Only the main administrator can appoint a Chief Officer.';
const key = a => `${a && a.section} ${String((a && a.subSection) || '').trim().toUpperCase()}`;

// '' when allowed, otherwise why not. action: invite | action | profile | designation | manager | extraAccess
function refusal(segment, action, body = {}) {
  if (action === 'invite') {
    const existing = userService.getUserByEmail(String(body.email || ''));
    if (existing && !manages(segment, existing)) return NOT_YOURS;
    if (segmentOf(body.section) !== segment) return OTHER_BUSINESS;
    return body.designation === 'Chief Officer' ? NO_CHIEF : '';
  }
  const user = userService.getUserById(body.userId);
  if (!manages(segment, user)) return NOT_YOURS;
  if (action === 'profile' && segmentOf(body.section) !== segment) return OTHER_BUSINESS;
  if (action === 'designation' && body.designation === 'Chief Officer') return NO_CHIEF;
  if (action === 'manager' && body.managerId && body.managerId !== 'none') {
    const boss = userService.getUserById(body.managerId);
    if (!boss || (segmentOf(boss.section) !== segment && levelOf(boss) !== CHIEF)) return NOT_YOURS;
  }
  if (action === 'extraAccess') {
    const wanted = Array.isArray(body.extraAccess) ? body.extraAccess : [];
    const held = user.extraAccess || [];
    const outside = list => list.filter(a => segmentOf(a && a.section) !== segment).map(key);
    const before = outside(held);
    const after = outside(wanted);
    // entries of another business were given by the main administrator: none may be added or dropped here
    if (after.some(k => !before.includes(k)) || before.some(k => !after.includes(k))) return 'Extra access to another business is managed by the main administrator.';
  }
  return '';
}

module.exports = { usersFor, refusal };
