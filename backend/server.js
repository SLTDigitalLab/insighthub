require('dotenv').config();
const express = require('express');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const axios = require('axios');
const { v4: uuidv4 } = require('uuid');

const storageService = require('./services/storageService');
const { extractText, chunkText } = require('./services/documentProcessor');
const chromaService = require('./services/chromaService');
const userService = require('./services/userService');
const searchHistoryService = require('./services/searchHistoryService');
const { normalizeLeadDataSources } = require('./services/leadSourceService');
const { normalizeLeadContactNumbers } = require('./services/phoneNumberService');

const monitoring = require('./monitoring');

const app = express();
// Monitoring first so the metrics middleware sees every request. /metrics is guarded by METRICS_TOKEN +
// MONITORING_ALLOWED_IPS; /api/health/{storage,chromadb,monitoring} by METRICS_TOKEN only. /api/health below is untouched.
app.use(monitoring.middleware);
monitoring.mountRoutes(app);
const PORT = process.env.PORT || 5005;
const N8N_BASE_URL = process.env.N8N_WEBHOOK_BASE || 'https://sltrnddigitallab.app.n8n.cloud/webhook';
const N8N_API_BASE_URL = process.env.N8N_API_BASE || N8N_BASE_URL.replace(/\/webhook\/?$/, '/api/v1');
const N8N_API_KEY = process.env.N8N_API_KEY || '';
const PRICE_INSIGHT_DATA_TABLE_ID = process.env.N8N_PRICE_INSIGHT_DATA_TABLE_ID || 'mkcK95YVkSW8RCEZ';
const ADMIN_EMAILS = [
  'dineshpi@slt.com.lk',
  '020601@intranet.slt.com.lk',
  (process.env.ADMIN_EMAIL || 'lahirus@slt.com.lk').toLowerCase().trim()
];
const ADMIN_EMAIL = ADMIN_EMAILS[0];
const APP_BASE_URL = process.env.APP_BASE_URL || 'https://insighthub.raccoon-ai.io';
const targetLeadSearchJobs = new Map();
const TARGET_LEAD_SEARCH_JOB_MAX_AGE_MS = 5 * 60 * 1000;


// Middleware
app.use(cors());
app.use(express.json({ limit: '350mb' }));
app.use(express.urlencoded({ extended: true, limit: '350mb' }));
// Proposal documents are private: only the authenticated /api/proposals/:refNo/documents routes may serve them
app.use(['/uploads/proposals', '/api/uploads/proposals'], (req, res) => res.status(404).json({ error: 'Not found' }));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
app.use('/api/uploads', express.static(path.join(__dirname, 'uploads')));
app.use('/api/proposals', require('./routes/proposals'));



// Health Check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'InsightHub Backend & Vector Gateway is running.' });
});
app.get('/health', (req, res) => {
  res.json({ status: 'ok', message: 'InsightHub Backend & Vector Gateway is running.' });
});

// Price Insight uses the n8n workflow's asynchronous job response and data table.
// Keep the n8n API key on the backend; the browser only receives the job status/result.
const parsePriceInsightPayload = data => {
  if (Array.isArray(data) && data.length === 1) return parsePriceInsightPayload(data[0]);
  if (typeof data === 'string') {
    try { return JSON.parse(data); } catch { return data; }
  }
  if (data && typeof data === 'object' && data.result && typeof data.result === 'string') {
    try { return { ...data, result: JSON.parse(data.result) }; } catch { return data; }
  }
  return data;
};

const getPriceInsightRows = async () => {
  if (!N8N_API_KEY) {
    const error = new Error('Price insight status is not configured. Set N8N_API_KEY on the backend.');
    error.status = 503;
    throw error;
  }

  const response = await axios.get(
    `${N8N_API_BASE_URL}/data-tables/${PRICE_INSIGHT_DATA_TABLE_ID}/rows`,
    {
      headers: { 'X-N8N-API-KEY': N8N_API_KEY },
      params: { limit: 100 },
      timeout: 30000
    }
  );

  const rows = response.data?.data ?? response.data;
  return Array.isArray(rows) ? rows : [];
};

app.post('/api/price-insight', async (req, res) => {
  try {
    const response = await axios.post(
      `${N8N_BASE_URL}/Price-insight`,
      req.body,
      { headers: { 'Content-Type': 'application/json' }, timeout: 30000 }
    );
    const payload = parsePriceInsightPayload(response.data);

    if (!payload?.jobId) {
      return res.status(502).json({ success: false, error: 'Price insight workflow did not return a job ID.' });
    }

    return res.status(202).json({
      success: true,
      status: payload.status || 'processing',
      jobId: payload.jobId,
      requestId: payload.requestId || req.body?.requestId,
      message: payload.message
    });
  } catch (err) {
    console.error('[Price Insight Proxy Error]', err.message);
    return res.status(err.response?.status || 502).json({
      success: false,
      error: err.response?.data?.error || err.message || 'Unable to start price insight analysis.'
    });
  }
});

app.get('/api/price-insight/:jobId', async (req, res) => {
  try {
    const rows = await getPriceInsightRows();
    const row = rows.find(item => String(item.jobId) === String(req.params.jobId));

    if (!row) {
      return res.json({ success: true, jobId: req.params.jobId, status: 'processing' });
    }

    if (row.status === 'failed') {
      return res.json({ success: false, jobId: req.params.jobId, status: 'failed', error: row.error || 'Price insight analysis failed.' });
    }

    if (row.status !== 'completed' || !row.result) {
      return res.json({ success: true, jobId: req.params.jobId, status: row.status || 'processing' });
    }

    const result = parsePriceInsightPayload(row.result);
    return res.json({ ...result, jobId: req.params.jobId, status: 'completed' });
  } catch (err) {
    console.error('[Price Insight Status Error]', err.message);
    return res.status(err.status || err.response?.status || 502).json({
      success: false,
      jobId: req.params.jobId,
      error: err.response?.data?.error || err.message || 'Unable to read price insight status.'
    });
  }
});

// Multer Storage Configuration
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, storageService.UPLOADS_DIR);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    const safeName = file.originalname.replace(/[^a-zA-Z0-9.-]/g, '_');
    cb(null, `${uniqueSuffix}-${safeName}`);
  }
});

const upload = multer({
  storage: storage,
  limits: { fileSize: 350 * 1024 * 1024 }, // 350MB limit for large enterprise product documents
  fileFilter: (req, file, cb) => {
    const cleanName = (file.originalname || '').replace(/^["']|["']$/g, '').trim();
    const ext = path.extname(cleanName).toLowerCase();
    const allowedExts = ['.pdf', '.txt', '.doc', '.docx', '.xlsx', '.xls', '.csv', '.tsv', '.json', '.md'];
    const allowedMimes = [
      'application/pdf',
      'text/plain',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-excel',
      'text/csv',
      'text/tab-separated-values',
      'application/json',
      'application/octet-stream',
      'application/zip',
      'application/x-zip-compressed'
    ];
    if (allowedExts.includes(ext) || allowedMimes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error(`Invalid file type "${ext || file.mimetype}". Allowed types: PDF, Word (.docx/.doc), Excel (.xlsx/.xls), CSV, and TXT.`));
    }
  }
});

/**
 * PURE n8n CLOUD PROXY
 * Strictly queries live n8n Cloud webhooks. 
 * ZERO pre-loaded data, ZERO backend arrays, ZERO fallback generators.
 */
const queryN8nWebhook = async (webhookEndpoint, prompt) => {
  const url = `${N8N_BASE_URL}/${webhookEndpoint}`;
  console.log(`[Pure n8n Cloud Proxy] Querying live n8n webhook: ${url} for prompt: "${prompt}"`);
  
  const response = await axios.post(
    url,
    { prompt: prompt },
    { headers: { 'Content-Type': 'application/json' }, timeout: 300000 } // 5-minute client timeout
  );

  console.log(`[n8n Live Scrape Payload Received] Status: ${response.status}`);
  return parseN8nPayload(response.data);
};

// Turns the different response shapes n8n can send into a results array
function parseN8nPayload(data) {
  let parsed = [];

  if (data && data.results && Array.isArray(data.results)) {
    parsed = data.results;
  } else if (Array.isArray(data)) {
    parsed = data;
  } else if (typeof data === 'object' && (data.output || data.text || data.message || data.response)) {
    const rawText = data.output || data.text || data.message || data.response;
    try {
      const cleanText = String(rawText).replace(/```json/gi, '').replace(/```/g, '').trim();
      const jsonMatch = cleanText.match(/\[[\s\S]*\]/);
      if (jsonMatch) parsed = JSON.parse(jsonMatch[0]);
      else if (cleanText.startsWith('{')) parsed = [JSON.parse(cleanText)];
      else if (cleanText.length > 0) parsed = [{ 'Response': cleanText }];
    } catch {
      parsed = rawText ? [{ 'Response': String(rawText) }] : [];
    }
  } else if (typeof data === 'string') {
    try {
      const cleanText = data.replace(/```json/gi, '').replace(/```/g, '').trim();
      const jsonMatch = cleanText.match(/\[[\s\S]*\]/);
      if (jsonMatch) parsed = JSON.parse(jsonMatch[0]);
      else if (cleanText.length > 0) parsed = [{ 'Response': cleanText }];
    } catch {
      parsed = data ? [{ 'Response': data }] : [];
    }
  }

  return parsed;
}

/**
 * Recursively formats nested JSON object/array data from n8n into clean readable string markdown
 * for proper display in dashboard tables and PDF/Excel exports.
 */
function formatDetailsValue(val) {
  if (typeof val === 'string') return val;
  if (Array.isArray(val)) {
    return val.map(item => (typeof item === 'object' ? formatDetailsValue(item) : `- ${item}`)).join('\n');
  }
  if (typeof val === 'object' && val !== null) {
    return Object.entries(val)
      .map(([k, v]) => {
        const formattedK = k.replace(/([a-z])([A-Z])/g, '$1 $2').trim();
        if (Array.isArray(v)) {
          return `**${formattedK}:**\n` + v.map(sub => (typeof sub === 'object' ? Object.entries(sub).map(([sk, sv]) => `  - **${sk}:** ${sv}`).join('\n') : `  - ${sub}`)).join('\n');
        }
        if (typeof v === 'object' && v !== null) {
          return `**${formattedK}:**\n` + Object.entries(v).map(([sk, sv]) => `  - **${sk}:** ${sv}`).join('\n');
        }
        return `**${formattedK}:** ${v}`;
      })
      .join('\n\n');
  }
  return String(val || '');
}

/**
 * Converts technical errors (n8n, timeouts, HTTP 500, etc.) into clean, user-friendly, practical messages.
 */
function getFriendlyErrorMessage(err, queryPrompt = '') {
  const status = err.response?.status;
  const rawMsg = (err.response?.data?.error || err.response?.data?.message || err.message || '').toLowerCase();

  if (status === 524 || rawMsg.includes('524') || rawMsg.includes('timeout')) {
    return "This search is taking a little longer than usual while scanning live business directories. Please wait a moment and click Search again.";
  }
  if (status === 429 || rawMsg.includes('429') || rawMsg.includes('rate limit') || rawMsg.includes('too many requests')) {
    return "The search service is temporarily busy handling requests. Please wait a few moments and try again.";
  }
  if (rawMsg.includes('network') || rawMsg.includes('econnrefused') || rawMsg.includes('enotfound') || rawMsg.includes('connect')) {
    return "Unable to connect to the search service right now. Please check your internet connection and try again.";
  }
  if (queryPrompt && queryPrompt.trim().length > 0) {
    return `We couldn't retrieve results for "${queryPrompt.trim()}" right now. Please click Search again or try slightly different keywords (e.g. "hotels in Kandy Sri Lanka").`;
  }
  return "We couldn't retrieve results for this search right now. Please click Search again or try slightly different keywords.";
}

// ============================================================
// HEALTH CHECK
// ============================================================
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'InsightHub Pure n8n Gateway API (100% Live n8n Cloud Data Only)',
    timestamp: new Date().toISOString()
  });
});

