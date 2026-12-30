const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SLT_SECTIONS = [
  'Enterprise Large',
  'Enterprise Medium',
  'Government',
  'Carrier business',
  'SME' // was "REBM" (renamed in Phase 2); stored REBM users are moved to SME when the users are loaded
];

const MOBITEL_SECTIONS = [
  'Mobitel SME',
  'Mobitel LB',
  'Mobitel MB'
];

// The SLT section once called "REBM" is now "SME". Users stored with the old name are moved over when the users are loaded, so their
// new proposals get SLTM-SME-<sub>-... references; proposals already made keep the reference they were given.
const LEGACY_SME_SECTION = 'REBM';
function migrateLegacySection(user) {
  if (!user || typeof user !== 'object') return false;
  let changed = false;
  if (user.section === LEGACY_SME_SECTION) { user.section = 'SME'; changed = true; }
  ['userType', 'department'].forEach(k => {
    if (typeof user[k] === 'string' && /^REBM - /.test(user[k])) { user[k] = user[k].replace(/^REBM - /, 'SME - '); changed = true; }
  });
  return changed;
}

// Designations printed in a proposal's contact boxes (Phase 2 v3), whatever the account's own designation is:
// Primary Contact = the logged-in user, always "Account Manager"; Secondary Contact = their Section Manager,
// "Regional Enterprise Business Manager" in the SME section and "Manager" in every other section.
const PRIMARY_DESIGNATION = 'Account Manager';
const secondaryDesignation = section => (section === 'SME' || section === LEGACY_SME_SECTION ? 'Regional Enterprise Business Manager' : 'Manager');

// ---- Levels of the reporting line (Privileged Assignments) ----
// "Manager" is the existing Section Manager designation. Anything else (Account Manager, admin titles) is level 0.
const SENIOR_LEVELS = { 'DGM': 2, 'GM': 3, 'Chief Officer': 4 };
const levelOf = u => {
  if (!u) return 0;
  if (SENIOR_LEVELS[u.designation]) return SENIOR_LEVELS[u.designation];
  return (u.designation && /section/i.test(u.designation)) || (u.userType && /section manager/i.test(u.userType)) ? 1 : 0;
};
// the business of a section (a GM's and a section admin's reach): Enterprise is the two Enterprise sections together; the other
// sections have none
const segmentOf = section => ({ 'Government': 'Government', 'Enterprise Large': 'Enterprise', 'Enterprise Medium': 'Enterprise', 'SME': 'SME' }[section] || '');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');

// Ensure data directory exists
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

class UserService {
  constructor() {
    this.users = [];
    this.loadUsers();
    this.initDefaultAdmin();
  }

  loadUsers() {
    try {
      if (fs.existsSync(USERS_FILE)) {
        const raw = fs.readFileSync(USERS_FILE, 'utf8');
        this.users = JSON.parse(raw);
        if (Array.isArray(this.users) && this.users.filter(migrateLegacySection).length) {
          console.log('[UserService] Renamed the REBM section to SME for the stored users.');
          this.saveUsers();
        }
      } else {
        const defaultTemplate = path.join(__dirname, '..', 'data', 'users.default.json');
        if (fs.existsSync(defaultTemplate)) {
          try {
            this.users = JSON.parse(fs.readFileSync(defaultTemplate, 'utf8'));
          } catch (e) {
            this.users = [];
          }
        } else {
          this.users = [];
        }
        this.saveUsers();
      }
    } catch (err) {
      console.error('[UserService] Error loading users.json:', err.message);
      this.users = [];
    }
  }

  saveUsers() {
    try {
      fs.writeFileSync(USERS_FILE, JSON.stringify(this.users, null, 2), 'utf8');
    } catch (err) {
      console.error('[UserService] Error saving users.json:', err.message);
    }
  }

