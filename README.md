# InsightHub

InsightHub is a SLT-Mobitel knowledge and business development platform for searching live business information, researching customers, preparing meetings, and generating proposal documents. The React frontend communicates with an Express API, n8n Cloud workflows, and a hybrid local/ChromaDB knowledge store.

**Technology stack:** React 19, Vite, Microsoft Authentication Library (MSAL), Express.js, Node.js 20, n8n Cloud, ChromaDB, JSON/file storage, Docker, and Nginx.

## 1. Project Overview

InsightHub provides approved users with tools for:

- discovering and researching potential business customers;
- searching and maintaining a knowledge base;
- reviewing and exporting search results;
- preparing meetings and recommendations;
- creating product, solution, and combined product-and-solution proposals;
- managing approved users and proposal templates.

The application uses Microsoft identity for sign-in and stores approved-user, document, search-history, proposal, and template records in the local JSON-backed data services. Live business and AI operations are primarily delegated to n8n workflows.

**Intended users:** approved SLT-Mobitel employees, sales teams, proposal authors, and administrators.

## 2. Key Features

- **Microsoft authentication:** MSAL sign-in with account approval and role verification.
- **Access control:** approved-user verification, role-based administration, and request/approval workflows.
- **Business discovery:** live lead discovery, new-business search, customer research, target-lead searches, and meeting preparation.
- **Knowledge management:** PDF, Word, Excel, CSV, text, and JSON document upload, text extraction, chunking, vector indexing, and semantic search.
- **Hybrid vector search:** ChromaDB-backed search with an in-memory/file-based vector fallback.
- **Proposal generation:** product, solution, and combined product-plus-solution proposal workflows.
- **Template administration:** DOCX template uploads, draft review, AI-assisted mapping, activation, download, and version management.
- **Proposal exports:** DOCX and PDF export, saved proposal history, status updates, reports, statistics, and diagrams.
- **Search history:** save, list, view, and delete previous searches.
- **Monitoring:** Prometheus metrics, storage and ChromaDB probes, health endpoints, and monitoring authentication.
- **Data export:** search results can be prepared for email or exported for reporting.

## 3. System Architecture

```mermaid
flowchart TD
    U[Approved Employee] --> F[React + Vite Frontend]
    F -->|MSAL Authentication| M[Microsoft Identity Platform]
    F -->|HTTPS / JSON| N[Nginx Reverse Proxy]
    N --> A[Express API on Port 5000]
    A --> AU[Authentication and Access Control]
    A --> P[Proposal Services]
    A --> D[Document Processing]
    A --> H[Search History Service]
    A -->|HTTP| N8[n8n Cloud Workflows]
    D --> C[ChromaDB]
    D -->|Fallback| V[Local Vector Store]
    AU --> J[(JSON Data Files)]
    P --> J
    H --> J
    P --> UP[Uploaded Documents and Proposal Files]
```

| Component | Responsibility |
| --- | --- |
| React/Vite frontend | User interface, MSAL sign-in, route protection, dashboards, search, and proposal editing |
| Nginx | Serves the production frontend and proxies `/api/*` requests to the backend |
| Express backend | API routing, access checks, document processing, vector search, and proposal orchestration |
| n8n Cloud | Live business discovery and AI-assisted research/proposal workflows |
| ChromaDB | Primary vector database for knowledge-base search |
| Local JSON/vector storage | Application state, approved users, metadata, history, and fallback vector embeddings |
| Proposal services | DOCX template management, proposal rendering, exports, revisions, diagrams, and reports |
| Monitoring module | HTTP metrics and storage/ChromaDB health probes |

A typical request follows this path: the frontend sends an API request → Nginx routes `/api` traffic to Express → Express validates the user header or protected route data → n8n, ChromaDB, or local services perform the operation → Express returns JSON or a generated file.

## 4. Project Structure

