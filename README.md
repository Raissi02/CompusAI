# SmartCampus AI

A standalone, demo-ready university-orientation and admissions workflow based on `Projet_IAG_p3_26_27.pdf`. The workspace did not contain an application, so this creates a new Next.js and FastAPI app without changing the separate `browser-reader-mcp` folder.

## What is included

- Candidate accounts and no-account guest conversations, with guest-session memory, expiry, a per-session message limit, and guest-history linking at sign-in or registration.
- Candidate profiles, French / Tunisian Arabic / Arabizi language routing, text chat, optional voice-note transcription, and a conversation history.
- Source-retrieval answers with passage-level citations, PostgreSQL/pgvector persistence, a local hashed multilingual-vector fallback, and an optional OpenAI-compatible chat provider.
- Programme catalogue and management for IIT and ISB, including tuition, prerequisites, source URLs, sample-data labels, and keyword-overlap comparisons.
- Consent-gated pre-registration, scoped academic review, sequential advisory interview prompts, submitted response reports, and candidate booking from staff-published interview slots.
- Role-aware workspaces for IIT/ISB academic teams, interview coordinators, directors, and administrators.
- In-app notification records, optional SMTP delivery, live database statistics, document indexing, and an admin-triggered language/retrieval evaluation suite.
- PostgreSQL schema migration and a SQLite local-development path.

Architecture, roles, endpoint groups, catalogue filters, and API error behavior
are documented in [docs/architecture-and-api.md](docs/architecture-and-api.md).
The implementation history, validation evidence, migration ledger, and remaining
work are summarized in [docs/implementation-handover-2026-12-06.md](docs/implementation-handover-2026-12-06.md).

Official study data, admission decisions, and appointment availability are not invented. The seeded catalogue and knowledge sources are transcribed from the public pages of IIT (Institut International de Technologie) and ISB (International School of Business), Sfax, with a `source_url` on every programme and document. Fields the institutions do not publish (IIT application deadlines, total duration of one licence, ISB tuition) are recorded as "to confirm" and must be routed to admissions rather than guessed. The single fee-estimate document is marked `is_sample=true` and is explicitly non-official. Re-check published fees before any demo, and keep demo questionnaire completion separate from any knowledge or admission score.

## Run locally on Windows

Use Python 3.8+ and Node.js 20+. These commands assume this checkout is at
`D:\Testfarm\CompusAI`; replace that path if you cloned it elsewhere. Each block
sets its own working directory, so it can be pasted into a new PowerShell tab.
The setup commands are safe to rerun: they create local environment files only
when missing.

### One-time setup

```powershell
Set-Location 'D:\Testfarm\CompusAI'
npm install
if (-not (Test-Path .env.local)) { Copy-Item .env.local.example .env.local }
if (-not (Test-Path backend\.env)) { Copy-Item backend\.env.example backend\.env }
if (-not (Test-Path .venv)) { python -m venv .venv }
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
```

Review `backend\.env` before launch; the example uses the local SQLite database.
Do not copy the example over an existing `.env` or use a production database for
a demo.

### Start PostgreSQL in WSL (if configured)

This checkout's PostgreSQL database runs in WSL, not Docker. If
`backend\.env` points to PostgreSQL on port `55432`, start the PostgreSQL 18
cluster from PowerShell before launching the backend:

```powershell
wsl -u root -e pg_ctlcluster 18 main start
wsl -u root -e pg_lsclusters
```

Confirm that cluster `18 main` is online and uses the port configured in
`backend\.env`. Skip this step when using the local SQLite database.

### Start the app

In terminal 1, start the frontend from the repository root:

```powershell
Set-Location 'D:\Testfarm\CompusAI'
npm run dev
```

In terminal 2, start the backend:

```powershell
Set-Location 'D:\Testfarm\CompusAI\backend'
..\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --env-file .env
```

Open `http://localhost:3000` for the public NAU website. The existing
SmartCampus orientation workspace is available at `http://localhost:3000/workspace`;
administrator-only public form submissions are at `/workspace/admin-inquiries`.
Use `/workspace?mode=guest` to open the live guest AI conversation from the
public assistant entry point. Authentication, guest chat, candidate, staff, and
administrator screens share the NAU workspace header and saved theme setting.
Interactive API documentation is at
`http://127.0.0.1:8000/docs`. Stop each server with `Ctrl+C` in its terminal.

### Optional: use local Ollama models

