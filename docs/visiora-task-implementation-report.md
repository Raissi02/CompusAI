# Visiora / SmartCampus AI — Task Traceability Report

**Project:** SmartCampus AI

**Team:** Testfarm

**Board:** Visiora

**Repository:** https://github.com/Raissi02/CompusAI

**Report date:** 2026-12-07

> This report maps the Visiora backlog requirements to the current SmartCampus AI implementation.
> “Done” means supported and verified in the codebase. “Partial” means part of the requirement exists.
> “Missing” means no meaningful implementation exists. Visiora currently reports 0 tasks completed in both ended and active sprint views; these implementation statuses describe the repository, not the board's tracking status.

## 1. Project overview

SmartCampus AI is a university-orientation and admissions-support application for prospective students. It combines:

- an AI assistant using indexed institutional sources;
- programme catalogue browsing and comparisons;
- candidate profiles and guest conversations;
- consent-gated pre-registration;
- academic human review;
- advisory interview questionnaires;
- interview appointment proposals and candidate responses;
- role-specific administrative workspaces;
- optional local or remote AI providers.

The application is a decision-support system, not an automated admissions authority. Its legal and academic positioning is important: programme and admission decisions remain with authorized university personnel.

## 2. Project layout

### Frontend

- `app/page.tsx` — main React application, authentication UI, candidate workspace, staff workspace, chat, catalogue, journey, administration, and role-based navigation.
- `app/layout.tsx` — global page layout, Radix Theme, metadata, and smooth-scroll wrapper.
- `app/globals.css` — global and responsive visual styling.
- `components/` — reusable UI and scrolling/animation components.
- `lib/api.ts` — typed API client, authentication header handling, guest-session token handling, and API error handling.

### Backend

- `backend/app/main.py` — FastAPI application entry point, authentication, authorization, API routes, and workflow orchestration.
- `backend/app/models.py` — SQLAlchemy database entities.
- `backend/app/schemas.py` — Pydantic request and response validation.
- `backend/app/database.py` — SQLite/PostgreSQL engine configuration and database lifecycle.
- `backend/app/security.py` — password hashing, JWT creation, and JWT validation.
- `backend/app/rag.py` — chunking, embeddings, hybrid retrieval, citations, and LLM answer composition.
- `backend/app/seed.py` — demo users and institutional programme/document data.
- `backend/app/evaluation.py` — multilingual and retrieval evaluation support.
- `backend/tests/test_workflow.py` — backend integration and workflow tests.
- `backend/migrations/` — Alembic database migrations.

### Data and operations

- Local development uses SQLite, with a `backend/smartcampus.db` database.
- PostgreSQL and pgvector are supported by the models and migrations, but PostgreSQL was not provisioned or verified as a live instance for this workspace.
- Environment variables are loaded from `backend/.env`.
- Local AI can use Ollama, while cloud/OpenAI-compatible providers can be configured through environment variables.

## 3. Actors and roles

| Actor / role | Responsibilities in the project |
|---|---|
| Visitor / guest | Chat before creating an account, retain temporary guest memory, and optionally link the conversation to a later account. |
| Candidate | Register/login, maintain a profile, browse programmes, compare options, chat with the assistant, submit pre-registration, complete advisory questionnaires, and respond to appointment proposals. |
| IIT academic adviser (`academic_iit`) | Review applications and candidate records associated with IIT programmes. |
| ISB academic adviser (`academic_isb`) | Review applications and candidate records associated with ISB programmes. |
| Interview coordinator (`interviewer`) | View interview-related candidate information and propose interview appointments. |
| Admissions director (`director`) | Monitor admissions/workspace activity with a staff role. |
| Platform administrator (`admin`) | Manage staff users, programme catalogue, knowledge documents, indexing, reindexing, and evaluations. |

Role isolation is implemented through JWT authentication and role dependencies in FastAPI. Academic reviewers are institution-scoped: an IIT adviser cannot review an ISB application and vice versa.

## 4. Ended sprint — Socle Technique

**Dates:** 9 Nov 2026 → 22 Nov 2026