// ============================================================
// DOCUMENT MANAGEMENT & VECTOR INDEXING ENDPOINTS
// ============================================================

app.get('/api/documents', (req, res) => {
  try {
    const docs = storageService.getAllDocuments();
    res.json({ success: true, documents: docs });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/documents/upload', (req, res, next) => {
  upload.single('file')(req, res, (err) => {
    if (err) {
      console.error('[Upload Multer Error]', err.message);
      return res.status(400).json({ success: false, error: err.message });
    }
    next();
  });
}, async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, error: 'No file uploaded.' });
    }

    const file = req.file;
    const docId = uuidv4();

    console.log(`[Upload] Processing uploaded file: "${file.originalname}" (${file.size} bytes)`);

    const rawText = await extractText(file.path, file.mimetype);
    console.log(`[Text Extraction] Extracted ${rawText.length} characters from ${file.originalname}`);

    const chunks = chunkText(rawText);
    console.log(`[Chunking] Split text into ${chunks.length} chunks`);

    const indexResult = await chromaService.indexChunks(docId, file.originalname, chunks);

    const docMeta = {
      id: docId,
      name: file.originalname,
      size: file.size,
      mimeType: file.mimetype,
      filePath: file.path,
      fileNameOnDisk: file.filename,
      chunkCount: chunks.length,
      status: indexResult.status,
      uploadedAt: new Date().toISOString()
    };

    storageService.addDocument(docMeta);

    res.json({
      success: true,
      message: `Document "${file.originalname}" uploaded and indexed into local vector store successfully!`,
      document: docMeta
    });
  } catch (err) {
    console.error('[Upload Error]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.delete('/api/documents/:id', async (req, res) => {
  try {
    const docId = req.params.id;
    const doc = storageService.getDocumentById(docId);

    if (!doc) {
      return res.status(404).json({ success: false, error: 'Document not found.' });
    }

    console.log(`[Delete] Removing document "${doc.name}" (ID: ${docId}) from server`);

    // 1. Delete vector entries from vector store
    try {
      if (typeof chromaService.deleteDocVectors === 'function') {
        await chromaService.deleteDocVectors(docId);
      } else if (typeof chromaService.deleteDocumentChunks === 'function') {
        await chromaService.deleteDocumentChunks(docId);
      }
    } catch (chromaErr) {
      console.warn(`[Delete Warning] Failed to delete vector chunks: ${chromaErr.message}`);
    }

    // 2. Delete file from disk and metadata
    try {
      if (typeof storageService.deleteDocument === 'function') {
        storageService.deleteDocument(docId);
      } else if (typeof storageService.removeDocument === 'function') {
        storageService.removeDocument(docId);
      }
    } catch (storageErr) {
      console.warn(`[Delete Warning] Failed to delete file metadata: ${storageErr.message}`);
    }

    res.json({
      success: true,
      message: `Document "${doc.name}" successfully deleted from server.`
    });
  } catch (err) {
    console.error('[Delete Error]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// 6. Find New Businesses (Sunday Observer / Daily Mirror Registry + Mobitel Solution Knowledge Base)
app.post('/api/find-new-businesses', async (req, res) => {
  try {
    const { prompt } = req.body;
    if (!prompt) {
      return res.status(400).json({ success: false, error: 'Prompt parameter is required.' });
    }

    console.log(`[Find New Businesses] Processing query: "${prompt}"`);

    // 1. Retrieve relevant registry chunks and Mobitel catalog chunks from local vector store
    let registryChunks = [];
    let catalogChunks = [];
    try {
      const rawResults = await chromaService.queryVectorStore(prompt, 8);
      if (rawResults && rawResults.documents && rawResults.documents[0]) {
        rawResults.documents[0].forEach((docText, index) => {
          const metadata = (rawResults.metadatas && rawResults.metadatas[0]) ? rawResults.metadatas[0][index] : {};
          const fileName = metadata.fileName || '';
          if (fileName.includes('Mobitel') || fileName.includes('Catalog') || fileName.includes('Portfolio')) {
            catalogChunks.push({ text: docText, fileName: fileName });
          } else {
            registryChunks.push({ text: docText, fileName: fileName });
          }
        });
      }
    } catch (chromaErr) {
      console.warn(`[Find New Businesses Warning] Local Vector search skipped: ${chromaErr.message}`);
    }

    // 2. Build rich prompt: If user uploaded registry documents exist, pass them. Otherwise, instruct agent to search live web.
    let finalPrompt = '';
    if (registryChunks.length > 0) {
      finalPrompt = `User Request: ${prompt}\n\n=== UPLOADED SUNDAY OBSERVER / DAILY MIRROR REGISTRY DATA ===\n` +
        registryChunks.map((c, i) => `[Source: ${c.fileName}]\n${c.text}`).join('\n\n') +
        `\n\nExtract all newly registered companies from the registry text above, verify details with Google search if needed, and recommend tailored SLTMobitel B2B products for each company. Return a clean JSON array.`;
    } else {
      finalPrompt = `Find real operating and newly registered business entities matching the query: "${prompt}". Actively use Google Search via Apify to discover companies in Sri Lanka (e.g. from directories, gazettes, or registry records), extract their company name, location, contact number, and match each with tailored SLTMobitel B2B products. Return a clean JSON array.`;
    }

    console.log(`[Find New Businesses] Forwarding prompt to live n8n Cloud Agent (attached ${registryChunks.length} registry chunks)`);
    const n8nResults = await queryN8nWebhook('find-new-businesses', finalPrompt);
    const results = normalizeLeadContactNumbers(normalizeLeadDataSources(n8nResults || []));

    return res.json({
      success: true,
      agent: "Find New Businesses (Sunday Observer Registry)",
      resultsCount: results.length,
      results
    });
  } catch (err) {
    console.error('[Find New Businesses Proxy Error]', err.message);
    return res.status(500).json({
      success: false,
      error: getFriendlyErrorMessage(err, prompt)
    });
  }
});

function normalizeTargetLeadSearchResults(companies, productName) {
  const mappedCompanies = companies.map(company => {
    if (!company || typeof company !== 'object' || Array.isArray(company)) {
      throw new Error('Target Lead Search returned an invalid company record.');
    }
    const evidence = company.Reason || company.fitReason || company.matchingEvidence;
    return {
      ...company,
      'Company Name': company['Company Name'] || company.companyName || company.company_name || company.businessName || company.business_name || company.name || '',
      Industry: company.Industry || company.industry || company.category || '',
      Size: company.Size || company.size || company.employeeCount || company.employeeRange || '',
      Location: company.Location || company.location || company.address || company.city || '',
      'Contact Number': company['Contact Number'] || company.contactNumber || company.contact_number || company.phoneNumber || company.phone || company.telephone || '',
      'Customer Rating': company['Customer Rating'] || company.customerRating || company.rating || '',
      Website: company.Website || company.website || company.websiteUrl || company.url || '',
      Email: company.Email || company.email || company.emailAddress || '',
      'LinkedIn URL': company['LinkedIn URL'] || company.linkedinUrl || company.linkedinURL || company.linkedin || '',
      'Lead Score': company['Lead Score'] || company.leadCategory || company.leadScore || '',
      'Lead Category': company['Lead Category'] || company.leadCategory || '',
      'Data Source': company['Data Source'] || company.dataSource || company.source || '',
      Reason: Array.isArray(evidence) ? evidence.join('; ') : evidence || '',
      'Matched Target Segment': company['Matched Target Segment'] || company.matchedTargetSegment || '',
      'Qualification Status': company['Qualification Status'] || company.qualificationStatus || '',
      'Selected Product': company['Selected Product'] || company.selectedProduct || productName,
      Score: company.Score ?? company.leadScore ?? ''
    };
  });
  return normalizeLeadContactNumbers(normalizeLeadDataSources(mappedCompanies));
}

const completeTargetLeadSearchJob = (job, companies, selectedProduct, summary) => {
  try {
    const results = normalizeTargetLeadSearchResults(companies, selectedProduct || job.productName);
    job.status = 'completed';
    job.result = {
      success: true,
      action: 'lead_search_completed',
      selectedProduct: selectedProduct || job.productName,
      summary: summary || null,
      resultsCount: results.length,
      results
    };
    job.updatedAt = Date.now();
    job.callbackToken = null;
    return null;
  } catch (err) {
    job.status = 'failed';
    job.error = err.message;
    job.updatedAt = Date.now();
    job.callbackToken = null;
    return err;
  }
};

app.post('/api/target-lead-search/callback', (req, res) => {
  const { jobId, callbackToken, success, error, companies, summary, selectedProduct } = req.body || {};
  const job = targetLeadSearchJobs.get(jobId);
  if (!job) return res.status(404).json({ success: false, error: 'Target lead search job was not found or has expired.' });
  if (!callbackToken || callbackToken !== job.callbackToken) {
    return res.status(403).json({ success: false, error: 'Target lead search callback token is invalid.' });
  }
  if (job.status !== 'running') {
    return res.status(409).json({ success: false, error: 'Target lead search job is no longer running.' });
  }

  if (success !== true || !Array.isArray(companies)) {
    job.status = 'failed';
    job.error = error || 'The target lead workflow failed before returning company results.';
    job.updatedAt = Date.now();
    job.callbackToken = null;
    return res.json({ success: true, jobId, status: job.status });
  }

  const completionError = completeTargetLeadSearchJob(job, companies, selectedProduct, summary);
  if (completionError) {
    return res.status(400).json({ success: false, error: completionError.message });
  }
  return res.json({ success: true, jobId, status: job.status });
});

app.get('/api/target-lead-search/:jobId', (req, res) => {
  const job = targetLeadSearchJobs.get(req.params.jobId);
  if (!job) return res.status(404).json({ success: false, error: 'Target lead search job was not found or has expired.' });
  if (job.status === 'running' && Date.now() - job.createdAt > TARGET_LEAD_SEARCH_JOB_MAX_AGE_MS) {
    job.status = 'failed';
    job.error = 'The target lead search did not complete within 5 minutes. Check the n8n execution before retrying.';
    job.updatedAt = Date.now();
    job.callbackToken = null;
  }
  if (job.status === 'completed') {
    return res.json({ ...job.result, jobId: req.params.jobId, status: job.status });
  }
  return res.json({
    success: job.status === 'running',
    jobId: req.params.jobId,
    status: job.status,
    ...(job.status === 'failed' ? { error: job.error } : {}),
    selectedProduct: job.productName
  });
});

const failTargetLeadSearchJob = (jobId, error) => {
  const job = targetLeadSearchJobs.get(jobId);
  if (!job || job.status !== 'running') return;
  job.status = 'failed';
  job.error = error;
  job.updatedAt = Date.now();
  job.callbackToken = null;
};

const dispatchTargetLeadSearchJob = (jobId, webhookUrl, requestBody) => {
  axios.post(webhookUrl, requestBody, {
    headers: { 'Content-Type': 'application/json' },
    timeout: TARGET_LEAD_SEARCH_JOB_MAX_AGE_MS
  }).then((response) => {
    const webhookData = Array.isArray(response.data) && response.data.length === 1
      ? response.data[0]
      : response.data;
    const job = targetLeadSearchJobs.get(jobId);
    if (!job || job.status !== 'running') return;
    if (webhookData?.success === false || webhookData?.status === 'failed') {
      failTargetLeadSearchJob(jobId, webhookData.error || 'Target Lead Search did not start successfully.');
    } else if (
      webhookData?.success === true &&
      (webhookData.status === 'completed' || Array.isArray(webhookData.companies)) &&
      Array.isArray(webhookData.companies)
    ) {
      const completionError = completeTargetLeadSearchJob(
        job,
        webhookData.companies,
        webhookData.selectedProduct,
        webhookData.summary
      );
      if (completionError) {
        console.error(`[Target Lead Search Result Error] ${completionError.message}`);
      }
    } else if (webhookData?.jobId === jobId && webhookData?.status === 'running') {
      console.warn(`[Target Lead Search] n8n acknowledged job ${jobId} without final results; awaiting a legacy callback`);
    } else {
      failTargetLeadSearchJob(jobId, 'The Target Lead Search workflow returned an unexpected result.');
    }
  }).catch((err) => {
    const message = err.response?.data?.error || err.response?.data?.message || err.message;
    const status = err.response?.status;
    const responseTimedOut = !status &&
      ['ECONNABORTED', 'ETIMEDOUT', 'ECONNRESET', 'EPIPE'].includes(err.code);
    if (status >= 500 || responseTimedOut) {
      console.warn(`[Target Lead Search] n8n dispatch response was inconclusive for job ${jobId}; awaiting final workflow response: ${message}`);
      return;
    }
    failTargetLeadSearchJob(jobId, `Unable to dispatch target lead search to n8n: ${message}`);
    console.error(`[Target Lead Search Dispatch Error] ${message}`);
  });
};

// Product lookup responds synchronously; lead jobs return immediately and complete from the workflow response.
app.post('/api/target-lead-search', async (req, res) => {
  const { action, query, productId, productName, documentId } = req.body || {};
  if (!['search_products', 'identify_uploaded_product', 'start_lead_search'].includes(action)) {
    return res.status(400).json({ success: false, error: 'A valid target lead search action is required.' });
  }
  if (documentId !== undefined && (typeof documentId !== 'string' || !documentId.trim())) {
    return res.status(400).json({ success: false, error: 'A valid uploaded product document ID is required.' });
  }
  if (documentId && !storageService.getDocumentById(documentId.trim())) {
    return res.status(404).json({ success: false, error: 'The uploaded product document was not found. Upload it again before searching.' });
  }
  if (action === 'search_products' && (typeof query !== 'string' || !query.trim())) {
    return res.status(400).json({ success: false, error: 'A product search query is required.' });
  }
  if (action === 'identify_uploaded_product' && !documentId) {
    return res.status(400).json({ success: false, error: 'Upload a product document before identifying it.' });
  }
  if (action === 'start_lead_search' && (
    typeof productId !== 'string' || !productId.trim() ||
    typeof productName !== 'string' || !productName.trim()
  )) {
    return res.status(400).json({ success: false, error: 'Select a product before starting the lead search.' });
  }

  const jobId = action === 'start_lead_search' ? uuidv4() : null;
  const callbackToken = jobId ? uuidv4() : null;
  if (jobId) {
    const now = Date.now();
    for (const [existingId, existingJob] of targetLeadSearchJobs) {
      if (existingJob.status !== 'running' && now - existingJob.updatedAt > TARGET_LEAD_SEARCH_JOB_MAX_AGE_MS) {
        targetLeadSearchJobs.delete(existingId);
      }
    }
    targetLeadSearchJobs.set(jobId, {
      status: 'running',
      callbackToken,
      productName: productName.trim(),
      createdAt: now,
      updatedAt: now
    });
  }

  try {
    const webhookUrl = `${N8N_BASE_URL}/target-lead-search2`;
    console.log(`[Target Lead Search] Forwarding ${action} to n8n`);
    const requestBody = action === 'search_products'
      ? {
        action,
        query: query.trim(),
        ...(documentId ? { documentId: documentId.trim() } : {})
      }
      : action === 'identify_uploaded_product'
        ? {
          action,
          documentId: documentId.trim()
        }
        : {
        action,
        productId: productId.trim(),
        productName: productName.trim(),
        ...(documentId ? { documentId: documentId.trim() } : {}),
        jobId,
        callbackToken,
        callbackUrl: new URL('/api/target-lead-search/callback', APP_BASE_URL).toString()
      };

    if (action === 'start_lead_search') {
      dispatchTargetLeadSearchJob(jobId, webhookUrl, requestBody);
      return res.status(202).json({
        success: true,
        jobId,
        status: 'running',
        selectedProduct: productName.trim()
      });
    }

    const response = await axios.post(webhookUrl, requestBody, {
      headers: { 'Content-Type': 'application/json' },
      timeout: action === 'identify_uploaded_product' ? 180000 : 120000
    });

    const webhookData = Array.isArray(response.data) && response.data.length === 1
      ? response.data[0]
      : response.data;
    if (!webhookData || typeof webhookData !== 'object' || Array.isArray(webhookData)) {
      throw new Error('Target Lead Search returned an unexpected response.');
    }
    if (webhookData.success === false) {
      if (jobId) targetLeadSearchJobs.delete(jobId);
      return res.status(502).json({
        success: false,
        error: webhookData.error || 'Target Lead Search did not complete successfully.'
      });
    }

    if (action === 'search_products') {
      if (!Array.isArray(webhookData.products)) {
        throw new Error('Target Lead Search returned an invalid product list.');
      }
      return res.json({
        success: webhookData.success === true,
        action: webhookData.action || 'product_selection',
        query: webhookData.query || query.trim(),
        resultsCount: webhookData.resultsCount ?? webhookData.products.length,
        products: webhookData.products,
        allowNewProductUpload: webhookData.allowNewProductUpload === true
      });
    }

    if (action === 'identify_uploaded_product') {
      if (typeof webhookData.productName !== 'string' || !webhookData.productName.trim() ||
        typeof webhookData.productId !== 'string' || !webhookData.productId.trim()) {
        throw new Error('Target Lead Search could not identify a product name from the uploaded document.');
      }
      return res.json({
        success: true,
        action: 'uploaded_product_identified',
        productId: webhookData.productId.trim(),
        productName: webhookData.productName.trim()
      });
    }

    return res.status(502).json({ success: false, error: 'Unexpected target lead search action.' });
  } catch (err) {
    console.error(`[Target Lead Search Proxy Error] ${err.message}`);
    const timedOut = err.code === 'ECONNABORTED' || err.code === 'ETIMEDOUT' ||
      err.response?.status === 524 || err.response?.status === 504;
    const status = timedOut ? 504 : (err.response ? 502 : 500);
    const error = err.response?.data?.error || err.response?.data?.message || err.message;
    return res.status(status).json({ success: false, error });
  }
});



// Endpoint for n8n to sync and index documents to local ChromaDB store
app.post('/api/vector/search', async (req, res) => {
  try {
    const { query, nResults = 5, docId } = req.body;

    if (!query) {
      return res.status(400).json({
        success: false,
        error: 'Query parameter is required.'
      });
    }

    console.log(
      `[Vector Search] Searching ChromaDB: "${query}" | ` +
      `Top: ${nResults} | Document: ${docId || 'ALL DOCUMENTS'}`
    );

    let rawResults = null;
    let chunks = [];

    try {
      // Pass docId to activate document-specific filtering
      rawResults = await chromaService.queryVectorStore(
        query,
        nResults,
        docId || undefined
      );

      if (rawResults?.documents?.[0]) {
        rawResults.documents[0].forEach((docText, index) => {
          const metadata = rawResults.metadatas?.[0]?.[index] || {};

          chunks.push({
            text: docText,
            fileName: metadata.fileName || 'Knowledge Base Document',
            category: metadata.category || 'General',
            product: metadata.product || 'SLT-Mobitel Solution',
            docId: metadata.docId || null
          });
        });
      }

    } catch (chromaErr) {
      console.error(
        `[Vector Search Error] ${chromaErr.message}`
      );

      return res.status(500).json({
        success: false,
        error: chromaErr.message
      });
    }

    return res.json({
      success: true,
      query,
      docId: docId || null,
      searchMode: docId
        ? 'document_specific'
        : 'global_knowledge_base',
      resultsCount: chunks.length,
      chunks,
      results: rawResults
    });

  } catch (err) {
    console.error('[Vector Search Error]', err.message);

    return res.status(500).json({
      success: false,
      error: err.message
    });
  }
});



// ============================================================
// PURE n8n CLOUD ENDPOINTS (STRICT LIVE n8n SCRAPE DATA ONLY)
// ============================================================

// 1. Lead Discovery & Prospecting (Live n8n Cloud Webhook)
app.post('/api/lead-discovery', async (req, res) => {
  try {
    const { prompt } = req.body;
    if (!prompt) {
      return res.status(400).json({ success: false, error: 'Prompt parameter is required.' });
    }

    console.log(`[Lead Discovery] Requesting live n8n scrape for: "${prompt}"`);
    const n8nResults = await queryN8nWebhook('lead-discovery-rainbow-pages', prompt);
    const results = normalizeLeadContactNumbers(normalizeLeadDataSources(n8nResults || []));

    return res.json({
      success: true,
      agent: "Find new businesses (Live n8n Cloud)",
      resultsCount: results.length,
      results
    });
  } catch (err) {
    console.error('[Lead Discovery Proxy Error]', err.message);
    const status = err.response?.status === 524 ? 524 : 500;
    return res.status(status).json({
      success: false,
      error: getFriendlyErrorMessage(err, req.body?.prompt)
    });
  }
});

// 1.5 All Search Results (Comprehensive - All Low/Medium/High Lead Scores Included)
app.post('/api/all-search-results', async (req, res) => {
  try {
    const { prompt } = req.body;
    if (!prompt) {
      return res.status(400).json({ success: false, error: 'Prompt parameter is required.' });
    }

    console.log(`[All Search Results] Requesting comprehensive scrape for: "${prompt}"`);
    const n8nResults = await queryN8nWebhook('lead-discovery-rainbow-pages', prompt);

    // Process all results, computing Lead Score for entries if absent, preserving ALL scores
    const allLeads = normalizeLeadContactNumbers(normalizeLeadDataSources((n8nResults || []).map(item => {
      let score = item['Lead Score'];
      if (!score || score === 'null' || score === 'N/A') {
        const rating = parseFloat(item['Customer Rating']) || 0;
        const size = (item['Size'] || '').toLowerCase();
        if (rating >= 4.0 || size === 'enterprise') score = 'High';
        else if (rating >= 3.0 || size === 'medium') score = 'Medium';
        else score = 'Low';
      }
      return {
        ...item,
        'Lead Score': score
      };
    })));

    return res.json({
      success: true,
      agent: "All Search Results (All Scores)",
      resultsCount: allLeads.length,
      results: allLeads
    });
  } catch (err) {
    console.error('[All Search Results Proxy Error]', err.message);
    const status = err.response?.status === 524 ? 524 : 500;
    return res.status(status).json({
      success: false,
      error: getFriendlyErrorMessage(err, prompt)
    });
  }
});

// Long-running n8n agents
// n8n Cloud drops webhook requests after 100 seconds and these agents often take longer, so n8n
// acknowledges at once, posts the report to the callback route, and the browser polls for it.
function addBackgroundAgent({ webhook, label, buildPrompt }) {
  const jobs = new Map();

  // Format any nested object/array Details into clean readable strings for table rendering
  const buildResponse = n8nResults => {
    const results = (n8nResults || []).map(item => {
      if (item && item.Category && item.Details) {
        return {
          Category: String(item.Category),
          Details: typeof item.Details === 'string' ? item.Details : formatDetailsValue(item.Details)
        };
      }
      return item;
    });
    return { success: true, agent: `${label} (Live n8n Cloud)`, resultsCount: results.length, results };
  };

  app.post(`/api/${webhook}/callback`, (req, res) => {
    const { jobId, callbackToken, success, error, results } = req.body || {};
    const job = jobs.get(jobId);
    if (!job) return res.status(404).json({ success: false, error: `${label} job was not found or has expired.` });
    if (!callbackToken || callbackToken !== job.callbackToken) {
      return res.status(403).json({ success: false, error: `${label} callback token is invalid.` });
    }
    job.callbackToken = null;
    if (success === true && Array.isArray(results)) {
      job.status = 'completed';
      job.result = buildResponse(results);
    } else {
      console.error(`[${label} Callback Error]`, error || 'No results returned');
      job.status = 'failed';
    }
    return res.json({ success: true, jobId, status: job.status });
  });

  app.get(`/api/${webhook}/:jobId`, (req, res) => {
    const { jobId } = req.params;
    const job = jobs.get(jobId);
    if (!job) return res.status(404).json({ success: false, error: 'This search has expired. Please click Search again.' });
    if (job.status === 'running' && Date.now() - job.createdAt > BACKGROUND_JOB_MAX_AGE_MS) {
      job.status = 'failed';
      job.callbackToken = null;
    }
    if (job.status === 'completed') return res.json({ ...job.result, jobId, status: job.status });
    if (job.status === 'failed') {
      return res.json({ success: false, jobId, status: job.status, error: getFriendlyErrorMessage(new Error('agent failed'), job.prompt) });
    }
    return res.json({ success: true, jobId, status: job.status });
  });

  app.post(`/api/${webhook}`, async (req, res) => {
    try {
      const { prompt } = req.body;
      if (!prompt) {
        return res.status(400).json({ success: false, error: 'Prompt parameter is required.' });
      }

      console.log(`[${label}] Requesting live n8n analysis for: "${prompt}"`);
      for (const [existingId, existingJob] of jobs) {
        if (Date.now() - existingJob.createdAt > 2 * BACKGROUND_JOB_MAX_AGE_MS) jobs.delete(existingId);
      }
      const jobId = uuidv4();
      const callbackToken = uuidv4();
      jobs.set(jobId, { status: 'running', callbackToken, prompt, createdAt: Date.now() });

      const response = await axios.post(`${N8N_BASE_URL}/${webhook}`, {
        prompt: buildPrompt(prompt),
        jobId,
        callbackToken,
        callbackUrl: new URL(`/api/${webhook}/callback`, APP_BASE_URL).toString()
      }, { headers: { 'Content-Type': 'application/json' }, timeout: 300000 });

      if (response.data?.message === 'Workflow was started') {
        return res.status(202).json({ success: true, jobId, status: 'running' });
      }

      // A workflow that still answers with the report itself
      jobs.delete(jobId);
      return res.json(buildResponse(parseN8nPayload(response.data)));
    } catch (err) {
      console.error(`[${label} Proxy Error]`, err.message);
      return res.status(500).json({
        success: false,
        error: getFriendlyErrorMessage(err, req.body?.prompt)
      });
    }
  });
}

// 2. Customer Research & Intelligence (Live n8n Cloud Webhook)
addBackgroundAgent({
  webhook: 'customer-research',
  label: 'Customer Research',
  buildPrompt: prompt => `Perform a comprehensive in-depth corporate intelligence research on: "${prompt}". Execute Google search to find leadership, LinkedIn profiles, executives, and company background in Sri Lanka. Return a full intelligence dossier covering:
1. Company Overview (industry, history, operations, scale)
2. Key Decision Makers (names, roles, LinkedIn URLs)
3. Employees & Leadership Team
4. Social Media Presence & Official Website
5. Recent News & Developments
6. Current Technology & Infrastructure
7. Potential Pain Points & SLT-Mobitel Enterprise Opportunities.
Return a structured JSON array with "Category" and "Details" for each section.`
});

// 2.5 Help Improve Service (Live n8n Cloud Webhook)
addBackgroundAgent({
  webhook: 'help-improve-service',
  label: 'Help Improve Service',
  buildPrompt: prompt => `Perform a comprehensive in-depth customer experience (CX), service improvement, and operational intelligence research on: "${prompt}". Execute Google, Facebook, and LinkedIn searches to discover customer reviews, operational complaints, branch service friction, and key CX/IT/Operations leadership in Sri Lanka. Also query the SLT-Mobitel Knowledge Base for tailored enterprise solutions. Return a complete multi-category intelligence report covering:
1. Executive Summary & Sentiment Analysis (sentiment rating, Google & Facebook review breakdown)
2. Key Complaints & Operational Bottlenecks (5-7 specific issues, root cause analysis, customer friction)
3. Identified Leadership & CX Decision Makers (LinkedIn & Facebook executive profiles, titles, relevance)
4. Technology & Infrastructure Gap Analysis (contact center, connectivity, cloud, cybersecurity)
5. SLT-Mobitel Service Improvement Roadmap & Product Solutions (4-6 specific SLT-Mobitel products with Pillar, problem solved, technical capabilities, and measurable SLA impact)
6. Strategic Account Pitch & Engagement Plan (pitch angle, recommended pilot/POC, stakeholder outreach).
Return a structured JSON array with "Category" and "Details" for each section.`
});

// 3. Meeting Preparation Brief (Live n8n Cloud Webhook / ChromaDB Vector RAG)
app.post('/api/meeting-prep', async (req, res) => {
  try {
    const { prompt } = req.body;
    if (!prompt) {
      return res.status(400).json({ success: false, error: 'Prompt parameter is required.' });
    }

    console.log(`[Meeting Prep] Requesting live n8n brief for: "${prompt}"`);
    const enrichedPrompt = `Prepare a comprehensive executive B2B sales meeting brief for: "${prompt}". Research company background, key leadership executives to meet, business pain points, discussion talking points, and tailored SLT-Mobitel Enterprise connectivity and cloud solutions. Return a structured JSON array with Category and Details.`;
    try {
      const n8nResults = await queryN8nWebhook('meeting-prep', enrichedPrompt);
      if (n8nResults && n8nResults.length > 0) {
        const formattedResults = n8nResults.map(item => {
          if (item && item.Category && item.Details) {
            return {
              Category: String(item.Category),
              Details: typeof item.Details === 'string' ? item.Details : formatDetailsValue(item.Details)
            };
          }
          return item;
        });
        return res.json({
          success: true,
          agent: "Meeting Preparation (Live n8n Cloud)",
          resultsCount: formattedResults.length,
          results: formattedResults
        });
      }
    } catch (n8nErr) {
      console.warn(`[Meeting Prep Warning] n8n Cloud query fallback to ChromaDB PDF Vector Store: ${n8nErr.message}`);
    }

    // Dynamic RAG from local ChromaDB Vector Store
    const retrievedChunks = [];
    try {
      const rawResults = await chromaService.queryVectorStore(prompt, 8);
      if (rawResults && rawResults.documents && rawResults.documents[0]) {
        rawResults.documents[0].forEach((docText, index) => {
          const metadata = (rawResults.metadatas && rawResults.metadatas[0]) ? rawResults.metadatas[0][index] : {};
          retrievedChunks.push({ content: docText, metadata: metadata });
        });
      }
    } catch (err) {
      console.warn(`[RAG Meeting Prep Warning] ChromaDB query warning: ${err.message}`);
    }

    const cleanPrompt = prompt.trim();
    let productPitchText = "";
    if (retrievedChunks.length > 0) {
      productPitchText = retrievedChunks.map((chunk, idx) => {
        const docText = chunk.content;
        const productNameMatch = docText.match(/Product Name:\s*([^\r\n]+)/i);
        const pillarMatch = docText.match(/Pillar:\s*([^\r\n]+)/i);

        const prodName = (productNameMatch && productNameMatch[1].trim()) || chunk.metadata.product || `SLT-Mobitel Solution ${idx + 1}`;
        const pillar = (pillarMatch && pillarMatch[1].trim()) || chunk.metadata.pillar || chunk.metadata.category || 'Enterprise Solution';
        
        let cleanDesc = docText
          .replace(/SLT-MOBITEL ENTERPRISE PRODUCT/gi, '')
          .replace(/Pillar:[^\r\n]+/gi, '')
          .replace(/Product Name:[^\r\n]+/gi, '')
          .replace(/Product Description/gi, '')
          .replace(/Business Description/gi, '')
          .replace(/\s+/g, ' ')
          .trim();

        return `${idx + 1}. **${prodName}** [Pillar: ${pillar}]:\n- **Why Recommended**: Custom-tailored for ${cleanPrompt} to resolve infrastructure bottlenecks.\n- **Core Features**: ${cleanDesc}\n- **Sales Pitch Question**: 'How are you currently managing ${prodName.toLowerCase()} performance and uptime across your operations?'\n- **Expected Value**: High availability SLA with dedicated 24/7 SLT-Mobitel engineering support.`;
      }).join('\n\n');
    }

    const meetingBrief = [
      {
        "Section": "Company Insights",
        "Content": `Live Brief for "${cleanPrompt}" from uploaded SLTMobitel Product Knowledge Base.`
      },
      {
        "Section": "Discussion Points & SLT-Mobitel Product Pitch",
        "Content": productPitchText || "No matching product documents found in local ChromaDB vector store."
      }
    ];

    return res.json({
      success: true,
      agent: "Meeting Preparation (ChromaDB RAG)",
      resultsCount: meetingBrief.length,
      results: meetingBrief
    });
  } catch (err) {
    console.error('[Meeting Prep Error]', err.message);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// 4. Product Recommendations (Live n8n Cloud Webhook / ChromaDB Vector RAG)
app.post('/api/recommendations', async (req, res) => {
  try {
    const { prompt } = req.body;
    if (!prompt) {
      return res.status(400).json({ success: false, error: 'Prompt parameter is required.' });
    }

    console.log(`[Recommendations] Requesting live n8n recommendations for: "${prompt}"`);
    try {
      const n8nResults = await queryN8nWebhook('product-recommendation', prompt);
      if (n8nResults && n8nResults.length > 0) {
        return res.json({
          success: true,
          agent: "Product Recommendations (Live n8n Cloud)",
          resultsCount: n8nResults.length,
          results: n8nResults
        });
      }
    } catch (n8nErr) {
      console.warn(`[Product Recommendation Warning] n8n Cloud error: ${n8nErr.message}. Searching local ChromaDB vector store...`);
    }

    // Dynamic vector search on local ChromaDB indexed PDF knowledge base
    const retrievedChunks = [];
    try {
      const rawResults = await chromaService.queryVectorStore(prompt, 8);
      if (rawResults && rawResults.documents && rawResults.documents[0]) {
        rawResults.documents[0].forEach((docText, index) => {
          const metadata = (rawResults.metadatas && rawResults.metadatas[0]) ? rawResults.metadatas[0][index] : {};
          retrievedChunks.push({ content: docText, metadata: metadata });
        });
      }
    } catch (chromaErr) {
      console.warn(`[Product Recommendation Warning] ChromaDB search skipped: ${chromaErr.message}`);
    }

    const cleanPrompt = prompt.trim();
    const recommendations = retrievedChunks.map((chunk, idx) => {
      const docText = chunk.content;
      const productNameMatch = docText.match(/Product Name:\s*([^\r\n]+)/i);
      const pillarMatch = docText.match(/Pillar:\s*([^\r\n]+)/i);

      const prodName = (productNameMatch && productNameMatch[1].trim()) || chunk.metadata.product || `SLT-Mobitel Solution ${idx + 1}`;
      const pillar = (pillarMatch && pillarMatch[1].trim()) || chunk.metadata.pillar || chunk.metadata.category || 'Enterprise Solution';
      
      let cleanDesc = docText
        .replace(/SLT-MOBITEL ENTERPRISE PRODUCT/gi, '')
        .replace(/Pillar:[^\r\n]+/gi, '')
        .replace(/Product Name:[^\r\n]+/gi, '')
        .replace(/Product Description/gi, '')
        .replace(/Business Description/gi, '')
        .replace(/\s+/g, ' ')
        .trim();

      return {
        "Product": prodName,
        "Category": pillar,
        "Why Recommended": `SLT-Mobitel Knowledge Base Vector Match (${pillar}): ${cleanDesc}`,
        "Priority": idx <= 1 ? "High" : idx === retrievedChunks.length - 1 ? "Strategic" : "Medium"
      };
    });

    return res.json({
      success: true,
      agent: "Product Recommendations (ChromaDB RAG)",
      resultsCount: recommendations.length,
      results: recommendations
    });
  } catch (err) {
    console.error('[Recommendation Error]', err.message);
    return res.status(500).json({ success: false, error: getFriendlyErrorMessage(err, req.body?.prompt) });
  }
});

// 6. Send Results Email (Live n8n Cloud Webhook Proxy)
app.post(['/api/send-results-email', '/api/n8n/send-results-email'], async (req, res) => {
  try {
    const { email, subject, agentName, results } = req.body;
    if (!email) {
      return res.status(400).json({ success: false, error: 'Recipient email is required.' });
    }

    console.log(`[Email Results] Sending report for "${agentName}" to: ${email}`);

    // Build styled HTML report table for the email body
    let htmlTable = '';
    if (results && Array.isArray(results) && results.length > 0) {
      const columns = Object.keys(results[0]);
      const headerHtml = columns.map(c => `<th style="padding: 10px 14px; background: #0066FF; color: white; text-align: left; font-size: 12px; font-weight: bold; text-transform: uppercase;">${c}</th>`).join('');
      const rowsHtml = results.map((row, idx) => {
        const bg = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
        const cells = columns.map(c => {
          let val = row[c] || '';
          if (typeof val === 'string') {
            val = val.replace(/\n/g, '<br/>');
          }
          return `<td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0; font-size: 13px; color: #1e293b; line-height: 1.5;">${val}</td>`;
        }).join('');
        return `<tr style="background: ${bg};">${cells}</tr>`;
      }).join('');

      htmlTable = `
        <table style="width: 100%; border-collapse: collapse; margin-top: 16px; font-family: Arial, sans-serif;">
          <thead><tr>${headerHtml}</tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      `;
    }

    const fullHtmlBody = `
      <div style="font-family: Arial, sans-serif; max-width: 800px; margin: 0 auto; padding: 24px; color: #0f172a; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px;">
        <div style="border-bottom: 2px solid #0066FF; padding-bottom: 16px; margin-bottom: 20px;">
          <h2 style="color: #0066FF; margin: 0; font-size: 22px;">InsightHub — SLTMobitel Sales Intelligence</h2>
        </div>
        <p style="font-size: 15px; margin-bottom: 8px;"><strong>Report:</strong> ${agentName || 'Intelligence Report'}</p>
        <p style="font-size: 13px; color: #64748b; margin-top: 0;">Generated on ${new Date().toLocaleString()} for ${email}</p>
        ${htmlTable}
        <div style="margin-top: 24px; padding-top: 16px; border-top: 1px solid #e2e8f0; font-size: 12px; color: #94a3b8; text-align: center;">
          SLTMobitel Enterprise Sales Intelligence • Confidential & Proprietary
        </div>
      </div>
    `;

    // Forward to n8n Cloud webhook
    const n8nPayload = {
      email: email,
      toEmail: email,
      subject: subject || `InsightHub - ${agentName || 'Sales Intelligence'} Results`,
      agentName: agentName,
      results: results,
      htmlBody: fullHtmlBody,
      html: fullHtmlBody,
      text: JSON.stringify(results, null, 2),
      body: {
        email: email,
        subject: subject || `InsightHub - ${agentName || 'Sales Intelligence'} Results`,
        agentName: agentName,
        results: results,
        htmlBody: fullHtmlBody
      }
    };

    const webhookUrl = `${N8N_BASE_URL}/send-results-email`;
    console.log(`[Email Proxy] Forwarding to n8n webhook: ${webhookUrl}`);
    const n8nRes = await axios.post(webhookUrl, n8nPayload, {
      headers: { 'Content-Type': 'application/json' },
      timeout: 30000
    });

    return res.json({
      success: true,
      message: `Results successfully emailed to ${email}`,
      n8nResponse: n8nRes.data
    });
  } catch (err) {
    console.error('[Email Proxy Error]', err.message);
    const errText = err.response?.data?.error || err.response?.data?.message || err.message || '';
    return res.status(500).json({
      success: false,
      error: `Email service error: ${errText}`
    });
  }
});

// Multer Storage Configuration for KYC Images (NIC + Face)
const KYC_UPLOADS_DIR = process.env.KYC_UPLOADS_DIR || (process.env.UPLOADS_DIR ? path.join(process.env.UPLOADS_DIR, 'kyc') : path.join(__dirname, 'uploads', 'kyc'));
if (!fs.existsSync(KYC_UPLOADS_DIR)) {
  fs.mkdirSync(KYC_UPLOADS_DIR, { recursive: true });
}

const kycStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, KYC_UPLOADS_DIR),
  filename: (req, file, cb) => {
    const unique = Date.now() + '-' + Math.round(Math.random() * 1E9);
    const ext = path.extname(file.originalname) || '.jpg';
    cb(null, `${file.fieldname}-${unique}${ext}`);
  }
});

const kycUpload = multer({
  storage: kycStorage,
  limits: { fileSize: 15 * 1024 * 1024 }
});

// Generic Email Dispatcher
const sendEmailNotification = async ({ toEmail, subject, htmlBody }) => {
  try {
    const fromEmail = process.env.SMTP_FROM_EMAIL || 'insighthub-noreply@slt.com.lk';
    const payload = {
      email: toEmail,
      toEmail: toEmail,
      recipientEmail: toEmail,
      fromEmail: fromEmail,
      subject: subject,
      htmlBody: htmlBody,
      html: htmlBody,
      body: {
        email: toEmail,
        toEmail: toEmail,
        recipientEmail: toEmail,
        fromEmail: fromEmail,
        subject: subject,
        htmlBody: htmlBody
      }
    };
    await axios.post(`${N8N_BASE_URL}/send-results-email`, payload, {
      headers: { 'Content-Type': 'application/json' },
      timeout: 25000
    });
    console.log(`[Email Notification] Dispatched email to: ${toEmail}`);
    return true;
  } catch (err) {
    console.warn(`[Email Notification Warning] Failed to send email to ${toEmail}: ${err.message}`);
    return false;
  }
};

// ==========================================
// MICROSOFT SSO & ACCESS CONTROL ROUTES
// ==========================================

// Extract corporate work email from Entra ID token claims, normalizing B2B guest #EXT# UPNs if needed
const extractEmailFromClaims = (payload = {}) => {
  const candidates = [payload.email, payload.preferred_username, payload.upn, payload.unique_name];
  for (const raw of candidates) {
    if (!raw) continue;
    const val = String(raw).toLowerCase().trim();
    if (!val.includes('#ext#')) return val;
  }
  for (const raw of candidates) {
    if (!raw) continue;
    const val = String(raw).toLowerCase().trim();
    if (val.includes('#ext#')) {
      const prefix = val.split('#ext#')[0];
      const splitIdx = prefix.lastIndexOf('_');
      if (splitIdx > 0) {
        return `${prefix.slice(0, splitIdx)}@${prefix.slice(splitIdx + 1)}`;
      }
    }
  }
  return '';
};

// 0. Microsoft OAuth Code Exchange Fallback Endpoint
app.post('/api/auth/ms-code-exchange', async (req, res) => {
  try {
    const { code, redirectUri } = req.body;
    if (!code) {
      return res.status(400).json({ success: false, error: 'Authorization code is required.' });
    }

    const tenantId = process.env.AZURE_TENANT_ID || '534253fc-dfb6-462f-b5ca-cbe81939f5ee';
    const clientId = process.env.AZURE_CLIENT_ID || '437e0ec1-9151-438f-9ddb-d86e6e25527d';
    const clientOrigin = req.headers.origin || APP_BASE_URL;
    const finalRedirectUri = redirectUri || `${clientOrigin}/login`;

    const tokenEndpoint = `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`;
    
    const params = new URLSearchParams();
    params.append('client_id', clientId);
    params.append('grant_type', 'authorization_code');
    params.append('code', code);
    params.append('redirect_uri', finalRedirectUri);
    params.append('scope', 'openid profile email User.Read');

    const tokenRes = await axios.post(tokenEndpoint, params.toString(), {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
    });

    const tokenData = tokenRes.data;
    let email = '';
    let name = '';

    if (tokenData.id_token) {
      const parts = tokenData.id_token.split('.');
      if (parts.length >= 2) {
        const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
        email = extractEmailFromClaims(payload);
        name = payload.name || payload.given_name || (email ? email.split('@')[0] : '');
      }
    }

    if (!email) {
      return res.status(400).json({ success: false, error: 'Could not extract user identity from Microsoft token.' });
    }

    const accessResult = userService.verifyAccess(email);

    res.json({
      success: true,
      email,
      name,
      ...accessResult
    });
  } catch (err) {
    console.error('[MS Code Exchange Error]', err.response?.data || err.message);
    res.status(400).json({
      success: false,
      error: err.response?.data?.error_description || err.message || 'Failed to exchange Microsoft authorization code.'
    });
  }
});

// 1. Verify Access for Authenticated Microsoft Work User
app.post('/api/auth/verify-access', (req, res) => {
  try {
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ success: false, approved: false, error: 'Email is required.' });
    }

    const result = userService.verifyAccess(email);
    res.json({
      success: true,
      ...result,
    });
  } catch (err) {
    console.error('[Verify Access Error]', err);
    res.status(500).json({ success: false, approved: false, error: err.message });
  }
});

// 2. Self-Service Access Request (From Microsoft Authenticated User)
app.post('/api/auth/request-access', async (req, res) => {
  try {
    const { name, email, company, section, subSection, designation, userType, rebmArea, serviceNumber, mobileNumber, note } = req.body;

    if (!email) {
      return res.status(400).json({
        success: false,
        error: 'Microsoft Work Email is required.'
      });
    }

    const result = userService.requestAccess({
      name: name || email.split('@')[0],
      email: email,
      company: company || (email.toLowerCase().includes('@mobitel.lk') ? 'Mobitel' : 'SLT'),
      section: section || (email.toLowerCase().includes('@mobitel.lk') ? 'Mobitel SME' : 'Enterprise Large'),
      subSection: subSection || rebmArea || '',
      designation: designation || 'Account Manager',
      userType,
      rebmArea,
      serviceNumber: serviceNumber || '',
      mobileNumber: mobileNumber || '',
      note: note || ''
    });

    if (result.alreadyApproved) {
      return res.json({
        success: true,
        alreadyApproved: true,
        message: 'Your account is already authorized! Please sign in.',
        user: result.user
      });
    }

    const user = result.user;
    const clientOrigin = req.headers.origin || APP_BASE_URL;
    const approveUrl = `${clientOrigin}/approval-action?action=approve&token=${user.approvalToken}`;
    const declineUrl = `${clientOrigin}/approval-action?action=decline&token=${user.declineToken}`;
    const adminPortalUrl = `${clientOrigin}/admin`;

    const adminEmailHtml = `
      <div style="font-family: Arial, sans-serif; max-width: 650px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
        <div style="background: linear-gradient(135deg, #0066FF 0%, #10b981 100%); padding: 28px 36px;">
          <h1 style="color: white; margin: 0; font-size: 22px;">InsightHub Access Request</h1>
          <p style="color: rgba(255,255,255,0.9); margin: 6px 0 0; font-size: 13px;">SLT Mobitel — Enterprise Sales Intelligence</p>
        </div>
        <div style="padding: 28px 36px;">
          <h2 style="color: #0f172a; margin: 0 0 16px; font-size: 18px;">New User Requesting Platform Access</h2>
          <p style="color: #475569; font-size: 14px; line-height: 1.5; margin-bottom: 20px;">
            A user has authenticated via Microsoft Entra ID (@slt.com.lk / @mobitel.lk) and is requesting access to InsightHub:
          </p>

          <table style="width: 100%; border-collapse: collapse; margin-bottom: 24px; background: #f8fafc; border-radius: 8px; overflow: hidden; border: 1px solid #e2e8f0;">
            <tr>
              <td style="padding: 12px 16px; font-weight: bold; color: #475569; width: 35%; border-bottom: 1px solid #e2e8f0;">Section:</td>
              <td style="padding: 12px 16px; color: #0066FF; font-weight: bold; border-bottom: 1px solid #e2e8f0;">${user.section || 'Enterprise Large'}</td>
            </tr>
            ${user.section === 'SME' && user.subSection ? `
            <tr>
              <td style="padding: 12px 16px; font-weight: bold; color: #475569; border-bottom: 1px solid #e2e8f0;">SME Sub-Section:</td>
              <td style="padding: 12px 16px; color: #0f172a; font-weight: bold; border-bottom: 1px solid #e2e8f0;">${user.subSection}</td>
            </tr>
            ` : ''}
            <tr>
              <td style="padding: 12px 16px; font-weight: bold; color: #475569; border-bottom: 1px solid #e2e8f0;">Designation / Status:</td>
              <td style="padding: 12px 16px; color: #10b981; font-weight: bold; border-bottom: 1px solid #e2e8f0;">${user.designation || 'Account Manager'}</td>
            </tr>
            <tr>
              <td style="padding: 12px 16px; font-weight: bold; color: #475569; border-bottom: 1px solid #e2e8f0;">Full Name:</td>
              <td style="padding: 12px 16px; color: #0f172a; border-bottom: 1px solid #e2e8f0;">${user.name}</td>
            </tr>
            <tr>
              <td style="padding: 12px 16px; font-weight: bold; color: #475569; border-bottom: 1px solid #e2e8f0;">Service Number:</td>
              <td style="padding: 12px 16px; color: #0f172a; border-bottom: 1px solid #e2e8f0;">${user.serviceNumber || 'N/A'}</td>
            </tr>
            <tr>
              <td style="padding: 12px 16px; font-weight: bold; color: #475569; border-bottom: 1px solid #e2e8f0;">Mobile Number:</td>
              <td style="padding: 12px 16px; color: #0f172a; border-bottom: 1px solid #e2e8f0;">${user.mobileNumber || 'N/A'}</td>
            </tr>
            <tr>
              <td style="padding: 12px 16px; font-weight: bold; color: #475569; border-bottom: 1px solid #e2e8f0;">Microsoft Work Email:</td>
              <td style="padding: 12px 16px; color: #0066FF; font-weight: bold; border-bottom: 1px solid #e2e8f0;">${user.email}</td>
            </tr>
            ${user.note ? `
            <tr>
              <td style="padding: 12px 16px; font-weight: bold; color: #475569; border-bottom: 1px solid #e2e8f0;">User Note:</td>
              <td style="padding: 12px 16px; color: #0f172a; border-bottom: 1px solid #e2e8f0;">${user.note}</td>
            </tr>
            ` : ''}
            <tr>
              <td style="padding: 12px 16px; font-weight: bold; color: #475569;">Request Date:</td>
              <td style="padding: 12px 16px; color: #64748b;">${new Date().toLocaleString()}</td>
            </tr>
          </table>

          <div style="margin-top: 28px; padding-top: 20px; border-top: 1px solid #e2e8f0; text-align: center;">
            <p style="font-size: 14px; font-weight: bold; color: #0f172a; margin-bottom: 16px;">1-Click Administrator Action:</p>
            <div style="display: flex; gap: 16px; justify-content: center; margin-bottom: 16px;">
              <a href="${approveUrl}" style="background: #10b981; color: #ffffff; text-decoration: none; padding: 12px 28px; border-radius: 8px; font-weight: bold; font-size: 14px; display: inline-block; box-shadow: 0 4px 12px rgba(16, 185, 129, 0.3);">
                ✓ Grant Access
              </a>
              <a href="${declineUrl}" style="background: #ef4444; color: #ffffff; text-decoration: none; padding: 12px 28px; border-radius: 8px; font-weight: bold; font-size: 14px; display: inline-block; box-shadow: 0 4px 12px rgba(239, 68, 68, 0.3);">
                ✕ Decline
              </a>
            </div>
            <p style="font-size: 12px; color: #64748b; margin-top: 16px;">
              Manage all users in the <a href="${adminPortalUrl}" style="color: #0066FF; text-decoration: underline;">Admin Portal</a>.
            </p>
          </div>
        </div>
        <div style="background: #f8fafc; padding: 16px; text-align: center; border-top: 1px solid #e2e8f0; font-size: 12px; color: #94a3b8;">
          SLTMobitel Enterprise Security & Access Control • Automated Notification
        </div>
      </div>
    `;

    // Dispatch email to all Admins
    ADMIN_EMAILS.forEach(adminEmail => {
      sendEmailNotification({
        toEmail: adminEmail,
        subject: `[Access Request] New InsightHub Access Request: ${user.name} (${user.userType} - ${user.rebmArea})`,
        htmlBody: adminEmailHtml
      });
    });

    res.json({
      success: true,
      message: 'Access request submitted successfully! The administrator has been notified. You will receive an email once approved.',
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        userType: user.userType,
        rebmArea: user.rebmArea,
        status: user.status
      }
    });
  } catch (err) {
    console.error('[Request Access Error]', err);
    res.status(400).json({ success: false, error: err.message });
  }
});

