import axios from 'axios';
import { BACKEND_ENDPOINTS } from './config';

/**
 * Uploads a document to the local backend & indexes to ChromaDB vector store
 */
export const uploadKnowledgeBaseDocument = async (file, onProgress) => {
  const formData = new FormData();
  formData.append('file', file);

  const response = await axios.post(
    BACKEND_ENDPOINTS.uploadDocument,
    formData,
    {
      onUploadProgress: (progressEvent) => {
        if (onProgress && progressEvent.total) {
          const percentCompleted = Math.round((progressEvent.loaded * 100) / progressEvent.total);
          onProgress(percentCompleted);
        }
      },
      timeout: 600000 // 10 minutes timeout for large documents (80MB+) parsing/embedding
    }
  );

  return response.data;
};

/**
 * Fetches all indexed knowledge base documents from local storage
 */
export const fetchKnowledgeBaseDocuments = async () => {
  const response = await axios.get(BACKEND_ENDPOINTS.documents);
  return response.data;
};

/**
 * Deletes a knowledge base document from local storage and vector DB
 */
export const deleteKnowledgeBaseDocument = async (docId) => {
  const response = await axios.delete(`${BACKEND_ENDPOINTS.documents}/${docId}`);
  return response.data;
};

/**
 * Performs vector similarity search on the local ChromaDB store
 */
export const searchKnowledgeBaseVectors = async (queryText, nResults = 5) => {
  const response = await axios.post(BACKEND_ENDPOINTS.vectorSearch, {
    query: queryText,
    nResults: nResults
  }, { timeout: 240000 });
  return response.data;
};

/**
 * Fetches product recommendations generated directly from local ChromaDB vector store
 */
export const fetchProductRecommendations = async (promptText) => {
  const response = await axios.post(BACKEND_ENDPOINTS.recommendations, {
    prompt: promptText
  }, { timeout: 330000 });
  return response.data;
};

/**
 * Fetches meeting preparation briefs generated directly from local ChromaDB vector store
 */
export const fetchMeetingPreparation = async (promptText) => {
  const response = await axios.post(BACKEND_ENDPOINTS.meetingPrep, {
    prompt: promptText
  }, { timeout: 330000 });
  return response.data;
};

/**
 * Fetches lead discovery results (Booking.com hotels & Sri Lanka business directory)
 */
export const fetchLeadDiscovery = async (promptText) => {
  const response = await axios.post(BACKEND_ENDPOINTS.leadDiscovery, {
    prompt: promptText
  }, { timeout: 330000 });
  return response.data;
};

// Runs an agent as a background job: check every 5 seconds until the report arrives
const runBackgroundAgent = async (endpoint, promptText, label) => {
  let { data } = await axios.post(endpoint, {
    prompt: promptText
  }, { timeout: 330000 });

  const { jobId } = data;
  const deadline = Date.now() + 16 * 60 * 1000;
  while (data.status === 'running' && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 5000));
    try {
      ({ data } = await axios.get(`${endpoint}/${jobId}`, { timeout: 30000 }));
    } catch (err) {
      if (err.response?.status === 404) throw err;
      console.warn(`[${label} Status Poll Warning]`, err.message);
    }
  }
  if (data.status === 'running') throw new Error(`${label} timeout`);
  if (data.status === 'failed') throw new Error(data.error);
  return data;
};

/**
 * Fetches customer research report with verified company profiles & social links
 */
export const fetchCustomerResearch = (promptText) =>
  runBackgroundAgent(BACKEND_ENDPOINTS.customerResearch, promptText, 'Customer research');

/**
 * Fetches service improvement & review sentiment analysis
 */
export const fetchHelpImproveService = (promptText) =>
  runBackgroundAgent(BACKEND_ENDPOINTS.helpImproveService, promptText, 'Help improve service');

/**
 * Fetches newly registered businesses from Sunday Observer registry and matches with Mobitel B2B solutions
 */