**Content:** 4 epics, 9 stories, 25 tasks

**Visiora status:** Ended; 0/25 completed

**Repository assessment:** 9 Done, 16 Partial, 0 Missing

### Epic SA-1 — Architecture and initialization

| Task | Requirement | Status | What was done |
|---|---|---|---|
| SA-3 | Define actors and business processes | Partial | Candidate, guest, IIT/ISB advisers, interviewer, director, and admin roles exist. Core chat, preregistration, and appointment flows exist. Equivalence and an adaptive interview process are not fully defined or implemented. |
| SA-4 | Document technical architecture and justify choices | Partial | `README.md` explains the Next.js/FastAPI/PostgreSQL/SQLite/RAG stack and local setup. A formal architecture diagram and deployment/file-storage decision document are not included. |
| SA-5 | Design APIs and access rules | Partial | FastAPI routes, Pydantic validation, Swagger/OpenAPI, JWT authentication, role checks, guest tokens, and institution scoping exist. Response/error conventions are not formally documented outside code. |
| SA-7 | Initialize the Backend | Done | FastAPI is initialized in `backend/app/main.py`, with automatic Swagger/OpenAPI documentation, CORS, database startup, seed startup, and centralized HTTP exceptions. |
| SA-8 | Initialize the Frontend | Done | Next.js/React/TypeScript is initialized. `app/page.tsx` provides candidate and staff views, API integration, loading states, validation messages, and role-aware navigation. |
| SA-9 | Prepare local environment and demo data | Done | README setup instructions, Python virtual environment, npm scripts, environment templates, SQLite fallback, and seeded demo users/data are present. |

### Epic SA-10 — Relational data and reference data

| Task | Requirement | Status | What was done |
|---|---|---|---|
| SA-12 | Create formation, speciality, programme, subject, admission and tariff tables | Partial | `Program` contains institution, level, duration, prerequisites, tuition, subjects, careers and source URL. Separate speciality and subject entities are not normalized. |
| SA-13 | Create user/application tables including profiles, preregistration, equivalence and interviews | Partial | `User`, `CandidateProfile`, `PreRegistration`, `Quiz`, `Appointment`, and conversation entities exist. Equivalence and a durable structured interview-result model do not exist. |
| SA-14 | Create document, version and processing-tracking tables | Partial | `KnowledgeDocument`, `DocumentChunk`, `DocumentVersion`, and `DocumentSyncJob` exist. Version content and job tracking are implemented, but not as a complete file-processing workflow. |
| SA-16 | Configure PostgreSQL for FastAPI | Partial | PostgreSQL URL support, pgvector, SQLAlchemy, psycopg and migrations exist. This machine currently uses SQLite and no live PostgreSQL instance was provisioned. |
| SA-17 | Create PostgreSQL tables and relationships | Partial | Models and migrations are present and migration scripts are designed for PostgreSQL. The migration was not verified against a live PostgreSQL instance. |
| SA-18 | Seed catalogue, subjects, tariffs and staff accounts | Partial | Demo staff roles and institutional programme/knowledge data are seeded. Data is not fully normalized into separate speciality/subject tables. |
| SA-20 | Implement programme/formation CRUD and search/filter | Partial | Public list and admin create/update are implemented. Delete, advanced filtering, and speciality CRUD are missing. |
| SA-21 | Implement tariff/admission APIs with publication and validity | Partial | Programme tuition/prerequisites, publication status and valid-until fields exist. The dedicated admission-fee/payment workflow is incomplete. |
| SA-22 | Test API reliability | Partial | Authentication, role isolation, consent, quiz, catalogue and document workflows have tests. Broader positive/negative and failure coverage is incomplete. |

### Epic SA-23 — Guest visitors and conversational memory

| Task | Requirement | Status | What was done |
|---|---|---|---|
| SA-25 | Manage guest sessions | Done | Guest sessions have unique IDs, hashed tokens, 30-day expiry, rate-limited message windows and linkage support. |
| SA-26 | Store temporary conversation memory | Done | Guest memory, conversation history and message history are persisted. Expiry and history-linking behavior are implemented. |
| SA-28 | Implement authentication and roles | Done | JWT login/register, candidate/staff roles, free guest chat, password validation and protected role-specific routes are implemented. |
| SA-29 | Link guest conversation to an account | Done | Registration/login can link a guest session, transfer conversations, and prevent further guest access after linking. This behavior has an integration test. |

