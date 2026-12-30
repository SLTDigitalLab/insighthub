import React, { useState, useEffect } from 'react';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';
import {
  ShieldCheck, Users, CheckCircle, XCircle, Clock, Search,
  Eye, RefreshCw, LogOut, ArrowLeft, Loader2, AlertCircle,
  FileText, ExternalLink, X, Check, UserPlus, Mail, Building, Briefcase, Trash2
} from 'lucide-react';
import axios from 'axios';
import ExtraAccessField from '../components/ExtraAccessField';
import HierarchyTree from '../components/HierarchyTree';
import AccessHistory from '../components/AccessHistory';
import { SENIOR_LEVELS, levelOf, segmentOf } from '../utils/hierarchyTree';

export const SLT_SECTIONS = [
  'Enterprise Large',
  'Enterprise Medium',
  'Government',
  'Carrier business',
  'SME'
];

export const MOBITEL_SECTIONS = [
  'Mobitel SME',
  'Mobitel LB',
  'Mobitel MB'
];

export const ENTERPRISE_SECTIONS = [
  ...SLT_SECTIONS,
  ...MOBITEL_SECTIONS
];

export const SME_SUB_SECTIONS = [
  'CPN', 'CPS', 'EP', 'HQ', 'NCP', 'NP', 'NWPE', 'NWPW', 'SAB', 'SPE', 'SPW',
  'UVA', 'WPC1', 'WPC2', 'WPE', 'WPN', 'WPNE', 'WPS', 'WPSE', 'WPSW'
];

export const SME_AREAS = SME_SUB_SECTIONS;

// "SME - WPE (Account Manager)" / the older "REBM - WPE ..." (the SLT section was renamed from REBM to SME); not "Mobitel SME"
const isSmeLabel = v => /^(REBM|SME) - /.test(String(v || ''));

export const DESIGNATIONS = [
  'Account Manager',
  'Section Manager',
  'DGM',
  'GM',
  'Chief Officer'
];

