// Who sees the Generated Proposals archive (its tab, the "Search Generated Proposals" button, status updates): admins and Section
// Managers only. Account Managers only generate proposals. The server decides it (POST /api/auth/verify-access -> canSeeProposals,
// stored by ProtectedRoute) and refuses the archive calls itself; this only keeps the UI in step with it.
export const ARCHIVE_KEY = 'canSeeProposals';

// Admins only (the Analytics tab, the report export): the same rule as ProposalHub and the backend's requireAdmin. The server checks again.
const ADMIN_EMAILS = ['dineshpi@slt.com.lk', '020601@intranet.slt.com.lk', 'lahirus@slt.com.lk'];
export const isProposalAdmin = () => localStorage.getItem('userRole') === 'admin' || ADMIN_EMAILS.includes((localStorage.getItem('userEmail') || '').toLowerCase().trim());

export const canSeeProposals = () => localStorage.getItem('userRole') === 'admin' || localStorage.getItem(ARCHIVE_KEY) === '1';
