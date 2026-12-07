# SmartCampus AI — Sprint Status vs Visiora Board

**Date:** 2026-11-30
**Board:** visioraai.com.tn → Team **Testfarm** → Project **SmartCampus AI**
**Repo under development:** `Raissi02/CompusAI` (note: the board's Repository link currently points to `rabiebaccouch/IdaraDerja_IA`)
**Legend:** **Done** = shipped & verified in code · **Partial** = part exists, key requirements missing · **Missing** = not built

> Board caveat: **no task is marked Done on Visiora** (Active sprint 0/28; Ended sprint 0/25). The statuses below reflect the codebase, not the tracker. Statuses must be promoted on the board with proofs.
>
> The board and scorecards below are a historical 2026-11-30 snapshot. For the
> updated implementation status as of 2026-12-06, see the final section of this
> document. SA-76 was moved to In review after focused browser acceptance on
> 2026-12-06; no proof attachment was submitted because its task view exposed no
> proof-submission control. Other Visiora task statuses remain unchanged.

---

## Active sprint — “SERVICES ET IA” (23 Nov → 6 Dec 2026, 4 epics · 10 stories · 28 tasks)

Goal: *Développer et intégrer les principaux services, les fonctionnalités IA, et valider par des tests.*

### Epic SA-39 — Gestion documentaire & base de connaissances (HIGH)
| Task | Requirement | Status | Evidence / gap |
|---|---|---|---|
| SA-41 | Document CRUD/publish APIs (add, view, modify, new version, remove; authorized) | Partial | `GET/POST/DELETE /api/admin/documents`, reindex; no update/new-version/publish |
| SA-42 | Store files + metadata (title, category, program, version, publish status) | Partial | Text-only: title, institution, source_url, is_sample; no files/category/program/version/status |
| SA-44 | Extract text from PDF/DOCX (titles/sections; flag unreadable) | Missing | Docs added as plain text; no upload/extraction |
| SA-45 | Chunk + French-capable embeddings + source info per chunk | Done | `DocumentChunk` + chunker (800/120) + bge-m3 (multilingual) |
| SA-46 | Create/populate vector DB; only published/authorized docs | Partial | SQLite JSON + pgvector migration; no publish gating |
| SA-48 | Change-log table (add/modify/delete history) | Missing | No change-log model |
| SA-49 | Background auto-indexing + job status (pending/running/done/failed) | Missing | Synchronous indexing; no queue/status |
| SA-50 | Handle updates/deletes/errors, retry without duplicates | Partial | Delete cascades chunks; reindex idempotent; no update path/retry |

### Epic SA-51 — RAG & fiabilité des réponses
| Task | Requirement | Status | Evidence / gap |
|---|---|---|---|
| SA-53 | Semantic search; only published docs; no duplicate passages | Partial | Chunk search + one-passage-per-doc + institution filter; no publish gating |
| SA-54 | Send question + context + passages to LLM; answer only from verified info | Done | System prompt + history + retrieved context |
| SA-55 | API returns answer + source refs; explicit “no reliable passage” | Done | Citations + “couldn’t find an official source” |
| SA-57 | French test questions incl. unanswerable ones | Partial | 6 smoke cases; no full bank (38) / unanswerable set |
| SA-58 | Run tests, measure relevance/quality, tune chunking/top-k | Partial | Admin evaluation 3/3; recall@4/MRR not measured |

### Epic SA-59 — Orchestration agent & orientation (MEDIUM)
| Task | Requirement | Status | Evidence / gap |
|---|---|---|---|
| SA-61 | Compare Single/Multi/Hybrid agent architectures; define agent vs backend vs human | Missing | No architecture decision doc |
| SA-62 | Agent tool selection & invocation mechanism | Missing | Single-pass RAG; no tool calling |
| SA-63 | Secure agent actions (permissions, rate-limit, confirmation before writes) | Partial | Admin policy audit and 20-message/60-second guest and account chat limits are implemented; no write tools are exposed, so confirmation/revalidation remains a prerequisite before adding them |
| SA-65 | Agent can consult program APIs (admission, tuition) | Partial | `/api/programs` exists but not exposed as agent tools |
| SA-66 | Personalized orientation (ask diploma/level/domain/goals → explained recommendations) | Partial | Profile + `/api/recommendations` keyword overlap; not guided/agentic |
| SA-67 | API to configure which sources/tools are allowed for the agent | Missing | No such config API |

### Epic SA-68 — Préinscription, équivalence, entretien (HIGH)
| Task | Requirement | Status | Evidence / gap |
|---|---|---|---|
| SA-70/71/72 | Equivalence dossier, subject comparison, report + human decision states | Missing | No equivalence endpoints/models at all |
| SA-74 | Pre-registration APIs (required fields, draft then submit) | Partial | `/api/preregistrations` + consent + status; no draft |
| SA-75 | Appointment APIs (slots, view, confirm, auto-block reserved) | Partial | `/api/appointments` propose/confirm; slot-conflict blocking not verified |
| SA-76 | Agent assists pre-registration/appointment (collect, recap, confirm) | Missing | Not wired to agent |
| SA-78 | Question bank + evaluation criteria (reference answers, difficulty, scoring) | Partial | `Quiz` stores questions/answers/completion_score/summary; no reference answers/difficulty/scoring |
| SA-79 | Interactive adaptive interview (agent asks sequentially, tracks progress) | Missing | Static advisory quiz only |
| SA-80 | Evaluate answers + competency report (strengths/weaknesses, flag unreliable) | Missing | Only a completion score |

**Active sprint scorecard:** Done **3/28** (SA-45, 54, 55) · Partial **13/28** (SA-41, 42, 46, 50, 53, 57, 58, 63, 65, 66, 74, 75, 78) · Missing **12/28** (SA-44, 48, 49, 61, 62, 67, 70, 71, 72, 76, 79, 80).

---

## Ended sprint — “Socle Technique” (9 → 22 Nov 2026, 4 epics · 9 stories · 25 tasks)

Goal: *Concevoir et mettre en place les fondations techniques… architecture, bases de données, environnements Backend/Frontend, API, gestion des utilisateurs. Sélectionner et intégrer un modèle LLM.*

> Board status is **Ended** (time expired), not “Done”; all 25 tasks are still `IN_PROGRESS` (0/25).

### Epic SA-1 — Architecture & initialisation
| Task | Requirement | Status | Evidence / gap |
|---|---|---|---|
| SA-3 | Actors + business processes (visitor/candidate/manager; equivalence, pre-registration, appointment, interview) | Partial | Roles exist; equivalence & interview processes not defined/implemented |
| SA-4 | Technical architecture doc (FastAPI, PostgreSQL, file storage, LLM, auto-processing) + justify | Partial | README covers stack; no formal architecture doc; no file storage |
| SA-5 | API + access-rule design (data, responses, errors, per-role auth) | Partial | Implemented + Swagger; contracts/error rules not documented |
| SA-7 | Initialize Backend (structure, error handling, auto docs) | Done | `backend/app`, FastAPI, Swagger |
| SA-8 | Initialize Frontend (candidate/manager UIs, API client + errors) | Done | Next.js `app/page.tsx`, role-aware workspaces |
| SA-9 | Local dev env + demo data + setup guide | Done | README, `.env` examples, venv, seeded demo data (+ Ollama) |

### Epic SA-10 — Données relationnelles & référentiels (HIGH)
| Task | Requirement | Status | Evidence / gap |
|---|---|---|---|
| SA-12 | Catalog tables (formations, specialties, programs, subjects, admission, prerequisites, tariffs) | Partial | `Program` has prerequisites/tuition/subjects(JSON); no separate specialties/subject tables |
| SA-13 | Users & applications tables (+ profiles, pre-registration, equivalence, appointments, interview results) | Partial | Most exist; no equivalence tables; interview = advisory quiz only |
| SA-14 | Documents + versions + sync/processing tracking tables | Partial | `KnowledgeDocument`/`DocumentChunk`; no version or job-tracking tables |
| SA-16 | Install/configure PostgreSQL (dedicated DB, least-priv user, FastAPI connection) | Partial | Code supports Postgres; running on SQLite; no provisioned PG instance |
| SA-17 | Create tables/relations in PostgreSQL | Partial | Models + Alembic migrations; not applied/verified against a live Postgres |
| SA-18 | Seed demo data (formations, specialties, programs, subjects, tariffs, manager accounts) | Partial | 15 programs + 16 docs + demo staff seeded; no specialties separation |
| SA-20 | CRUD for formations/programs (+ search/filter) | Partial | `/api/programs` GET/POST/PUT; no DELETE, no specialties, limited filtering |
| SA-21 | Tariffs/admission APIs + publication status + validity period | Partial | tuition/prerequisites present; no publication status/validity/payment methods |
| SA-22 | Test API reliability (required fields, relations, auth, errors) | Partial | Some catalog/auth tests; coverage thin |

### Epic SA-23 — Visiteurs & mémoire conversationnelle (HIGH)
| Task | Requirement | Status | Evidence / gap |
|---|---|---|---|
| SA-25 | Guest session mgmt (unique id, validity, expiry, limits) | Done | `GuestSession`, token, 30-day expiry, rate limit |
| SA-26 | Temporary conversation memory (store, context, expire) | Done | Guest memory + message history + retention |
| SA-28 | Auth + roles (candidates/managers, verify, protect APIs by role, free guest chat) | Done | JWT, roles, scoped endpoints, guest access |
| SA-29 | Link guest conversation to account (consent, ownership check) | Done | `guest_session_linked`, tested |

### Epic SA-30 — Sélection & intégration du LLM (HIGH)
| Task | Requirement | Status | Evidence / gap |
|---|---|---|---|
| SA-32 | Evaluation questions (admission, orientation, reformulations, ambiguous; FR priority) | Partial | 6 smoke cases; no ambiguous/Arabizi set |
| SA-33 | Compare LLMs (quality, latency, cost, errors) | Partial | `compare_configured_models` exists; not run across models; no cost/latency report |
| SA-34 | Evaluate Tunisian dialect + Arabizi + fallback to French reformulation | Partial | Language detection handles Arabic/Arabizi; no dialect eval/fallback logic |
| SA-36 | Connect LLM to backend (service, config, API, key protection, timeouts) | Done | `rag.py`, env config, 600 s timeout, error handling (Ollama) |
| SA-37 | Conversational memory into LLM + guardrails (no unverified admin info) | Done | History passed + strict system prompt |
| SA-38 | Test dialogue (multi-turn, context, ambiguous, unanswerable, LLM down) | Partial | Some tests; not comprehensive |

**Ended sprint scorecard:** Done **9/25** (SA-7, 8, 9, 25, 26, 28, 29, 36, 37) · Partial **16/25** (SA-3, 4, 5, 12, 13, 14, 16, 17, 18, 20, 21, 22, 32, 33, 34, 38) · Missing **0/25**. On the board: 0/25 recorded.

---

## Shared blockers (unblock both sprints)
1. **Publication status + validity period** (SA-21 ↔ active SA-42/46/53): documents/programs need `status`, `published_at`, validity; retrieval must only use published/valid rows.
2. **Document versions + change-log + sync/job tracking** (SA-14/48/49/50): version rows, sync job table with status/attempts/error, retry that stays idempotent.
3. **PostgreSQL provisioned + migrations applied** (SA-16/17): currently SQLite; needed for concurrency and the sprint wording.
4. **Formal architecture/API docs + actors/processes incl. equivalence & interview** (SA-3/4/5) as design basis for SA-61/69/77.
5. **Catalog normalization** (specialties/subjects tables) (SA-12/18/20).
6. **LLM evaluation** (SA-32/33/34/38): multi-model comparison, dialect/Arabizi set, comprehensive dialogue tests.

## Historical implementation progress (2026-11-30)

Completed on the shared blocker (working tree, not yet committed):

- **Publication status + validity**: `KnowledgeDocument` gained `category`, `program_id`,
  `version`, `status`, `published_at`, `valid_until`; `Program` gained `status`, `valid_until`.
- **Document versions + sync job tracking**: new `DocumentVersion` and `DocumentSyncJob` tables
  (status/attempts/chunks/error/object_title) with cascade + standalone delete-history jobs.
- **Alembic migration `0003_doc_versions_pub`** — idempotent (safe on a fresh DB
  where `0001` already built the current schema); verified end-to-end with `alembic upgrade head`.
- **Retrieval gating**: both chunk search and legacy search only consider `status = "published"`
  documents.
- **New endpoints**: `PUT /api/admin/documents/{id}` (update → new version), `POST
  /api/admin/documents/{id}/publish`, `GET /api/admin/documents/jobs`, `POST
  /api/admin/documents/jobs/{id}/retry`; create/update/publish/delete now record jobs and
  version rows; create stores version 1.
- **Programme catalogue**: non-admin `GET /api/programs` now filters to `status = "published"`.
- **Seed**: documents published with `published_at` + version 1 rows.
- **Tests**: **9/9 pass**, including a new test asserting draft docs are not retrievable, publish
  makes them retrievable, update increments the version, and create/publish/update jobs are logged.
- **Dev DB** rebuilt: old `smartcampus.db` backed up and removed; next backend start recreates the
  schema (with the new columns/tables) and reseeds via Ollama/bge-m3.

Open at that checkpoint (superseded by the current status below):

- File storage + PDF/DOCX extraction (SA-44) — documents are still plain text.
- True background worker/queue for indexing (SA-49) — jobs are recorded synchronously; retry is
  manual via API.
- Dedicated change-log/audit table (SA-48) — jobs exist, but not a full per-field change history.
- PostgreSQL instance not installed on this machine (`psql` absent); migration is PG-compatible,
  but no live PG was provisioned/verified.
- Catalogue normalization (specialties/subjects tables) still pending.

## Planned order at that checkpoint (superseded by the current status below)
1. File upload + PDF/DOCX extraction (SA-44) and file-backed metadata.
2. Real background indexing worker + retry/backoff (SA-49) reusing `DocumentSyncJob`.
3. Equivalence service (SA-70/71/72).
4. Interview engine (SA-78/79/80).

## Current implementation progress (2026-12-06)

This section updates the code assessment; it does not change the Visiora board.
“Done” here means the core capability is present and has focused validation.
It does not imply production readiness or institutional approval.

### Foundations and structured catalogue

| Area | Current status | Evidence / remaining work |
|---|---|---|
| PostgreSQL and migrations (SA-16/17) | Done | PostgreSQL/pgvector compatibility was verified; migration `0008_agent_safeguards` adds rate-limit counters and policy audit history. |
| Normalized catalogue (SA-12/18/21) | Partial | Many-to-many subjects and specialties plus year/category-scoped tuition and admission records exist. Legacy text is preserved; unverified imported rules remain drafts, and full institutional verification is outstanding. |
| Programme API (SA-20) | Done | Admin CRUD, filters, publication/validity visibility, and deletion safeguards are implemented and covered by workflow tests. |
| Catalogue reliability (SA-22) | Partial | API validation, authorization, publication, and compatibility tests exist; broader production and institutional-data acceptance testing remains. |
| Actors and workflow design (SA-3/4/5) | Partial | API/access boundaries and the SA-61 architecture decision are documented. Equivalence and adaptive-interview processes still need approved requirements. |

### SA-39 — Document management and knowledge base

| Task | Current status | Evidence / remaining work |
|---|---|---|
| SA-41/42 | Done | Admin document management includes metadata, versioning, binary file storage, upload/download, indexing jobs, and audit history. |
| SA-44 | Done | PDF/DOCX upload and text extraction are implemented with unreadable-file rejection; scanned documents still need OCR. |
| SA-45/46 | Done | Passage chunking, multilingual embeddings, source citations, publication and expiry filters, and PostgreSQL pgvector support are present. |
| SA-48 | Done | Admin audit history records document-field changes, file hashes, publication/archive/delete, and indexing-driven state changes. |
| SA-49 | Done | A persistent background worker processes queued indexing and recovers stale jobs. |
| SA-50 | Partial | Retry/backoff, job inspection, and manual retry are implemented; alerting, operational monitoring, and retention policy remain. |

### SA-51 — Retrieval and answer reliability

| Task | Current status | Evidence / remaining work |
|---|---|---|
| SA-53/54/55 | Done | Published, non-expired source retrieval; hybrid lexical/vector ranking; passage citations; and an explicit no-reliable-source response. Hashed offline vectors require lexical evidence. |
| SA-57/58 | Partial | The checked-in smoke suite now covers French, English, Arabizi, Arabic script, 13 retrieval cases, recall@4/MRR, and three unanswerable questions, with six language-diverse prompts for configured model comparisons. It remains hand-written and is not an academically reviewed quality, fairness, or dialect benchmark. |
| SA-32/33/34/38 | Partial | Provider/model comparison and language handling exist, but broad multi-model, dialogue, and dialect evaluation has not been completed. |

### SA-59 — Agent and orientation

| Task | Current status | Evidence / remaining work |
|---|---|---|
| SA-61 | Done | Architecture trade-offs and agent/backend/human responsibilities are documented. |
| SA-62/65 | Done | The agent can call allowlisted read-only programme and official-source searches, with strict schemas, citation propagation, and at most one tool call per turn. |
| SA-63 | Partial | Guest and authenticated chat use persisted 20-message/60-second windows; admin policy changes retain previous/new allowlists, actor, and timestamp. Tool argument validation and read-only scope remain enforced. Broader security/privacy review and an explicit confirmation/revalidation workflow are still required before any write tool is introduced. |
| SA-66 | Partial | Candidate profile captures diploma, study level, domains, and goals; recommendations explain catalogue overlap and indicate missing fields. They remain exploratory; guided-chat and live user-relevance validation remain. |
| SA-67 | Done | Admin-only `GET/PUT /api/admin/agent-policy` configures the fixed read-only tool allowlist and allowed IIT/ISB sources; defaults are safe and empty lists fail closed. |

### SA-68 — Pre-registration, equivalence, and interview

| Task | Current status | Evidence / remaining work |
|---|---|---|
| SA-74 | Partial | Candidates can save/edit private drafts and explicitly submit with consent. Drafts are hidden from academic reviewers until submission. |
| SA-70/71/72 | Done | Candidate-private drafts require explicit consent to submit; reviewers are institution-scoped and must record a manual comparison for every subject before a final decision. No automated equivalence scoring, criteria engine, or file upload. |
| SA-75 | Done | Proposed/confirmed appointments and published candidate-bookable slots reserve non-overlapping intervals; concurrent schedule writes are serialized and withdrawn/declined times are released. Separate interviewer/room schedules and calendar integration remain out of scope. |
| SA-76 | Partial | Candidate recap review/private-draft actions, proposed appointment confirmation, and explicit booking from coordinator-published slots are implemented. The model performs no writes; full conversational workflow coverage remains. |
| SA-78 | Partial | A neutral prompt set and response-dependent follow-ups exist, but the institution has not supplied its approved question bank, reference answers, difficulty levels, or assessment criteria. |
| SA-79/80 | Partial | Candidates complete prompts sequentially; staff see a response-only report after candidate submission. Rubric-based competency analysis and reliability flags are intentionally blocked pending institution-approved criteria. |

### Validation and release caveats

- The latest backend workflow run passed **41 tests** using the default
  isolated SQLite test setup; `npm run typecheck` passed.
- A follow-up live local-Ollama smoke test verified candidate chat and recap
  generation against isolated SQLite; it is not a model-quality evaluation.
- The configured PostgreSQL database was upgraded to
  `0009_equivalence_dossiers` and reports that revision as head. The full
  workflow suite was not run against PostgreSQL for this change.
- Automated tool-calling tests use mocked provider responses; live
  function-calling remains unverified. Focused browser acceptance against an
  isolated production build and SQLite database verified recap review,
  private-draft saving, and appointment confirmation/decline. The deterministic
  no-provider chat fallback was used.
- Recommendations and interview summaries are advisory only. Admission,
  equivalence, and final competency decisions remain with authorized humans.
- Current detailed architecture, endpoint contracts, migration notes, and
  operator/test guidance are in
  [architecture-and-api.md](architecture-and-api.md) and
  [implementation-handover-2026-12-06.md](implementation-handover-2026-12-06.md).