export const fetchFindNewBusinesses = async (promptText) => {
  const response = await axios.post(BACKEND_ENDPOINTS.findNewBusinesses, {
    prompt: promptText
  }, { timeout: 240000 });
  return response.data;
};

export const searchTargetLeadProducts = async (query) => {
  const response = await axios.post(BACKEND_ENDPOINTS.targetLeadSearch, {
    action: 'search_products',
    query
  }, { timeout: 780000 });
  return response.data;
};

export const startTargetLeadSearch = async ({ productId, productName }) => {
  const response = await axios.post(BACKEND_ENDPOINTS.targetLeadSearch, {
    action: 'start_lead_search',
    productId,
    productName
  }, { timeout: 70000 });
  return response.data;
};

export const fetchTargetLeadSearchStatus = async (jobId, timeout = 30000) => {
  const response = await axios.get(`${BACKEND_ENDPOINTS.targetLeadSearch}/${encodeURIComponent(jobId)}`, {
    timeout
  });
  return response.data;
};

/**
 * Fetches all discovered search results without limitation on Lead Score (Low, Medium, High all included)
 */
export const fetchAllSearchResults = async (promptText) => {
  const response = await axios.post(BACKEND_ENDPOINTS.allSearchResults, {
    prompt: promptText
  }, { timeout: 240000 });
  return response.data;
};

/**
 * Sends formatted report results to recipient via backend email gateway
 */
export const sendResultsEmail = async (emailData) => {
  const response = await axios.post('/api/send-results-email', emailData, { timeout: 35000 });
  return response.data;
};

/**
 * Search History APIs
 */
export const saveSearchHistory = async (payload) => {
  const response = await axios.post('/api/search-history/save', payload, { timeout: 60000 });
  return response.data;
};

export const fetchUserSearchHistory = async (email) => {
  const response = await axios.get(`/api/search-history?email=${encodeURIComponent(email || 'guest')}`, { timeout: 60000 });
  return response.data;
};

export const fetchSearchHistoryDetails = async (id, email) => {
  const response = await axios.get(`/api/search-history/${id}?email=${encodeURIComponent(email || 'guest')}`, { timeout: 60000 });
  return response.data;
};

export const deleteSearchHistoryItem = async (id, email) => {
  const response = await axios.delete(`/api/search-history/${id}?email=${encodeURIComponent(email || 'guest')}`, { timeout: 60000 });
  return response.data;
};

export const clearAllSearchHistory = async (email) => {
  const response = await axios.delete(`/api/search-history?email=${encodeURIComponent(email || 'guest')}`, { timeout: 60000 });
  return response.data;
};

/**
 * Proposal status tracking + document uploads (the backend checks the x-user-email header)
 */
const proposalAuth = (email) => ({ 'x-user-email': email || '' });
const proposalUrl = (refNo) => `/api/proposals/${encodeURIComponent(refNo)}`;

// Ordered (oldest -> newest) status history, each entry with its documents
export const getProposalHistory = async (refNo, email) => {
  const response = await axios.get(`${proposalUrl(refNo)}/history`, { headers: proposalAuth(email), timeout: 60000 });
  return response.data;
};

// Adds a history entry (new version/status). files: { <docType>: File }
export const updateProposalStatus = async (refNo, { status, note, files = {} }, email) => {
  const formData = new FormData();
  formData.append('status', status);
  formData.append('note', note || '');
  Object.entries(files).forEach(([docType, file]) => { if (file) formData.append(docType, file); });
  const response = await axios.post(`${proposalUrl(refNo)}/status`, formData, { headers: proposalAuth(email), timeout: 120000 });
  return response.data;
};

// Adds / replaces one document on an existing history entry
export const uploadHistoryDocument = async (refNo, historyId, docType, file, email) => {
  const formData = new FormData();
  formData.append('file', file);
  const response = await axios.post(`${proposalUrl(refNo)}/history/${encodeURIComponent(historyId)}/documents/${encodeURIComponent(docType)}`, formData, { headers: proposalAuth(email), timeout: 120000 });
  return response.data;
};

