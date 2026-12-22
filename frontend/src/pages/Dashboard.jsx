import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Search, LogOut, Users, Briefcase, FileText, Package, Download, Loader2, AlertCircle, ChevronRight, Mail, Star, ExternalLink, CheckCircle, UploadCloud, X, Database, Trash2, Sparkles, Compass, Filter, ShieldCheck, History, ClipboardList, Menu, Target } from 'lucide-react';
import axios from 'axios';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { WEBHOOK_URLS } from '../config';
import {
  uploadKnowledgeBaseDocument,
  fetchKnowledgeBaseDocuments,
  deleteKnowledgeBaseDocument,
  searchKnowledgeBaseVectors,
  fetchProductRecommendations,
  fetchMeetingPreparation,
  fetchLeadDiscovery,
  fetchFindNewBusinesses,
  searchTargetLeadProducts,
  identifyUploadedTargetLeadProduct,
  startTargetLeadSearch,
  fetchTargetLeadSearchStatus,
  fetchCustomerResearch,
  fetchHelpImproveService,
  fetchAllSearchResults,
  sendResultsEmail,
  saveSearchHistory
} from '../api';
import { DATA_SOURCE_FILTERS, rowHasDataSource } from '../utils/dataSources';
import { getUniqueBusinessBatch } from '../utils/businessResultBatches';
import { formatSriLankanPhoneNumber, normalizeLeadContactNumbers } from '../utils/sriLankanPhoneNumbers';
import ProposalAgent from '../components/ProposalAgent';
import ConfirmModal from '../components/ConfirmModal';


const agents = [
  {
    id: 'lead',
    name: 'Find new businesses',
    icon: Users,
    desc: 'Find newly registered businesses and discover companies across Sri Lanka by industry, location, and size.',
    placeholder: 'e.g. "hotels in kandy", "travel agencies in galle", "Find tech startups in Colombo"',
    color: '#0066FF'
  },
  {
    id: 'newBusinesses',
    name: 'Sunday Observer Registry',
    icon: Sparkles,
    desc: 'Discover newly registered companies from Sunday Observer monthly lists and match with SLT-Mobitel B2B solutions.',
    placeholder: 'e.g. "Find newly registered logistics companies in Colombo" or "List new businesses registered this month"',
    color: '#06b6d4'
  },
  {
    id: 'research',
    name: 'Customer Research',
    icon: Briefcase,
    desc: 'Get company profiles, key decision-makers, employees, and social media presence.',
    placeholder: 'e.g. "Research John Keells Holdings" or "Tell me about Hayleys PLC"',
    color: '#8b5cf6'
  },
  {
    id: 'meeting',
    name: 'Meeting Preparation',
    icon: FileText,
    desc: 'Generate company insights, discussion points, and potential pain points.',
    placeholder: 'e.g. "Prepare me for a meeting with Commercial Bank of Ceylon"',
    color: '#f59e0b'
  },
  {
    id: 'product',
    name: 'Product Recommendations',
    icon: Package,
    desc: 'Identify additional services to offer and product bundling suggestions.',
    placeholder: 'e.g. "Recommend products for a bank with 20 branches needing better connectivity"',
    color: '#10b981'
  },
  {
    id: 'improve',
    name: 'Help Improve Service',
    icon: Star,
    desc: 'Analyze Google and Facebook reviews to suggest service improvements and find employees.',
    placeholder: 'e.g. "Analyze reviews for Dialog Axiata and find employees"',
    color: '#ec4899'
  },
  {
    id: 'proposal',
    name: 'Proposal Generator',
    icon: ClipboardList,
    desc: 'Search a business, pick SLT-Mobitel products and download a ready-to-send customer proposal.',
    placeholder: '',
    color: '#0284c7'
  },
  {
    id: 'targetLeadSearch',
    name: 'Target lead search',
    icon: Target,
    desc: 'Select a product from the knowledge base or upload its product knowledge, then discover and qualify potential customers.',
    placeholder: 'e.g. "VPN", "Internet", "Cloud"',
    color: '#0f766e'
  }
];

const StarRating = ({ rating }) => {
  const numRating = parseFloat(rating);
   if (isNaN(numRating)) {
    return (
      <span style={{ color: 'rgba(255,255,255,0.4)', fontSize: '0.85rem' }}>
        N/A
      </span>
    );
  }
  const stars = [];
  for (let i = 1; i <= 5; i++) {
    if (i <= Math.floor(numRating)) {
      stars.push(<span key={i} style={{ color: '#f59e0b', fontSize: '0.95rem' }}>★</span>);
    } else if (i === Math.ceil(numRating) && numRating % 1 !== 0) {
      stars.push(<span key={i} style={{ color: '#f59e0b', opacity: 0.7, fontSize: '0.95rem' }}>★</span>);
    } else {
      stars.push(<span key={i} style={{ color: 'rgba(255,255,255,0.2)', fontSize: '0.95rem' }}>★</span>);
    }
  }
  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', background: 'rgba(245, 158, 11, 0.08)', padding: '0.2rem 0.6rem', borderRadius: '0.5rem', border: '1px solid rgba(245, 158, 11, 0.2)', whiteSpace: 'nowrap' }}>
      <div style={{ display: 'flex', gap: '1px' }}>{stars}</div>
      <span style={{ fontWeight: 700, color: '#f59e0b', fontSize: '0.85rem' }}>{numRating.toFixed(1)}</span>
      <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 500 }}>(Google Review)</span>
    </div>
  );
};

const SOURCE_COLORS = {
  'Knowledge Base': { bg: '#10b98120', text: '#10b981' },
  'Review Analysis': { bg: '#f59e0b20', text: '#f59e0b' },
  'Both': { bg: '#3b82f620', text: '#3b82f6' }
};

const SourceBadge = ({ source }) => {
  const style = SOURCE_COLORS[source] || SOURCE_COLORS['Knowledge Base'];
  return (
    <span style={{
      padding: '0.2rem 0.65rem',
      borderRadius: '1rem',
      fontSize: '0.75rem',
      fontWeight: 'bold',
      background: style.bg,
      color: style.text,
      whiteSpace: 'nowrap'
    }}>
      {source || 'Knowledge Base'}
    </span>
  );
};

const PRIORITY_COLORS = {
  High: { bg: '#ef444420', text: '#ef4444' },
  Medium: { bg: '#f59e0b20', text: '#f59e0b' },
  Low: { bg: '#6b728020', text: '#9ca3af' }
};

const PriorityBadge = ({ priority }) => {
  const style = PRIORITY_COLORS[priority] || PRIORITY_COLORS['Low'];
  return (
    <span style={{
      padding: '0.25rem 0.75rem',
      borderRadius: '1rem',
      fontSize: '0.8rem',
      fontWeight: '700',
      background: style.bg,
      color: style.text
    }}>
      {priority}
    </span>
  );
};

const KNOWN_LABELS = [
  'Why Recommended',
  'Key Features from Knowledge Base',
  'Key Features',
  'Core Features',
  'Sales Pitch Question',
  'Expected ROI & Value',
  'Expected ROI',
  'Expected Value',
  'Problem Solved',
  'Business Problem Solved',
  'Potential Pain Points',
  'Key People to Meet',
  'Employees Found',
  'Current Technology',
  'Recent Developments',
  'Social Media Presence',
  'Company Insights',
  'Discussion Points & SLT-Mobitel Product Pitch',
  'Discussion Points & Mobitel Product Pitch',
  'Objection Handling',
  'Competitor Analysis',
  'Service Improvement Recommendations',
  'Key Complaints',
  'Overall Sentiment'
];

/**
 * Translates technical error messages (n8n, Axios 500, timeouts, etc.) into clean, practical, friendly messages.
 */
function formatUserFriendlyError(rawError, promptText = '') {
  if (!rawError) {
    return "We couldn't retrieve results right now. Please click Search again or refine your keywords.";
  }
  const str = String(rawError).toLowerCase();

  // 1. Timeouts & long-running web scraping
  if (str.includes('timeout') || str.includes('524') || str.includes('econnaborted') || str.includes('exceeded') || str.includes('ms')) {
    return "This search is taking a little longer than usual while scanning live business directories. Please wait a moment and click Search again.";
  }

  // 2. Server & Webhook errors (500, n8n, internal server error)
  if (str.includes('500') || str.includes('webhook') || str.includes('n8n') || str.includes('request failed') || str.includes('internal server') || str.includes('status code')) {
    if (promptText && promptText.trim().length > 0) {
      return `We couldn't retrieve results for "${promptText.trim()}" right now. Please click Search again or try slightly different keywords (e.g. "hotels in Kandy Sri Lanka").`;
    }
    return "We couldn't retrieve results for this query right now. Please click Search again or try slightly different keywords.";
  }

  // 3. Rate limiting / Quotas
  if (str.includes('429') || str.includes('rate limit') || str.includes('busy') || str.includes('too many requests')) {
    return "The search service is temporarily busy handling requests. Please wait a few moments and try again.";
  }

  // 4. Network / Connection errors
  if (str.includes('network') || str.includes('connection') || str.includes('econnrefused') || str.includes('enotfound') || str.includes('offline') || str.includes('failed to fetch')) {
    return "Unable to connect to the search service right now. Please check your internet connection and try again.";
  }

  // 5. If it's already a clean human-readable sentence without technical code words
  if (
    !str.includes('error') &&
    !str.includes('exception') &&
    !str.includes('axios') &&
    !str.includes('object') &&
    !str.includes('undefined') &&
    !str.includes('null') &&
    !str.includes('{') &&
    !str.includes('}') &&
    str.length > 25
  ) {
    return rawError;
  }

  if (promptText && promptText.trim().length > 0) {
    return `We couldn't retrieve results for "${promptText.trim()}" right now. Please click Search again or try slightly different keywords (e.g. "hotels in Kandy Sri Lanka").`;
  }

  return "Something went wrong while retrieving your search results. Please click Search again or try slightly different keywords.";
}