### Epic SA-30 — LLM selection and integration

| Task | Requirement | Status | What was done |
|---|---|---|---|
| SA-32 | Prepare evaluation questions | Partial | Six fixed smoke-test questions cover language and source retrieval. A larger dialect, reformulation and ambiguity bank is not implemented. |
| SA-33 | Compare language models | Partial | The backend can compare configured evaluation models. Multiple-model benchmarks and a measured cost/latency report are not maintained. |
| SA-34 | Evaluate Tunisian dialect, Arabizi and fallback | Partial | Arabic-script, Arabizi and French/English language detection exist. There is no formal Arabizi/dialect fallback test bank. |
| SA-36 | Connect the LLM to the backend | Done | `rag.py` supports environment configuration, Ollama native chat and OpenAI-compatible chat, embedding providers, timeouts and provider error handling. |
| SA-37 | Add conversation memory and guardrails | Done | Relevant conversation history and profile hints are passed to the model. The system prompt requires grounded, cited answers and forbids inventing admission facts. |
| SA-38 | Test dialogue behavior | Partial | Basic multi-turn, guest, source fallback and workflow tests exist. Ambiguous, unanswerable, provider-down and full dialect scenarios need more coverage. |

## 5. Active/last sprint — Services and AI

**Dates:** 23 Nov 2026 → 6 Dec 2026
**Content:** 4 epics, 10 stories, 28 tasks
**Visiora status:** Ended; 0/28 completed
**Repository assessment:** 3 Done, 13 Partial, 12 Missing

### Epic SA-39 — Document management and knowledge base

| Task | Requirement | Status | What was done |
|---|---|---|---|
| SA-40 | Manage and publish official documents | Partial | Document creation, update, publish and delete APIs exist. File upload and the final end-user publishing workflow are incomplete. |
| SA-41 | Implement authorized document CRUD/publish APIs | Partial | List/create/update/publish/delete and reindex routes exist. Authorization and UI workflows are only partially complete. |
| SA-42 | Store documents and metadata | Partial | Title, institution, content, source URL, sample flag, category, programme link, version, publication state and validity fields exist. Binary file storage is missing. |
| SA-43 | Prepare documents for RAG | Done | Text is split into 800-character chunks with 120-character overlap. Multilingual local/provider embeddings are supported. |
| SA-44 | Extract text from PDF/DOCX | Missing | No upload or PDF/DOCX extraction pipeline exists. Documents are currently plain text. |
| SA-45 | Create French-capable chunk embeddings and metadata | Done | Document chunks include title/document/institution metadata and embedding vectors. bge-m3 can be used locally for multilingual retrieval. |
| SA-46 | Populate the vector database with published documents | Partial | SQLite JSON vectors and PostgreSQL pgvector are supported. Retrieval now filters for published documents, but full publication/status operations still need testing in production. |
| SA-47 | Synchronize PostgreSQL and the vector database | Partial | PostgreSQL and pgvector share the same SQLAlchemy models, and reindex rebuilds chunks. True queued automatic synchronization is missing. |
| SA-48 | Maintain an add/update/delete change log | Missing | Document version rows and document sync jobs exist, but there is no complete field-level change-log/audit model. |
| SA-49 | Run automatic background indexing with job states | Missing | Job records exist and indexing is synchronous. A queue/worker for pending/running/done/failed processing is missing. |
| SA-50 | Handle updates/deletes/retries without duplicates | Partial | Deletes cascade chunks, reindex is idempotent, and retry is available. There is no full update/retry worker or distributed duplicate protection. |

### Epic SA-51 — RAG and answer reliability