// Returns a Blob (the route is authenticated, so it cannot be opened as a plain link)
export const downloadProposalDocument = async (refNo, docId, email) => {
  const response = await axios.get(`${proposalUrl(refNo)}/documents/${encodeURIComponent(docId)}`, { headers: proposalAuth(email), responseType: 'blob', timeout: 120000 });
  return response.data;
};

// One version: { versionNumber, isCurrent, snapshotAvailable, snapshot: { fields, ... } | null, events: [...] }
export const getProposalVersion = async (refNo, versionNumber, email) => {
  const response = await axios.get(`${proposalUrl(refNo)}/versions/${encodeURIComponent(versionNumber)}`, { headers: proposalAuth(email), timeout: 60000 });
  return response.data;
};

// Word / PDF of one version (no version = the current one). Returns { blob, fileName }
export const downloadProposalVersionFile = async (refNo, format, versionNumber, email) => {
  const response = await axios.get(`${proposalUrl(refNo)}/download`, { params: { format, ...(versionNumber ? { version: versionNumber } : {}) }, headers: proposalAuth(email), responseType: 'blob', timeout: 180000 });
  const match = (response.headers['content-disposition'] || '').match(/filename="?([^"]+)"?/);
  return { blob: response.data, fileName: match ? match[1] : `Proposal${versionNumber ? `_v${versionNumber}` : ''}.${format}` }; // the first argument is the proposal id
};

// Word / PDF of one step of the timeline (stepId = the history event id; none = the current step). Returns { blob, fileName }
export const downloadProposalStepFile = async (refNo, format, stepId, email) => {
  const response = await axios.get(`${proposalUrl(refNo)}/download`, { params: { format, ...(stepId ? { step: stepId } : {}) }, headers: proposalAuth(email), responseType: 'blob', timeout: 180000 });
  const match = (response.headers['content-disposition'] || '').match(/filename="?([^"]+)"?/);
  return { blob: response.data, fileName: match ? match[1] : `Proposal.${format}` };
};

// Saves an edit of a product proposal. A content change creates the next version; returns { changed, currentVersion, history, proposal }
export const saveProposalFields = async (refNo, fields, email) => {
  const response = await axios.put(`${proposalUrl(refNo)}/fields`, { fields }, { headers: proposalAuth(email), timeout: 30000 });
  return response.data;
};

/**
 * Solution proposals: a quotation Excel + the active solution template (all routes check the x-user-email header)
 */
const solutionUrl = (path) => `/api/proposals/solution${path}`;

export const getSolutionTemplate = async (email) => {
  const response = await axios.get(solutionUrl('/template'), { headers: proposalAuth(email), timeout: 60000 });
  return response.data;
};

export const uploadSolutionExcel = async (file, email) => {
  const formData = new FormData();
  formData.append('file', file);
  const response = await axios.post(solutionUrl('/upload'), formData, { headers: proposalAuth(email), timeout: 120000 });
  return response.data;
};

export const extractSolutionSheet = async (uploadId, sheetName, user, email) => {
  const response = await axios.post(solutionUrl('/extract'), { uploadId, sheetName, user }, { headers: proposalAuth(email), timeout: 200000 });
  return response.data;
};

export const getSolutionProposal = async (refNo, email) => {
  const response = await axios.get(solutionUrl(`/${encodeURIComponent(refNo)}`), { headers: proposalAuth(email), timeout: 60000 });
  return response.data;
};

// logo: undefined = unchanged, '' = removed, a PNG / JPG data URL = the new customer logo
// diagram: the same for the solution diagram under the BOQ (a PNG / JPG / SVG / WebP data URL)
export const saveSolutionFields = async (refNo, fields, companyName, email, logo, diagram) => {
  const response = await axios.put(solutionUrl(`/${encodeURIComponent(refNo)}/fields`), { fields, companyName, logo, diagram }, { headers: proposalAuth(email), timeout: 60000 });
  return response.data;
};