const AdminPortal = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryTab = searchParams.get('tab');

  const [isAuthenticated, setIsAuthenticated] = useState(false);
  // '' for the main administrator; a section admin's business (Government / Enterprise / SME). The server enforces the limits.
  const [mySegment, setMySegment] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);

  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState(queryTab || 'invite'); // 'invite' | 'pending' | 'approved' | 'declined' | 'all' | 'hierarchy' | 'history'
  const [searchTerm, setSearchTerm] = useState('');
  const [sectionFilter, setSectionFilter] = useState('all');
  const [subSectionFilter, setSubSectionFilter] = useState('all');
  const [designationFilter, setDesignationFilter] = useState('all');

  const handleTabChange = (newTab) => {
    setActiveTab(newTab);
    if (newTab === 'invite') {
      setSearchParams({});
    } else {
      setSearchParams({ tab: newTab });
    }
  };

  // Structured Invite User Form State (SLT vs Mobitel Organizations & Sections)
  const [inviteCompany, setInviteCompany] = useState('SLT'); // 'SLT' | 'Mobitel'
  const [inviteSection, setInviteSection] = useState('Enterprise Large');
  const [inviteSubSection, setInviteSubSection] = useState('WPC1');
  const [inviteOtherSub, setInviteOtherSub] = useState(''); // sub-section of a non-SME section (free text, stored uppercase)
  const [designationEdit, setDesignationEdit] = useState(null); // { user, designation, saving }
  const [profileEdit, setProfileEdit] = useState(null); // { user, section, subSection, saving } while the section editor is open
  const [inviteDesignation, setInviteDesignation] = useState('Account Manager');
  const [inviteFullName, setInviteFullName] = useState('');
  const [inviteServiceNumber, setInviteServiceNumber] = useState('');
  const [inviteMobileNumber, setInviteMobileNumber] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('user');
  const [inviteLoading, setInviteLoading] = useState(false);

  const [actionLoading, setActionLoading] = useState(false);
  const [toast, setToast] = useState(null);

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  };

  useEffect(() => {
    const checkAdminPermission = async () => {
      const storedEmail = (localStorage.getItem('userEmail') || '').toLowerCase().trim();
      const adminList = [
        'dineshpi@slt.com.lk',
        '020601@intranet.slt.com.lk',
        'lahirus@slt.com.lk'
      ];

      if (!storedEmail) {
        setIsAuthenticated(false);
        navigate('/login', { replace: true });
        return;
      }

      const cachedRole = localStorage.getItem('userRole');
      const isCandidate = adminList.includes(storedEmail) || cachedRole === 'admin' || !!localStorage.getItem('adminSegment');

      if (!isCandidate) {
        console.warn('[Admin Security] Non-admin access attempt prevented:', storedEmail);
        localStorage.removeItem('insightHub_adminAuth');
        navigate('/dashboard', { replace: true });
        return;
      }

      try {
        const verifyRes = await axios.post('/api/auth/verify-access', { email: storedEmail });
        const segment = verifyRes.data?.adminSegment || '';
        if (verifyRes.data?.success && verifyRes.data?.approved && (verifyRes.data?.role === 'admin' || segment)) {
          setIsAuthenticated(true);
          if (segment) {
            setMySegment(segment);
            setInviteSection(SLT_SECTIONS.find(s => segmentOf(s) === segment));
          } else localStorage.setItem('insightHub_adminAuth', 'true');
          fetchUsers(storedEmail);
        } else {
          localStorage.removeItem('insightHub_adminAuth');
          navigate('/dashboard', { replace: true });
        }
      } catch (err) {
        console.error('Admin permission verification error:', err);
        navigate('/dashboard', { replace: true });
      }
    };

    checkAdminPermission();
  }, [navigate]);

  useEffect(() => {
    if (!isAuthenticated) return;
    // Auto-refresh users every 12 seconds so new access requests pop up in real-time
    const pollInterval = setInterval(() => {
      fetchUsers(null, false);
    }, 12000);
    return () => clearInterval(pollInterval);
  }, [isAuthenticated]);

  const fetchUsers = async (adminEmailOverride, showSpinner = true) => {
    if (showSpinner) setLoading(true);
    try {
      const email = (adminEmailOverride || localStorage.getItem('userEmail') || '').toLowerCase().trim();
      const res = await axios.get(`/api/admin/users?requesterEmail=${encodeURIComponent(email)}`, {
        headers: { 'x-user-email': email }
      });
      if (res.data.success) {
        setUsers(res.data.users || []);
      }
    } catch (err) {
      console.error('Error fetching users:', err);
      if (showSpinner) showToast('Failed to load users list.', 'error');
    } finally {
      if (showSpinner) setLoading(false);
    }
  };

  const handleAdminLogin = async (e) => {
    e.preventDefault();
    setLoginError('');
    setLoginLoading(true);

    try {
      const cleanEmail = adminEmail.trim().toLowerCase();
      // Master admin check
      if (
        (cleanEmail === 'dineshpi@slt.com.lk' && adminPassword === 'Admin@Mobitel2026!') ||
        (cleanEmail === '020601@intranet.slt.com.lk' && adminPassword === 'Admin@Mobitel2026!') ||
        (cleanEmail === 'lahirus@slt.com.lk' && adminPassword === 'Admin@Mobitel2026!') ||
        (cleanEmail.includes('admin') && adminPassword === 'Admin@Mobitel2026!')
      ) {
        setIsAuthenticated(true);
        localStorage.setItem('insightHub_adminAuth', 'true');
        localStorage.setItem('userEmail', cleanEmail);
        localStorage.setItem('userRole', 'admin');
        fetchUsers(cleanEmail);
        return;
      }

      setLoginError('Invalid administrator credentials.');
    } catch (err) {
      setLoginError(err.response?.data?.error || 'Invalid administrator credentials.');
    } finally {
      setLoginLoading(false);
    }
  };

  const handleAdminLogout = () => {
    localStorage.removeItem('insightHub_adminAuth');
    localStorage.removeItem('userEmail');
    localStorage.removeItem('userName');
    localStorage.removeItem('userRole');
    localStorage.removeItem('adminSegment');
    localStorage.removeItem('msalUser');
    setIsAuthenticated(false);
    navigate('/login');
  };

  const handleInviteUser = async (e) => {
    e.preventDefault();
    if (!inviteEmail.trim()) {
      showToast('Please provide a valid work email address.', 'error');
      return;
    }
    if (!inviteFullName.trim()) {
      showToast('Please enter the user full name.', 'error');
      return;
    }
    if (!inviteServiceNumber.trim()) {
      showToast('Please enter the service number.', 'error');
      return;
    }
    if (!inviteMobileNumber.trim()) {
      showToast('Please enter the mobile number.', 'error');
      return;
    }

    if (inviteSection !== 'SME' && !/^[A-Za-z0-9]{1,20}$/.test(inviteOtherSub.trim())) {
      showToast('Please enter the sub-section (letters and digits only).', 'error');
      return;
    }

    setInviteLoading(true);
    try {
      const currentAdmin = (localStorage.getItem('userEmail') || '').toLowerCase().trim();
      const res = await axios.post(
        '/api/admin/invite-user',
        {
          email: inviteEmail.trim(),
          name: inviteFullName.trim(),
          company: inviteCompany,
          section: inviteSection,
          subSection: inviteCompany === 'SLT' && inviteSection === 'SME' ? inviteSubSection : inviteOtherSub.trim().toUpperCase(),
          designation: inviteDesignation,
          userType: inviteCompany === 'SLT' && inviteSection === 'SME'
            ? `SME - ${inviteSubSection} (${inviteDesignation})`
            : `${inviteSection} (${inviteDesignation})`,
          rebmArea: inviteCompany === 'SLT' && inviteSection === 'SME' ? inviteSubSection : '',
          serviceNumber: inviteServiceNumber.trim(),
          mobileNumber: inviteMobileNumber.trim(),
          role: inviteRole,
          invitedBy: currentAdmin || 'Administrator',
          requesterEmail: currentAdmin
        },
        { headers: { 'x-user-email': currentAdmin } }
      );

      if (res.data.success) {
        showToast(res.data.message || `Access granted to ${inviteEmail}! Invitation email sent.`, 'success');
        setInviteEmail('');
        setInviteFullName('');
        setInviteServiceNumber('');
        setInviteMobileNumber('');
        fetchUsers();
        setActiveTab('approved');
      } else {
        showToast(res.data.error || 'Failed to authorize user.', 'error');
      }
    } catch (err) {
      showToast(err.response?.data?.error || 'Error authorizing user.', 'error');
    } finally {
      setInviteLoading(false);
    }
  };

  const saveDesignation = async () => {
    const { user, designation } = designationEdit;
    setDesignationEdit(p => ({ ...p, saving: true }));
    try {
      const currentAdmin = (localStorage.getItem('userEmail') || '').toLowerCase().trim();
      await axios.post('/api/admin/user-designation', { userId: user.id, designation, requesterEmail: currentAdmin }, { headers: { 'x-user-email': currentAdmin } });
      showToast('Designation updated.', 'success');
      setDesignationEdit(null);
      fetchUsers();
    } catch (err) {
      showToast((err.response && err.response.data && err.response.data.error) || 'Failed to update designation.', 'error');
      setDesignationEdit(p => (p ? { ...p, saving: false } : p));
    }
  };

  // View-only access to other sub-sections' proposals (covering for someone). The list sent replaces the stored one.
  const saveExtraAccess = async (user, extraAccess) => {
    try {
      const currentAdmin = (localStorage.getItem('userEmail') || '').toLowerCase().trim();
      await axios.post('/api/admin/user-extra-access', { userId: user.id, extraAccess, requesterEmail: currentAdmin }, { headers: { 'x-user-email': currentAdmin } });
      showToast('Extra access updated.', 'success');
      fetchUsers();
      return true;
    } catch (err) {
      showToast((err.response && err.response.data && err.response.data.error) || 'Failed to update extra access.', 'error');
      return false;
    }
  };

  // Phase 2 #4: the Section Manager of an Account Manager (printed as the Secondary Contact of their proposals).
  // value: a Section Manager's id, 'none', or '' = automatic (the Section Manager of the same section and sub-section)
  const [managerSaving, setManagerSaving] = useState('');
  const saveManager = async (user, managerId) => {
    setManagerSaving(user.id);
    try {
      const currentAdmin = (localStorage.getItem('userEmail') || '').toLowerCase().trim();
      await axios.post('/api/admin/user-manager', { userId: user.id, managerId, requesterEmail: currentAdmin }, { headers: { 'x-user-email': currentAdmin } });
      showToast('Reporting line updated.', 'success');
      fetchUsers(undefined, false);
    } catch (err) {
      showToast((err.response && err.response.data && err.response.data.error) || 'Failed to update who they report to.', 'error');
    } finally {
      setManagerSaving('');
    }
  };
  const sectionManagers = users
    .filter(u => u.status === 'approved' && ((u.designation && /section/i.test(u.designation)) || (u.userType && /section manager/i.test(u.userType))))
    .sort((a, b) => String(a.name || a.email).localeCompare(String(b.name || b.email)));

  // Who `u` may report to: an Account Manager a Manager; a Manager another Manager or anyone senior; a DGM or GM someone above them
  const bossesFor = u => {
    const level = levelOf(u);
    if (level === 0) return sectionManagers;
    return users.filter(m => m.status === 'approved' && (level === 1 ? levelOf(m) >= 1 : levelOf(m) > level));
  };

  const saveSectionAdmin = async (user, enabled) => {
    try {
      const currentAdmin = (localStorage.getItem('userEmail') || '').toLowerCase().trim();
      await axios.post('/api/admin/user-section-admin', { userId: user.id, enabled, requesterEmail: currentAdmin }, { headers: { 'x-user-email': currentAdmin } });
      showToast('Section admin updated.', 'success');
      fetchUsers(undefined, false);
    } catch (err) {
      showToast((err.response && err.response.data && err.response.data.error) || 'Failed to update section admin.', 'error');
    }
  };

  // What the signed-in person may choose: a section admin only their own business, and no Chief Officer
  const sltSections = mySegment ? SLT_SECTIONS.filter(s => segmentOf(s) === mySegment) : SLT_SECTIONS;
  const allSections = mySegment ? sltSections : ENTERPRISE_SECTIONS;
  const designations = mySegment ? DESIGNATIONS.filter(d => d !== 'Chief Officer') : DESIGNATIONS;

  const saveProfile = async () => {
    const { user, section, subSection } = profileEdit;
    if (!/^[A-Za-z0-9]{1,20}$/.test(String(subSection).trim())) {
      showToast('Sub-section must be 1-20 letters or digits.', 'error');
      return;
    }
    setProfileEdit(p => ({ ...p, saving: true }));
    try {
      const currentAdmin = (localStorage.getItem('userEmail') || '').toLowerCase().trim();
      await axios.post('/api/admin/user-profile', { userId: user.id, section, subSection: String(subSection).trim().toUpperCase(), requesterEmail: currentAdmin }, { headers: { 'x-user-email': currentAdmin } });
      showToast('Section updated.', 'success');
      setProfileEdit(null);
      fetchUsers();
    } catch (err) {
      showToast((err.response && err.response.data && err.response.data.error) || 'Failed to update section.', 'error');
      setProfileEdit(p => (p ? { ...p, saving: false } : p));
    }
  };

  const handleUserAction = async (userId, action, reason = '') => {
    setActionLoading(true);
    try {
      const currentAdmin = (localStorage.getItem('userEmail') || '').toLowerCase().trim();
      const res = await axios.post(
        '/api/admin/user-action',
        {
          userId,
          action,
          reason,
          requesterEmail: currentAdmin
        },
        { headers: { 'x-user-email': currentAdmin } }
      );

      if (res.data.success) {
        showToast(res.data.message, 'success');
        fetchUsers();
      } else {
        showToast(res.data.error || 'Action failed.', 'error');
      }
    } catch (err) {
      showToast(err.response?.data?.error || 'Failed to update user status.', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  if (!isAuthenticated) {
    return (
      <div style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 100%)',
        padding: '2rem'
      }}>
        <div style={{
          background: '#ffffff',
          padding: '3rem 2.5rem',
          borderRadius: '1.25rem',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
          width: '100%',
          maxWidth: '420px',
          textAlign: 'center'
        }}>
          <div style={{
            width: '56px', height: '56px', borderRadius: '1rem', background: 'rgba(0, 102, 255, 0.1)',
            color: '#0066FF', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1.25rem auto'
          }}>
            <ShieldCheck size={32} />
          </div>

          <h2 style={{ fontSize: '1.35rem', fontWeight: 800, color: '#0f172a', marginBottom: '0.35rem' }}>
            Administrator Portal
          </h2>
          <p style={{ color: '#64748b', fontSize: '0.88rem', marginBottom: '1.75rem' }}>
            Manage organization access permissions & authorizations
          </p>

          {loginError && (
            <div style={{
              background: '#fef2f2', border: '1px solid #fecaca', color: '#dc2626',
              borderRadius: '0.75rem', padding: '0.75rem', fontSize: '0.85rem', marginBottom: '1.25rem'
            }}>
              {loginError}
            </div>
          )}

          <form onSubmit={handleAdminLogin} style={{ display: 'flex', flexDirection: 'column', gap: '1rem', textAlign: 'left' }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, color: '#334155', marginBottom: '0.35rem' }}>
                Admin Email
              </label>
              <input
                type="email"
                value={adminEmail}
                onChange={(e) => setAdminEmail(e.target.value)}
                placeholder="lahirus@slt.com.lk"
                required
                style={{
                  width: '100%', padding: '0.75rem 1rem', fontSize: '0.9rem',
                  border: '1px solid #cbd5e1', borderRadius: '0.75rem', outline: 'none'
                }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, color: '#334155', marginBottom: '0.35rem' }}>
                Admin Master Password
              </label>
              <input
                type="password"
                value={adminPassword}
                onChange={(e) => setAdminPassword(e.target.value)}
                placeholder="••••••••"
                required
                style={{
                  width: '100%', padding: '0.75rem 1rem', fontSize: '0.9rem',
                  border: '1px solid #cbd5e1', borderRadius: '0.75rem', outline: 'none'
                }}
              />
            </div>

            <button
              type="submit"
              disabled={loginLoading}
              style={{
                width: '100%', padding: '0.85rem', fontSize: '0.95rem', fontWeight: 700,
                color: '#ffffff', background: '#0066FF', border: 'none', borderRadius: '0.75rem',
                cursor: loginLoading ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', marginTop: '0.5rem'
              }}
            >
              {loginLoading ? <Loader2 size={18} className="spin" /> : 'Sign In as Administrator'}
            </button>
          </form>

          <div style={{ marginTop: '1.5rem', textAlign: 'center' }}>
            <Link to="/login" style={{ fontSize: '0.85rem', color: '#0066FF', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
              <ArrowLeft size={14} /> Back to User Login
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const showsUserList = activeTab !== 'hierarchy' && activeTab !== 'history'; // those two have their own view
  // From the hierarchy tree: the Authorized list narrowed to that one person (clearing the search box shows everyone again)
  const openUser = user => {
    setSectionFilter('all');
    setSubSectionFilter('all');
    setDesignationFilter('all');
    setSearchTerm(user.email);
    handleTabChange('approved');
  };

  const pendingUsers = users.filter(u => u.status === 'pending_approval');
  const approvedUsers = users.filter(u => u.status === 'approved');
  const declinedUsers = users.filter(u => u.status === 'declined');

  const filteredUsers = users.filter(u => {
    const matchesTab =
      activeTab === 'all' ? true :
      activeTab === 'pending' ? u.status === 'pending_approval' :
      activeTab === 'approved' ? u.status === 'approved' :
      activeTab === 'declined' ? u.status === 'declined' : true;

    // Resolve Section & Designation for matching
    const rawSection = u.section || (u.userType && isSmeLabel(u.userType) ? 'SME' : (u.department || ''));
    const isSme = rawSection === 'SME' || rawSection === 'REBM' || isSmeLabel(rawSection) || !!u.rebmArea;
    const resolvedSection = isSme ? 'SME' : rawSection;
    const matchesSection = sectionFilter === 'all' || resolvedSection === sectionFilter;

    const rawSubSection = u.subSection || u.rebmArea || '';
    const matchesSubSection = subSectionFilter === 'all' || rawSubSection === subSectionFilter;

    const resolvedDesignation = u.designation || ((u.userType && u.userType.toLowerCase().includes('section')) ? 'Section Manager' : 'Account Manager');
    const matchesDesignation = designationFilter === 'all' || resolvedDesignation === designationFilter;

    const matchesSearch =
      (u.name || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (u.email || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (u.serviceNumber || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (u.mobileNumber || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (u.section || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (u.subSection || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (u.designation || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (u.rebmArea || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (u.userType || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (u.department || '').toLowerCase().includes(searchTerm.toLowerCase());

    return matchesTab && matchesSection && matchesSubSection && matchesDesignation && matchesSearch;
  });

  // Smart sort: pending requests ALWAYS appear at the very top, followed by newest registrations first
  const sortedUsers = [...filteredUsers].sort((a, b) => {
    if (a.status === 'pending_approval' && b.status !== 'pending_approval') return -1;
    if (a.status !== 'pending_approval' && b.status === 'pending_approval') return 1;
    const timeA = new Date(a.requestedAt || a.createdAt || 0).getTime();
    const timeB = new Date(b.requestedAt || b.createdAt || 0).getTime();
    return timeB - timeA;
  });

  return (
    <div style={{ minHeight: '100vh', background: '#f8fafc', color: '#0f172a', fontFamily: 'system-ui, sans-serif' }}>
      {designationEdit && (
        <div onClick={() => !designationEdit.saving && setDesignationEdit(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.5)', zIndex: 9000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 12, width: '100%', maxWidth: 420, padding: '1.25rem 1.5rem', boxShadow: '0 12px 40px rgba(0,0,0,0.25)' }}>
            <h3 style={{ margin: 0, fontSize: '1.05rem', color: '#0f172a' }}>Designation</h3>
            <p style={{ margin: '0.3rem 0 1rem', fontSize: '0.8rem', color: '#64748b' }}>{designationEdit.user.email}</p>
            <select value={designationEdit.designation} onChange={e => setDesignationEdit(p => ({ ...p, designation: e.target.value }))} style={{ width: '100%', padding: '0.6rem', border: '1px solid #cbd5e1', borderRadius: '0.5rem' }}>
              {designations.map(d => <option key={d} value={d}>{d}</option>)}
            </select>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '1.1rem' }}>
              <button type="button" disabled={designationEdit.saving} onClick={() => setDesignationEdit(null)} style={{ padding: '0.5rem 1rem', borderRadius: '0.5rem', border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer', fontWeight: 600 }}>Cancel</button>
              <button type="button" disabled={designationEdit.saving} onClick={saveDesignation} style={{ padding: '0.5rem 1.1rem', borderRadius: '0.5rem', border: 'none', background: '#0066FF', color: '#fff', cursor: 'pointer', fontWeight: 700 }}>{designationEdit.saving ? 'Saving...' : 'Save'}</button>
            </div>
          </div>
        </div>
      )}
      {/* Toast Notification */}
      {profileEdit && (
        <div onClick={() => !profileEdit.saving && setProfileEdit(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.5)', zIndex: 9000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 12, width: '100%', maxWidth: 420, padding: '1.25rem 1.5rem', boxShadow: '0 12px 40px rgba(0,0,0,0.25)' }}>
            <h3 style={{ margin: 0, fontSize: '1.05rem', color: '#0f172a' }}>Section &amp; sub-section</h3>
            <p style={{ margin: '0.3rem 0 1rem', fontSize: '0.8rem', color: '#64748b' }}>{profileEdit.user.email}. Used in the reference number of the proposals this user generates.</p>
            <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, marginBottom: '0.3rem' }}>Section</label>
            <select value={profileEdit.section} onChange={e => setProfileEdit(p => ({ ...p, section: e.target.value }))} style={{ width: '100%', padding: '0.6rem', border: '1px solid #cbd5e1', borderRadius: '0.5rem', marginBottom: '0.9rem' }}>
              {allSections.map(sec => <option key={sec} value={sec}>{sec}</option>)}
            </select>
            <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, marginBottom: '0.3rem' }}>Sub-section</label>
            <input type="text" value={profileEdit.subSection} maxLength={20} onChange={e => setProfileEdit(p => ({ ...p, subSection: e.target.value.toUpperCase() }))} placeholder="e.g. WPE" style={{ width: '100%', padding: '0.6rem', border: '1px solid #cbd5e1', borderRadius: '0.5rem', boxSizing: 'border-box' }} />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '1.1rem' }}>
              <button type="button" disabled={profileEdit.saving} onClick={() => setProfileEdit(null)} style={{ padding: '0.5rem 1rem', borderRadius: '0.5rem', border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer', fontWeight: 600 }}>Cancel</button>
              <button type="button" disabled={profileEdit.saving} onClick={saveProfile} style={{ padding: '0.5rem 1.1rem', borderRadius: '0.5rem', border: 'none', background: '#0066FF', color: '#fff', cursor: 'pointer', fontWeight: 700 }}>{profileEdit.saving ? 'Saving...' : 'Save'}</button>
            </div>
          </div>
        </div>
      )}
      {toast && (
        <div style={{
          position: 'fixed', top: '1.5rem', right: '1.5rem', zIndex: 9999,
          background: toast.type === 'error' ? '#ef4444' : '#10b981', color: '#ffffff',
          padding: '0.85rem 1.5rem', borderRadius: '0.75rem', boxShadow: '0 10px 25px rgba(0,0,0,0.15)',
          display: 'flex', alignItems: 'center', gap: '0.6rem', fontSize: '0.9rem', fontWeight: 600
        }}>
          {toast.type === 'error' ? <XCircle size={18} /> : <CheckCircle size={18} />}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Admin Top Navbar */}
      <header className="admin-portal-header" style={{
        background: '#ffffff', borderBottom: '1px solid #e2e8f0', padding: '1rem 2rem',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        flexWrap: 'wrap', gap: '0.75rem',
        position: 'sticky', top: 0, zIndex: 100
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '1.25rem', flexWrap: 'wrap' }}>
          <a
            href="/"
            onClick={(e) => { e.preventDefault(); navigate('/'); }}
            title="Go to InsightHub Dashboard"
            style={{ display: 'flex', alignItems: 'center', cursor: 'pointer', textDecoration: 'none' }}
          >
            <img src="/insighthub-logo.png" alt="InsightHub" style={{ height: '46px', width: 'auto', objectFit: 'contain' }} />
          </a>
          <div style={{ height: '24px', width: '1px', background: '#cbd5e1' }}></div>
          <div>
            <h1 style={{ fontSize: '1.1rem', fontWeight: 800, margin: 0, color: '#0f172a' }}>
              Access Permission & User Management
            </h1>
            <p style={{ fontSize: '0.78rem', color: '#64748b', margin: 0 }}>
              {mySegment ? `${mySegment} section admin: you see and manage ${mySegment} only` : 'SLT-Mobitel Enterprise Access Control'}
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
          <Link
            to="/dashboard"
            style={{
              display: 'inline-flex', alignItems: 'center', gap: '0.4rem',
              padding: '0.55rem 1rem', borderRadius: '0.6rem', background: '#f1f5f9',
              color: '#334155', textDecoration: 'none', fontSize: '0.85rem', fontWeight: 600
            }}
          >
            Go to Sales Dashboard
          </Link>
          <button
            onClick={handleAdminLogout}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: '0.4rem',
              padding: '0.55rem 1rem', borderRadius: '0.6rem', background: '#fee2e2',
              color: '#dc2626', border: 'none', cursor: 'pointer', fontSize: '0.85rem', fontWeight: 600
            }}
          >
            <LogOut size={15} /> Sign Out
          </button>
        </div>
      </header>

      {/* Main Admin Content Container */}
      <div className="admin-portal-container" style={{ maxWidth: activeTab === 'hierarchy' ? '1700px' : '1200px', margin: '2rem auto', padding: '0 1.5rem', boxSizing: 'border-box' }}>
        {/* KPI Stats Banner (Interactive Clickable Filters) */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem', marginBottom: '2rem' }}>
          <div
            onClick={() => handleTabChange('pending')}
            style={{
              background: '#ffffff', padding: '1.25rem 1.5rem', borderRadius: '1rem',
              border: activeTab === 'pending' ? '2px solid #f59e0b' : '1px solid #e2e8f0',
              boxShadow: activeTab === 'pending' ? '0 8px 20px rgba(245, 158, 11, 0.15)' : '0 4px 6px -1px rgba(0,0,0,0.02)',
              cursor: 'pointer', transition: 'all 0.15s ease'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.5rem' }}>
              <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Pending Requests</span>
              <Clock size={20} style={{ color: '#f59e0b' }} />
            </div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.6rem' }}>
              <p style={{ fontSize: '1.8rem', fontWeight: 800, color: '#f59e0b', margin: 0 }}>{pendingUsers.length}</p>
              {pendingUsers.length > 0 && (
                <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#b45309', background: '#fef3c7', padding: '2px 8px', borderRadius: '999px' }}>
                  Awaiting Action
                </span>
              )}
            </div>
          </div>

          <div
            onClick={() => handleTabChange('approved')}
            style={{
              background: '#ffffff', padding: '1.25rem 1.5rem', borderRadius: '1rem',
              border: activeTab === 'approved' ? '2px solid #10b981' : '1px solid #e2e8f0',
              boxShadow: activeTab === 'approved' ? '0 8px 20px rgba(16, 185, 129, 0.15)' : '0 4px 6px -1px rgba(0,0,0,0.02)',
              cursor: 'pointer', transition: 'all 0.15s ease'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.5rem' }}>
              <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Authorized Users</span>
              <CheckCircle size={20} style={{ color: '#10b981' }} />
            </div>
            <p style={{ fontSize: '1.8rem', fontWeight: 800, color: '#10b981', margin: 0 }}>{approvedUsers.length}</p>
          </div>

          <div
            onClick={() => handleTabChange('declined')}
            style={{
              background: '#ffffff', padding: '1.25rem 1.5rem', borderRadius: '1rem',
              border: activeTab === 'declined' ? '2px solid #ef4444' : '1px solid #e2e8f0',
              boxShadow: activeTab === 'declined' ? '0 8px 20px rgba(239, 68, 68, 0.15)' : '0 4px 6px -1px rgba(0,0,0,0.02)',
              cursor: 'pointer', transition: 'all 0.15s ease'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.5rem' }}>
              <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Declined Requests</span>
              <XCircle size={20} style={{ color: '#ef4444' }} />
            </div>
            <p style={{ fontSize: '1.8rem', fontWeight: 800, color: '#ef4444', margin: 0 }}>{declinedUsers.length}</p>
          </div>

          <div
            onClick={() => handleTabChange('all')}
            style={{
              background: '#ffffff', padding: '1.25rem 1.5rem', borderRadius: '1rem',
              border: activeTab === 'all' ? '2px solid #0066FF' : '1px solid #e2e8f0',
              boxShadow: activeTab === 'all' ? '0 8px 20px rgba(0, 102, 255, 0.15)' : '0 4px 6px -1px rgba(0,0,0,0.02)',
              cursor: 'pointer', transition: 'all 0.15s ease'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.5rem' }}>
              <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Total Accounts</span>
              <Users size={20} style={{ color: '#0066FF' }} />
            </div>
            <p style={{ fontSize: '1.8rem', fontWeight: 800, color: '#0066FF', margin: 0 }}>{users.length}</p>
          </div>
        </div>

        {/* High-Priority Pending Approvals Action Queue Banner */}
        {pendingUsers.length > 0 && (
          <div style={{
            background: 'linear-gradient(135deg, #fffbeb 0%, #fef3c7 100%)',
            border: '2px solid #f59e0b',
            borderRadius: '1rem',
            padding: '1.35rem 1.5rem',
            marginBottom: '2rem',
            boxShadow: '0 10px 25px -5px rgba(245, 158, 11, 0.18)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1.25rem', flexWrap: 'wrap', gap: '0.75rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <div style={{
                  width: '42px', height: '42px', borderRadius: '50%', background: '#ffffff',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#d97706',
                  border: '2px solid #fcd34d', boxShadow: '0 2px 8px rgba(245, 158, 11, 0.2)'
                }}>
                  <Clock size={22} />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: '#92400e', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <span>Pending Access Requests</span>
                    <span style={{
                      background: '#f59e0b', color: '#ffffff', fontSize: '0.75rem',
                      padding: '2px 9px', borderRadius: '999px', fontWeight: 800
                    }}>
                      {pendingUsers.length} awaiting approval
                    </span>
                  </h3>
                  <p style={{ margin: '0.2rem 0 0', fontSize: '0.82rem', color: '#b45309' }}>
                    The following staff members have requested access to InsightHub. Approve or decline below:
                  </p>
                </div>
              </div>

              {activeTab !== 'pending' && (
                <button
                  onClick={() => handleTabChange('pending')}
                  style={{
                    padding: '0.5rem 1rem', borderRadius: '0.6rem', background: '#ffffff',
                    border: '1.5px solid #fcd34d', color: '#92400e', fontSize: '0.84rem', fontWeight: 700,
                    cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.4rem',
                    boxShadow: '0 2px 4px rgba(0,0,0,0.04)'
                  }}
                >
                  Focus Pending Tab ({pendingUsers.length}) →
                </button>
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '1rem' }}>
              {pendingUsers.map(u => {
                const isMobitel = u.company === 'Mobitel' || MOBITEL_SECTIONS.includes(u.section);
                return (
                  <div key={u.id || u.email} style={{
                    background: '#ffffff', borderRadius: '0.85rem', border: '1px solid #fde68a',
                    padding: '1.25rem', display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
                    boxShadow: '0 4px 12px rgba(245, 158, 11, 0.08)'
                  }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '0.5rem', marginBottom: '0.65rem' }}>
                        <div>
                          <h4 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: '#0f172a' }}>
                            {u.name || u.email.split('@')[0]}
                          </h4>
                          <p style={{ margin: '0.15rem 0 0', fontSize: '0.84rem', color: '#0066FF', fontWeight: 600 }}>
                            {u.email}
                          </p>
                        </div>
                        <span style={{
                          padding: '0.25rem 0.75rem', borderRadius: '999px', fontSize: '0.74rem', fontWeight: 800,
                          background: isMobitel ? '#ecfdf5' : '#eff6ff',
                          color: isMobitel ? '#059669' : '#0066FF',
                          border: isMobitel ? '1.5px solid #a7f3d0' : '1.5px solid #bfdbfe'
                        }}>
                          {isMobitel ? '📱 Mobitel' : '🏢 SLT'}
                        </span>
                      </div>

                      <div style={{
                        display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem', fontSize: '0.8rem',
                        color: '#475569', marginBottom: '0.85rem', background: '#f8fafc', padding: '0.75rem',
                        borderRadius: '0.65rem', border: '1px solid #e2e8f0'
                      }}>
                        <div>
                          <span style={{ color: '#94a3b8', display: 'block', fontSize: '0.7rem', fontWeight: 700 }}>SECTION</span>
                          <strong style={{ color: '#0f172a' }}>{u.section || 'N/A'}</strong>
                        </div>
                        <div>
                          <span style={{ color: '#94a3b8', display: 'block', fontSize: '0.7rem', fontWeight: 700 }}>DESIGNATION</span>
                          <strong style={{ color: '#0f172a' }}>{u.designation || 'Account Manager'}</strong>
                        </div>
                        <div>
                          <span style={{ color: '#94a3b8', display: 'block', fontSize: '0.7rem', fontWeight: 700 }}>SERVICE NO</span>
                          <span>{u.serviceNumber || '—'}</span>
                        </div>
                        <div>
                          <span style={{ color: '#94a3b8', display: 'block', fontSize: '0.7rem', fontWeight: 700 }}>MOBILE</span>
                          <span>{u.mobileNumber || '—'}</span>
                        </div>
                        {u.subSection && (
                          <div style={{ gridColumn: 'span 2' }}>
                            <span style={{ color: '#94a3b8', display: 'block', fontSize: '0.7rem', fontWeight: 700 }}>SME AREA</span>
                            <strong>{u.subSection}</strong>
                          </div>
                        )}
                        {u.note && (
                          <div style={{ gridColumn: 'span 2' }}>
                            <span style={{ color: '#94a3b8', display: 'block', fontSize: '0.7rem', fontWeight: 700 }}>NOTE</span>
                            <em style={{ color: '#334155' }}>"{u.note}"</em>
                          </div>
                        )}
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: '0.5rem', paddingTop: '0.65rem', borderTop: '1px solid #f1f5f9' }}>
                      <button
                        onClick={() => handleUserAction(u.id, 'approve')}
                        disabled={actionLoading}
                        style={{
                          flex: 1, padding: '0.65rem 0.85rem', borderRadius: '0.6rem', border: 'none',
                          background: '#10b981', color: '#ffffff', fontWeight: 700, fontSize: '0.84rem',
                          cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem',
                          boxShadow: '0 4px 10px rgba(16, 185, 129, 0.25)'
                        }}
                      >
                        <Check size={16} /> Approve & Grant Access
                      </button>
                      <button
                        onClick={() => handleUserAction(u.id, 'decline')}
                        disabled={actionLoading}
                        style={{
                          padding: '0.65rem 0.95rem', borderRadius: '0.6rem', border: '1px solid #fecaca',
                          background: '#fff1f2', color: '#dc2626', fontWeight: 700, fontSize: '0.84rem',
                          cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem'
                        }}
                      >
                        <X size={16} /> Decline
                      </button>
                      <button
                        onClick={() => {
                          if (window.confirm(`Permanently remove access request for ${u.name || u.email}?`)) {
                            handleUserAction(u.id, 'delete');
                          }
                        }}
                        disabled={actionLoading}
                        title="Delete request permanently"
                        style={{
                          padding: '0.65rem 0.85rem', borderRadius: '0.6rem', border: '1px solid #e2e8f0',
                          background: '#ffffff', color: '#64748b', fontWeight: 700, fontSize: '0.84rem',
                          cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center'
                        }}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Action Tabs Toolbar */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.5rem' }}>
          <div style={{ display: 'flex', gap: '0.5rem', background: '#e2e8f0', padding: '0.35rem', borderRadius: '0.75rem', flexWrap: 'wrap' }}>
            <button
              onClick={() => handleTabChange('invite')}
              style={{
                padding: '0.5rem 1rem', borderRadius: '0.5rem', border: 'none',
                background: activeTab === 'invite' ? '#0066FF' : 'transparent',
                color: activeTab === 'invite' ? '#ffffff' : '#475569',
                fontWeight: 700, fontSize: '0.85rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.4rem'
              }}
            >
              <UserPlus size={15} /> Pre-Authorize / Add User
            </button>

            <button
              onClick={() => handleTabChange('pending')}
              style={{
                padding: '0.5rem 1rem', borderRadius: '0.5rem', border: 'none',
                background: activeTab === 'pending' ? (pendingUsers.length > 0 ? '#f59e0b' : '#ffffff') : (pendingUsers.length > 0 ? '#fef3c7' : 'transparent'),
                color: activeTab === 'pending' ? (pendingUsers.length > 0 ? '#ffffff' : '#0f172a') : (pendingUsers.length > 0 ? '#92400e' : '#475569'),
                fontWeight: 700, fontSize: '0.85rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.4rem',
                boxShadow: activeTab === 'pending' ? '0 2px 4px rgba(0,0,0,0.05)' : 'none'
              }}
            >
              <Clock size={15} /> Pending Requests ({pendingUsers.length})
            </button>

            <button
              onClick={() => handleTabChange('approved')}
              style={{
                padding: '0.5rem 1rem', borderRadius: '0.5rem', border: 'none',
                background: activeTab === 'approved' ? '#ffffff' : 'transparent',
                color: activeTab === 'approved' ? '#0f172a' : '#475569',
                fontWeight: 700, fontSize: '0.85rem', cursor: 'pointer',
                boxShadow: activeTab === 'approved' ? '0 2px 4px rgba(0,0,0,0.05)' : 'none'
              }}
            >
              Authorized ({approvedUsers.length})
            </button>

            <button
              onClick={() => handleTabChange('declined')}
              style={{
                padding: '0.5rem 1rem', borderRadius: '0.5rem', border: 'none',
                background: activeTab === 'declined' ? '#ffffff' : 'transparent',
                color: activeTab === 'declined' ? '#0f172a' : '#475569',
                fontWeight: 700, fontSize: '0.85rem', cursor: 'pointer',
                boxShadow: activeTab === 'declined' ? '0 2px 4px rgba(0,0,0,0.05)' : 'none'
              }}
            >
              Declined ({declinedUsers.length})
            </button>

            <button
              onClick={() => handleTabChange('all')}
              style={{
                padding: '0.5rem 1rem', borderRadius: '0.5rem', border: 'none',
                background: activeTab === 'all' ? '#ffffff' : 'transparent',
                color: activeTab === 'all' ? '#0f172a' : '#475569',
                fontWeight: 700, fontSize: '0.85rem', cursor: 'pointer',
                boxShadow: activeTab === 'all' ? '0 2px 4px rgba(0,0,0,0.05)' : 'none'
              }}
            >
              All Users ({users.length})
            </button>

            <button
              onClick={() => handleTabChange('hierarchy')}
              style={{
                padding: '0.5rem 1rem', borderRadius: '0.5rem', border: 'none',
                background: activeTab === 'hierarchy' ? '#ffffff' : 'transparent',
                color: activeTab === 'hierarchy' ? '#0f172a' : '#475569',
                fontWeight: 700, fontSize: '0.85rem', cursor: 'pointer',
                boxShadow: activeTab === 'hierarchy' ? '0 2px 4px rgba(0,0,0,0.05)' : 'none'
              }}
            >
              Hierarchy
            </button>

            <button
              onClick={() => handleTabChange('history')}
              style={{
                padding: '0.5rem 1rem', borderRadius: '0.5rem', border: 'none',
                background: activeTab === 'history' ? '#ffffff' : 'transparent',
                color: activeTab === 'history' ? '#0f172a' : '#475569',
                fontWeight: 700, fontSize: '0.85rem', cursor: 'pointer',
                boxShadow: activeTab === 'history' ? '0 2px 4px rgba(0,0,0,0.05)' : 'none'
              }}
            >
              Access History
            </button>
          </div>

          {showsUserList && <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
            {/* Section Filter */}
            <select
              value={sectionFilter}
              onChange={(e) => {
                setSectionFilter(e.target.value);
                if (e.target.value !== 'SME') {
                  setSubSectionFilter('all');
                }
              }}
              style={{
                padding: '0.55rem 0.85rem', fontSize: '0.85rem', fontWeight: 600,
                border: '1px solid #cbd5e1', borderRadius: '0.6rem', outline: 'none', background: '#ffffff', color: '#334155'
              }}
            >
              <option value="all">All Sections</option>
              <optgroup label="SLT Sections">
                {SLT_SECTIONS.map(s => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </optgroup>
              <optgroup label="Mobitel Sections">
                {MOBITEL_SECTIONS.map(s => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </optgroup>
            </select>

            {/* SME Sub-Section Filter */}
            {(sectionFilter === 'all' || sectionFilter === 'SME') && (
              <select
                value={subSectionFilter}
                onChange={(e) => setSubSectionFilter(e.target.value)}
                style={{
                  padding: '0.55rem 0.85rem', fontSize: '0.85rem', fontWeight: 600,
                  border: '1px solid #cbd5e1', borderRadius: '0.6rem', outline: 'none', background: '#ffffff', color: '#334155'
                }}
              >
                <option value="all">All SME Sub-Sections</option>
                {SME_SUB_SECTIONS.map(a => (
                  <option key={a} value={a}>{a}</option>
                ))}
              </select>
            )}

            {/* Designation Filter */}
            <select
              value={designationFilter}
              onChange={(e) => setDesignationFilter(e.target.value)}
              style={{
                padding: '0.55rem 0.85rem', fontSize: '0.85rem', fontWeight: 600,
                border: '1px solid #cbd5e1', borderRadius: '0.6rem', outline: 'none', background: '#ffffff', color: '#334155'
              }}
            >
              <option value="all">All Designations</option>
              {DESIGNATIONS.map(d => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>

            <div style={{ position: 'relative', width: '220px' }}>
              <Search size={16} style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
              <input
                type="text"
                placeholder="Search users..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                style={{
                  width: '100%', padding: '0.55rem 0.75rem 0.55rem 2.2rem', fontSize: '0.85rem',
                  border: '1px solid #cbd5e1', borderRadius: '0.6rem', outline: 'none', background: '#ffffff'
                }}
              />
            </div>

            <button
              onClick={fetchUsers}
              disabled={loading}
              title="Refresh users"
              style={{
                padding: '0.55rem 0.75rem', borderRadius: '0.6rem', border: '1px solid #cbd5e1',
                background: '#ffffff', color: '#475569', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.85rem'
              }}
            >
              <RefreshCw size={14} className={loading ? 'spin' : ''} />
            </button>
          </div>}
        </div>

        {activeTab === 'hierarchy' && <HierarchyTree users={users} onOpen={openUser} />}
        {activeTab === 'history' && <AccessHistory />}

        {/* Tab 1: Invite / Authorize SLT Users Form */}
        {activeTab === 'invite' && (
          <div style={{
            background: '#ffffff', padding: '2rem 2.5rem', borderRadius: '1rem',
            border: '1px solid #e2e8f0', boxShadow: '0 4px 12px rgba(0,0,0,0.03)', marginBottom: '2rem'
          }}>
            <div style={{ marginBottom: '1.5rem' }}>
              <h3 style={{ fontSize: '1.15rem', fontWeight: 800, margin: '0 0 0.25rem 0', color: '#0f172a' }}>
                Pre-Authorize & Add User
              </h3>
              <p style={{ fontSize: '0.85rem', color: '#64748b', margin: 0 }}>
                Select whether the user is <strong>SLT (Telecom)</strong> or <strong>Mobitel</strong>, choose their section, status / designation, and employee credentials.
              </p>
            </div>

            <form onSubmit={handleInviteUser} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1.25rem', alignItems: 'flex-end' }}>
              {/* 1. Organization: SLT vs Mobitel */}
              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, color: '#1e293b', marginBottom: '0.35rem' }}>
                  Organization *
                </label>
                <div style={{ display: 'flex', gap: '0.4rem' }}>
                  <button
                    type="button"
                    onClick={() => {
                      setInviteCompany('SLT');
                      setInviteSection(sltSections[0]);
                    }}
                    style={{
                      flex: 1, padding: '0.65rem 0.4rem', fontSize: '0.85rem', fontWeight: 700,
                      borderRadius: '0.65rem', cursor: 'pointer', transition: 'all 0.15s ease',
                      border: inviteCompany === 'SLT' ? '2px solid #0066FF' : '1px solid #cbd5e1',
                      background: inviteCompany === 'SLT' ? '#eff6ff' : '#ffffff',
                      color: inviteCompany === 'SLT' ? '#0066FF' : '#475569'
                    }}
                  >
                    SLT (Telecom)
                  </button>
                  {!mySegment && <button
                    type="button"
                    onClick={() => {
                      setInviteCompany('Mobitel');
                      setInviteSection('Mobitel SME');
                    }}
                    style={{
                      flex: 1, padding: '0.65rem 0.4rem', fontSize: '0.85rem', fontWeight: 700,
                      borderRadius: '0.65rem', cursor: 'pointer', transition: 'all 0.15s ease',
                      border: inviteCompany === 'Mobitel' ? '2px solid #10b981' : '1px solid #cbd5e1',
                      background: inviteCompany === 'Mobitel' ? '#ecfdf5' : '#ffffff',
                      color: inviteCompany === 'Mobitel' ? '#059669' : '#475569'
                    }}
                  >
                    Mobitel
                  </button>}
                </div>
              </div>

              {/* 2. Section Dropdown (Dynamic based on SLT or Mobitel) */}
              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, color: '#1e293b', marginBottom: '0.35rem' }}>
                  {inviteCompany === 'Mobitel' ? 'Mobitel Section *' : 'SLT Section *'}
                </label>
                <select
                  value={inviteSection}
                  onChange={(e) => setInviteSection(e.target.value)}
                  style={{
                    width: '100%', padding: '0.7rem 0.85rem', fontSize: '0.88rem', fontWeight: 600,
                    border: '1px solid #cbd5e1', borderRadius: '0.65rem', outline: 'none', background: '#ffffff', color: '#0f172a'
                  }}
                >
                  {(inviteCompany === 'Mobitel' ? MOBITEL_SECTIONS : sltSections).map(sec => (
                    <option key={sec} value={sec}>{sec}</option>
                  ))}
                </select>
              </div>

              {/* 3. SME Sub-Section Dropdown (Only shown if SLT and Section is SME) */}
              {inviteCompany === 'SLT' && inviteSection === 'SME' && (
                <div>
                  <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, color: '#1e293b', marginBottom: '0.35rem' }}>
                    SME Sub-Section (19 Areas) *
                  </label>
                  <select
                    value={inviteSubSection}
                    onChange={(e) => setInviteSubSection(e.target.value)}
                    style={{
                      width: '100%', padding: '0.7rem 0.85rem', fontSize: '0.88rem', fontWeight: 600,
                      border: '1px solid #cbd5e1', borderRadius: '0.65rem', outline: 'none', background: '#ffffff', color: '#0f172a'
                    }}
                  >
                    {SME_SUB_SECTIONS.map(area => (
                      <option key={area} value={area}>{area}</option>
                    ))}
                  </select>
                </div>
              )}

              {inviteSection !== 'SME' && (
                <div>
                  <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, color: '#1e293b', marginBottom: '0.35rem' }}>
                    Sub-Section *
                  </label>
                  <input
                    type="text"
                    value={inviteOtherSub}
                    maxLength={20}
                    onChange={(e) => setInviteOtherSub(e.target.value.toUpperCase())}
                    placeholder="e.g. KEY"
                    style={{
                      width: '100%', padding: '0.7rem 0.85rem', fontSize: '0.88rem', fontWeight: 600, boxSizing: 'border-box',
                      border: '1px solid #cbd5e1', borderRadius: '0.65rem', outline: 'none', background: '#ffffff', color: '#0f172a'
                    }}
                  />
                </div>
              )}

              {/* 3. Status / Designation */}
              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, color: '#1e293b', marginBottom: '0.35rem' }}>
                  Status / Designation *
                </label>
                <select
                  value={inviteDesignation}
                  onChange={(e) => setInviteDesignation(e.target.value)}
                  style={{
                    width: '100%', padding: '0.7rem 0.85rem', fontSize: '0.88rem', fontWeight: 600,
                    border: '1px solid #cbd5e1', borderRadius: '0.65rem', outline: 'none', background: '#ffffff', color: '#0f172a'
                  }}
                >
                  {designations.map(d => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              </div>

              {/* 4. Full Name of the User */}
              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, color: '#1e293b', marginBottom: '0.35rem' }}>
                  Full Name *
                </label>
                <input
                  type="text"
                  placeholder="e.g. Kamal Perera"
                  value={inviteFullName}
                  onChange={(e) => setInviteFullName(e.target.value)}
                  required
                  style={{
                    width: '100%', padding: '0.7rem 0.85rem', fontSize: '0.88rem',
                    border: '1px solid #cbd5e1', borderRadius: '0.65rem', outline: 'none'
                  }}
                />
              </div>

              {/* 5. Service Number */}
              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, color: '#1e293b', marginBottom: '0.35rem' }}>
                  Service Number *
                </label>
                <input
                  type="text"
                  placeholder="e.g. 020601"
                  value={inviteServiceNumber}
                  onChange={(e) => setInviteServiceNumber(e.target.value)}
                  required
                  style={{
                    width: '100%', padding: '0.7rem 0.85rem', fontSize: '0.88rem',
                    border: '1px solid #cbd5e1', borderRadius: '0.65rem', outline: 'none'
                  }}
                />
              </div>

              {/* 6. Mobile Number */}
              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, color: '#1e293b', marginBottom: '0.35rem' }}>
                  Mobile Number *
                </label>
                <input
                  type="tel"
                  placeholder="e.g. 0712345678"
                  value={inviteMobileNumber}
                  onChange={(e) => setInviteMobileNumber(e.target.value)}
                  required
                  style={{
                    width: '100%', padding: '0.7rem 0.85rem', fontSize: '0.88rem',
                    border: '1px solid #cbd5e1', borderRadius: '0.65rem', outline: 'none'
                  }}
                />
              </div>

              {/* 7. Email */}
              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, color: '#1e293b', marginBottom: '0.35rem' }}>
                  Work Email (@slt.com.lk / @mobitel.lk) *
                </label>
                <div style={{ position: 'relative' }}>
                  <Mail size={16} style={{ position: 'absolute', left: '0.8rem', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
                  <input
                    type="email"
                    placeholder="user@slt.com.lk or user@mobitel.lk"
                    value={inviteEmail}
                    onChange={(e) => {
                      const val = e.target.value;
                      setInviteEmail(val);
                      if (mySegment) return; // their own section only
                      if (val.toLowerCase().includes('@mobitel.lk') && inviteCompany !== 'Mobitel') {
                        setInviteCompany('Mobitel');
                        setInviteSection('Mobitel SME');
                      } else if (val.toLowerCase().includes('@slt.com.lk') && inviteCompany !== 'SLT') {
                        setInviteCompany('SLT');
                        setInviteSection('Enterprise Large');
                      }
                    }}
                    required
                    style={{
                      width: '100%', padding: '0.7rem 0.85rem 0.7rem 2.3rem', fontSize: '0.88rem',
                      border: '1px solid #cbd5e1', borderRadius: '0.65rem', outline: 'none'
                    }}
                  />
                </div>
              </div>

              {/* 8. Access Role */}
              {!mySegment && <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, color: '#1e293b', marginBottom: '0.35rem' }}>
                  Platform Access Role
                </label>
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value)}
                  style={{
                    width: '100%', padding: '0.7rem 0.85rem', fontSize: '0.88rem',
                    border: '1px solid #cbd5e1', borderRadius: '0.65rem', outline: 'none', background: '#ffffff', color: '#0f172a'
                  }}
                >
                  <option value="user">Standard User ({inviteDesignation})</option>
                  <option value="admin">Administrator (Full Access)</option>
                </select>
              </div>}

              {/* Submit Button */}
              <div>
                <button
                  type="submit"
                  disabled={inviteLoading}
                  style={{
                    width: '100%', padding: '0.75rem 1.25rem', fontSize: '0.9rem', fontWeight: 700,
                    color: '#ffffff', background: '#0066FF', border: 'none', borderRadius: '0.65rem',
                    cursor: inviteLoading ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem',
                    boxShadow: '0 4px 12px rgba(0, 102, 255, 0.25)'
                  }}
                >
                  {inviteLoading ? <Loader2 size={16} className="spin" /> : <><Check size={16} /> Add User & Grant Access</>}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Users Table */}
        {showsUserList && <div className="table-responsive" style={{
          background: '#ffffff', borderRadius: '1rem', border: '1px solid #e2e8f0',
          boxShadow: '0 4px 12px rgba(0,0,0,0.03)', overflowX: 'auto', WebkitOverflowScrolling: 'touch'
        }}>
          <table style={{ width: '100%', minWidth: '820px', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.88rem' }}>
            <thead>
              <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569' }}>
                <th style={{ padding: '0.85rem 1.25rem', fontWeight: 700 }}>User / Full Name</th>
                <th style={{ padding: '0.85rem 1.25rem', fontWeight: 700 }}>Work Email</th>
                <th style={{ padding: '0.85rem 1.25rem', fontWeight: 700 }}>Section / Unit</th>
                <th style={{ padding: '0.85rem 1.25rem', fontWeight: 700 }}>Designation</th>
                <th style={{ padding: '0.85rem 1.25rem', fontWeight: 700 }}>Mobile Number</th>
                <th style={{ padding: '0.85rem 1.25rem', fontWeight: 700 }}>Access Status</th>
                <th style={{ padding: '0.85rem 1.25rem', fontWeight: 700, textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {sortedUsers.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ padding: '3rem 1rem', textAlign: 'center', color: '#94a3b8' }}>
                    No user records found matching the current filters.
                  </td>
                </tr>
              ) : (
                sortedUsers.map((u) => {
                  const isApproved = u.status === 'approved';
                  const isPending = u.status === 'pending_approval';
                  const isDeclined = u.status === 'declined';
                  const editable = !mySegment || u.manageable; // a section admin also sees the Chief Officer, read only
                  const isSectionMgr = (u.designation && u.designation.toLowerCase().includes('section')) ||
                                       (u.userType && u.userType.toLowerCase().includes('section'));
                  const displayDesignation = SENIOR_LEVELS[u.designation] ? u.designation : isSectionMgr ? 'Section Manager' : 'Account Manager';
                  const isMobitel = u.company === 'Mobitel' || MOBITEL_SECTIONS.includes(u.section);
                  const isSme = u.section === 'SME' || u.section === 'REBM' || (u.userType && isSmeLabel(u.userType)) || !!u.rebmArea;
                  const displaySection = isSme
                    ? `SME - ${u.subSection || u.rebmArea || ''}`
                    : (u.section || u.department || (isMobitel ? 'Mobitel SME' : 'Enterprise Large'));

                  return (
                    <tr
                      key={u.id || u.email}
                      style={{
                        borderBottom: isPending ? '2px solid #fde68a' : '1px solid #f1f5f9',
                        background: isPending ? '#fffbeb' : '#ffffff',
                        transition: 'background 0.15s'
                      }}
                    >
                      <td style={{ padding: '1rem 1.25rem' }}>
                        <div style={{ fontWeight: 700, color: '#0f172a' }}>{u.name || u.email.split('@')[0]}</div>
                        <div style={{ fontSize: '0.78rem', color: '#64748b', display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.2rem' }}>
                          {u.serviceNumber ? (
                            <span>Service No: <strong>{u.serviceNumber}</strong></span>
                          ) : (
                            <span>Service No: —</span>
                          )}
                        </div>
                      </td>

                      <td style={{ padding: '1rem 1.25rem' }}>
                        <span style={{ fontFamily: 'monospace', fontSize: '0.85rem', color: '#0066FF', fontWeight: 600 }}>
                          {u.email}
                        </span>
                        {u.sectionAdmin && (
                          <div style={{ marginTop: '0.25rem' }}>
                            <span style={{ display: 'inline-block', fontSize: '0.68rem', fontWeight: 800, padding: '0.1rem 0.45rem', borderRadius: '0.35rem', background: '#fef2f2', color: '#b91c1c', textTransform: 'uppercase' }}>
                              {segmentOf(u.section)} admin
                            </span>
                          </div>
                        )}
                        {u.role === 'admin' && (
                          <div style={{ marginTop: '0.25rem' }}>
                            <span style={{
                              display: 'inline-block', fontSize: '0.68rem', fontWeight: 800,
                              padding: '0.1rem 0.45rem', borderRadius: '0.35rem',
                              background: '#ede9fe', color: '#6d28d9', textTransform: 'uppercase', letterSpacing: '0.04em'
                            }}>
                              Admin
                            </span>
                          </div>
                        )}
                      </td>

                      {/* Section / Unit */}
                      <td style={{ padding: '1rem 1.25rem' }}>
                        <span style={{
                          display: 'inline-flex', alignItems: 'center',
                          fontSize: '0.75rem', fontWeight: 700,
                          padding: '0.25rem 0.65rem', borderRadius: '0.4rem',
                          background: isMobitel ? '#ecfdf5' : (isSme ? '#f0fdf4' : '#eff6ff'),
                          color: isMobitel ? '#059669' : (isSme ? '#166534' : '#0066FF'),
                          border: `1px solid ${isMobitel ? '#a7f3d0' : (isSme ? '#bbf7d0' : '#bfdbfe')}`
                        }}>
                          {displaySection}
                        </span>
                        {!isSme && u.subSection && (
                          <span style={{ marginLeft: '0.4rem', fontSize: '0.75rem', fontWeight: 700, color: '#475569' }}>· {u.subSection}</span>
                        )}
                        {isApproved && (!u.section || !(u.subSection || u.rebmArea)) && (
                          <div style={{ fontSize: '0.7rem', color: '#b45309', fontWeight: 700, marginTop: '0.2rem' }}>Section / sub-section not set</div>
                        )}
                        {isApproved && editable && (
                          <button
                            type="button"
                            onClick={() => setProfileEdit({ user: u, section: ENTERPRISE_SECTIONS.includes(u.section) ? u.section : 'Enterprise Large', subSection: u.subSection || u.rebmArea || '', saving: false })}
                            style={{ display: 'block', marginTop: '0.3rem', padding: 0, background: 'none', border: 'none', color: '#0066FF', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}
                          >
                            Edit section
                          </button>
                        )}
                        {isApproved && editable && u.role !== 'admin' && (
                          <ExtraAccessField userId={u.id} value={u.extraAccess} suggestions={SME_AREAS}
                            sections={allSections}
                            onSave={list => saveExtraAccess(u, list)} />
                        )}
                      </td>

                      {/* Designation */}
                      <td style={{ padding: '1rem 1.25rem' }}>
                        <span style={{
                          display: 'inline-flex', alignItems: 'center',
                          fontSize: '0.75rem', fontWeight: 700,
                          padding: '0.25rem 0.65rem', borderRadius: '0.4rem',
                          background: isSectionMgr ? '#dcfce7' : '#eff6ff',
                          color: isSectionMgr ? '#15803d' : '#1d4ed8',
                          border: `1px solid ${isSectionMgr ? '#86efac' : '#bfdbfe'}`
                        }}>
                          {displayDesignation}
                        </span>
                        {isApproved && editable && (
                          <button
                            type="button"
                            onClick={() => setDesignationEdit({ user: u, designation: displayDesignation, saving: false })}
                            style={{ display: 'block', marginTop: '0.3rem', padding: 0, background: 'none', border: 'none', color: '#0066FF', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}
                          >
                            Edit designation
                          </button>
                        )}
                        {!mySegment && isApproved && u.role !== 'admin' && segmentOf(u.section) && (
                          <label style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', marginTop: '0.45rem', fontSize: '0.72rem', fontWeight: 700, color: '#475569', cursor: 'pointer' }}>
                            <input type="checkbox" checked={!!u.sectionAdmin} onChange={e => saveSectionAdmin(u, e.target.checked)} />
                            {segmentOf(u.section)} section admin
                          </label>
                        )}
                        {isApproved && editable && levelOf(u) < SENIOR_LEVELS['Chief Officer'] && u.role !== 'admin' && (
                          <div style={{ marginTop: '0.55rem', fontSize: '0.72rem', color: '#475569', minWidth: 170 }}>
                            <div style={{ fontWeight: 700 }}>Reports to</div>
                            <select
                              value={u.managerId || ''}
                              disabled={managerSaving === u.id}
                              onChange={e => saveManager(u, e.target.value)}
                              title={levelOf(u) === 0 ? 'Their Manager, printed as the Secondary Contact of their proposals' : 'The person above them: they can view this user\'s proposals and the ones below'}
                              style={{ marginTop: '0.2rem', width: '100%', maxWidth: 200, padding: '0.3rem', border: '1px solid #cbd5e1', borderRadius: '0.4rem', fontSize: '0.75rem', background: '#fff' }}
                            >
                              <option value="">{levelOf(u) > 0 ? 'Not set' : u.manager && u.manager.auto ? `Automatic: ${u.manager.name}` : 'Automatic: none found'}</option>
                              {bossesFor(u).filter(m => m.id !== u.id).map(m => (
                                <option key={m.id} value={m.id}>{m.name || m.email}{SENIOR_LEVELS[m.designation] ? ` - ${m.designation}` : ''}{m.subSection || m.rebmArea ? ` (${m.section === 'SME' ? 'SME - ' : ''}${m.subSection || m.rebmArea})` : ''}</option>
                              ))}
                              {levelOf(u) === 0 && <option value="none">No section manager</option>}
                            </select>
                            {levelOf(u) === 0 && !u.manager && u.managerId !== 'none' && (
                              <div style={{ color: '#b45309', fontWeight: 700, marginTop: '0.2rem' }}>Not set: the Secondary Contact prints empty</div>
                            )}
                          </div>
                        )}
                      </td>

                      <td style={{ padding: '1rem 1.25rem', color: '#334155', fontSize: '0.85rem' }}>
                        {u.mobileNumber || '—'}
                      </td>

                      <td style={{ padding: '1rem 1.25rem' }}>
                        <span style={{
                          display: 'inline-flex', alignItems: 'center', gap: '0.35rem',
                          padding: '0.25rem 0.75rem', borderRadius: '1rem', fontSize: '0.78rem', fontWeight: 700,
                          background: isApproved ? '#dcfce7' : isPending ? '#fef3c7' : '#fee2e2',
                          color: isApproved ? '#166534' : isPending ? '#92400e' : '#991b1b'
                        }}>
                          {isApproved && <CheckCircle size={13} />}
                          {isPending && <Clock size={13} />}
                          {isDeclined && <XCircle size={13} />}
                          {isApproved ? 'Authorized' : isPending ? 'Pending Approval' : 'Declined'}
                        </span>
                      </td>

                      <td style={{ padding: '1rem 1.25rem', textAlign: 'right' }}>
                        {!editable ? (
                          <span style={{ fontSize: '0.78rem', color: '#94a3b8' }}>View only</span>
                        ) : isPending ? (
                          <div style={{ display: 'inline-flex', gap: '0.5rem' }}>
                            <button
                              onClick={() => handleUserAction(u.id, 'approve')}
                              disabled={actionLoading}
                              title="Approve user"
                              style={{
                                padding: '0.45rem 0.85rem', borderRadius: '0.5rem', border: 'none',
                                background: '#10b981', color: '#ffffff', fontWeight: 700, fontSize: '0.78rem', cursor: 'pointer',
                                display: 'inline-flex', alignItems: 'center', gap: '0.3rem'
                              }}
                            >
                              <Check size={14} /> Approve
                            </button>
                            <button
                              onClick={() => handleUserAction(u.id, 'decline')}
                              disabled={actionLoading}
                              title="Decline request"
                              style={{
                                padding: '0.45rem 0.85rem', borderRadius: '0.5rem', border: 'none',
                                background: '#ef4444', color: '#ffffff', fontWeight: 700, fontSize: '0.78rem', cursor: 'pointer',
                                display: 'inline-flex', alignItems: 'center', gap: '0.3rem'
                              }}
                            >
                              <X size={14} /> Decline
                            </button>
                            <button
                              onClick={() => {
                                if (window.confirm(`Permanently remove ${u.name || u.email}?`)) {
                                  handleUserAction(u.id, 'delete');
                                }
                              }}
                              disabled={actionLoading}
                              title="Delete permanently"
                              style={{
                                padding: '0.45rem 0.65rem', borderRadius: '0.5rem', border: '1px solid #cbd5e1',
                                background: '#f8fafc', color: '#64748b', fontWeight: 700, fontSize: '0.78rem', cursor: 'pointer',
                                display: 'inline-flex', alignItems: 'center'
                              }}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        ) : isApproved && u.role !== 'admin' ? (
                          <div style={{ display: 'inline-flex', gap: '0.35rem' }}>
                            <button
                              onClick={() => handleUserAction(u.id, 'revoke')}
                              disabled={actionLoading}
                              title="Revoke access"
                              style={{
                                padding: '0.45rem 0.75rem', borderRadius: '0.5rem', border: '1px solid #fecaca',
                                background: '#fff1f2', color: '#dc2626', fontWeight: 600, fontSize: '0.78rem', cursor: 'pointer',
                                display: 'inline-flex', alignItems: 'center', gap: '0.3rem'
                              }}
                            >
                              <Trash2 size={13} /> Revoke Access
                            </button>
                          </div>
                        ) : isDeclined ? (
                          <div style={{ display: 'inline-flex', gap: '0.35rem' }}>
                            <button
                              onClick={() => handleUserAction(u.id, 'approve')}
                              disabled={actionLoading}
                              title="Re-authorize user"
                              style={{
                                padding: '0.45rem 0.75rem', borderRadius: '0.5rem', border: '1px solid #bfdbfe',
                                background: '#eff6ff', color: '#0066FF', fontWeight: 600, fontSize: '0.78rem', cursor: 'pointer',
                                display: 'inline-flex', alignItems: 'center', gap: '0.3rem'
                              }}
                            >
                              <Check size={13} /> Re-Authorize
                            </button>
                            <button
                              onClick={() => {
                                if (window.confirm(`Permanently remove record for ${u.name || u.email}?`)) {
                                  handleUserAction(u.id, 'delete');
                                }
                              }}
                              disabled={actionLoading}
                              title="Delete permanently"
                              style={{
                                padding: '0.45rem 0.65rem', borderRadius: '0.5rem', border: '1px solid #cbd5e1',
                                background: '#f8fafc', color: '#64748b', fontWeight: 700, fontSize: '0.78rem', cursor: 'pointer',
                                display: 'inline-flex', alignItems: 'center'
                              }}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        ) : (
                          <span style={{ fontSize: '0.78rem', color: '#94a3b8' }}>Master Admin</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>}
      </div>
    </div>
  );
};

export default AdminPortal;