  initDefaultAdmin() {
    const adminEmails = [
      (process.env.ADMIN_EMAIL || 'lahirus@slt.com.lk').toLowerCase().trim(),
      'dineshpi@slt.com.lk',
      '020601@intranet.slt.com.lk'
    ];

    adminEmails.forEach(email => {
      const existing = this.users.find(u => u.email.toLowerCase() === email);
      if (!existing) {
        const adminUser = {
          id: 'admin-' + crypto.randomUUID(),
          name: email.includes('020601') ? 'Dinesh Shameera (Admin)' : 'System Administrator',
          email: email,
          department: 'Digital Labs / Enterprise IT',
          designation: 'Enterprise Administrator',
          status: 'approved',
          role: 'admin',
          createdAt: new Date().toISOString(),
          approvedAt: new Date().toISOString(),
          approvedBy: 'System',
          lastLoginAt: null
        };
        this.users.push(adminUser);
        console.log(`[UserService] Admin account initialized: ${email}`);
      } else {
        existing.status = 'approved';
        existing.role = 'admin';
      }
    });

    this.saveUsers();
  }

  getAllUsers() {
    // manager: the Section Manager in use for this user ({ id, name, auto }), so the Admin Portal can show and change it
    return this.users.map(({ approvalToken, declineToken, ...safeUser }) => {
      const m = this.reportsTo(safeUser);
      return { ...safeUser, manager: m ? { id: m.user.id, name: m.user.name || m.user.email, auto: m.auto } : null };
    });
  }

  /**
   * Admin: set a user's section and sub-section (the reference number of their proposals is built from them).
   * Section must be one of the known sections; sub-section is stored uppercase.
   */
  updateSectionProfile(userId, { section, subSection }) {
    const user = this.getUserById(userId);
    if (!user) throw new Error('User not found.');
    const sub = String(subSection || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{1,20}$/.test(sub)) throw new Error('Sub-section must be 1-20 letters or digits.');
    const hierarchy = this.formatUserHierarchy({ section, subSection: sub, designation: user.designation });
    if (!['Enterprise Large', 'Enterprise Medium', 'Government', 'Carrier business', 'SME'].includes(hierarchy.section)) throw new Error('Unknown section.');
    user.section = hierarchy.section;
    user.subSection = hierarchy.subSection;
    user.department = hierarchy.department;
    user.userType = hierarchy.userType;
    user.rebmArea = hierarchy.section === 'SME' ? hierarchy.subSection : '';
    this.saveUsers();
    return user;
  }

  /**
   * Admin: change a user's designation (Account Manager / Section Manager); keeps the composite userType in sync.
   */
  updateDesignation(userId, designation) {
    const user = this.getUserById(userId);
    if (!user) throw new Error('User not found.');
    if (!['Account Manager', 'Section Manager', ...Object.keys(SENIOR_LEVELS)].includes(designation)) throw new Error('Unknown designation.');
    const hierarchy = this.formatUserHierarchy({
      company: user.company,
      section: user.section,
      subSection: user.subSection || user.rebmArea,
      designation
    });
    user.designation = hierarchy.designation;
    user.userType = hierarchy.userType;
    this.saveUsers();
    return user;
  }

  // ---- Section Manager of a user (Phase 2 #4) ------------------------------------------------------------------------------
  // user.managerId: the id of the Section Manager an admin chose; 'none' = the admin chose no manager; missing / '' = automatic:
  // the one approved Section Manager with the same section and sub-section (none when there is no such person or more than one).
  // The manager is the Secondary Contact printed on the user's proposals.
  isSectionManager(u) {
    return !!u && ((u.designation && /section/i.test(u.designation)) || (u.userType && /section manager/i.test(u.userType)));
  }

  sectionManagers() {
    return this.users.filter(u => u.status === 'approved' && this.isSectionManager(u));
  }

  // { user, auto } or null: an Account Manager's Manager (printed as the Secondary Contact)
  managerOf(user) {
    if (!user) return null;
    const id = String(user.managerId || '');
    if (id === 'none') return null;
    if (id) {
      const chosen = this.users.find(u => u.id === id && u.id !== user.id && u.status === 'approved');
      return chosen && levelOf(chosen) <= 1 ? { user: chosen, auto: false } : null; // a DGM or above is never a contact
    }
    const sub = String(user.subSection || user.rebmArea || '').toUpperCase();
    // automatic is for Account Managers only: two Managers of one sub-section must not become each other's manager
    if (levelOf(user) > 0 || !user.section || !sub) return null;
    const same = this.sectionManagers().filter(u => u.id !== user.id && u.section === user.section && String(u.subSection || u.rebmArea || '').toUpperCase() === sub);
    return same.length === 1 ? { user: same[0], auto: true } : null;
  }