// Returns a Blob (Word or PDF)
export const exportSolutionProposal = async ({ fields, templateId, companyName, format, id, logo, diagram }, email) => {
  const response = await axios.post(solutionUrl('/export'), { fields, templateId, companyName, format, id, logo, diagram }, { headers: proposalAuth(email), responseType: 'blob', timeout: 180000 });
  return response.data;
};

// Runs the AI agent again on the stored Excel and sheet (same reference number); the server replaces the values
// revised = { uploadId, sheetName } of a revised quotation Excel uploaded first (uploadSolutionExcel); omitted = the stored Excel is used
export const regenerateSolutionProposal = async (refNo, user, email, revised) => {
  const response = await axios.post(solutionUrl(`/${encodeURIComponent(refNo)}/regenerate`), { user, ...(revised || {}) }, { headers: proposalAuth(email), timeout: 200000 });
  return response.data;
};

export const downloadSolutionSource = async (refNo, email) => {
  const response = await axios.get(solutionUrl(`/${encodeURIComponent(refNo)}/source`), { headers: proposalAuth(email), responseType: 'blob', timeout: 60000 });
  return response.data;
};

/**
 * Product + Solution proposals: the chosen business + products and a quotation Excel, filled into the active Product + Solution template
 */
const psUrl = (path) => `/api/proposals/product-solution${path}`;

export const getProductSolutionTemplate = async (email) => {
  const response = await axios.get(psUrl('/template'), { headers: proposalAuth(email), timeout: 60000 });
  return response.data;
};

export const uploadProductSolutionExcel = async (file, email) => {
  const formData = new FormData();
  formData.append('file', file);
  const response = await axios.post(psUrl('/upload'), formData, { headers: proposalAuth(email), timeout: 120000 });
  return response.data;
};

// selection = { business, productIds } from the product step
export const extractProductSolution = async (uploadId, sheetName, user, email, selection = {}) => {
  const response = await axios.post(psUrl('/extract'), { uploadId, sheetName, user, productIds: selection.productIds }, { headers: proposalAuth(email), timeout: 600000 });
  return response.data;
};

export const getProductSolutionProposal = async (refNo, email) => {
  const response = await axios.get(psUrl(`/${encodeURIComponent(refNo)}`), { headers: proposalAuth(email), timeout: 60000 });
  return response.data;
};

// diagrams: undefined = unchanged, else product id -> the rep's own network diagram for this proposal ({} = all back to the defaults)
// investmentColumns: undefined = unchanged, [] = back to the template's columns, else the Your Investment columns [{ key, label }]
// extraTables: undefined = unchanged, [] = none, else the tables printed under Your Investment
export const saveProductSolutionFields = async (refNo, fields, companyName, email, logo, diagrams, investmentColumns, extraTables) => {
  const response = await axios.put(psUrl(`/${encodeURIComponent(refNo)}/fields`), { fields, companyName, logo, diagrams, investmentColumns, extraTables }, { headers: proposalAuth(email), timeout: 60000 });
  return response.data;
};

// Returns a Blob (Word or PDF)
export const exportProductSolutionProposal = async ({ fields, templateId, companyName, format, id, logo, diagrams, investmentColumns, extraTables }, email) => {
  const response = await axios.post(psUrl('/export'), { fields, templateId, companyName, format, id, logo, diagrams, investmentColumns, extraTables }, { headers: proposalAuth(email), responseType: 'blob', timeout: 180000 });
  return response.data;
};

export const regenerateProductSolutionProposal = async (refNo, user, email, revised) => {
  const response = await axios.post(psUrl(`/${encodeURIComponent(refNo)}/regenerate`), { user, ...(revised || {}) }, { headers: proposalAuth(email), timeout: 600000 });
  return response.data;
};

export const downloadProductSolutionSource = async (refNo, email) => {
  const response = await axios.get(psUrl(`/${encodeURIComponent(refNo)}/source`), { headers: proposalAuth(email), responseType: 'blob', timeout: 60000 });
  return response.data;
};