| Task | Requirement | Status | What was done |
|---|---|---|---|
| SA-52 | Answer candidates from official documents | Done | A chat request performs hybrid retrieval, composes context, invokes the configured chat provider and returns citations. |
| SA-53 | Search semantically while excluding unpublished docs and duplicate passages | Partial | Published/valid documents are filtered and one passage per document is retained. Advanced semantic re-ranking and full published-document governance are incomplete. |
| SA-54 | Send question, context and passages to the LLM | Done | Retrieved passages and conversation/profile context are sent with a strict system prompt to Ollama or an OpenAI-compatible endpoint. |
| SA-55 | Return an answer and source references | Done | API responses include passage-level citations. When no reliable passage is found, the assistant returns an official-source fallback instead of citing weak matches. |
| SA-56 | Evaluate RAG quality | Partial | Six smoke tests and 3 retrieval/language checks exist. A complete French golden set and recall/MRR metrics are not maintained. |
| SA-57 | Test French questions, reformulations and unanswerable questions | Partial | Six fixed cases include positive and off-topic behavior. A complete unanswerable/dialect/reformulation corpus is missing. |
| SA-58 | Run tests and tune chunking/top-k | Partial | Admin evaluation and integration tests exist. Recall@K, MRR, latency and systematic chunk/top-k tuning are not fully reported. |

### Epic SA-59 — Agent orchestration and academic orientation

| Task | Requirement | Status | What was done |
|---|---|---|---|
| SA-60 | Design and develop agent orchestration | Partial | The chat pipeline orchestrates language detection, retrieval and answer generation. It is a single-pass RAG pipeline, not a configurable agent loop. |
| SA-61 | Compare agent architectures | Missing | No formal architecture decision document compares single, multi-agent or hybrid orchestration. |
| SA-62 | Implement tool selection and invocation | Missing | The system does not expose RAG and business APIs to an agent as selectable tools. |
| SA-63 | Secure agent actions | Partial | JWT, role dependencies, guest limits and consent protect endpoints. Agent-confirmed writes, rate limiting and tool-level confirmation are not agent features. |
| SA-64 | Propose an orientation adapted to candidate profile | Partial | Profile interests/current level/goals feed keyword-overlap recommendations. This is explicitly not an admission or eligibility score and needs human review. |
| SA-65 | Allow the agent to consult programme APIs | Partial | Programme APIs exist, but the assistant is not wired to call them as tools. |
| SA-66 | Personalize orientation through profile and dialogue | Partial | Profiles, interests, language hints and conversation memory exist. Guided, agentic follow-up questions and a multi-step orientation workflow are missing. |
| SA-67 | Configure permitted agent sources and tools | Missing | There is no per-agent source/tool allow-list or runtime policy API. |

### Epic SA-68 — Preregistration, equivalence and interview

| Task | Requirement | Status | What was done |
|---|---|---|---|
| SA-69 | Integrate pre-registration and equivalence services | Partial | Pre-registration and academic review exist. Equivalence is not integrated. |
| SA-70 | Manage equivalence dossier | Missing | No equivalence dossier model or endpoints exist. |
| SA-71 | Compare academic subjects and prior qualifications | Missing | No equivalence comparison engine exists. |
| SA-72 | Produce an equivalence report and human decision state | Missing | No equivalence report or decision workflow exists. |
| SA-73 | Implement pre-registration and appointment functionality | Partial | Candidates can submit consent-gated preregistration and respond to proposed appointments. |
| SA-74 | Implement pre-registration API and workflow | Partial | Required consent, programme choice, status and human review exist. Draft save, complete required-field validation and final submission stages are incomplete. |
| SA-75 | Implement appointment APIs and slot management | Partial | Appointment proposal, candidate response, status and basic time data exist. Reserved-slot blocking and a complete availability engine are not verified. |
| SA-76 | Let the agent assist preregistration and appointments | Missing | Chat is not connected to preregistration or appointment tools. |
| SA-77 | Integrate the intelligent interview service | Partial | A static advisory questionnaire and staff-visible summary exist. It is not an intelligent agent interview. |
| SA-78 | Build question bank and scoring criteria | Partial | Programme-focused questions, answers and a completion score are stored. There are no reference answers, difficulty levels or competency criteria. |
| SA-79 | Implement an adaptive interview | Missing | The questionnaire does not ask questions sequentially, adapt to answers or preserve a structured interview state. |
| SA-80 | Evaluate interview answers and produce competency reports | Missing | The system records a completion score and summary. It does not evaluate strengths, weaknesses or unreliable answers. |