Ensure Ollama is running (on Windows, start the Ollama app; if it is not already
running, use `ollama serve` in a separate terminal). If PowerShell says
`ollama` is not recognized, add its install folder to this terminal's `PATH`
before pulling the models:

```powershell
$ollamaFolder = Join-Path $env:LOCALAPPDATA 'Programs\Ollama'
if (-not (Test-Path (Join-Path $ollamaFolder 'ollama.exe'))) {
  throw "Ollama was not found in $ollamaFolder. Install Ollama or update this path."
}
$env:Path = "$ollamaFolder;$env:Path"
ollama pull bge-m3
ollama pull qwen2.5:3b
```

This changes `PATH` only for the current PowerShell session. To use the
`ollama` command in new terminals, add the same folder to your Windows user
`Path` environment variable and restart the terminal.

To use Ollama for chat and embeddings, run these commands in terminal 2 before
the backend startup command above:

```powershell
Set-Location 'D:\Testfarm\CompusAI\backend'
$env:OPENAI_BASE_URL = "http://127.0.0.1:11434/v1"
$env:OPENAI_API_KEY = "ollama"
$env:CHAT_MODEL = "qwen2.5:3b"
$env:EMBEDDING_MODEL = "bge-m3"
$env:EMBEDDING_DIMENSIONS = "1024"
```

The default development database is `backend\smartcampus.db`. The app creates its local schema and seeds IIT/ISB programme and knowledge-source records transcribed from the institutions' public pages (plus one clearly labelled non-official fee estimate). A new candidate can register in the app. Development-only staff accounts are seeded when `SEED_DEMO_DATA=true`:

| Role | Email |
|---|---|
| Platform administrator | `demo.admin@smartcampus.example.com` |
| IIT academic adviser | `demo.iit@smartcampus.example.com` |
| ISB academic adviser | `demo.isb@smartcampus.example.com` |
| Interview coordinator | `demo.interviewer@smartcampus.example.com` |
| Admissions director | `demo.director@smartcampus.example.com` |

The local demo password is `CampusDemo2026!` for these seeded users. Change `DEMO_PASSWORD` for a local team. Demo accounts are disabled in production, and no demo password should be reused outside local development.

## PostgreSQL and migrations

Create a PostgreSQL database with the pgvector extension available. Copy `backend\.env.example` to `backend\.env` and set `DATABASE_URL`, for example:

```text
DATABASE_URL=postgresql+psycopg://user:password@localhost:5432/smartcampus
APP_ENV=production
SEED_DEMO_DATA=false
JWT_SECRET=<a-random-secret-at-least-32-characters>
```

From `backend\`, run the versioned schema baseline before starting the API:

```powershell
alembic upgrade head
uvicorn app.main:app --env-file .env
```

Production startup does not create or alter tables automatically. Create future migrations after model changes and review them before applying them. The initial migration creates the schema represented by the application models and enables pgvector.

SQLite is intended for local demos. PostgreSQL uses cosine-distance search through pgvector. Without an embedding key, the app stores deterministic hashed multilingual term and bigram vectors; these are a lightweight retrieval fallback, not a trained semantic embedding model. When an OpenAI-compatible API key is configured, indexed documents and queries use the configured embedding service instead. Configure embedding settings before indexing official documents so stored and query vectors use the same model and dimensions.

## Retrieval

Knowledge documents are split into overlapping passages stored in `document_chunks` (`RAG_CHUNK_SIZE`, default 800 characters; `RAG_CHUNK_OVERLAP`, default 120). Search blends BM25 lexical scores with vector similarity (`RAG_VECTOR_WEIGHT`, default 0.3 without an embedding provider and 0.5 with one), keeps one passage per document, and returns passage-level snippets in each citation. The API serves the best passage to the chat model instead of the whole document.

Re-index after changing `EMBEDDING_MODEL` or `EMBEDDING_DIMENSIONS` by calling `POST /api/admin/documents/reindex` as an administrator. `DELETE /api/admin/documents/{id}` removes a source and its passages. With SQLite the vectors are stored as JSON; PostgreSQL uses a pgvector column.

Administrators can upload PDF or DOCX sources from the document manager or
`POST /api/admin/documents/upload`. Each upload is stored with its document
version and can be downloaded from the same manager. Replacing a source creates
a new draft version and queues reindexing; the selected publication status is
applied only after indexing succeeds. The worker starts with the API by default
and retries failed jobs with backoff up to three attempts. Set
`DOCUMENT_SYNC_WORKER_ENABLED=false` only when a test or controlled maintenance
process needs to disable background processing.

Uploads are limited to 10 MiB, DOCX archive expansion to 50 MiB, PDFs to 500
pages, and extracted text to 30,000 characters. Password-protected PDFs,
scanned documents without extractable text, and unsupported formats are
rejected; OCR is not included. Administrator-only audit history is available
at `GET /api/admin/documents/audit`. Production deployments must apply Alembic
revision `0010_document_files_audit` before using file upload or audit features.
Candidate-bookable scheduling requires `0011_appointment_slots`; running
`alembic upgrade head` applies both additions.

## Optional integrations

Set these in `backend\.env` only when you have chosen and configured the provider:

| Variables | Purpose |
|---|---|
| `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `CHAT_MODEL` | OpenAI-compatible assistant responses |
| `EMBEDDING_MODEL`, `EMBEDDING_DIMENSIONS` | Document/query embeddings; dimensions must match |
| `TRANSCRIPTION_MODEL` | Audio transcription endpoint, default `whisper-1` |
| `EVALUATION_MODELS` | Comma-separated chat models for provider comparison prompts |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM`, `SMTP_USE_TLS` | Email notifications |
| `FRONTEND_ORIGINS` | Comma-separated allowed browser origins |

The local default permits `http://localhost:3000` and `http://localhost:3001`
to support Next.js choosing its fallback port. Set an explicit origin list for
other environments and restart the backend after changing it.