  // Who a user reports to, one step up: { user, auto } or null. Only an Account Manager gets an automatic Manager; for everyone
  // above, the link is the one an admin chose (two Managers of one sub-section must not end up "reporting" to each other).
  reportsTo(user) {
    if (!user) return null;
    const level = levelOf(user);
    if (level === 0) return this.managerOf(user);
    const boss = this.users.find(u => u.id === user.managerId && u.id !== user.id && u.status === 'approved');
    // checked when read too: a demoted or promoted person's old link must not keep giving access
    return boss && levelOf(boss) >= Math.max(level, 1) && (level === 1 || levelOf(boss) > level) ? { user: boss, auto: false } : null;
  }

  // Is `boss` anywhere above `user` in the reporting line?
  isAbove(boss, user) {
    const seen = new Set();
    for (let link = this.reportsTo(user); link && !seen.has(link.user.id); link = this.reportsTo(link.user)) {
      if (link.user.id === boss.id) return true;
      seen.add(link.user.id);
    }
    return false;
  }

  // Admin: managerId = the id of the person this user reports to, 'none', or '' (back to automatic)
  setManager(userId, managerId) {
    const user = this.getUserById(userId);
    if (!user) throw new Error('User not found.');
    const id = String(managerId || '').trim();
    if (id && id !== 'none') {
      const m = this.getUserById(id);
      const level = levelOf(user);
      if (level === 0 && (!m || levelOf(m) !== 1)) throw new Error('Choose an approved Section Manager.');
      if (!m || m.id === user.id || m.status !== 'approved') throw new Error('Choose an approved Section Manager or above.');
      if (level > 0 && (levelOf(m) < level || (level > 1 && levelOf(m) === level))) throw new Error('Choose someone above this user.');
      if (this.isAbove(user, m)) throw new Error('That would make a loop: they already report to this user.');
    }
    if (id) user.managerId = id; else delete user.managerId;
    this.saveUsers();
    return user;
  }

  // The manager's details as they print in the Secondary Contact box ('' for each when there is no manager).
  // The designation is the fixed proposal title (Phase 2 v3), not the manager's account designation, and it follows the section of the
  // proposal's creator (`user`), not the manager's: an Enterprise Large proposal prints "Manager" even when an admin chose an SME manager.
  managerContact(user) {
    const m = this.managerOf(user);
    const u = m ? m.user : {};
    const clean = v => String(v == null ? '' : v).trim();
    return { name: clean(u.name), designation: m ? secondaryDesignation(user.section) : '', phone: clean(u.mobileNumber), email: clean(u.email), division: clean(u.department) || clean(u.rebmArea) };
  }

  // ---- Section admin ---------------------------------------------------------------------------------------------------------
  // user.sectionAdmin: set by the main administrator. They manage the users of their own business (services/adminScope.js) and see
  // its proposals. The business follows their section.
  adminSegment(user) {
    return user && user.sectionAdmin && user.status === 'approved' ? segmentOf(user.section) : '';
  }

  setSectionAdmin(userId, enabled) {
    const user = this.getUserById(userId);
    if (!user) throw new Error('User not found.');
    if (enabled) {
      if (user.status !== 'approved' || user.role === 'admin') throw new Error('Choose an approved user who is not an administrator.');
      if (!segmentOf(user.section)) throw new Error('A section admin needs a Government, Enterprise or SME section.');
      user.sectionAdmin = true;
    } else delete user.sectionAdmin;
    this.saveUsers();
    return user;
  }

  // ---- Extra access (view only) --------------------------------------------------------------------------------------------
  // user.extraAccess: [{ section, subSection }] an admin added so that the user also SEES the proposals of those sub-sections
  // (subSection '*' = the whole section), e.g.
  // while covering for another manager. It never lets them change anything, and it does not touch their own section / sub-section.
  // The list given replaces the old one ([] removes all of it).
  setExtraAccess(userId, list) {
    const user = this.getUserById(userId);
    if (!user) throw new Error('User not found.');
    if (!Array.isArray(list)) throw new Error('Extra access must be a list.');
    const sections = [...SLT_SECTIONS, ...MOBITEL_SECTIONS];
    const entries = new Map();
    list.forEach(item => {
      const section = String((item && item.section) || '');
      const subSection = String((item && item.subSection) || '').trim().toUpperCase();
      if (!sections.includes(section)) throw new Error('Unknown section.');
      if (subSection !== '*' && !/^[A-Z0-9]{1,20}$/.test(subSection)) throw new Error('Sub-section must be 1-20 letters or digits.');
      entries.set(`${section} ${subSection}`, { section, subSection });
    });
    if (entries.size) user.extraAccess = [...entries.values()]; else delete user.extraAccess;
    this.saveUsers();
    return user;
  }