const renderFormattedText = (rawText, accentColor = '#0066FF') => {
  if (typeof rawText !== 'string') return rawText;

  // Ensure accentColor is dark enough to read with high contrast against white backgrounds
  const contrastColor = (accentColor === '#ffffff' || !accentColor) ? '#0066FF' : (accentColor === '#f59e0b' ? '#d97706' : accentColor);

  const lines = rawText
    .split(/(?:\r?\n|(?=\d+\.\s+\*\*))/g)
    .filter(Boolean)
    .filter(line => /[a-zA-Z0-9]/.test(line.trim())); // drop stray separator-only lines (---, ___, ***, —, •, etc.)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
      {lines.map((lineText, lineIdx) => {
        const trimmed = lineText.trim();
        const isNewProduct = /^\d+\.\s+\*\*/.test(trimmed);

        const renderLineContent = (str) => {
          // Detect a leading "Label:" as plain text (no ** needed) and force it bold dark slate (#0f172a)
          const labelMatch = KNOWN_LABELS
            .map(label => ({ label, re: new RegExp(`^(${label}:?)\\s*`, 'i') }))
            .find(({ re }) => re.test(str));

          let prefix = null;
          let rest = str;
          if (labelMatch) {
            const m = str.match(labelMatch.re);
            prefix = m[1];
            rest = str.slice(m[0].length);
          }

          const parts = rest.split(/(\*\*[^*]+\*\*)/g);
          const renderedRest = parts.map((part, pIdx) => {
            if (part.startsWith('**') && part.endsWith('**')) {
              const boldContent = part.slice(2, -2);
              const isSubLabel = boldContent.trim().endsWith(':') || KNOWN_LABELS.some(l => boldContent.toLowerCase().includes(l.toLowerCase()));
              return (
                <strong
                  key={pIdx}
                  style={{
                    color: isSubLabel ? '#0f172a' : contrastColor,
                    fontWeight: 700,
                    marginRight: '0.2rem'
                  }}
                >
                  {boldContent}
                </strong>
              );
            }

            const urlRegex = /((?:https?:\/\/|www\.|linkedin\.com|facebook\.com)[^\s]+)/g;
            const urlParts = part.split(urlRegex);
            return urlParts.map((subPart, uIdx) => {
              if (subPart.match(urlRegex)) {
                let href = subPart;
                let suffix = '';
                if (href.endsWith(')') && !href.includes('(')) {
                  suffix = ')';
                  href = href.slice(0, -1);
                } else if (href.endsWith('.') || href.endsWith(',')) {
                  suffix = href.slice(-1);
                  href = href.slice(0, -1);
                }
                let displayHref = href;
                if (!href.startsWith('http')) href = 'https://' + href;
                return (
                  <React.Fragment key={uIdx}>
                    <a href={href} target="_blank" rel="noopener noreferrer" style={{ color: '#0066FF', textDecoration: 'underline', fontWeight: 600 }}>
                      {displayHref}
                    </a>
                    {suffix}
                  </React.Fragment>
                );
              }
              return <span key={uIdx} style={{ color: '#334155' }}>{subPart}</span>;
            });
          });

          return (
            <>
              {prefix && <strong style={{ color: '#0f172a', fontWeight: 700 }}>{prefix} </strong>}
              {renderedRest}
            </>
          );
        };

        return (
          <React.Fragment key={lineIdx}>
            {isNewProduct && lineIdx > 0 && (
              <hr
                style={{
                  border: 'none',
                  borderTop: '1px solid #e2e8f0',
                  margin: '0.5rem 0'
                }}
              />
            )}
            <div style={{ lineHeight: '1.6' }}>
              {renderLineContent(trimmed)}
            </div>
          </React.Fragment>
        );
      })}
    </div>
  );
};

const renderTextWithLinks = (text, accentColor) => renderFormattedText(text, accentColor);

const FAILURE_PHRASES = [
  'no verified',
  'not found via available search',
  'usage-limit error',
  'search tool calls failed',
  'could not be produced',
  'could not be compiled',
  'could not be identified'
];

const isLikelyFailedResult = (resultsArray) => {
  if (!resultsArray || resultsArray.length === 0) return false;
  const textFields = resultsArray.map(row => {
    const values = Object.values(row).filter(v => typeof v === 'string');
    return values.join(' ').toLowerCase();
  });
  const failedCount = textFields.filter(text =>
    FAILURE_PHRASES.some(phrase => text.includes(phrase))
  ).length;
  return failedCount >= Math.ceil(resultsArray.length / 2);
};

