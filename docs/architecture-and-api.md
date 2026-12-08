# Architecture and API Overview

## Architecture

```text
Browser (Next.js / React)
        |
        | JSON API + bearer token / guest token
        v
FastAPI application
  ├─ Authentication, roles, and workflow endpoints
  ├─ SQLAlchemy models and migrations
  ├─ Retrieval: published source chunks + lexical/vector ranking
  └─ OpenAI-compatible provider or local Ollama
        |
        ├─ SQLite for local development
        └─ PostgreSQL + pgvector for configured deployments
```

The Next.js application serves the NAU public site at `/` and a shared
orientation workspace at `/workspace`. The workspace routes guests to
`/workspace?mode=guest`, keeps candidate and role-scoped staff tools behind
authentication, and uses the same NAU-branded responsive shell and saved theme
across sign-in, guest chat, candidate, staff, and administrator screens. Guest
chat history is linked to a candidate when that guest registers or signs in.
FastAPI owns authentication, authorization, workflow state, catalogue records,
conversations, notifications, document indexing, and model-provider calls.
SQLAlchemy is the relational persistence layer. Alembic migrations are used
for versioned PostgreSQL schema changes; local development can use SQLite.

The RAG flow embeds a question, searches published document passages, and passes
the selected passages and recent conversation turns to the configured model.
Passage citations are returned with the assistant message. Without a configured
provider, the backend uses deterministic hashed vectors and lexical evidence;
these vectors are a local fallback, not semantic embeddings.

## Actors and authorization

| Actor | Capabilities |
|---|---|
| Guest | Temporary chat using a session token; can link the session during registration |
| Candidate | Own profile, conversations, pre-registration, questionnaires, appointments, and notifications |
| IIT academic adviser | IIT-scoped application review and candidate information |
| ISB academic adviser | ISB-scoped application review and candidate information |
| Interview coordinator | Propose appointments and view interview-related information |
| Director | Staff workspace and oversight views |
| Administrator | User management, catalogue/document management, evaluations, and staff access |

Registration creates a candidate account; staff roles are provisioned by
administrators. The frontend hides tools that are not relevant to a role, while
the API remains the authorization boundary. Administrator-only public form
submissions are available in `/workspace/admin-inquiries`.

Protected endpoints require `Authorization: Bearer <access_token>`. Guest chat
uses `X-Guest-Token`; both guest sessions and authenticated accounts are limited
to 20 chat messages per 60-second window. An atomic database update reserves
each quota slot before model work, so provider failures still count and
concurrent requests cannot all pass against a stale counter. Institution scope
is enforced by the API, not by frontend visibility alone. Admission and
equivalence decisions remain human-owned.

## Agent architecture decision (SA-61)

| Approach | Complexity | Cost and latency | Fit |
|---|---|---|---|
| Single-pass RAG only | Low | Lowest; one model response | Grounded Q&A, but cannot select business capabilities |
| Multi-agent orchestration | High | More model calls, coordination, and failure paths | Unnecessary for the current workflows |
| Bounded tool-calling agent with backend-owned workflows | Moderate | Adds a tool-selection round trip when needed | Chosen: supports orientation while keeping policy and state transitions deterministic |

This is a qualitative trade-off, not a measured model benchmark. Use one
bounded orchestrator with a backend-maintained allowlist of typed capabilities.
Do not give the model direct database, filesystem, or unrestricted network
access, and do not let it create its own tools or run an open-ended agent loop.

### Responsibility boundaries

- **Agent:** identify the candidate's intent, ask for missing information, call
  only allowed capabilities, and summarize verified results with their sources.
  It may provide exploratory orientation, but it must not decide eligibility,
  admission, or equivalence.
- **Backend:** own authentication, authorization, input validation, workflow
  state, source publication and validity, idempotency, rate limits, and audit
  records. Recheck permissions and validate arguments on every tool call; model
  output is untrusted input.
- **Human adviser:** make final admission and equivalence decisions, resolve
  ambiguous or unsupported cases, and interpret candidate interview responses
  under institution-approved criteria.

### Write-action and evidence policy

The first agent tools must be read-only and use published, currently valid
catalogue records or documents. The agent must cite sources and state when it
cannot find reliable information. Do not expose write operations until the
backend workflow and SA-63 safeguards are in place. For a future write action,
the backend must present a structured summary, obtain explicit candidate
confirmation, then revalidate authorization and input before committing; the
model cannot provide that confirmation on the candidate's behalf.