  hasExtraAccess(user, proposal) {
    const list = user && user.extraAccess;
    if (!Array.isArray(list) || !list.length) return false;
    const { section, subSection } = this.placeOf(proposal);
    const sub = String(subSection || '').toUpperCase();
    return !!section && list.some(a => a.section === section && (a.subSection === '*' || a.subSection === sub));
  }

  // ---- Who sees which generated proposals (Phase 2) ---------------------------------------------------------------------------
  // Admins: every proposal. Everyone else: the proposals they generated. A Section Manager also sees the proposals generated by the
  // users whose Section Manager they are (managerOf: chosen by an admin, or automatic), the same link that prints them as the Secondary
  // Contact. A proposal whose generator is unknown (an old or deleted account) is visible to admins only.
  // viewer = verifyAccess(email) of the caller (approved); proposal = a saved proposal ({ generatedBy })
  // canSeeProposal: may open and download it. canManageProposal: may also change it (edit, status, documents, delete).
  // The two differ only for extra access, which is view only.
  canSeeProposal(viewer, proposal) {
    if (this.canManageProposal(viewer, proposal)) return true;
    if (!viewer || !viewer.approved || !proposal) return false;
    const me = this.getUserByEmail(String((viewer.user && viewer.user.email) || ''));
    return this.seesAsSenior(me, proposal) || this.hasExtraAccess(me, proposal);
  }

  // View only, from the role: a Chief Officer sees everything, a GM their segment, anyone else the people below them.
  seesAsSenior(me, proposal) {
    if (!me) return false;
    const adminOf = this.adminSegment(me);
    if (adminOf && segmentOf(this.placeOf(proposal).section) === adminOf) return true;
    const level = levelOf(me);
    if (level === SENIOR_LEVELS['Chief Officer']) return true;
    if (level === SENIOR_LEVELS.GM) {
      const segment = segmentOf(me.section);
      if (segment && segmentOf(this.placeOf(proposal).section) === segment) return true;
    }
    const owner = this.getUserByEmail(String(proposal.generatedBy || ''));
    return level > 0 && !!owner && this.isAbove(me, owner);
  }

  // The proposal's section / sub-section is the one in its reference (the creator's when it was made); a reference without one
  // ("SLTM-") falls back to the creator's current section.
  placeOf(proposal) {
    // required here: both modules require this one, so a top-level require would be circular
    const { sectionOf } = require('./proposalReportService');
    const { section, subSection } = sectionOf(require('./proposalDocsService').baseRefOf(proposal));
    if (section && subSection) return { section, subSection };
    const owner = this.getUserByEmail(String(proposal.generatedBy || '')) || {};
    return { section: owner.section, subSection: owner.subSection || owner.rebmArea };
  }

  canManageProposal(viewer, proposal) {
    if (!viewer || !viewer.approved || !proposal) return false;
    if (viewer.role === 'admin') return true;
    const email = String((viewer.user && viewer.user.email) || '').trim().toLowerCase();
    const owner = String(proposal.generatedBy || '').trim().toLowerCase();
    if (!email || !owner) return false;
    if (owner === email) return true;
    const me = this.getUserByEmail(email);
    if (!this.isSectionManager(me)) return false;
    const m = this.managerOf(this.getUserByEmail(owner));
    return !!m && m.user.id === me.id;
  }

  getUserById(id) {
    return this.users.find(u => u.id === id);
  }

  getUserByEmail(email) {
    if (!email) return null;
    return this.users.find(u => u.email.toLowerCase() === email.trim().toLowerCase());
  }

  getUserByApprovalToken(token) {
    if (!token) return null;
    return this.users.find(u => u.approvalToken === token || u.lastApprovalToken === token);
  }

  getUserByDeclineToken(token) {
    if (!token) return null;
    return this.users.find(u => u.declineToken === token || u.lastDeclineToken === token);
  }