When SMTP is not configured, notification events are stored in the candidate workspace and marked `not_configured`; they are not reported as sent. Interview coordinators can propose a time to a candidate or publish open slots that candidates can book. Proposed and confirmed appointments and published slots reserve globally non-overlapping intervals; no external calendar is connected. The evaluation endpoint `/api/admin/evaluations` is an admin-triggered smoke test, not proof of answer quality or dialect competence. It reports recall@4 and mean reciprocal rank over 13 hand-written retrieval cases, checks three unanswerable questions, and compares six language-diverse prompts per configured provider model; provider comparisons may incur charges. Without an embedding provider, retrieval uses lexical overlap over the available text instead of treating hashed demo vectors as semantic embeddings.

### Local Ollama

Ollama can serve both chat and embeddings without a cloud key. It uses a supported GPU when available and otherwise falls back to CPU. Pull a multilingual embedder and a non-reasoning chat model, then point the backend at it:

```powershell
ollama pull bge-m3
ollama pull qwen2.5:3b
```

```text
OPENAI_BASE_URL=http://127.0.0.1:11434/v1
OPENAI_API_KEY=ollama
CHAT_MODEL=qwen2.5:3b
EMBEDDING_MODEL=bge-m3
EMBEDDING_DIMENSIONS=1024
```

When the configured endpoint is Ollama, the backend uses Ollama's native `/api/chat` with thinking disabled, so reasoning models do not leak chain-of-thought into answers; other OpenAI-compatible providers keep using `/v1/chat/completions`. Rebuild the database after changing the embedding model or dimensions. Performance depends on the selected model, available memory, and whether GPU acceleration is available; CPU-only inference can be substantially slower.

## Roles and human review

- Candidates control their own profile and see their own conversations, pre-registration, questionnaires, appointments, and notifications.
- IIT and ISB academic accounts are scoped to their institution's applications and can review their own programme requests.
- Interview coordinators propose meeting times; candidates confirm them.
- Administrators manage users, catalogue records, and indexed documents.
- Assistant recommendations are transparent keyword overlaps, not an eligibility score. An academic adviser must verify orientation recommendations. An administrator may mark catalogue entries as sample, but official decisions remain human-owned.

## Validation

From the workspace root:

```powershell
npm run typecheck
npm run build
```

From the `backend\` directory after activating the virtual environment:

```powershell
python -m unittest discover -s tests -v
```

For an isolated PostgreSQL integration run, first apply the schema to a dedicated
test database, then point the workflow tests at that same database:

```powershell
$env:DATABASE_URL = "postgresql+psycopg://<test-user>:<password>@localhost:55432/smartcampus_test"
python -m alembic upgrade head
$env:TEST_DATABASE_URL = $env:DATABASE_URL
python -m unittest discover -s tests -v
```

Use only a disposable test database here; the workflow tests create and modify
records. The tests continue to use a temporary SQLite database when
`TEST_DATABASE_URL` is unset.

Never expose the development server or PostgreSQL to an untrusted network. Before deployment, configure production secrets, HTTPS, trusted origins, backups, SMTP/calendar providers, verified institutional content, retention policy, and a reviewed security/privacy process.