SA-68 workflows remain backend-owned services. Equivalence comparisons and
interview assessments may produce advisory evidence, but only an authorized
human can make the final decision. Connect the agent to those workflows only
through their validated APIs, never by bypassing their state or review rules.

### Agent policy configuration (SA-67)

Administrators can inspect and replace the global agent policy through
`GET /api/admin/agent-policy` and `PUT /api/admin/agent-policy`. The policy
contains an allowlist of the two built-in read-only tools
(`search_programs`, `search_official_sources`) and allowed institutions
(`IIT`, `ISB`). When no policy has been saved, both tools and both institutions
are enabled. Empty lists are valid and fail closed. Values outside these fixed
allowlists are rejected; arbitrary URLs, database access, and write tools
cannot be configured.

The same institution allowlist scopes the initial grounded retrieval and each
tool execution, so reducing the list cannot leave previously retrieved
cross-institution citations in the answer. Disabling tool calls does not disable
ordinary grounded retrieval for the still-allowed institutions. Policy changes
record the administrator and update time; admins can inspect the previous and
new allowlists, actor, and timestamp through
`GET /api/admin/agent-policy/audit`. Alembic revision `0007_agent_policy`
creates the policy table; `0008_agent_safeguards` adds audit history and
authenticated chat rate-limit counters.

### Read-only tool invocation (SA-62 / SA-65)

Conversation replies can select from a backend allowlist of two read-only
capabilities: `search_programs` returns currently published, active, non-expired
programmes and only published structured fees and requirements;
`search_official_sources` retrieves passages from published, non-expired
knowledge documents. Both tools validate arguments with strict schemas, attach
source citations, and return no private candidate or reviewer data. The
orchestrator accepts at most one tool call per turn, validates the tool name and
arguments again, then asks the model to summarize the result. Provider and
invalid-tool errors are surfaced to the caller. No write or decision-making
tools are registered.

### Guided workflow actions (SA-76)

The candidate conversation workspace can create an opt-in recap from the
candidate's eight most recent messages, for the selected published programme.
The recap is read-only and can be edited. The candidate must explicitly confirm
before the existing API saves a private draft; submitting that draft to
advisers remains a separate action requiring consent. Proposed appointments
can be explicitly confirmed or declined. These controls call authenticated
workflow APIs, which recheck candidate ownership, programme validity, draft
state, and appointment status before changing state. The language model has no
write tools, does not submit applications, and cannot confirm an appointment
on the candidate's behalf. Coordinators can publish bookable appointment slots
or propose a specific time to a candidate.

## API groups

All routes are prefixed with `/api`. Interactive OpenAPI documentation is
available at `/docs`.