  /**
   * Helper to format section, sub-section, and designation
   */
  formatUserHierarchy({ company, section, subSection, designation, userType, rebmArea }) {
    const validSections = [...SLT_SECTIONS, ...MOBITEL_SECTIONS];
    if (section === LEGACY_SME_SECTION) section = 'SME'; // an old client / record still sending "REBM"
    const isMobitel = company === 'Mobitel' || (section && MOBITEL_SECTIONS.includes(section));
    const resolvedSection = validSections.includes(section)
      ? section
      : (isMobitel ? 'Mobitel SME' : 'Enterprise Large');

    // Every section can carry a sub-section (stored uppercase, it is part of the proposal reference number); SME keeps its WPC1 default
    let resolvedSubSection = String(subSection || rebmArea || '').trim().toUpperCase();
    if (resolvedSection === 'SME' && !resolvedSubSection) resolvedSubSection = 'WPC1';

    const resolvedDesignation = (designation && designation.toLowerCase().includes('section'))
      ? 'Section Manager'
      : (designation || 'Account Manager');

    let compositeUserType = '';
    let department = '';

    if (!isMobitel && resolvedSection === 'SME') {
      compositeUserType = `SME - ${resolvedSubSection} (${resolvedDesignation})`;
      department = `SME - ${resolvedSubSection}`;
    } else {
      compositeUserType = `${resolvedSection} (${resolvedDesignation})`;
      department = resolvedSection;
    }

    return {
      company: isMobitel ? 'Mobitel' : 'SLT',
      section: resolvedSection,
      subSection: resolvedSubSection,
      designation: resolvedDesignation,
      userType: compositeUserType,
      department: department
    };
  }

  /**
   * Admin pre-authorizes / invites an SLT email address
   */
  inviteUser({
    email,
    name,
    company,
    section,
    subSection,
    designation,
    userType,
    rebmArea,
    serviceNumber = '',
    mobileNumber = '',
    role = 'user',
    invitedBy = 'Administrator'
  }) {
    const cleanEmail = email.trim().toLowerCase();
    
    if (!cleanEmail.includes('@')) {
      throw new Error('Please provide a valid email address.');
    }

    const detectedCompany = company || (cleanEmail.includes('@mobitel.lk') ? 'Mobitel' : 'SLT');

    const hierarchy = this.formatUserHierarchy({
      company: detectedCompany,
      section: section || (userType && /^(REBM|SME) - /.test(userType) ? 'SME' : (detectedCompany === 'Mobitel' ? 'Mobitel SME' : 'Enterprise Large')),
      subSection: subSection || rebmArea,
      designation: designation || (userType && userType.includes('Section') ? 'Section Manager' : 'Account Manager'),
      userType,
      rebmArea
    });

    let user = this.getUserByEmail(cleanEmail);

    if (user) {
      // Re-activate or update existing user
      user.name = name?.trim() || user.name || cleanEmail.split('@')[0];
      user.company = hierarchy.company;
      user.section = hierarchy.section;
      user.subSection = hierarchy.subSection;
      user.designation = hierarchy.designation;
      user.userType = hierarchy.userType;
      user.department = hierarchy.department;
      user.rebmArea = hierarchy.section === 'SME' ? hierarchy.subSection : ''; // SME area only
      user.serviceNumber = serviceNumber?.trim() || user.serviceNumber || '';
      user.mobileNumber = mobileNumber?.trim() || user.mobileNumber || '';
      user.role = role || user.role || 'user';
      user.status = 'approved';
      user.invitedAt = new Date().toISOString();
      user.invitedBy = invitedBy;
      user.approvedAt = new Date().toISOString();
      user.approvedBy = invitedBy;
      this.saveUsers();
      return { user, isNew: false };
    }

    const newUser = {
      id: 'usr-' + crypto.randomUUID(),
      name: name?.trim() || cleanEmail.split('@')[0],
      email: cleanEmail,
      company: hierarchy.company,
      section: hierarchy.section,
      subSection: hierarchy.subSection,
      designation: hierarchy.designation,
      userType: hierarchy.userType,
      department: hierarchy.department,
      rebmArea: hierarchy.section === 'SME' ? hierarchy.subSection : '',
      serviceNumber: serviceNumber?.trim() || '',
      mobileNumber: mobileNumber?.trim() || '',
      status: 'approved',
      role: role || 'user',
      createdAt: new Date().toISOString(),
      invitedAt: new Date().toISOString(),
      invitedBy: invitedBy,
      approvedAt: new Date().toISOString(),
      approvedBy: invitedBy,
      lastLoginAt: null
    };

    this.users.push(newUser);
    this.saveUsers();
    return { user: newUser, isNew: true };
  }

