// Admins only (the Analytics tab, the report export): the same rule as ProposalHub and the backend's requireAdmin. The server checks again.
const ADMIN_EMAILS = ['dineshpi@slt.com.lk', '020601@intranet.slt.com.lk', 'lahirus@slt.com.lk'];
export const isProposalAdmin = () => localStorage.getItem('userRole') === 'admin' || ADMIN_EMAILS.includes((localStorage.getItem('userEmail') || '').toLowerCase().trim());