## 6. Current implementation summary

### Verified/working areas

- Backend startup and Swagger API documentation.
- User registration, login and JWT authorization.
- Candidate/staff role separation and institution-scoped academic review.
- Guest chat sessions and guest-to-account linkage.
- Programme catalogue browsing and recommendation lists.
- Candidate profile and conversation history.
- Consent-gated pre-registration.
- Pre-registration review status and notifications.
- Advisory interview questionnaires.
- Appointment proposal and candidate confirmation/decline.
- Hybrid RAG chunk retrieval with citations and source fallback.
- Local Ollama chat and embeddings.
- OpenAI-compatible provider configuration.
- SQLite local database; PostgreSQL/pgvector code support.
- Document CRUD/version/job foundations and Alembic migrations.
- Backend integration tests and frontend typecheck.

### Major remaining gaps

1. PDF/DOCX upload and text extraction.
2. Real background indexing/queue worker.
3. Full document/field change audit and production retry worker.
4. Live PostgreSQL provisioning and end-to-end PG verification.
5. Equivalence dossier and subject-comparison workflow.
6. Adaptive interview engine and competency analysis.
7. Agent tool calling and permitted-tool configuration.
8. Larger multilingual golden test set and formal retrieval metrics.
9. Complete slot/availability management.
10. Formal architecture, actor/process and API documentation.

## 7. Actor workflow

```mermaid
flowchart LR
    V[Visitor / Guest] --> C[Candidate]
    C --> P[Profile]
    C --> CH[AI Chat / RAG]
    CH --> CAT[Programme Catalogue]
    C --> PR[Pre-registration]
    PR --> IIT[IIT Academic Adviser]
    PR --> ISB[ISB Academic Adviser]
    IIT --> REV[Human Review]
    ISB --> REV
    C --> Q[Advisory Questionnaire]
    Q --> IT[Interview Coordinator]
    IT --> AP[Proposed Appointment]
    AP --> C
    ADM[Platform Administrator] --> DOC[Knowledge Documents]
    ADM --> CAT
    ADM --> USERS[Staff/User Management]
    DOC --> CH
```

## 8. Data flow

```mermaid
flowchart TD
    UI[Next.js Candidate / Staff UI] --> API[FastAPI API]
    API --> AUTH[JWT + Guest Token + Role Scoping]
    API --> DB[(SQLite / PostgreSQL)]
    API --> RAG[RAG Pipeline]
    RAG --> CHUNK[Document Chunks]
    RAG --> EMB[Multilingual Embeddings]
    RAG --> LLM[Ollama / OpenAI-Compatible Chat]
    LLM --> UI
    DB --> UI
```

## 9. Recommended board updates

The implementation evidence currently conflicts with the board's all-task status. Before or during the presentation, update Visiora based on repository evidence:

- Mark SA-7, SA-8, SA-9, SA-25, SA-26, SA-28, SA-29, SA-36 and SA-37 as Done for the ended Socle Technique sprint.
- Mark the 16 partially implemented Socle Technique tasks according to their review evidence.
- Mark SA-45, SA-54 and SA-55 as Done for Services and AI.
- Mark the remaining 25 Services and AI tasks as Partial or Missing according to the table above.
- Attach repository links and test/build evidence to each promoted task.
- Do not mark equivalence, adaptive interviews or PDF/DOCX extraction as Done until their behavior exists and is tested.

## 10. Verification commands

Run at the workspace root:

```powershell
npm run typecheck
npm run build
```

Run backend tests:

```powershell
cd backend
..\.venv\Scripts\python.exe -m unittest discover -s tests -v
```

Start the application:

```powershell
npm run dev
cd backend
..\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --env-file .env
```

The frontend default is `http://localhost:3000`; the API documentation is at `http://127.0.0.1:8000/docs`.