  /**
   * User self-requests access after authenticating with Microsoft Entra ID
   */
  requestAccess({
    name,
    email,
    company,
    section,
    subSection,
    designation,
    userType,
    rebmArea,
    serviceNumber = '',
    mobileNumber = '',
    note = ''
  }) {
    const cleanEmail = email.trim().toLowerCase();
    let user = this.getUserByEmail(cleanEmail);

    if (user && user.status === 'approved') {
      return { alreadyApproved: true, user };
    }

    const detectedCompany = company || (cleanEmail.includes('@mobitel.lk') ? 'Mobitel' : 'SLT');

    const hierarchy = this.formatUserHierarchy({
      company: detectedCompany,
      section: section || (userType && /^(REBM|SME) - /.test(userType) ? 'SME' : (detectedCompany === 'Mobitel' ? 'Mobitel SME' : 'Enterprise Large')),
      subSection: subSection || rebmArea,
      designation: SENIOR_LEVELS[designation] ? 'Account Manager' : designation || (userType && userType.includes('Section') ? 'Section Manager' : 'Account Manager'),
      userType,
      rebmArea
    });

    const approvalToken = crypto.randomBytes(24).toString('hex');
    const declineToken = crypto.randomBytes(24).toString('hex');

    if (user) {
      // Update pending or re-request after decline
      user.name = name?.trim() || user.name || cleanEmail.split('@')[0];
      user.company = hierarchy.company;
      user.section = hierarchy.section;
      user.subSection = hierarchy.subSection;
      user.designation = hierarchy.designation;
      user.userType = hierarchy.userType;
      user.department = hierarchy.department;
      user.rebmArea = hierarchy.section === 'SME' ? hierarchy.subSection : ''; // SME area only
      user.serviceNumber = serviceNumber?.trim() || user.serviceNumber || '';
      user.mobileNumber = mobileNumber?.trim() || user.mobileNumber || '';
      user.note = note?.trim() || '';
      user.status = 'pending_approval';
      user.approvalToken = approvalToken;
      user.declineToken = declineToken;
      user.requestedAt = new Date().toISOString();
      this.saveUsers();
      return { user, isNew: false };
    }

    const newUser = {
      id: 'usr-' + crypto.randomUUID(),
      name: name?.trim() || cleanEmail.split('@')[0],
      email: cleanEmail,
      company: hierarchy.company,
      section: hierarchy.section,
      subSection: hierarchy.subSection,
      designation: hierarchy.designation,
      userType: hierarchy.userType,
      department: hierarchy.department,
      rebmArea: hierarchy.section === 'SME' ? hierarchy.subSection : '',
      serviceNumber: serviceNumber?.trim() || '',
      mobileNumber: mobileNumber?.trim() || '',
      note: note?.trim() || '',
      status: 'pending_approval',
      role: 'user',
      approvalToken: approvalToken,
      declineToken: declineToken,
      createdAt: new Date().toISOString(),
      requestedAt: new Date().toISOString(),
      approvedAt: null,
      approvedBy: null,
      lastLoginAt: null
    };

    this.users.push(newUser);
    this.saveUsers();
    return { user: newUser, isNew: true };
  }

  /**
   * Verify if a Microsoft authenticated user has approved access
   */
  // Who may delete proposals: admins, and users whose designation is Section Manager (an Account Manager may not)
  canDeleteProposals(role, designation) {
    return role === 'admin' || /section\s*manager/i.test(String(designation || ''));
  }