// Helper to verify admin authorization for API calls
const verifyAdminRequest = (req) => {
  const requesterEmail = (
    req.headers['x-user-email'] ||
    req.query.requesterEmail ||
    req.body?.requesterEmail ||
    ''
  ).trim().toLowerCase();

  if (!requesterEmail) return false;
  if (ADMIN_EMAILS.includes(requesterEmail)) return true;
  const verified = userService.verifyAccess(requesterEmail);
  return !!(verified.approved && verified.role === 'admin');
};

// 3. Admin Pre-Authorizes / Invites User
app.post('/api/admin/invite-user', async (req, res) => {
  try {
    if (!verifyAdminRequest(req)) {
      return res.status(403).json({ success: false, error: 'Access denied. Administrator privileges required.' });
    }
    const { email, name, company, section, subSection, designation, userType, rebmArea, serviceNumber, mobileNumber, role, invitedBy } = req.body;

    if (!email) {
      return res.status(400).json({ success: false, error: 'Email address is required.' });
    }

    const { user, isNew } = userService.inviteUser({
      email,
      name,
      company: company || (email.toLowerCase().includes('@mobitel.lk') ? 'Mobitel' : 'SLT'),
      section: section || (email.toLowerCase().includes('@mobitel.lk') ? 'Mobitel SME' : 'Enterprise Large'),
      subSection: subSection || rebmArea || '',
      designation: designation || 'Account Manager',
      userType,
      rebmArea,
      serviceNumber,
      mobileNumber,
      role,
      invitedBy: invitedBy || 'Administrator'
    });

    const clientOrigin = req.headers.origin || APP_BASE_URL;
    const loginUrl = `${clientOrigin}/login`;

    const sectionDisplay = user.section === 'SME'
      ? `SME (${user.subSection})`
      : user.section;

    const inviteEmailHtml = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
        <div style="background: linear-gradient(135deg, #0066FF 0%, #10b981 100%); padding: 28px 36px;">
          <h1 style="color: white; margin: 0; font-size: 22px;">Access Granted to InsightHub 🎉</h1>
          <p style="color: rgba(255,255,255,0.9); margin: 6px 0 0; font-size: 13px;">SLT Mobitel — Enterprise Sales Intelligence Platform</p>
        </div>
        <div style="padding: 28px 36px;">
          <h2 style="color: #0f172a; margin: 0 0 12px; font-size: 18px;">Hello ${user.name},</h2>
          <p style="color: #475569; font-size: 14px; line-height: 1.6; margin-bottom: 20px;">
            An administrator has granted you access to <strong>InsightHub</strong> as a <strong>${user.designation || 'Account Manager'}</strong> in <strong>${sectionDisplay}</strong>. You can now sign in using your official SLT Microsoft Work Account (<code>${user.email}</code>) to access lead discovery and sales intelligence tools.
          </p>
          <div style="text-align: center; margin: 28px 0;">
            <a href="${loginUrl}" style="background: #0066FF; color: #ffffff; text-decoration: none; padding: 14px 32px; border-radius: 8px; font-weight: bold; font-size: 15px; display: inline-block; box-shadow: 0 4px 14px rgba(0, 102, 255, 0.35);">
              Sign In with Microsoft Work Account →
            </a>
          </div>
          <p style="color: #64748b; font-size: 12px; line-height: 1.5;">
            Or copy and paste this link into your browser:<br/>
            <a href="${loginUrl}" style="color: #0066FF; word-break: break-all;">${loginUrl}</a>
          </p>
        </div>
        <div style="background: #f8fafc; padding: 16px; text-align: center; border-top: 1px solid #e2e8f0; font-size: 12px; color: #94a3b8;">
          SLTMobitel Enterprise Sales Intelligence • Confidential
        </div>
      </div>
    `;

    // Dispatch invitation email
    sendEmailNotification({
      toEmail: user.email,
      subject: `[InsightHub Access Granted] Administrator has authorized your ${user.designation || 'Account Manager'} account`,
      htmlBody: inviteEmailHtml
    });

    res.json({
      success: true,
      message: `Access granted to ${user.email} (${user.userType})! An invitation email has been sent.`,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        section: user.section,
        subSection: user.subSection,
        designation: user.designation,
        userType: user.userType,
        department: user.department,
        serviceNumber: user.serviceNumber,
        mobileNumber: user.mobileNumber,
        status: user.status,
        role: user.role
      }
    });
  } catch (err) {
    console.error('[Invite User Error]', err);
    res.status(400).json({ success: false, error: err.message });
  }
});

// 4. Email 1-Click Action Handler (Approve / Decline from Admin Email)
// 4a. Read-Only Action Preview (Safe for Email Crawlers & Pre-Fetchers)
app.get('/api/auth/action-preview/:action/:token', (req, res) => {
  try {
    const { action, token } = req.params;
    if (!token || !action) {
      return res.status(400).json({ success: false, error: 'Action and token are required.' });
    }

    let user = null;
    if (action === 'approve') {
      user = userService.getUserByApprovalToken(token);
    } else if (action === 'decline') {
      user = userService.getUserByDeclineToken(token);
    } else {
      return res.status(400).json({ success: false, error: 'Invalid action type.' });
    }

    if (!user) {
      return res.status(404).json({
        success: false,
        error: 'This action link is invalid, expired, or has already been completed.'
      });
    }

    const alreadyHandled = user.status === 'approved' || user.status === 'declined';

    return res.json({
      success: true,
      alreadyHandled,
      action,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        section: user.section || 'Enterprise Large',
        subSection: user.subSection || user.rebmArea || '',
        designation: user.designation || 'Account Manager',
        userType: user.userType || `${user.section} (${user.designation})`,
        serviceNumber: user.serviceNumber || '',
        mobileNumber: user.mobileNumber || '',
        note: user.note || '',
        status: user.status,
        requestedAt: user.requestedAt || user.createdAt,
        handledAt: user.approvedAt || user.declinedAt || null,
        handledBy: user.approvedBy || user.declinedBy || null,
        declineReason: user.declineReason || null
      }
    });
  } catch (err) {
    console.error('[Action Preview Error]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// 4b. Explicit Administrator Action Execution (Requires POST with Confirmation)
app.post('/api/auth/action-execute', async (req, res) => {
  try {
    const { action, token, reason } = req.body;
    const clientOrigin = req.headers.origin || APP_BASE_URL;

    if (!action || !token) {
      return res.status(400).json({ success: false, error: 'Action and token are required.' });
    }

    if (action === 'approve') {
      const user = userService.getUserByApprovalToken(token);
      if (!user) {
        return res.status(400).json({
          success: false,
          error: 'This approval link has already been used or is invalid.'
        });
      }

      if (user.status === 'approved') {
        return res.json({
          success: true,
          action: 'approved',
          alreadyApproved: true,
          message: `User ${user.name} (${user.email}) is already approved.`,
          user: { name: user.name, email: user.email, status: user.status }
        });
      }

      userService.approveUser(user, 'Email Confirmation Action');

      // Send confirmation email to the user
      const loginUrl = `${clientOrigin}/login`;
      const userApprovedEmailHtml = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
          <div style="background: linear-gradient(135deg, #0066FF 0%, #10b981 100%); padding: 28px 36px;">
            <h1 style="color: white; margin: 0; font-size: 22px;">Access Request Approved! 🎉</h1>
            <p style="color: rgba(255,255,255,0.9); margin: 6px 0 0; font-size: 13px;">SLT Mobitel — InsightHub Access Granted</p>
          </div>
          <div style="padding: 28px 36px;">
            <h2 style="color: #0f172a; margin: 0 0 12px; font-size: 18px;">Welcome to InsightHub, ${user.name}</h2>
            <p style="color: #475569; font-size: 14px; line-height: 1.6; margin-bottom: 20px;">
              Your access request has been approved by the system administrator. You can now sign in with your SLT Microsoft Work Account.
            </p>
            <div style="text-align: center; margin: 28px 0;">
              <a href="${loginUrl}" style="background: #0066FF; color: #ffffff; text-decoration: none; padding: 14px 32px; border-radius: 8px; font-weight: bold; font-size: 15px; display: inline-block; box-shadow: 0 4px 14px rgba(0, 102, 255, 0.35);">
                Sign In with Microsoft →
              </a>
            </div>
          </div>
          <div style="background: #f8fafc; padding: 16px; text-align: center; border-top: 1px solid #e2e8f0; font-size: 12px; color: #94a3b8;">
            SLTMobitel Enterprise Sales Intelligence • Confidential
          </div>
        </div>
      `;

      sendEmailNotification({
        toEmail: user.email,
        subject: `Your InsightHub Access Request Has Been Approved! 🎉`,
        htmlBody: userApprovedEmailHtml
      });

      return res.json({
        success: true,
        action: 'approved',
        message: `User ${user.name} (${user.email}) has been successfully approved! An activation email has been dispatched.`,
        user: { name: user.name, email: user.email, status: user.status }
      });

    } else if (action === 'decline') {
      const user = userService.getUserByDeclineToken(token);
      if (!user) {
        return res.status(400).json({
          success: false,
          error: 'This decline link has already been used or is invalid.'
        });
      }

      if (user.status === 'declined') {
        return res.json({
          success: true,
          action: 'declined',
          alreadyDeclined: true,
          message: `Access request for ${user.name} (${user.email}) was already declined.`,
          user: { name: user.name, email: user.email, status: user.status }
        });
      }

      userService.declineUser(user, reason || 'Registration declined by administrator', 'Email Confirmation Action');

      const userDeclinedEmailHtml = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
          <div style="background: #ef4444; padding: 24px 36px;">
            <h1 style="color: white; margin: 0; font-size: 20px;">InsightHub Access Request Status</h1>
          </div>
          <div style="padding: 28px 36px;">
            <h2 style="color: #0f172a; margin: 0 0 12px; font-size: 18px;">Hello ${user.name},</h2>
            <p style="color: #475569; font-size: 14px; line-height: 1.6; margin-bottom: 16px;">
              Your access request for InsightHub could not be approved at this time.
            </p>
            ${reason ? `<p style="color: #334155; font-size: 13px; background: #f1f5f9; padding: 12px; border-radius: 6px; border-left: 3px solid #ef4444;"><strong>Reason:</strong> ${reason}</p>` : ''}
            <p style="color: #64748b; font-size: 13px; line-height: 1.5; margin-top: 16px;">
              If you believe this was in error, please contact your internal system administrator or department head.
            </p>
          </div>
        </div>
      `;

      sendEmailNotification({
        toEmail: user.email,
        subject: `InsightHub Access Request Status Update`,
        htmlBody: userDeclinedEmailHtml
      });

      return res.json({
        success: true,
        action: 'declined',
        message: `Access request for ${user.name} (${user.email}) has been declined.`,
        user: { name: user.name, email: user.email, status: user.status }
      });
    } else {
      return res.status(400).json({ success: false, error: 'Invalid action.' });
    }
  } catch (err) {
    console.error('[Action Execute Error]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// 4c. Safe Browser Redirect for Direct Link Clicks (Safe against automated link scanners)
app.get('/api/auth/action/:action/:token', (req, res) => {
  const { action, token } = req.params;
  const clientOrigin = req.headers.origin || APP_BASE_URL;
  return res.redirect(`${clientOrigin}/approval-action?action=${encodeURIComponent(action)}&token=${encodeURIComponent(token)}`);
});

// 5. Admin Portal: Get All Registered & Authorized Users
app.get('/api/admin/users', (req, res) => {
  try {
    if (!verifyAdminRequest(req)) {
      return res.status(403).json({ success: false, error: 'Access denied. Administrator privileges required.' });
    }
    const users = userService.getAllUsers();
    res.json({
      success: true,
      count: users.length,
      users: users
    });
  } catch (err) {
    console.error('[Admin Users Error]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Admin Portal: set a user's section / sub-section (used in the reference number of the proposals they generate)
app.post('/api/admin/user-profile', (req, res) => {
  try {
    if (!verifyAdminRequest(req)) {
      return res.status(403).json({ success: false, error: 'Access denied. Administrator privileges required.' });
    }
    const { userId, section, subSection } = req.body || {};
    const user = userService.updateSectionProfile(userId, { section, subSection });
    res.json({ success: true, user });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// Admin Portal: change a user's designation
app.post('/api/admin/user-designation', (req, res) => {
  try {
    if (!verifyAdminRequest(req)) {
      return res.status(403).json({ success: false, error: 'Access denied. Administrator privileges required.' });
    }
    const { userId, designation } = req.body || {};
    const user = userService.updateDesignation(userId, designation);
    res.json({ success: true, user });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// Admin Portal: choose a user's Section Manager (printed as the Secondary Contact of their proposals).
// managerId: a Section Manager's id, 'none', or '' = automatic (same section and sub-section)
app.post('/api/admin/user-manager', (req, res) => {
  try {
    if (!verifyAdminRequest(req)) {
      return res.status(403).json({ success: false, error: 'Access denied. Administrator privileges required.' });
    }
    const { userId, managerId } = req.body || {};
    userService.setManager(userId, managerId);
    res.json({ success: true, user: userService.getAllUsers().find(u => u.id === userId) });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// 6. Admin Portal: User Action (Approve / Decline / Revoke from Admin Dashboard)
app.post('/api/admin/user-action', async (req, res) => {
  try {
    if (!verifyAdminRequest(req)) {
      return res.status(403).json({ success: false, error: 'Access denied. Administrator privileges required.' });
    }
    const { userId, action, reason } = req.body;
    const clientOrigin = req.headers.origin || APP_BASE_URL;

    const user = userService.getUserById(userId);
    if (!user) {
      return res.status(404).json({ success: false, error: 'User not found.' });
    }

    if (action === 'approve') {
      userService.approveUser(user, 'Admin Portal');

      // Dispatch activation email to user
      const loginUrl = `${clientOrigin}/login`;
      const userApprovedEmailHtml = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
          <div style="background: linear-gradient(135deg, #0066FF 0%, #10b981 100%); padding: 28px 36px;">
            <h1 style="color: white; margin: 0; font-size: 22px;">InsightHub Access Approved! 🎉</h1>
            <p style="color: rgba(255,255,255,0.9); margin: 6px 0 0; font-size: 13px;">SLT Mobitel — InsightHub Access Granted</p>
          </div>
          <div style="padding: 28px 36px;">
            <h2 style="color: #0f172a; margin: 0 0 12px; font-size: 18px;">Welcome to InsightHub, ${user.name}</h2>
            <p style="color: #475569; font-size: 14px; line-height: 1.6; margin-bottom: 20px;">
              Your access request has been approved by the system administrator. You can now sign in using your SLT Microsoft Work Account.
            </p>
            <div style="text-align: center; margin: 28px 0;">
              <a href="${loginUrl}" style="background: #0066FF; color: #ffffff; text-decoration: none; padding: 14px 32px; border-radius: 8px; font-weight: bold; font-size: 15px; display: inline-block; box-shadow: 0 4px 14px rgba(0, 102, 255, 0.35);">
                Sign In with Microsoft →
              </a>
            </div>
          </div>
        </div>
      `;

      sendEmailNotification({
        toEmail: user.email,
        subject: `Your InsightHub Access Has Been Approved! 🎉`,
        htmlBody: userApprovedEmailHtml
      });

      return res.json({
        success: true,
        message: `User ${user.name} (${user.email}) approved successfully. Notification email dispatched.`,
        user: { id: user.id, name: user.name, email: user.email, status: user.status }
      });

    } else if (action === 'delete') {
      const deletedEmail = user.email;
      const deletedName = user.name;
      userService.deleteUser(user);

      return res.json({
        success: true,
        message: `User ${deletedName} (${deletedEmail}) permanently removed from database.`,
        deletedUserId: userId
      });

    } else if (action === 'decline' || action === 'revoke') {
      if (action === 'revoke') {
        userService.revokeAccess(user, 'Admin Portal');
      } else {
        userService.declineUser(user, reason || 'Declined by Administrator', 'Admin Portal');
      }

      return res.json({
        success: true,
        message: `User ${user.name} status updated to ${user.status}.`,
        user: { id: user.id, name: user.name, email: user.email, status: user.status }
      });
    } else {
      return res.status(400).json({ success: false, error: 'Invalid action.' });
    }
  } catch (err) {
    console.error('[Admin Action Error]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// 7. USER SEARCH HISTORY ENDPOINTS
// ============================================================

// Save or update a search session
app.post('/api/search-history/save', (req, res) => {
  try {
    const { userEmail, agentId, agentName, prompt, results } = req.body;
    if (!prompt) {
      return res.status(400).json({ success: false, error: 'Prompt is required.' });
    }
    const saved = searchHistoryService.saveSearch({
      userEmail,
      agentId,
      agentName,
      prompt,
      results
    });
    res.json({ success: true, search: saved });
  } catch (err) {
    console.error('[Search History Save Error]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Get all search history for a user
app.get('/api/search-history', (req, res) => {
  try {
    const userEmail = req.query.email || 'guest';
    const history = searchHistoryService.getUserHistory(userEmail);
    res.json({ success: true, count: history.length, history });
  } catch (err) {
    console.error('[Search History Get Error]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Get a single saved search with full leads
app.get('/api/search-history/:id', (req, res) => {
  try {
    const userEmail = req.query.email || 'guest';
    const item = searchHistoryService.getSearchById(userEmail, req.params.id);
    if (!item) {
      return res.status(404).json({ success: false, error: 'Search history item not found.' });
    }
    res.json({ success: true, search: item });
  } catch (err) {
    console.error('[Search History Detail Error]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Delete a single saved search
app.delete('/api/search-history/:id', (req, res) => {
  try {
    const userEmail = req.query.email || 'guest';
    const deleted = searchHistoryService.deleteSearch(userEmail, req.params.id);
    res.json({ success: deleted });
  } catch (err) {
    console.error('[Search History Delete Error]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Clear all search history for a user
app.delete('/api/search-history', (req, res) => {
  try {
    const userEmail = req.query.email || 'guest';
    searchHistoryService.clearUserHistory(userEmail);
    res.json({ success: true, message: 'All search history cleared.' });
  } catch (err) {
    console.error('[Search History Clear Error]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

const { indexPdfPortfolioToChroma } = require('./services/pdfIndexerService');

// Global Error Handling Middleware
app.use((err, req, res, next) => {
  console.error('[Global Server Error]', err);
  const status = err.status || (err.name === 'MulterError' ? 400 : 500);
  res.status(status).json({
    success: false,
    error: err.message || 'Internal server error occurred.'
  });
});

// Start Server
app.listen(PORT, '0.0.0.0', () => {
  console.log(`====================================================`);
  console.log(` InsightHub Pure n8n Gateway Server running on port ${PORT}`);
  console.log(` n8n Webhook Target: ${N8N_BASE_URL}`);
  console.log(` Health Check: http://localhost:${PORT}/api/health`);
  console.log(` Vector Search: http://localhost:${PORT}/api/vector/search`);
  console.log(`====================================================`);

  // Index official SLTMobitel Product Portfolio PDF to ChromaDB
  indexPdfPortfolioToChroma().catch(err => console.warn('[Startup Indexer Warning]', err.message));
});