const Dashboard = () => {
  const [activeAgent, setActiveAgent] = useState(agents[0]);
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState(null);
  const [error, setError] = useState(null);
  const [emailSending, setEmailSending] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [targetLeadProducts, setTargetLeadProducts] = useState([]);
  const [selectedTargetLeadProduct, setSelectedTargetLeadProduct] = useState(null);
  const [targetProductDocumentId, setTargetProductDocumentId] = useState(null);
  const [targetProductUploading, setTargetProductUploading] = useState(false);
  const [targetProductUploadProgress, setTargetProductUploadProgress] = useState(0);

  const [showKBModal, setShowKBModal] = useState(false);
  const [kbDocuments, setKbDocuments] = useState([]);
  const [loadingDocs, setLoadingDocs] = useState(false);
  const [selectedFile, setSelectedFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);

  const loadKbDocuments = async () => {
    setLoadingDocs(true);
    try {
      const data = await fetchKnowledgeBaseDocuments();
      if (data && data.documents) {
        setKbDocuments(data.documents);
      }
    } catch (err) {
      console.warn("Could not fetch local knowledge base documents:", err.message);
    } finally {
      setLoadingDocs(false);
    }
  };

  useEffect(() => {
    if (showKBModal) {
      loadKbDocuments();
    }
  }, [showKBModal]);

  const handleFileUpload = async () => {
    if (!selectedFile) return;
    setUploading(true);
    setUploadProgress(0);
    try {
      await uploadKnowledgeBaseDocument(selectedFile, (progress) => {
        setUploadProgress(progress);
      });
      showToast(`Successfully uploaded "${selectedFile.name}" to server!`, 'success');
      setSelectedFile(null);
      loadKbDocuments();
    } catch (err) {
      console.error("Server upload error:", err);
      const errMsg = err.response?.data?.error || (typeof err.response?.data === 'string' ? err.response.data.replace(/<[^>]+>/g, '').trim() : null) || err.message || 'Failed to upload document to server.';
      showToast(errMsg, 'error');
    } finally {
      setUploading(false);
    }
  };

  const [confirmModal, setConfirmModal] = useState({
    isOpen: false,
    title: '',
    message: '',
    confirmText: 'Confirm',
    cancelText: 'Cancel',
    variant: 'danger',
    icon: null,
    onConfirm: () => {}
  });

  const handleDeleteDoc = (id, name) => {
    setConfirmModal({
      isOpen: true,
      title: 'Remove Knowledge Base Document?',
      message: `Are you sure you want to remove "${name}"? It will be deleted from the system and will no longer be used for AI research and proposal generation.`,
      confirmText: 'Yes, Delete Document',
      cancelText: 'Cancel',
      variant: 'danger',
      icon: <Trash2 size={24} color="#ef4444" />,
      onConfirm: async () => {
        setConfirmModal(prev => ({ ...prev, isOpen: false }));
        try {
          await deleteKnowledgeBaseDocument(id);
          showToast(`Deleted "${name}" from server`, 'success');
          loadKbDocuments();
        } catch (err) {
          showToast(err.response?.data?.error || err.message || 'Failed to delete document', 'error');
        }
      }
    });
  };

  const [toast, setToast] = useState(null);
  const [scoreFilter, setScoreFilter] = useState('all');
  const [dataSourceFilter, setDataSourceFilter] = useState('all');
  const [tableSearch, setTableSearch] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const userEmail = (localStorage.getItem('userEmail') || '').toLowerCase().trim();
  const [proposalUser, setProposalUser] = useState(null);
  const isAdmin =
    localStorage.getItem('userRole') === 'admin' ||
    userEmail === 'dineshpi@slt.com.lk' ||
    userEmail === '020601@intranet.slt.com.lk' ||
    userEmail === 'lahirus@slt.com.lk';

  const [adminPendingCount, setAdminPendingCount] = useState(0);

  useEffect(() => {
    if (!isAdmin || !userEmail) return;
    const checkPending = async () => {
      try {
        const res = await axios.get(`/api/admin/users?requesterEmail=${encodeURIComponent(userEmail)}`, {
          headers: { 'x-user-email': userEmail }
        });
        if (res.data?.success && Array.isArray(res.data?.users)) {
          const pending = res.data.users.filter(u => u.status === 'pending_approval');
          setAdminPendingCount(pending.length);
        }
      } catch (err) {
        // Silently catch
      }
    };
    checkPending();
    const interval = setInterval(checkPending, 20000);
    return () => clearInterval(interval);
  }, [isAdmin, userEmail]);

  useEffect(() => {
    if (activeAgent.id !== 'proposal' || proposalUser || !userEmail) return;
    axios.post('/api/auth/verify-access', { email: userEmail })
      .then(res => {
        const u = (res.data && res.data.approved && res.data.user) || {};
        const clean = v => String(v || '').trim();
        setProposalUser({
          name: clean(u.name) || localStorage.getItem('userName') || '',
          email: clean(u.email) || userEmail,
          designation: clean(u.designation),
          phone: clean(u.mobileNumber),
          division: clean(u.department) || clean(u.rebmArea),
        });
      })
      .catch(() => { /* keeps name + email from the login; the backend still fills the rest from the account */ });
  }, [activeAgent.id, proposalUser, userEmail]);

  // Handle re-run or load from Search History page
  useEffect(() => {
    if (location.state?.reRunPrompt) {
      setPrompt(location.state.reRunPrompt);
      setTargetProductDocumentId(null);
      if (location.state.reRunAgentId) {
        const matchingAgent = agents.find(a => a.id === location.state.reRunAgentId);
        if (matchingAgent) setActiveAgent(matchingAgent);
      }
      if (location.state.cachedResults && Array.isArray(location.state.cachedResults)) {
        const cachedResults = ['lead', 'newBusinesses'].includes(location.state.reRunAgentId)
          ? normalizeLeadContactNumbers(location.state.cachedResults)
          : location.state.cachedResults;
        setResults(cachedResults);
        setDataSourceFilter('all');
        showToast('Loaded saved results from search history!', 'info');
      }
    }
  }, [location.state]);

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  };

  const handleLogoClick = (e) => {
    if (e && e.preventDefault) e.preventDefault();
    setActiveAgent(agents[0]);
    setResults(null);
    setError(null);
    setPrompt('');
    setTableSearch('');
    setScoreFilter('all');
    setDataSourceFilter('all');
    setTargetProductDocumentId(null);
    setMobileMenuOpen(false);
    navigate('/');
  };

  const handleLogout = () => {
    localStorage.removeItem('userEmail');
    localStorage.removeItem('userName');
    localStorage.removeItem('userRole');
    localStorage.removeItem('insightHub_adminAuth');
    localStorage.removeItem('msalUser');
    navigate('/login');
  };

  const handleTargetProductUpload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setTargetLeadProducts([]);
    setSelectedTargetLeadProduct(null);
    setTargetProductDocumentId(null);
    setTargetProductUploading(true);
    setTargetProductUploadProgress(0);
    setError(null);
    try {
      const uploadData = await uploadKnowledgeBaseDocument(file, setTargetProductUploadProgress);
      const documentId = uploadData?.document?.id;
      if (!documentId) {
        throw new Error('The uploaded product document was not assigned an ID.');
      }
      setTargetProductDocumentId(documentId);
      showToast(`Uploaded "${file.name}" to the product knowledge base.`, 'success');

      setTargetProductUploading(false);
      setLoading(true);
      const identifiedProduct = await identifyUploadedTargetLeadProduct(documentId);
      if (identifiedProduct?.success !== true ||
        typeof identifiedProduct.productName !== 'string' ||
        !identifiedProduct.productName.trim() ||
        typeof identifiedProduct.productId !== 'string' ||
        !identifiedProduct.productId.trim()) {
        throw new Error(identifiedProduct?.error || 'Could not identify a product name from the uploaded PDF.');
      }

      showToast(`Identified "${identifiedProduct.productName}" in the PDF. Finding potential customers...`, 'success');
      await handleTargetLeadProductSelect({
        productId: identifiedProduct.productId,
        name: identifiedProduct.productName,
        documentId
      });
    } catch (err) {
      console.error('[Target Lead Product Upload Error]', err);
      const message = err.response?.data?.error || err.message || 'Product knowledge upload failed.';
      setError(message);
      showToast(message, 'error');
    } finally {
      setTargetProductUploading(false);
      setLoading(false);
    }
  };

  const handleTargetLeadProductSelect = async (product) => {
    if (!product?.productId || !product?.name) {
      setError('The selected product is missing its product ID or name. Search for it again.');
      return;
    }

    setSelectedTargetLeadProduct(product);
    setLoading(true);
    setResults(null);
    setError(null);
    setScoreFilter('all');
    setDataSourceFilter('all');
    setTableSearch('');

    let jobStarted = false;
    let workflowFailed = false;
    let jobUnavailable = false;
    try {
      const startedJob = await startTargetLeadSearch({
        productId: product.productId,
        productName: product.name,
        documentId: product.documentId
      });
      if (startedJob?.success === false || !startedJob?.jobId) {
        throw new Error(startedJob?.error || 'Target lead search could not be started.');
      }
      jobStarted = true;

      const deadline = Date.now() + 5 * 60 * 1000;
      const waitForNextPoll = () => new Promise(resolve => {
        const remainingMs = Math.max(0, deadline - Date.now());
        setTimeout(resolve, Math.min(5000, remainingMs));
      });
      let responseData = null;
      while (Date.now() < deadline) {
        let statusData;
        try {
          const remainingMs = deadline - Date.now();
          statusData = await fetchTargetLeadSearchStatus(
            startedJob.jobId,
            Math.min(30000, remainingMs)
          );
        } catch (pollError) {
          const status = pollError.response?.status;
          if ([400, 401, 403, 404, 410].includes(status)) {
            jobUnavailable = true;
            throw pollError;
          }
          console.warn('[Target Lead Status Poll Warning]', pollError.message);
          await waitForNextPoll();
          continue;
        }
        if (statusData.status === 'completed') {
          responseData = statusData;
          break;
        }
        if (statusData.status === 'failed' || statusData.success === false) {
          workflowFailed = true;
          throw new Error(statusData.error || 'Target lead search failed.');
        }
        await waitForNextPoll();
      }
      if (!responseData) {
        throw new Error('The target lead search did not complete within 5 minutes. Check the n8n execution before retrying.');
      }
      if (!Array.isArray(responseData.results)) {
        workflowFailed = true;
        throw new Error('Target lead search returned an invalid results list.');
      }

      const finalItems = normalizeLeadContactNumbers(responseData.results);
      setResults(finalItems);
      if (finalItems.length > 0) {
        saveSearchHistory({
          userEmail: userEmail || 'guest',
          agentId: activeAgent.id,
          agentName: activeAgent.name,
          prompt: product.name,
          results: finalItems
        }).catch(err => console.warn('[Auto-Save History Warning]', err.message));
      }
    } catch (err) {
      console.error('[Target Lead Search Error]', err);
      const rawError = err.response?.data?.error || err.response?.data?.message || err.message || '';
      if (!jobStarted) {
        setError('The target lead search was not acknowledged. Confirm the latest backend and n8n workflow are deployed. Check the n8n execution before retrying in case the job started; accepted searches usually finish in a few minutes.');
      } else if (jobUnavailable) {
        setError('The search was accepted, but its job status is no longer available. Check the n8n execution before retrying.');
      } else if (/5 minutes/i.test(rawError)) {
        setError('The search did not return results within 5 minutes. Check the n8n execution before retrying.');
      } else if (workflowFailed) {
        setError(/timed?\s*out|timeout/i.test(rawError)
          ? 'The target lead workflow reported a timeout while checking live sources. Check the n8n execution details before retrying.'
          : formatUserFriendlyError(rawError, product.name));
      } else {
        setError('The search was accepted and is still processing. Results usually appear within a few minutes; keep this page open while it checks for completion.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSearch = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (!prompt.trim()) return;

    setLoading(true);
    setResults(null);
    setError(null);
    setScoreFilter('all');
    setDataSourceFilter('all');
    setTableSearch('');

    try {
      console.log(`[InsightHub Gateway] Requesting live n8n AI Agent for "${activeAgent.name}" with prompt: "${prompt}"`);

      let responseData = null;

      if (activeAgent.id === 'targetLeadSearch') {
        setSelectedTargetLeadProduct(null);
        setTargetLeadProducts([]);
        responseData = await searchTargetLeadProducts(prompt.trim(), targetProductDocumentId);
        if (responseData?.success === false) {
          throw new Error(responseData.error || 'Product search failed.');
        }
        const products = Array.isArray(responseData?.products) ? responseData.products : [];
        setTargetLeadProducts(products);
        if (products.length === 0) {
          setError(`No products matched "${prompt.trim()}". Upload a product knowledge file or try another search.`);
        }
        return;
      } else if (activeAgent.id === 'lead') {
        responseData = await fetchLeadDiscovery(prompt);
      } else if (activeAgent.id === 'newBusinesses') {
        responseData = await fetchFindNewBusinesses(prompt);
      } else if (activeAgent.id === 'research') {
        responseData = await fetchCustomerResearch(prompt);
      } else if (activeAgent.id === 'product') {
        responseData = await fetchProductRecommendations(prompt);
      } else if (activeAgent.id === 'meeting') {
        responseData = await fetchMeetingPreparation(prompt);
      } else if (activeAgent.id === 'improve') {
        responseData = await fetchHelpImproveService(prompt);
      }

      const rawFinalItems = (responseData && responseData.results && Array.isArray(responseData.results))
        ? responseData.results
        : Array.isArray(responseData)
        ? responseData
        : [];
      const finalItems = ['lead', 'newBusinesses'].includes(activeAgent.id)
        ? normalizeLeadContactNumbers(rawFinalItems)
        : rawFinalItems;

      setResults(finalItems);

      // Auto-save search session to server-backed Search History
      if (finalItems.length > 0) {
        saveSearchHistory({
          userEmail: userEmail || 'guest',
          agentId: activeAgent.id,
          agentName: activeAgent.name,
          prompt: prompt,
          results: finalItems
        }).catch(err => console.warn('[Auto-Save History Warning]', err.message));
      }
    } catch (err) {
      console.error('[Dashboard Search Error]', err);
      const rawError = err.response?.data?.error || err.response?.data?.message || err.message || '';
      setError(formatUserFriendlyError(rawError, prompt));
    } finally {
      setLoading(false);
    }
  };

  const handleLoadMore = async () => {
    if (!prompt || loadingMore || !results) return;
    if (activeAgent.id !== 'lead') return;
    setLoadingMore(true);

    try {
      const existingNames = results
        .map(r => r['Company Name'] || '')
        .filter(Boolean)
        .join('\n- ');
      const morePrompt = [
        `Original search request: ${prompt}`,
        `Continuation: Find 10 additional distinct businesses that match the original request. The current result set contains ${results.length} businesses.`,
        'Treat the exclusion list below as businesses returned in previous batches. Do not include them again, including alternate spellings or legal-name variants. Keep deduplicating overlaps between sources within this batch as usual.',
        'If your first search queries mainly return excluded businesses, refine the search with alternative query terms, nearby relevant areas, or additional result pages. Return only verified new businesses in the usual JSON format; do not invent results.',
        existingNames ? `Previously returned businesses to exclude:\n- ${existingNames}` : ''
      ].filter(Boolean).join('\n\n');

      console.log(`[InsightHub Gateway] Loading more results for "${activeAgent.name}" with prompt: "${morePrompt}"`);

      const responseData = await fetchLeadDiscovery(morePrompt);
      if (responseData?.success === false) {
        throw new Error(responseData.error || 'The business search could not load another batch.');
      }

      const newItems = Array.isArray(responseData?.results)
        ? responseData.results
        : Array.isArray(responseData)
        ? responseData
        : [];
      const itemsToAdd = getUniqueBusinessBatch(results, newItems, 10);

      if (itemsToAdd.length > 0) {
        const updatedResults = [...results, ...itemsToAdd];
        setResults(updatedResults);
        showToast(`Loaded ${itemsToAdd.length} more results! (${updatedResults.length} total)`, 'success');

        // Update saved search in server history with expanded batch
        saveSearchHistory({
          userEmail: userEmail || 'guest',
          agentId: activeAgent.id,
          agentName: activeAgent.name,
          prompt: prompt,
          results: updatedResults
        }).catch(err => console.warn('[Auto-Save History Warning]', err.message));
      } else {
        showToast('No new businesses were found in this batch. Try again or broaden your search.', 'info');
      }
    } catch (err) {
      console.error('[Load More Error]', err);
      showToast(formatUserFriendlyError(err.response?.data?.error || err.message, prompt), 'error');
    } finally {
      setLoadingMore(false);
    }
  };


  const handleEmailResults = async () => {
    if (!results || !userEmail) return;
    setEmailSending(true);
    try {
      await sendResultsEmail({
        email: userEmail,
        subject: `InsightHub - ${activeAgent.name} Results`,
        agentName: activeAgent.name,
        results: results
      });
      showToast(`Results emailed successfully to ${userEmail}!`, 'success');
    } catch (err) {
      console.error('Email error:', err);
      const errMsg = err.response?.data?.error || err.message || 'Failed to send email. Check n8n SMTP settings.';
      showToast(errMsg, 'error');
    } finally {
      setEmailSending(false);
    }
  };

  const handleCompanyClick = (row) => {
    localStorage.setItem('selectedBusiness', JSON.stringify(row));
    const companyName = encodeURIComponent(row['Company Name']);
    window.open(`/business/${companyName}`, '_blank');
  };

  const exportToExcel = () => {
    if (!results) return;
    const worksheet = XLSX.utils.json_to_sheet(results);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, activeAgent.name.substring(0, 31));
    XLSX.writeFile(workbook, `SLT_Mobitel_${activeAgent.id}_results.xlsx`);
  };

  const exportToPDF = () => {
    if (!results || results.length === 0) return;
    const doc = new jsPDF({ orientation: 'landscape' });

    doc.setFontSize(18);
    doc.setTextColor(59, 130, 246);
    doc.text('InsightHub - SLT-Mobitel Sales Intelligence', 14, 15);
    doc.setFontSize(14);
    doc.setTextColor(0, 0, 0);
    doc.text(`${activeAgent.name} Report`, 14, 25);
    doc.setFontSize(10);
    doc.setTextColor(100, 100, 100);
    doc.text(`Generated: ${new Date().toLocaleString()}`, 14, 32);

    const tableColumn = Object.keys(results[0]);
    const tableRows = results.map(row => tableColumn.map(col => String(row[col] || '')));

    autoTable(doc, {
      head: [tableColumn],
      body: tableRows,
      startY: 38,
      styles: { fontSize: 8, cellPadding: 3 },
      headStyles: { fillColor: [59, 130, 246], textColor: 255 },
      alternateRowStyles: { fillColor: [245, 247, 250] },
      columnStyles: tableColumn.reduce((acc, col, i) => {
        if (['Details', 'Content', 'Why Recommended', 'Reason', 'Insights', 'Response', 'Key Decision Makers', 'Recommended Mobitel Products'].includes(col)) {
          acc[i] = { cellWidth: 'auto' };
        }
        return acc;
      }, {}),
    });

    doc.save(`SLT_Mobitel_${activeAgent.id}_report.pdf`);
  };

  const isLeadResults = Boolean(results && Array.isArray(results) && results.length > 0 && results[0] && results[0]['Company Name']);

  const highCount = isLeadResults ? (results || []).filter(r => r['Lead Score'] && (String(r['Lead Score']).includes('Hot') || String(r['Lead Score']).includes('High'))).length : 0;
  const medCount = isLeadResults ? (results || []).filter(r => r['Lead Score'] && String(r['Lead Score']).includes('Medium')).length : 0;
  const lowCount = isLeadResults ? (results || []).filter(r => r['Lead Score'] && (String(r['Lead Score']).includes('Low') || String(r['Lead Score']).includes('Weak'))).length : 0;
  const dataSourceCounts = isLeadResults
    ? Object.fromEntries(DATA_SOURCE_FILTERS.map(source => [
      source.id,
      (results || []).filter(row => rowHasDataSource(row, source.id)).length
    ]))
    : {};

  const displayedResults = isLeadResults ? (results || []).filter(row => {
    if (scoreFilter === 'High' && !(row['Lead Score'] && (String(row['Lead Score']).includes('Hot') || String(row['Lead Score']).includes('High')))) return false;
    if (scoreFilter === 'Medium' && !(row['Lead Score'] && String(row['Lead Score']).includes('Medium'))) return false;
    if (scoreFilter === 'Low' && !(row['Lead Score'] && (String(row['Lead Score']).includes('Low') || String(row['Lead Score']).includes('Weak')))) return false;
    if (!rowHasDataSource(row, dataSourceFilter)) return false;

    if (tableSearch.trim()) {
      const q = tableSearch.toLowerCase();
      const name = (row['Company Name'] || '').toLowerCase();
      const loc = (row['Location'] || '').toLowerCase();
      const ind = (row['Industry'] || '').toLowerCase();
      const reason = (row['Reason'] || '').toLowerCase();
      return name.includes(q) || loc.includes(q) || ind.includes(q) || reason.includes(q);
    }
    return true;
  }) : results;

  const leadDisplayColumns = (isLeadResults && activeAgent.id === 'targetLeadSearch')
    ? [
        'Company Name',
        'Industry',
        'Location',
        'Contact Number',
        'Customer Rating',
        'Lead Score',
        'Data Source'
      ]
    : (isLeadResults && results[0] && (results[0]['Registration Details'] || results[0]['Recommended Mobitel Products']))
      ? [
          'Company Name',
          'Registration Details',
          'Industry',
          'Location',
          'Contact Number',
          'Recommended Mobitel Products',
          'Lead Score',
          'Data Source'
        ].filter(col =>
          col === 'Contact Number' ||
          (results && results[0] && results[0][col] !== undefined)
        )
      : (isLeadResults && results[0])
        ? [
            'Company Name',
            'Industry',
            'Size',
            'Location',
            'Contact Number',
            'Customer Rating',
            'Lead Score',
            'Data Source'
          ].filter(col =>
            col === 'Contact Number' ||
            (results && results[0] && results[0][col] !== undefined)
          )
        : [
            'Company Name',
            'Industry',
            'Size',
            'Location',
            'Contact Number',
            'Customer Rating',
            'Lead Score',
            'Data Source'
          ];

  const showRetryBanner = Boolean(results && Array.isArray(results) && results.length > 0 && !loading && isLikelyFailedResult(results));
  return (
    <div className="dashboard-container">
      {/* Mobile Top Header (<= 1024px) */}
      <div className="dashboard-mobile-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(prev => !prev)}
            aria-label="Toggle navigation drawer"
            style={{
              background: '#f1f5f9',
              border: '1px solid #cbd5e1',
              borderRadius: '0.5rem',
              color: '#0f172a',
              padding: '0.45rem',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
          <a
            href="/"
            onClick={handleLogoClick}
            title="Go to InsightHub Dashboard"
            style={{ display: 'flex', alignItems: 'center', cursor: 'pointer', textDecoration: 'none' }}
          >
            <img
              src="/insighthub-logo.png"
              alt="InsightHub Logo"
              style={{ height: '42px', width: 'auto', objectFit: 'contain' }}
            />
          </a>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <button
            type="button"
            onClick={() => window.open('/search-history', '_blank')}
            title="Search History"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              background: '#eff6ff',
              border: '1px solid #bfdbfe',
              borderRadius: '0.5rem',
              padding: '0.45rem 0.75rem',
              fontSize: '0.78rem',
              fontWeight: 700,
              color: '#0066FF',
              cursor: 'pointer'
            }}
          >
            <History size={14} /> History
          </button>
        </div>
      </div>

      {/* Backdrop overlay for mobile drawer */}
      <div
        className={`dashboard-sidebar-overlay ${mobileMenuOpen ? 'overlay-open' : ''}`}
        onClick={() => setMobileMenuOpen(false)}
      />

      {/* Sidebar Drawer */}
      <div
        className={`dashboard-sidebar ${mobileMenuOpen ? 'sidebar-open' : ''}`}
        style={{
          width: '300px',
          height: '100vh',
          maxHeight: '100vh',
          background: '#ffffff',
          borderRight: '1px solid #e2e8f0',
          display: 'flex',
          flexDirection: 'column',
          flexShrink: 0,
          boxShadow: '4px 0 20px rgba(0, 0, 0, 0.04)',
          position: 'sticky',
          top: 0,
          left: 0,
          overflow: 'hidden',
          zIndex: 10
        }}
      >
        <div style={{ padding: '1.25rem 1.25rem 1rem', borderBottom: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', background: '#ffffff', position: 'relative', flexShrink: 0 }}>
          {/* Close button inside sidebar on mobile */}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close sidebar"
            style={{
              position: 'absolute',
              top: '0.75rem',
              right: '0.75rem',
              background: 'transparent',
              border: 'none',
              color: '#94a3b8',
              cursor: 'pointer',
              padding: '0.25rem',
              display: mobileMenuOpen ? 'flex' : 'none'
            }}
          >
            <X size={18} />
          </button>
          <a
            href="/"
            onClick={handleLogoClick}
            title="Go to InsightHub Dashboard"
            style={{
              width: '100%',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '0.35rem 0',
              textDecoration: 'none',
              cursor: 'pointer',
              transition: 'transform 0.2s ease, opacity 0.2s ease'
            }}
            onMouseOver={(e) => { e.currentTarget.style.transform = 'scale(1.02)'; }}
            onMouseOut={(e) => { e.currentTarget.style.transform = 'scale(1)'; }}
          >
            <img 
              src="/insighthub-logo.png" 
              alt="InsightHub Logo" 
              style={{
                maxHeight: '135px',
                maxWidth: '255px',
                width: '100%',
                height: 'auto',
                objectFit: 'contain',
                filter: 'drop-shadow(0 2px 8px rgba(0, 102, 255, 0.08))'
              }} 
            />
            <p style={{ color: '#64748b', fontSize: '0.78rem', fontWeight: 600, letterSpacing: '0.04em', marginTop: '0.35rem' }}>
              SLT Mobitel
            </p>
          </a>
        </div>

        <div
          className="sidebar-agents-scroll"
          style={{
            padding: '0.85rem 0.75rem',
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            overflowX: 'hidden',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.4rem'
          }}
        >
          <p style={{ color: '#94a3b8', fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.1em', padding: '0.25rem 0.75rem 0.5rem', flexShrink: 0 }}>AI Agents</p>
          {agents.map(agent => {
            const Icon = agent.icon;
            const isActive = activeAgent.id === agent.id;
            const isProposalAgent = agent.id === 'proposal' || agent.id === 'proposal-agent';
            return (
              <button
                key={agent.id}
                onClick={() => {
                  setMobileMenuOpen(false);
                  if (isProposalAgent) {
                    window.open('/proposals', 'InsightHub_ProposalHub');
                    return;
                  }
                  setActiveAgent(agent);
                  setResults(null);
                  setError(null);
                  setScoreFilter('all');
                  setDataSourceFilter('all');
                  setTableSearch('');
                  setTargetLeadProducts([]);
                  setSelectedTargetLeadProduct(null);
                  setTargetProductDocumentId(null);
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.75rem',
                  padding: '0.75rem 1rem',
                  background: isActive ? 'linear-gradient(135deg, rgb(0, 102, 255) 0%, rgb(16, 185, 129) 100%)' : 'transparent',
                  color: isActive ? '#ffffff' : '#334155',
                  border: 'none',
                  borderRadius: '0.75rem',
                  textAlign: 'left',
                  transition: 'all 0.2s ease',
                  width: '100%',
                  fontSize: '0.88rem',
                  fontWeight: isActive ? '700' : '600',
                  boxShadow: isActive ? '0 4px 18px rgba(0, 102, 255, 0.35)' : 'none',
                  cursor: 'pointer'
                }}
                onMouseOver={(e) => {
                  if (!isActive) e.currentTarget.style.background = '#f1f5f9';
                }}
                onMouseOut={(e) => {
                  if (!isActive) e.currentTarget.style.background = 'transparent';
                }}
              >
                <Icon size={18} color={isActive ? '#ffffff' : '#64748b'} />
                <span style={{ flex: 1 }}>{agent.name}</span>
                {isProposalAgent ? (
                  <ExternalLink size={15} color="#0066FF" title="Opens Proposal Hub in a new tab" />
                ) : (
                  isActive && <ChevronRight size={16} color="#ffffff" />
                )}
              </button>
            );
          })}
        </div>


        <div style={{
          padding: '0.85rem 1rem 1rem',
          borderTop: '1px solid #e2e8f0',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.55rem',
          background: '#ffffff',
          flexShrink: 0,
          marginTop: 'auto',
          boxShadow: '0 -2px 10px rgba(0, 0, 0, 0.03)'
        }}>
          {userEmail && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.8rem', color: '#64748b', padding: '0.25rem 0' }}>
              <Mail size={14} color="#64748b" />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 500 }}>{userEmail}</span>
            </div>
          )}

          <button
            onClick={() => window.open('/search-history', '_blank')}
            id="btn-search-history-sidebar"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.6rem',
              color: '#0f172a',
              background: '#f8fafc',
              width: '100%',
              padding: '0.65rem 0.85rem',
              fontSize: '0.85rem',
              fontWeight: 700,
              borderRadius: '0.65rem',
              border: '1.5px solid #e2e8f0',
              cursor: 'pointer',
              transition: 'all 0.2s ease',
              boxShadow: '0 1px 4px rgba(0, 0, 0, 0.04)'
            }}
            onMouseOver={(e) => {
              e.currentTarget.style.background = '#eff6ff';
              e.currentTarget.style.borderColor = '#93c5fd';
              e.currentTarget.style.color = '#0066FF';
            }}
            onMouseOut={(e) => {
              e.currentTarget.style.background = '#f8fafc';
              e.currentTarget.style.borderColor = '#e2e8f0';
              e.currentTarget.style.color = '#0f172a';
            }}
          >
            <History size={18} color="#0066FF" />
            <span style={{ flex: 1, textAlign: 'left' }}>Search History</span>
            <ChevronRight size={15} color="#94a3b8" />
          </button>

          {isAdmin && (
            <button
              onClick={() => navigate(adminPendingCount > 0 ? '/admin?tab=pending' : '/admin')}
              id="btn-admin-panel-sidebar"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.6rem',
                color: adminPendingCount > 0 ? '#b45309' : '#0066FF',
                background: adminPendingCount > 0 ? '#fffbeb' : '#eff6ff',
                width: '100%',
                padding: '0.65rem 0.85rem',
                fontSize: '0.85rem',
                fontWeight: 700,
                borderRadius: '0.65rem',
                border: adminPendingCount > 0 ? '1.5px solid #fcd34d' : '1.5px solid #bfdbfe',
                cursor: 'pointer',
                transition: 'all 0.2s ease',
                boxShadow: adminPendingCount > 0 ? '0 2px 8px rgba(245, 158, 11, 0.15)' : '0 2px 8px rgba(0, 102, 255, 0.08)'
              }}
              onMouseOver={(e) => {
                e.currentTarget.style.background = adminPendingCount > 0 ? '#fef3c7' : '#dbeafe';
                e.currentTarget.style.borderColor = adminPendingCount > 0 ? '#f59e0b' : '#93c5fd';
                e.currentTarget.style.boxShadow = '0 4px 12px rgba(0, 102, 255, 0.15)';
              }}
              onMouseOut={(e) => {
                e.currentTarget.style.background = adminPendingCount > 0 ? '#fffbeb' : '#eff6ff';
                e.currentTarget.style.borderColor = adminPendingCount > 0 ? '#fcd34d' : '#bfdbfe';
                e.currentTarget.style.boxShadow = adminPendingCount > 0 ? '0 2px 8px rgba(245, 158, 11, 0.15)' : '0 2px 8px rgba(0, 102, 255, 0.08)';
              }}
            >
              <ShieldCheck size={18} color={adminPendingCount > 0 ? '#d97706' : '#0066FF'} />
              <span style={{ flex: 1, textAlign: 'left', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span>Admin Panel</span>
                {adminPendingCount > 0 && (
                  <span style={{
                    background: '#f59e0b', color: '#ffffff', fontSize: '0.72rem',
                    padding: '2px 7px', borderRadius: '999px', fontWeight: 800
                  }}>
                    {adminPendingCount} pending
                  </span>
                )}
              </span>
              <ChevronRight size={15} color={adminPendingCount > 0 ? '#d97706' : '#0066FF'} />
            </button>
          )}

          <button
            onClick={handleLogout}
            id="btn-logout-sidebar"
            style={{
              display: 'flex', alignItems: 'center', gap: '0.5rem',
              color: '#ef4444', background: 'transparent', width: '100%', padding: '0.5rem', fontSize: '0.88rem', fontWeight: 600,
              borderRadius: '0.5rem', transition: 'background 0.2s', border: 'none', cursor: 'pointer'
            }}
            onMouseOver={(e) => e.currentTarget.style.background = '#fee2e2'}
            onMouseOut={(e) => e.currentTarget.style.background = 'transparent'}
          >
            <LogOut size={17} /> Logout
          </button>
        </div>
      </div>

      <div
        className="dashboard-main"
        style={{
          flex: 1,
          height: '100vh',
          maxHeight: '100vh',
          padding: '2rem',
          display: 'flex',
          flexDirection: 'column',
          overflowY: 'auto',
          overflowX: 'hidden',
          boxSizing: 'border-box'
        }}
      >
        <div className="animate-fade-in" key={activeAgent.id} style={{ marginBottom: '1.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.5rem', flexWrap: 'wrap' }}>
              <div style={{
                width: '42px', height: '42px', borderRadius: '0.75rem',
                background: 'linear-gradient(135deg, rgb(0, 102, 255) 0%, rgb(16, 185, 129) 100%)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                boxShadow: '0 4px 15px rgba(0, 102, 255, 0.25)', flexShrink: 0
              }}>
                <activeAgent.icon size={22} color="#ffffff" />
              </div>
              <h1 style={{ fontSize: '1.75rem', fontWeight: 'bold', color: '#0f172a', margin: 0 }}>{activeAgent.name}</h1>
            </div>
            <p style={{ color: 'var(--text-muted)', marginTop: '0.25rem', maxWidth: '700px', lineHeight: 1.5 }}>{activeAgent.desc}</p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
            {isAdmin && (
              <button
                onClick={() => setShowKBModal(true)}
                style={{
                  display: 'flex', alignItems: 'center', gap: '0.5rem',
                  background: 'linear-gradient(135deg, #0066FF 0%, #10b981 100%)', color: 'white',
                  padding: '0.75rem 1.4rem', borderRadius: '0.75rem', fontSize: '0.85rem', fontWeight: 'bold',
                  boxShadow: '0 4px 18px rgba(0, 102, 255, 0.35)',
                  border: 'none', cursor: 'pointer', transition: 'all 0.2s'
                }}
              >
                <Database size={16} /> B2B Product List
              </button>
            )}
          </div>
        </div>

        {activeAgent.id === 'proposal' ? (
          <ProposalAgent
            user={proposalUser || { name: localStorage.getItem('userName') || '', email: userEmail, designation: '', phone: '', division: '' }}
            accent={activeAgent.color}
          />
        ) : (
          <>
        {isAdmin && activeAgent.id === 'newBusinesses' && (
          <div className="animate-fade-in" style={{
            maxWidth: '680px',
            background: '#ffffff',
            border: '1px solid #e2e8f0',
            borderLeft: '4px solid #0066FF',
            borderRadius: '0.85rem',
            padding: '0.75rem 1.15rem',
            marginBottom: '1.25rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '1rem',
            boxShadow: '0 2px 12px rgba(0, 102, 255, 0.05)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <div style={{
                width: '32px',
                height: '32px',
                borderRadius: '0.6rem',
                background: 'linear-gradient(135deg, rgba(0, 102, 255, 0.12) 0%, rgba(16, 185, 129, 0.12) 100%)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0
              }}>
                <Sparkles size={16} color="#0066FF" />
              </div>
              <div>
                <p style={{ fontWeight: '700', fontSize: '0.84rem', color: '#0f172a' }}>
                  Sunday Observer Registry Matcher
                </p>
                <p style={{ fontSize: '0.76rem', color: '#64748b', marginTop: '0.1rem' }}>
                  Upload monthly company lists (PDF/Excel) to discover leads & match SLT-Mobitel products.
                </p>
              </div>
            </div>
            <button
              onClick={() => setShowKBModal(true)}
              className="btn-brand-gradient"
              style={{
                padding: '0.45rem 0.95rem',
                fontSize: '0.78rem',
                borderRadius: '0.6rem',
                whiteSpace: 'nowrap',
                boxShadow: '0 2px 10px rgba(0, 102, 255, 0.25)',
                flexShrink: 0
              }}
            >
              <UploadCloud size={14} /> Upload Registry
            </button>
          </div>
        )}

        <form onSubmit={handleSearch} style={{ display: 'flex', gap: '0.75rem', marginBottom: '1.5rem', flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', flex: '1 1 260px' }}>
            <Search size={20} style={{ position: 'absolute', top: '50%', left: '1rem', transform: 'translateY(-50%)', color: '#94a3b8' }} />
            <input
              type="text"
              placeholder={activeAgent.placeholder}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              style={{
                width: '100%',
                paddingLeft: '3rem',
                fontSize: '0.95rem',
                height: '52px',
                background: '#ffffff',
                color: '#0f172a',
                border: '1px solid #cbd5e1',
                borderRadius: '0.75rem',
                boxShadow: '0 2px 8px rgba(0, 0, 0, 0.03)'
              }}
            />
          </div>
          <button
            type="submit"
            disabled={loading || targetProductUploading || !prompt.trim()}
            className="btn-brand-gradient"
            style={{
              height: '52px',
              padding: '0 2rem',
              fontSize: '0.95rem',
              whiteSpace: 'nowrap'
            }}
          >
            {loading ? <><Loader2 size={18} className="spin" /> Processing...</> : <><Search size={18} /> {activeAgent.id === 'targetLeadSearch' ? 'Search products' : 'Search'}</>}
          </button>
        </form>

        {activeAgent.id === 'targetLeadSearch' && (
          <div className="animate-fade-in" style={{
            background: '#ffffff',
            border: '1px solid #e2e8f0',
            borderRadius: '0.9rem',
            padding: '1rem 1.15rem',
            marginBottom: '1.25rem',
            boxShadow: '0 2px 12px rgba(15, 23, 42, 0.04)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
              <div>
                <p style={{ color: '#0f172a', fontWeight: 700, margin: 0 }}>Product knowledge</p>
                <p style={{ color: '#64748b', fontSize: '0.8rem', margin: '0.25rem 0 0' }}>
                  Upload a new product document to discover potential customers who could benefit from it.
                </p>
              </div>
              <label htmlFor="target-product-knowledge-upload" className="btn-brand-gradient" style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.45rem',
                padding: '0.55rem 0.9rem',
                borderRadius: '0.6rem',
                fontSize: '0.8rem',
                cursor: targetProductUploading ? 'wait' : 'pointer',
                opacity: targetProductUploading ? 0.65 : 1
              }}>
                {targetProductUploading ? <Loader2 size={15} className="spin" /> : <UploadCloud size={15} />}
                {targetProductUploading ? `Uploading ${targetProductUploadProgress}%` : 'Upload product knowledge'}
              </label>
              <input
                id="target-product-knowledge-upload"
                type="file"
                accept=".pdf,.txt,.doc,.docx,.xlsx,.xls,.csv,.tsv,.json,.md"
                onChange={handleTargetProductUpload}
                disabled={targetProductUploading || loading}
                style={{ display: 'none' }}
              />
            </div>
            {targetLeadProducts.length > 0 && !selectedTargetLeadProduct && (
              <div style={{ marginTop: '1rem', borderTop: '1px solid #e2e8f0', paddingTop: '0.9rem' }}>
                <p style={{ color: '#0f172a', fontWeight: 700, fontSize: '0.9rem', margin: '0 0 0.65rem' }}>
                  Matching products ({targetLeadProducts.length}) — select one to find target leads
                </p>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '0.65rem' }}>
                  {targetLeadProducts.map(product => (
                    <div key={product.productId || product.name} style={{
                      border: '1px solid #dbeafe',
                      background: '#f8fbff',
                      borderRadius: '0.7rem',
                      padding: '0.8rem'
                    }}>
                      <p style={{ color: '#0f172a', fontWeight: 700, margin: 0 }}>{product.name}</p>
                      {product.description && (
                        <p style={{ color: '#475569', fontSize: '0.78rem', lineHeight: 1.45, margin: '0.35rem 0' }}>
                          {product.description}
                        </p>
                      )}
                      {product.sourceDocuments?.length > 0 && (
                        <p style={{ color: '#64748b', fontSize: '0.72rem', margin: '0.35rem 0' }}>
                          Source: {product.sourceDocuments.join(', ')}
                        </p>
                      )}
                      <button
                        type="button"
                        onClick={() => handleTargetLeadProductSelect(product)}
                        disabled={loading || targetProductUploading}
                        className="btn-brand-gradient"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', padding: '0.45rem 0.7rem', borderRadius: '0.55rem', fontSize: '0.78rem', marginTop: '0.35rem' }}
                      >
                        <Target size={14} /> Find target leads
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {error && (
          <div className="animate-fade-in" style={{
            background: '#fef2f2',
            border: '1px solid #fecaca',
            borderRadius: '0.75rem',
            padding: '1rem 1.25rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '1rem',
            marginBottom: '1rem',
            flexWrap: 'wrap'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flex: 1, minWidth: '240px' }}>
              <AlertCircle size={20} color="#dc2626" style={{ flexShrink: 0 }} />
              <p style={{ color: '#991b1b', fontSize: '0.92rem', margin: 0, lineHeight: 1.45, fontWeight: 500 }}>
                {error}
              </p>
            </div>
            <button
              onClick={() => (
                activeAgent.id === 'targetLeadSearch' && selectedTargetLeadProduct
                  ? handleTargetLeadProductSelect(selectedTargetLeadProduct)
                  : handleSearch()
              )}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                background: '#dc2626',
                color: '#ffffff',
                border: 'none',
                borderRadius: '0.5rem',
                padding: '0.45rem 1rem',
                fontSize: '0.85rem',
                fontWeight: 600,
                cursor: 'pointer',
                boxShadow: '0 2px 6px rgba(220, 38, 38, 0.25)',
                whiteSpace: 'nowrap'
              }}
            >
              <Search size={14} /> Try Again
            </button>
          </div>
        )}

        {loading && (
          <div style={{
            flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '1rem'
          }}>
            <div className="spin" style={{ width: '48px', height: '48px', border: `3px solid var(--border-color)`, borderTop: `3px solid ${activeAgent.color}`, borderRadius: '50%' }}></div>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.95rem', textAlign: 'center' }}>
              ⚡ <strong>SLT-Mobitel B2B Agent</strong> {activeAgent.id === 'targetLeadSearch' && selectedTargetLeadProduct ? 'is researching and qualifying potential customers...' : 'is executing real-time web scraping & analysis...'}<br/>
              <span style={{ fontSize: '0.8rem', opacity: 0.75 }}>
                {activeAgent.id === 'targetLeadSearch' && selectedTargetLeadProduct
                  ? `The search for ${selectedTargetLeadProduct.name} usually completes in a few minutes. Keep this page open; it will check for results automatically.`
                  : activeAgent.id === 'targetLeadSearch'
                    ? 'Searching product knowledge in the knowledge base...'
                    : 'Fetching real-time business data via Apify & SLT-Mobitel Knowledge Base (this may take 20–60s)...'}
              </span>
            </p>
          </div>
        )}

        {showRetryBanner && (
          <div className="animate-fade-in" style={{
            background: '#f59e0b15', border: '1px solid #f59e0b50', borderRadius: '0.75rem',
            padding: '1rem 1.5rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            gap: '1rem', marginBottom: '1rem', flexWrap: 'wrap'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <AlertCircle size={20} color="#f59e0b" />
              <p style={{ color: '#fcd34d', fontSize: '0.9rem' }}>
                This search mostly returned no results — this can happen when search tools hit a temporary limit. Please try searching again.
              </p>
            </div>
            <button
              onClick={handleSearch}
              style={{
                display: 'flex', alignItems: 'center', gap: '0.5rem',
                background: '#f59e0b', color: 'white',
                padding: '0.5rem 1.25rem', borderRadius: '0.5rem', fontSize: '0.85rem', fontWeight: 'bold',
                border: 'none', cursor: 'pointer', whiteSpace: 'nowrap'
              }}
            >
              <Loader2 size={16} /> Try Again
            </button>
          </div>
        )}

        {results && results.length > 0 && !loading && (
          <div className="animate-fade-in" style={{
            background: '#ffffff',
            borderRadius: '1rem',
            padding: '1.5rem',
            border: '1px solid #e2e8f0',
            boxShadow: '0 4px 20px rgba(0, 0, 0, 0.04)',
            flex: 1,
            overflow: 'auto'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', flexWrap: 'wrap', gap: '0.5rem' }}>
              <div>
                <h3 style={{ fontSize: '1.15rem', fontWeight: 'bold', color: '#0f172a', margin: 0 }}>
                  Results <span style={{ color: '#64748b', fontWeight: 'normal', fontSize: '0.85rem' }}>({results.length} total discovered)</span>
                </h3>
                {isLeadResults && (scoreFilter !== 'all' || dataSourceFilter !== 'all') && (
                  <span style={{ fontSize: '0.78rem', color: '#0066FF', fontWeight: 600 }}>
                    Showing {displayedResults.length} matching results
                  </span>
                )}
              </div>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <button
                  onClick={handleEmailResults}
                  disabled={emailSending}
                  style={{
                    display: 'flex', alignItems: 'center', gap: '0.5rem',
                    background: '#6366f1', color: 'white',
                    padding: '0.5rem 1rem', borderRadius: '0.5rem', fontSize: '0.85rem', fontWeight: 'bold',
                    transition: 'opacity 0.2s',
                    opacity: emailSending ? 0.6 : 1
                  }}
                  onMouseOver={(e) => e.currentTarget.style.opacity = '0.85'}
                  onMouseOut={(e) => e.currentTarget.style.opacity = emailSending ? '0.6' : '1'}
                >
                  {emailSending ? <Loader2 size={16} className="spin" /> : <Mail size={16} />}
                  {emailSending ? 'Sending...' : 'Email Results'}
                </button>
                <button
                  onClick={exportToExcel}
                  style={{
                    display: 'flex', alignItems: 'center', gap: '0.5rem',
                    background: '#059669', color: 'white',
                    padding: '0.5rem 1rem', borderRadius: '0.5rem', fontSize: '0.85rem', fontWeight: 'bold',
                    transition: 'opacity 0.2s'
                  }}
                  onMouseOver={(e) => e.currentTarget.style.opacity = '0.85'}
                  onMouseOut={(e) => e.currentTarget.style.opacity = '1'}
                >
                  <Download size={16} /> Export Excel
                </button>
                <button
                  onClick={exportToPDF}
                  style={{
                    display: 'flex', alignItems: 'center', gap: '0.5rem',
                    background: '#dc2626', color: 'white',
                    padding: '0.5rem 1rem', borderRadius: '0.5rem', fontSize: '0.85rem', fontWeight: 'bold',
                    transition: 'opacity 0.2s'
                  }}
                  onMouseOver={(e) => e.currentTarget.style.opacity = '0.85'}
                  onMouseOut={(e) => e.currentTarget.style.opacity = '1'}
                >
                  <Download size={16} /> Export PDF
                </button>
              </div>
            </div>

            {/* Score Filter Pills & Quick Table Search (for Find new businesses) */}
            {isLeadResults && (
              <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '0.75rem',
                background: '#f8fafc',
                padding: '0.65rem 0.9rem',
                borderRadius: '0.75rem',
                border: '1px solid #e2e8f0',
                marginBottom: '1.25rem'
              }}>
                <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.76rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', marginRight: '0.2rem', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                    <Filter size={13} /> Filter Score:
                  </span>
                  <button
                    type="button"
                    onClick={() => setScoreFilter('all')}
                    style={{
                      padding: '0.3rem 0.7rem',
                      borderRadius: '1rem',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      border: 'none',
                      cursor: 'pointer',
                      background: scoreFilter === 'all' ? '#0f172a' : '#e2e8f0',
                      color: scoreFilter === 'all' ? '#ffffff' : '#475569'
                    }}
                  >
                    All Scores ({results.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setScoreFilter('High')}
                    style={{
                      padding: '0.3rem 0.7rem',
                      borderRadius: '1rem',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      border: 'none',
                      cursor: 'pointer',
                      background: scoreFilter === 'High' ? '#10b981' : 'rgba(16, 185, 129, 0.12)',
                      color: scoreFilter === 'High' ? '#ffffff' : '#059669'
                    }}
                  >
                    🔥 High Priority ({highCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setScoreFilter('Medium')}
                    style={{
                      padding: '0.3rem 0.7rem',
                      borderRadius: '1rem',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      border: 'none',
                      cursor: 'pointer',
                      background: scoreFilter === 'Medium' ? '#f59e0b' : 'rgba(245, 158, 11, 0.12)',
                      color: scoreFilter === 'Medium' ? '#ffffff' : '#d97706'
                    }}
                  >
                    ⚡ Medium ({medCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setScoreFilter('Low')}
                    style={{
                      padding: '0.3rem 0.7rem',
                      borderRadius: '1rem',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      border: 'none',
                      cursor: 'pointer',
                      background: scoreFilter === 'Low' ? '#6366f1' : 'rgba(99, 102, 241, 0.12)',
                      color: scoreFilter === 'Low' ? '#ffffff' : '#4f46e5'
                    }}
                  >
                    🔹 Low ({lowCount})
                  </button>
                </div>

                <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.76rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', marginRight: '0.2rem', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                    <Filter size={13} /> Data Source:
                  </span>
                  {[
                    { id: 'all', label: 'All Sources', count: results.length },
                    ...DATA_SOURCE_FILTERS.map(source => ({
                      id: source.id,
                      label: source.id,
                      count: dataSourceCounts[source.id],
                      activeColor: source.activeColor,
                      idleColor: source.idleColor,
                      idleTextColor: source.idleTextColor
                    }))
                  ].map(source => (
                    <button
                      key={source.id}
                      type="button"
                      onClick={() => setDataSourceFilter(source.id)}
                      style={{
                        padding: '0.3rem 0.7rem',
                        borderRadius: '1rem',
                        fontSize: '0.78rem',
                        fontWeight: 700,
                        border: 'none',
                        cursor: 'pointer',
                        background: dataSourceFilter === source.id ? (source.activeColor || '#0f172a') : (source.idleColor || '#e2e8f0'),
                        color: dataSourceFilter === source.id ? '#ffffff' : (source.idleTextColor || '#475569')
                      }}
                    >
                      {source.label} ({source.count})
                    </button>
                  ))}
                </div>

                <div style={{ position: 'relative', minWidth: '200px' }}>
                  <Search size={14} style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
                  <input
                    type="text"
                    placeholder="Search company, city..."
                    value={tableSearch}
                    onChange={(e) => setTableSearch(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '0.35rem 0.75rem 0.35rem 2.2rem',
                      fontSize: '0.82rem',
                      background: '#ffffff',
                      border: '1px solid #cbd5e1',
                      borderRadius: '0.5rem',
                      outline: 'none'
                    }}
                  />
                </div>
              </div>
            )}

            <div className="table-responsive" style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
              <table style={{ width: '100%', minWidth: '700px', borderCollapse: 'collapse', textAlign: 'left' }}>
                <thead>
                  <tr style={{ background: '#f8fafc', borderBottom: `2px solid #e2e8f0` }}>
                    {(isLeadResults ? leadDisplayColumns : Object.keys(results[0])).map(key => (
                      <th key={key} style={{
                        padding: '0.85rem 0.75rem',
                        color: activeAgent.color,
                        fontSize: '0.8rem',
                        textTransform: 'uppercase',
                        letterSpacing: '0.05em',
                        fontWeight: '700',
                        whiteSpace: 'nowrap'
                      }}>{key}</th>
                    ))}
                    {isLeadResults && (
                      <th style={{
                        padding: '0.85rem 0.75rem',
                        color: activeAgent.color,
                        fontSize: '0.8rem',
                        textTransform: 'uppercase',
                        letterSpacing: '0.05em',
                        fontWeight: '700',
                        whiteSpace: 'nowrap'
                      }}>Details</th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {displayedResults.length === 0 ? (
                    <tr>
                      <td colSpan={(isLeadResults ? leadDisplayColumns.length + 1 : Object.keys(results[0]).length)} style={{ padding: '2.5rem', textAlign: 'center', color: '#94a3b8', fontSize: '0.9rem' }}>
                        No results match the selected filters or search query.
                        <button
                          onClick={() => { setScoreFilter('all'); setDataSourceFilter('all'); setTableSearch(''); }}
                          style={{ marginLeft: '0.75rem', color: '#0066FF', background: 'transparent', border: 'none', fontWeight: 'bold', cursor: 'pointer' }}
                        >
                          Clear Filter
                        </button>
                      </td>
                    </tr>
                  ) : (
                    displayedResults.map((row, i) => (
                      <tr
                        key={i}
                        className={isLeadResults ? 'clickable-row' : ''}
                        style={{
                          borderBottom: '1px solid #f1f5f9',
                          transition: 'background 0.15s'
                        }}
                        onClick={isLeadResults ? () => handleCompanyClick(row) : undefined}
                        onMouseOver={(e) => { if (!isLeadResults) e.currentTarget.style.background = '#f8fafc'; }}
                        onMouseOut={(e) => { if (!isLeadResults) e.currentTarget.style.background = 'transparent'; }}
                      >
                        {(isLeadResults ? leadDisplayColumns : Object.keys(row)).map((col, j) => (
                          <td key={j} style={{
                            padding: '0.85rem 0.75rem',
                            fontSize: '0.9rem',
                            lineHeight: '1.6',
                            maxWidth: (col === 'Details' || col === 'Response') ? 'none' : '400px',
                            width: col === 'Category' ? '220px' : 'auto',
                            fontWeight: col === 'Category' ? 700 : 'normal',
                            color: col === 'Category' ? '#0f172a' : '#334155',
                            verticalAlign: 'top'
                          }}>
                            {col === 'Customer Rating' ? (
                              <StarRating rating={row[col]} />
                            ) : col === 'Contact Number' ? (
                              <span style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', color: '#10b981', fontWeight: 500 }}>
                                {formatSriLankanPhoneNumber(row[col]) || 'N/A'}
                              </span>
                            ) : col === 'Lead Score' ? (
                              <span style={{
                                padding: '0.3rem 0.85rem',
                                borderRadius: '1rem',
                                fontSize: '0.8rem',
                                fontWeight: '700',
                                background: (row[col] && (row[col].includes('Hot') || row[col].includes('High'))) ? '#10b98120' : (row[col] && row[col].includes('Medium')) ? '#f59e0b20' : '#6366f120',
                                color: (row[col] && (row[col].includes('Hot') || row[col].includes('High'))) ? '#10b981' : (row[col] && row[col].includes('Medium')) ? '#f59e0b' : '#6366f1',
                                border: `1px solid ${(row[col] && (row[col].includes('Hot') || row[col].includes('High'))) ? '#10b98140' : '#6366f140'}`
                              }}>
                                {row[col]}
                              </span>
                            ) : col === 'Source' ? (
                              <SourceBadge source={row[col]} />
                            ) : col === 'Priority' && activeAgent.id === 'product' ? (
                              <PriorityBadge priority={row[col]} />
                            ) : (
                              renderTextWithLinks(row[col] || '', activeAgent.color)
                            )}
                          </td>
                        ))}
                        {isLeadResults && (
                          <td style={{ padding: '0.85rem 0.75rem' }}>
                            <span style={{
                              display: 'inline-flex', alignItems: 'center', gap: '0.35rem',
                              color: 'var(--primary)', fontSize: '0.85rem', fontWeight: 600
                            }}>
                              View <ExternalLink size={14} />
                            </span>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Load More Button - Strictly for Find new businesses */}
            {activeAgent.id === 'lead' && results && results.length > 0 && (
              <div style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '1.5rem 1rem 0.5rem 1rem',
                borderTop: '1px solid #f1f5f9',
                marginTop: '1rem',
                gap: '0.5rem'
              }}>
                <button
                  type="button"
                  onClick={handleLoadMore}
                  disabled={loadingMore}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.6rem',
                    padding: '0.75rem 2rem',
                    borderRadius: '0.75rem',
                    fontSize: '0.92rem',
                    fontWeight: 700,
                    color: '#ffffff',
                    background: 'linear-gradient(135deg, #0066FF 0%, #0052cc 100%)',
                    border: 'none',
                    cursor: loadingMore ? 'not-allowed' : 'pointer',
                    boxShadow: '0 4px 14px rgba(0, 102, 255, 0.25)',
                    transition: 'all 0.2s ease',
                    opacity: loadingMore ? 0.75 : 1
                  }}
                >
                  {loadingMore ? (
                    <>
                      <Loader2 size={18} className="spin" />
                      Fetching Next Batch via Apify...
                    </>
                  ) : (
                    <>
                      <Sparkles size={18} />
                      Load More Results (+10 More)
                    </>
                  )}
                </button>
                <span style={{ fontSize: '0.78rem', color: '#64748b' }}>
                  Showing <strong>{results.length}</strong> results. Click to fetch the next 10 results without exceeding token limits.
                </span>
              </div>
            )}
          </div>
        )}


        {(!results || results.length === 0) && !loading && !error && (
          <div style={{
            flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
            color: 'var(--text-muted)', gap: '0.75rem', padding: '2rem', textAlign: 'center'
          }}>
            <activeAgent.icon size={48} style={{ opacity: 0.3, color: activeAgent.color }} />
            <p style={{ fontSize: '1.15rem', fontWeight: 600, color: 'var(--text-main)' }}>
              {results && results.length === 0 ? `No scraped leads returned for "${prompt}"` : 'Enter a prompt above to get started'}
            </p>
            <p style={{ fontSize: '0.88rem', maxWidth: '480px', textAlign: 'center', lineHeight: 1.5 }}>
              {results && results.length === 0
                ? "The SLT-Mobitel B2B Agent finished its execution but scraped 0 items for this prompt. Try refining your query (e.g. 'private hospitals sri lanka' or 'hotels in kandy')."
                : "Connected to SLT-Mobitel B2B Agent gateway & local vector store."}
            </p>
          </div>
        )}
          </>
        )}
      </div>

      {isAdmin && showKBModal && (
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(15, 23, 42, 0.65)', backdropFilter: 'blur(4px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          zIndex: 1000, padding: '1.5rem'
        }}>
          <div style={{
            background: '#ffffff', border: '1px solid #e2e8f0',
            borderRadius: '1rem', width: '100%', maxWidth: '850px', maxHeight: '90vh',
            display: 'flex', flexDirection: 'column', overflow: 'hidden',
            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)'
          }}>
            <div style={{
              padding: '1.25rem 1.5rem', borderBottom: '1px solid #e2e8f0',
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              background: '#f8fafc'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <Database size={22} color="#0066FF" />
                <div>
                  <h3 style={{ fontSize: '1.2rem', fontWeight: 'bold', color: '#0f172a' }}>B2B Product List</h3>
                  <p style={{ fontSize: '0.8rem', color: '#64748b' }}>
                    SLT-Mobitel Enterprise product portfolio, solution brochures & corporate registry documents stored on the server
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowKBModal(false)}
                style={{ background: 'transparent', border: 'none', color: '#64748b', cursor: 'pointer', padding: '0.25rem' }}
              >
                <X size={20} />
              </button>
            </div>

            <div style={{ padding: '1.5rem', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>

              <div style={{
                border: '2px dashed #cbd5e1', borderRadius: '0.75rem',
                padding: '1.5rem', textAlign: 'center', background: '#f8fafc'
              }}>
                <UploadCloud size={36} style={{ color: '#0066FF', marginBottom: '0.5rem', opacity: 0.8 }} />
                <h4 style={{ fontSize: '1rem', fontWeight: '600', color: '#0f172a', marginBottom: '0.25rem' }}>Upload Document to B2B Product List</h4>
                <p style={{ fontSize: '0.8rem', color: '#64748b', marginBottom: '1rem' }}>
                  Supports PDF, Excel (.xlsx/.xls), CSV, Word (.docx/.doc), and TXT up to 350MB. Uploaded documents are securely saved to the server and indexed for AI agents.
                </p>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.75rem' }}>
                  <input
                    type="file"
                    id="kb-file-input"
                    accept=".pdf,.txt,.docx,.doc,.csv,.json,.xlsx,.xls"
                    onChange={(e) => setSelectedFile(e.target.files[0])}
                    style={{ display: 'none' }}
                  />
                  <label
                    htmlFor="kb-file-input"
                    style={{
                      padding: '0.6rem 1.25rem', background: '#ffffff',
                      border: '1px solid #cbd5e1',
                      borderRadius: '0.5rem', fontSize: '0.85rem', cursor: 'pointer',
                      fontWeight: '500', color: '#0f172a',
                      boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
                    }}
                  >
                    {selectedFile ? selectedFile.name : 'Choose File to Upload'}
                  </label>

                  <button
                    onClick={handleFileUpload}
                    disabled={!selectedFile || uploading}
                    className="btn-brand-gradient"
                    style={{
                      padding: '0.6rem 1.25rem',
                      fontSize: '0.85rem',
                      opacity: selectedFile && !uploading ? 1 : 0.5,
                      cursor: selectedFile && !uploading ? 'pointer' : 'not-allowed'
                    }}
                  >
                    {uploading ? <><Loader2 size={16} className="spin" /> Uploading to Server...</> : 'Upload to Server'}
                  </button>
                </div>

                {uploading && (
                  <div style={{ marginTop: '1rem', width: '100%', background: '#e2e8f0', height: '6px', borderRadius: '3px', overflow: 'hidden' }}>
                    <div style={{ width: `${uploadProgress}%`, background: '#0066FF', height: '100%', transition: 'width 0.3s' }} />
                  </div>
                )}
              </div>

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <h4 style={{ fontSize: '1rem', fontWeight: '600' }}>Indexed B2B Products & Documents ({kbDocuments.length})</h4>
                  <button
                    onClick={loadKbDocuments}
                    style={{ background: 'transparent', border: 'none', color: '#3b82f6', fontSize: '0.8rem', cursor: 'pointer' }}
                  >
                    Refresh List
                  </button>
                </div>

                {loadingDocs ? (
                  <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
                    <Loader2 size={24} className="spin" /> Loading documents...
                  </div>
                ) : kbDocuments.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '2rem', border: '1px solid var(--border-color)', borderRadius: '0.5rem', color: 'var(--text-muted)', fontSize: '0.9rem' }}>
                    No documents uploaded yet. Upload a PDF, Excel, or Word file above to get started.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', maxHeight: '250px', overflowY: 'auto' }}>
                    {kbDocuments.map((doc) => (
                      <div
                        key={doc.id}
                        style={{
                          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                          padding: '0.75rem 1rem', background: 'rgba(255,255,255,0.02)',
                          border: '1px solid var(--border-color)', borderRadius: '0.5rem'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                          <FileText size={20} color="#3b82f6" />
                          <div>
                            <p style={{ fontSize: '0.9rem', fontWeight: '600' }}>{doc.name}</p>
                            <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                              {(doc.size / 1024).toFixed(1)} KB • {doc.chunkCount || 0} chunks • {new Date(doc.uploadedAt).toLocaleDateString()}
                            </p>
                          </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                          <span style={{
                            padding: '0.25rem 0.65rem', borderRadius: '1rem', fontSize: '0.72rem', fontWeight: 'bold',
                            background: '#10b98118',
                            color: '#059669',
                            border: '1px solid #10b98140',
                            display: 'inline-flex', alignItems: 'center', gap: '0.3rem'
                          }}>
                            <CheckCircle size={12} /> Stored on Server
                          </span>
                          <button
                            onClick={() => handleDeleteDoc(doc.id, doc.name)}
                            style={{ background: 'transparent', border: 'none', color: '#ef4444', cursor: 'pointer', padding: '0.25rem' }}
                            title="Delete document"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

            </div>

            <div style={{ padding: '1rem 1.5rem', borderTop: '1px solid var(--border-color)', display: 'flex', justifyContent: 'flex-end', background: 'rgba(255,255,255,0.02)' }}>
              <button
                onClick={() => setShowKBModal(false)}
                style={{ padding: '0.5rem 1.25rem', background: 'var(--border-color)', color: 'var(--text-main)', border: 'none', borderRadius: '0.5rem', fontSize: '0.85rem', fontWeight: '600', cursor: 'pointer' }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modern In-App Confirmation Modal */}
      <ConfirmModal
        isOpen={confirmModal.isOpen}
        title={confirmModal.title}
        message={confirmModal.message}
        confirmText={confirmModal.confirmText}
        cancelText={confirmModal.cancelText}
        variant={confirmModal.variant}
        icon={confirmModal.icon}
        onConfirm={confirmModal.onConfirm}
        onCancel={() => setConfirmModal(prev => ({ ...prev, isOpen: false }))}
      />
    </div>
  );
};

export default Dashboard;