| Area | Routes | Access |
|---|---|---|
| Health | `GET /health` | Public |
| Authentication | `POST /auth/register`, `POST /auth/login`, `GET /auth/me` | Register/login public; `me` authenticated |
| Catalogue | `GET /programs`, `POST /programs`, `PUT /programs/{id}`, `DELETE /programs/{id}` | Read authenticated; writes administrator-only |
| Public website | `GET /public/programs`, `GET /news`, `GET /partners` | Public; programme feed excludes samples, inactive, unpublished, and expired records |
| Public forms | `POST /admissions`, `POST /contact`, `POST /newsletter` | Public; explicit consent required |
| Public submissions | `GET/DELETE /public-submissions` and `/public-submissions/{id}` | Administrator-only review and deletion |
| Candidate | `GET/PUT /profile`, `POST /recommendations` | Candidate |
| Conversations | `POST /conversations`, `GET /conversations`, `POST /conversations/{id}/messages`, `POST /conversations/{id}/preregistration-recap` | Candidate |
| Guest chat | `POST /guest/sessions`, `GET /guest/sessions/{id}`, `POST /guest/sessions/{id}/messages` | Session token for existing guest sessions |
| Pre-registration | `POST/GET /preregistrations`, `PUT /preregistrations/{id}/draft`, `POST /preregistrations/{id}/submit`, `PATCH /preregistrations/{id}` | Candidate-owned drafts and submissions; review role and institution-scoped |
| Equivalence dossiers | `POST/GET /equivalence-dossiers`, `PUT /equivalence-dossiers/{id}`, `POST /equivalence-dossiers/{id}/submit`, `PATCH /equivalence-dossiers/{id}/review` | Candidate-owned drafts/submissions; academic review scoped to institution; administrators can review globally |
| Interview preparation | `POST /quizzes`, `POST /quizzes/{id}/responses`, `POST /quizzes/{id}/submit`, `GET /quizzes` | Candidate; staff see submitted responses only |
| Appointments | `POST/GET /appointments`, `PATCH /appointments/{id}` | Candidate-owned appointments; interviewer/admin can propose |
| Appointment slots | `GET/POST /appointment-slots`, `POST /appointment-slots/{id}/book`, `DELETE /appointment-slots/{id}` | Candidates view/book; interviewer/admin publish/withdraw |
| Staff | `GET /staff/candidates`, `GET /staff/conversations/{candidate_id}`, `GET /stats` | Staff; academic access is institution-scoped |
| Notifications | `GET /notifications` | Authenticated user, own records |
| Admin users | `GET/POST /admin/users` | Administrator |
| Agent policy | `GET/PUT /admin/agent-policy`, `GET /admin/agent-policy/audit` | Administrator |
| Admin documents | `GET/POST /admin/documents`, `POST /admin/documents/upload`, `GET /admin/documents/{id}/file`, `PUT/DELETE /admin/documents/{id}`, `POST /admin/documents/{id}/publish`, `POST /admin/documents/{id}/archive` | Administrator |
| Document jobs and audit | `GET /admin/documents/jobs`, `POST /admin/documents/jobs/{id}/retry`, `POST /admin/documents/reindex`, `GET /admin/documents/audit` | Administrator |
| Evaluation | `POST /admin/evaluations` | Administrator |
| Audio | `POST /audio/transcribe` | Authenticated user; configured transcription provider required |

New public website endpoints use `{success, data, error}` envelopes, which the
frontend API client unwraps. Legacy workflow endpoints retain their existing
response shapes. The news endpoint currently returns an empty list because no
news-management source is configured; partner names are the list supplied for
the redesign.

Public admissions, contact, and newsletter requests are stored in the
`public_submissions` table only after explicit consent. Administrators can
review and delete records in `/workspace/admin-inquiries`. No automatic
retention period is configured; the institution must define one before using
these forms in production.

Uploaded PDF and DOCX files are stored as versioned source files. Replacing a
file creates a new draft version; indexing must succeed before a requested
publication status is applied. Uploads are limited to 10 MiB, DOCX expansion
to 50 MiB, PDFs to 500 pages, and extracted content to 30,000 characters.
Password-protected files and scanned documents without extractable text are
rejected; OCR is not provided. The background indexing worker is enabled by
default and retries failed jobs with backoff up to three attempts.
`DOCUMENT_SYNC_WORKER_ENABLED=false` is intended for deterministic tests.
Apply Alembic revision `0010_document_files_audit` before deploying these
tables. SQLite development startup uses `create_all()`; this is not a
production migration strategy.

### Appointment scheduling (SA-75)

Appointment proposals and published slots require a timezone-aware future
start time. Proposed appointments, confirmed appointments, and open published
slots reserve their full duration in the shared schedule; overlapping requests
return `409`, while adjacent intervals are allowed. Candidates see only future
published slots and booking converts the selected slot into a confirmed
appointment. Repeating the same booking is idempotent; another candidate
cannot book a reserved slot. Coordinators can withdraw only unbooked slots.
Conflict checks serialize schedule writes. This preserves the existing global
reservation policy; separate parallel schedules per interviewer or room are
not modeled. No external calendar integration is connected.
The slot table is introduced by Alembic revision `0011_appointment_slots`.
Public form submissions are introduced by Alembic revision
`0012_public_submissions`.

### Equivalence dossiers (SA-70/71/72)

Candidates can create private drafts for a currently published and active
programme, record prior institution/qualification details, and enter text-based
subject descriptions, credits, and grades. Submission requires an explicit
consent value; only then does the dossier become visible to its institution's
academic reviewers. Candidates can edit drafts and dossiers returned with
`needs_information`. IIT and ISB reviewers only see dossiers for their own
institution; administrators can review across institutions.