  verifyAccess(email) {
    if (!email) {
      return { approved: false, status: 'missing_email', message: 'No email provided.' };
    }

    const cleanEmail = email.trim().toLowerCase();
    const adminEmails = [
      (process.env.ADMIN_EMAIL || 'lahirus@slt.com.lk').toLowerCase().trim(),
      'dineshpi@slt.com.lk',
      '020601@intranet.slt.com.lk'
    ];

    // Auto-approve Master Admins
    if (adminEmails.includes(cleanEmail) || cleanEmail.includes('dinesh')) {
      let admin = this.getUserByEmail(cleanEmail);
      if (!admin) {
        admin = {
          id: 'admin-' + crypto.randomUUID(),
          name: cleanEmail.includes('dinesh') || cleanEmail.includes('020601') ? 'Dinesh Shameera' : 'System Administrator',
          email: cleanEmail,
          status: 'approved',
          role: 'admin',
          createdAt: new Date().toISOString()
        };
        this.users.push(admin);
        this.saveUsers();
      } else {
        admin.status = 'approved';
        admin.role = 'admin';
      }
      return { approved: true, status: 'approved', role: 'admin', user: admin };
    }

    const user = this.getUserByEmail(cleanEmail);

    if (!user) {
      return {
        approved: false,
        status: 'not_found',
        message: 'No pre-authorization found for this work account.'
      };
    }

    if (user.status === 'approved') {
      user.lastLoginAt = new Date().toISOString();
      this.saveUsers();
      return {
        approved: true,
        status: 'approved',
        role: user.role || 'user',
        adminSegment: this.adminSegment(user),
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          userType: user.userType,
          rebmArea: user.rebmArea,
          serviceNumber: user.serviceNumber,
          mobileNumber: user.mobileNumber,
          department: user.department,
          designation: user.designation
        }
      };
    }

    if (user.status === 'pending_approval') {
      return {
        approved: false,
        status: 'pending_approval',
        message: 'Your access request is currently pending administrator verification.'
      };
    }

    if (user.status === 'declined') {
      return {
        approved: false,
        status: 'declined',
        message: 'Your access request was declined by the administrator.'
      };
    }

    return { approved: false, status: user.status, message: 'Access not approved.' };
  }

  approveUser(userOrId, approvedBy = 'Administrator') {
    const user = typeof userOrId === 'string' ? this.getUserById(userOrId) : userOrId;
    if (!user) throw new Error('User not found.');

    user.status = 'approved';
    user.approvedAt = new Date().toISOString();
    user.approvedBy = approvedBy;
    if (user.approvalToken) user.lastApprovalToken = user.approvalToken;
    if (user.declineToken) user.lastDeclineToken = user.declineToken;
    user.approvalToken = null;
    user.declineToken = null;

    this.saveUsers();
    return user;
  }

  declineUser(userOrId, reason = 'Registration declined by administrator', declinedBy = 'Administrator') {
    const user = typeof userOrId === 'string' ? this.getUserById(userOrId) : userOrId;
    if (!user) throw new Error('User not found.');

    user.status = 'declined';
    user.declineReason = reason;
    user.declinedAt = new Date().toISOString();
    user.declinedBy = declinedBy;
    if (user.approvalToken) user.lastApprovalToken = user.approvalToken;
    if (user.declineToken) user.lastDeclineToken = user.declineToken;
    user.approvalToken = null;
    user.declineToken = null;

    this.saveUsers();
    return user;
  }

  revokeAccess(userOrId, revokedBy = 'Administrator') {
    const user = typeof userOrId === 'string' ? this.getUserById(userOrId) : userOrId;
    if (!user) throw new Error('User not found.');

    user.status = 'declined';
    user.declineReason = 'Access revoked by administrator';
    user.revokedAt = new Date().toISOString();
    user.revokedBy = revokedBy;

    this.saveUsers();
    return user;
  }

  deleteUser(userOrId) {
    const user = typeof userOrId === 'string'
      ? (this.getUserById(userOrId) || this.getUserByEmail(userOrId))
      : userOrId;
    if (!user) return false;

    this.users = this.users.filter(u => u.id !== user.id && u.email !== user.email);
    this.saveUsers();
    return true;
  }
}

module.exports = new UserService();
module.exports.PRIMARY_DESIGNATION = PRIMARY_DESIGNATION;
module.exports.secondaryDesignation = secondaryDesignation;
module.exports.SECTIONS = [...SLT_SECTIONS, ...MOBITEL_SECTIONS];
module.exports.levelOf = levelOf;
module.exports.segmentOf = segmentOf;