```text
insighthub/
├── backend/
│   ├── data/                  # JSON application state
│   ├── monitoring/            # Prometheus metrics and health probes
│   ├── proposal/              # Proposal schemas and rendering settings
│   ├── routes/                # Proposal and template route modules
│   ├── services/              # Business, storage, search, proposal, and auth services
│   ├── templates/             # Default proposal DOCX templates
│   ├── test/                  # Node.js tests
│   ├── .env.example
│   ├── Dockerfile
│   ├── package.json
│   └── server.js              # Express application entry point
├── frontend/
│   ├── public/
│   ├── src/
│   │   ├── components/
│   │   ├── pages/
│   │   └── utils/
│   ├── nginx.conf
│   ├── Dockerfile
│   └── package.json
├── chroma_db/                 # Local ChromaDB data (if used locally)
├── docs/                      # Monitoring and technical documentation
├── n8n-workflows/             # Exported n8n workflow definitions
├── scripts/                   # Monitoring and document conversion utilities
├── docker-compose.yml
├── deploy.bat
├── start_backend.bat
├── start_chroma.bat
└── README.md
```

Runtime uploads and proposal documents are stored outside source-controlled data where the environment permits. Configure `DATA_DIR`, `UPLOADS_DIR`, and `PROPOSAL_REFS_FILE` when persistent filesystem locations differ from the defaults.

## 5. Setup Guide

### Prerequisites

- Node.js 20 or later
- npm
- Git
- Microsoft Entra/Azure app registration with a redirect URI for local development
- n8n Cloud access for live discovery and proposal features
- Optional: ChromaDB 8000, LibreOffice/Word tooling for PDF conversion, and SMTP configuration

Windows is supported for local proposal rendering. PDF generation uses LibreOffice or Microsoft Word where available; set `PDF_SKIP_WORD=1` to avoid starting Microsoft Word.

### 1. Clone the repository

```bash
git clone https://github.com/SLTDigitalLab/insighthub.git
cd insighthub
```

### 2. Configure the backend

```bash
cd backend
npm install
cp .env.example .env
```

Important environment variables:

| Variable | Purpose |
| --- | --- |
| `PORT` | Express API port; the default is `5005`, while Docker uses `5000` |
| `CHROMA_URL` | ChromaDB base URL, for example `http://localhost:8000` |
| `CHROMA_COLLECTION` | ChromaDB collection name |
| `ADMIN_EMAIL` | Additional administrator email |
| `APP_BASE_URL` | Public application URL used in approval and action links |
| `N8N_WEBHOOK_BASE` | Base URL for n8n webhook workflows |
| `N8N_PROPOSAL_V2_WEBHOOK_URL` | Product proposal AI webhook |
| `N8N_PROPOSAL_MAPPER_WEBHOOK_URL` | Template mapping webhook |
| `N8N_SOLUTION_WEBHOOK_URL` | Solution proposal AI webhook |
| `N8N_PRODUCT_SOLUTION_WEBHOOK_URL` | Combined proposal AI webhook |
| `SOLUTION_AGENT_RUNS` | Solution agent repetitions, bounded between 1 and 5 |
| `PRODUCT_SOLUTION_AGENT_RUNS` | Combined proposal agent repetitions |
| `METRICS_TOKEN` | Bearer token required by protected monitoring endpoints |
| `MONITORING_ALLOWED_IPS` | Exact IP allowlist for `/metrics` |
| `DATA_DIR` | Optional JSON data directory |
| `UPLOADS_DIR` | Optional uploaded-file directory |
| `PROPOSAL_REFS_FILE` | Optional proposal reference file |

Do not commit secrets or populated `.env` files.

### 3. Start ChromaDB (optional)

On Windows:

```bat
start_chroma.bat
```

Or:

```bash
chroma run --path ./chroma_db --port 8000
```

If ChromaDB is unavailable, document and vector services can use the local JSON vector fallback where supported.

### 4. Start the backend

```bash
cd backend
npm run dev
```

The API listens on `http://localhost:5000` when `PORT=5000`, or on the configured port. Verify:

```bash
curl http://localhost:5000/api/health
```

### 5. Start the frontend

Open another terminal:

```bash
cd frontend
npm install
npm run dev
```

Vite prints the local URL, usually `http://localhost:5173`. The frontend sends `/api/*` calls to the same-origin server; configure Vite proxying or run the API behind Nginx when not using Docker.