Reviewers record a manual outcome and rationale for each prior subject and may
link it to a subject in the selected programme. Final `approved` or `rejected`
decisions require a recorded comparison for every submitted subject. This is a
human-reviewed dossier workflow only: the system does not calculate
equivalency scores, recommend a decision, or apply institution-approved
equivalence criteria. Binary evidence uploads are not implemented.

### Advisory interview flow (SA-78/79/80)

Candidates answer interview-preparation prompts sequentially. Their response to
the experience question selects a neutral clarification prompt; it does not
affect eligibility or a score. Candidates explicitly submit before staff can
see responses. The staff view reports the candidate's answers by prompt and
category without inferring strengths, weaknesses, or unreliable responses.
Completion percentage measures answered prompts only.

The institution has not supplied an approved question bank, reference answers,
difficulty levels, or assessment criteria. Those rubric-dependent features and
any competency report remain blocked pending institutional review; the current
flow is a structured interview aid, not an assessment engine.

### Catalogue filters

`GET /api/programs` accepts optional `institution` (`IIT` or `ISB`), `level`,
`q`, `status`, and `is_active` query parameters. `q` searches programme code,
title, level, and summary. `status` and inactive records are administrator-only;
all other roles are restricted to published programmes, and candidates only see
active programmes. Academic advisers remain restricted to their institution.
Subjects are normalized and shared across programmes; specialties are
institution-scoped and can be linked to multiple programmes. Legacy subject,
prerequisite, and tuition fields remain available for compatibility. Structured
tuition records capture fee type, amount, ISO currency code, billing period,
academic year, candidate category, source, and publication status. Admission
requirements capture a typed description, academic year, candidate category,
source, and publication status.

Administrators manage structured catalogue fields through the existing
`POST /api/programs` and `PUT /api/programs/{id}` endpoints by including
`specialties`, `tuition_records`, and `admission_requirements` in the programme
payload. A published fee or admission requirement must specify both an
academic year and candidate category; use a draft record while either value is
unconfirmed. Candidates and non-administrator staff receive only published
structured rules. Administrators can inspect draft and archived rules.

The structured catalogue migration links legacy subject labels and creates
draft admission records from existing prerequisite text. It also converts only
unambiguous legacy tuition amounts and registration fees into draft records.
Academic years are left blank, legacy text remains unchanged, and fees that
cannot be parsed confidently are not backfilled. These draft records remain
hidden from candidates until an administrator verifies and publishes them.

Programmes cannot be deleted while referenced by pre-registrations,
equivalence dossiers, questionnaires, or knowledge documents. Archive a
programme when it must remain available for historical records.

### Guided orientation (SA-66)

The candidate profile includes diploma or qualification, current study level,
subjects/domains, and goals. `POST /api/recommendations` returns missing profile
fields and whether there is enough information to suggest options. A minimum of
one diploma/study-level field and one subject/domain is required; goals remain
optional. Suggestions use keyword overlap with published, active, non-expired
programmes and published admission requirements. Explanations identify the
overlapping catalogue terms. This is an exploratory signal, not an eligibility
or admission score; sample catalogue records are labeled and must be verified
with an adviser.

### Errors and validation

Request bodies are validated with Pydantic. Invalid input returns `422`;
unauthenticated requests return `401`; insufficient permissions return `403`;
missing resources return `404`; duplicate or conflicting state returns `409`.
Chat quota exhaustion returns `429`; configured model/provider failures return
`502` with an error detail. Clients should display the returned error and must
not interpret a non-2xx response as a successful operation.

Pre-registration and equivalence drafts are visible to their candidate but are
not exposed to academic reviewers until submitted with explicit consent.
Submitted requests enter `pending_review`; only an authorized academic
reviewer or administrator can change their review status. Equivalence
submission without consent returns `422`.

Document sync retry is limited to failed jobs. A provider/indexing error is
stored on the job and returned as `502`; a successful retry returns the updated
job with its attempt count and indexed chunk count.

## Evaluation

`POST /api/admin/evaluations` runs a small checked-in smoke set for language
routing, expected-source retrieval, recall@4, mean reciprocal rank (MRR), and an
unanswerable question. This is diagnostic coverage, not an academic quality,
dialect-competence, or fairness benchmark. Review the test cases against current
official institutional sources before using the scores to choose a model.
