// Who sees the Generated Proposals archive (its tab, the "Search Generated Proposals" button, status updates): admins and Section
// Managers only. Account Managers only generate proposals. The server decides it (POST /api/auth/verify-access -> canSeeProposals,
// stored by ProtectedRoute) and refuses the archive calls itself; this only keeps the UI in step with it.
export const ARCHIVE_KEY = 'canSeeProposals';

export const canSeeProposals = () => localStorage.getItem('userRole') === 'admin' || localStorage.getItem(ARCHIVE_KEY) === '1';