To configure MSAL, set `VITE_MSAL_CLIENT_ID` and `VITE_MSAL_TENANT_ID`, or use the application values already in `frontend/src/authConfig.js`. Add the local and production redirect URIs to the app registration.

### 6. Run checks

```bash
# Backend tests
cd backend
node --test test/*.test.js

# Frontend lint and production build
cd ../frontend
npm run lint
npm run build
```

## 6. Deployment Guide

### Docker Compose

The repository includes a Docker Compose deployment with:

- `backend` on host port `5000`;
- `frontend` on host port `80`;
- persistent volumes for backend data and uploads;
- Nginx proxying `/api/*` to `http://backend:5000`.

Before deployment, create a root `.env` with at least:

```dotenv
METRICS_TOKEN=replace-with-a-random-secret
MONITORING_ALLOWED_IPS=127.0.0.1,::1,203.0.113.10
```

Then run:

```bash
docker compose up -d --build
docker compose ps
```

Verify:

```bash
curl http://localhost/api/health
docker compose logs --tail=100 -f backend frontend
```

The compose manifest defines no ChromaDB container. If vector search is required in Docker, run ChromaDB as a service, add it to `insighthub-network`, and set `CHROMA_URL=http://chromadb:8000`.

The Docker backend image and Compose paths may need to match the target server layout. Inspect the build configuration and test `docker compose up --build` in the deployment environment before publishing a release.

### Host deployment

The repository also documents PM2-style backend deployment. A typical Linux release:

1. Deploy or pull the reviewed `main` branch on the server.
2. Install backend dependencies and populate `backend/.env`.
3. Start the backend with `node server.js` or a process manager.
4. Build the frontend:

   ```bash
   cd frontend
   npm ci
   npm run build
   ```

5. Serve `frontend/dist` through Nginx.
6. Configure `/api/` to proxy to the backend port.
7. Configure HTTPS and the public redirect URI for Microsoft authentication.
8. Mount persistent storage for `backend/data`, uploads, proposal versions, and references.
9. Start ChromaDB separately if it is used.
10. Verify health, sign-in, document upload, and proposal export.

### Monitoring

See `docs/MONITORING.md` and `PRODUCTION_ENVIRONMENT_MONITORING.md` for full monitoring configuration.

- Public health: `GET /api/health`
- Storage probe: `GET /api/health/storage`
- ChromaDB probe: `GET /api/health/chromadb`
- Combined monitor probe: `GET /api/health/monitoring`
- Prometheus metrics: `GET /metrics`

Pass `Authorization: Bearer <METRICS_TOKEN>` to monitoring probes. `/metrics` additionally applies `MONITORING_ALLOWED_IPS`.

## 7. API Documentation

The API uses JSON for request and response bodies unless a route explicitly returns a file or binary export. The base URL is `/api`.

**Authentication:** protected frontend routes verify the signed-in email with `POST /api/auth/verify-access`. API proposal administration requests identify the caller with the `x-user-email` header; administrators are recognized by configured/admin-recorded emails.

### Core endpoints

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Public backend health check |
| `GET` | `/api/documents` | List indexed documents |
| `POST` | `/api/documents/upload` | Upload a document for extraction and indexing |
| `DELETE` | `/api/documents/:id` | Remove a document |
| `POST` | `/api/vector/search` | Search the knowledge-base vectors |
| `POST` | `/api/find-new-businesses` | Run live new-business discovery |
| `POST` | `/api/lead-discovery` | Discover leads through n8n |
| `POST` | `/api/target-lead-search` | Start a target-lead search job |
| `GET` | `/api/target-lead-search/:jobId` | Retrieve target-lead search status/results |
| `POST` | `/api/target-lead-search/callback` | Receive target-lead search callbacks |
| `POST` | `/api/meeting-prep` | Generate meeting preparation |
| `POST` | `/api/recommendations` | Generate product recommendations |
| `POST` | `/api/all-search-results` | Aggregate live search results |
| `POST` | `/api/send-results-email` | Send search results by email |
| `POST` | `/api/auth/request-access` | Submit access approval request |
| `POST` | `/api/auth/verify-access` | Verify approved status and role |
| `POST` | `/api/auth/ms-code-exchange` | Exchange Microsoft authorization code |
| `GET` | `/api/admin/users` | List users; administrator operation |
| `POST` | `/api/admin/invite-user` | Invite or provision a user |
| `POST` | `/api/admin/user-profile` | Update a user profile |
| `POST` | `/api/admin/user-action` | Approve or change a user |
| `GET` | `/api/search-history` | List saved searches |
| `POST` | `/api/search-history/save` | Save a search |
| `GET` | `/api/search-history/:id` | Retrieve one saved search |
| `DELETE` | `/api/search-history/:id` | Delete one saved search |
| `DELETE` | `/api/search-history` | Clear saved search history |

### Proposal endpoints

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/proposals/search?q=...` | Search businesses for proposal customer data |
| `GET` | `/api/proposals/products` | List available product catalog entries |
| `POST` | `/api/proposals/generate` | Generate a product proposal |
| `GET` | `/api/proposals/saved` | List saved proposals |
| `GET` | `/api/proposals/report` | Retrieve proposal report data |
| `GET` | `/api/proposals/stats` | Retrieve proposal statistics |
| `GET` | `/api/proposals/:refNo/history` | List proposal revisions |
| `GET` | `/api/proposals/:refNo/download` | Download a proposal |
| `PUT` | `/api/proposals/:refNo/fields` | Update proposal fields |
| `POST` | `/api/proposals/:refNo/status` | Update proposal status |
| `POST` | `/api/proposals/export` | Export generated proposal content |
| `GET` | `/api/proposals/templates` | List proposal template versions |
| `POST` | `/api/proposals/templates/upload` | Upload/activate a template; administrator only |
| `POST` | `/api/proposals/templates/drafts` | Create a template draft; administrator only |
| `GET` | `/api/proposals/templates/:id/download` | Download a template version |

Solution and combined proposal workflows are also mounted under:

- `/api/proposals/solution`
- `/api/proposals/product-solution`
- `/api/proposals/templates/product-solution`

Example document upload:

```bash
curl -X POST http://localhost:5000/api/documents/upload \
  -F "file=@knowledge.pdf"
```

Example vector search:

```bash
curl -X POST http://localhost:5000/api/vector/search \
  -H "Content-Type: application/json" \
  -d '{"query":"enterprise broadband solutions","limit":10}'
```

Example protected search:

```bash
curl -X GET "http://localhost:5000/api/proposals/search?q=Colombo%20hotels" \
  -H "x-user-email: approved.user@slt.com.lk"
```

Common status codes include `200` success, `201`/job creation success, `400` invalid input, `401` authentication required, `403` insufficient role, `404` resource not found, `409` conflicting operation, and `500` server or integration failure.

## 8. Usage Guide

### Sign in and request access

1. Open the InsightHub application and select Microsoft sign-in.
2. If the account is not yet approved, submit an access request.
3. Wait for an administrator to approve the account.
4. Sign in again to access the protected dashboard.

### Search and research

1. Open **Dashboard**.
2. Choose a discovery or research workflow.
3. Enter a customer, location, or business prompt.
4. Review the returned results and open a business for its detail view.
5. Save or export results, or send them by email where configured.

### Generate a proposal

1. Open **Proposals** and choose Product, Solution, or Product + Solution.
2. Select or search for the customer and product data.
3. Upload the required Excel or DOCX inputs if requested.
4. Complete and review the generated fields.
5. Export a DOCX/PDF copy or save the proposal to its history.

### Manage templates

Administrators can open the template maintenance area to:

1. upload a DOCX proposal template;
2. review detected tags and AI mapping;
3. confirm or correct overrides;
4. activate a template version;
5. download or remove older versions.

### Search history

Open **Search History** to review or reopen previous searches, delete an individual entry, or clear saved history.

## Additional documentation

- `docs/MONITORING.md` — Monitoring-Pulse and Prometheus setup
- `PRODUCTION_ENVIRONMENT_MONITORING.md` — production monitoring reference
- `n8n-workflows/` — exported workflow sources
- `backend/test/` — proposal, access, document, and service tests

**Project repository:** [https://github.com/SLTDigitalLab/insighthub](https://github.com/SLTDigitalLab/insighthub)
