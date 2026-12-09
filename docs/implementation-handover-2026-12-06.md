# SmartCampus AI — Implementation Handover

**Snapshot date:** 2026-12-09
**Working branch:** `stable-12`
**Release baseline:** `release/2026-12-06`

This document records the project capabilities, changes, verification, and
known gaps on the `stable-12` branch. The historical patch notes remain useful
snapshots.

## Project capabilities

SmartCampus AI is a Next.js frontend with a FastAPI backend. The backend owns
authentication, role and institution authorization, catalogue and workflow
state, source retrieval, document indexing, and model-provider calls. SQLite is
available for local development; PostgreSQL with pgvector is supported for
configured deployments.

The existing application includes guest and candidate conversations, candidate
profiles, role-aware staff workspaces, pre-registration, questionnaires,
candidate booking from staff-published appointment slots, notifications,
programme management, source-grounded answers, and optional local or
OpenAI-compatible model providers. See
[architecture-and-api.md](architecture-and-api.md) for routes, access rules,
request behavior, and architecture boundaries.

## Work completed

### Retrieval, models, and evaluation

- Added passage chunking and hybrid lexical/vector retrieval with source-level
  and passage citations. Retrieval only uses published, non-expired documents;
  offline hashed vectors are not treated as semantic evidence and require
  lexical overlap.
- Added multilingual routing and smoke cases for French, English, Arabizi, and
  Arabic script, plus expected-source recall@4, MRR, three unanswerable cases,
  and six language-diverse prompts for configured provider comparisons.
- Improved English programme-listing queries by matching English terms to the
  French catalogue and providing published catalogue records before answer
  generation. Added retrieval guards for weak vector-only matches and scoped
  retrieval to an explicitly named institution, including contextual follow-up
  questions.
- Added local Ollama chat and embedding support. The Ollama chat path disables
  model thinking; other OpenAI-compatible providers retain their compatible
  chat endpoint.
- Evaluation remains a small diagnostic smoke suite, not a model-quality,
  dialect-competence, admissions-accuracy, or fairness assessment.

### Document lifecycle

- Added document publication status, validity, category/program metadata,
  version history, and indexing/synchronization job records.
- Added admin document create, update/version, publish, archive, delete,
  reindex, job inspection/retry, PDF/DOCX upload/download, and field-level
  audit-history endpoints. Uploaded source files are stored by document
  version; replacing an upload creates a new draft version and clears stale
  chunks. Retrieval remains publication-gated.
- PDF/DOCX extraction rejects password-protected or unreadable files, scanned
  documents without OCR, unsupported formats, files over 10 MiB, DOCX archives
  expanding beyond 50 MiB, PDFs over 500 pages, and extracted text over 30,000
  characters.
- A persistent background worker claims queued index jobs, recovers stale
  jobs, retries failures with backoff up to three attempts, and records
  indexing-driven status changes. `DOCUMENT_SYNC_WORKER_ENABLED=false`
  disables it for deterministic tests; it is enabled by default.

### Structured catalogue

- Added normalized subjects and institution-scoped specialties with
  many-to-many programme relationships.
- Added structured tuition and admission records with publication state,
  academic year, candidate category, source, and relevant fee attributes.
- Preserved legacy subjects, prerequisite, and tuition fields. Migration
  backfill creates draft records only from data that can be parsed without
  guessing. It does not invent specialties or academic years; candidate-facing
  APIs expose only published structured rules.
- The verified backfill snapshot contained 78 subjects, 88 programme-subject
  links, 40 draft tuition records, and 15 draft admission records. These counts
  describe that migration run, not a guarantee about future seed data.

### Agent boundaries and candidate workflows

- Documented the SA-61 choice of a bounded tool-calling orchestrator over
  single-pass RAG alone or a multi-agent design. The backend retains policy,
  authorization, validation, and workflow state; people make admission and
  equivalence decisions.
- Added read-only `search_programs` and `search_official_sources` agent tools.
  Tool arguments are strictly validated, at most one tool may run per turn,
  results carry source citations, and the model has no direct database,
  filesystem, or unrestricted network access. No agent write tools are
  registered.
- Added an administrator-only, database-backed policy API for enabling those
  tools and restricting their data to IIT and/or ISB. The same institution
  allowlist applies to initial retrieval and tool execution; invalid values are
  rejected and empty source scope fails closed.
- Added guided workflow controls beside the candidate conversation: candidates
  can request an editable recap from their recent chat messages, review it,
  then explicitly save a private pre-registration draft. Proposed appointments
  have explicit confirm/decline actions. Existing APIs revalidate candidate
  ownership and workflow state; expired programmes cannot be used for drafts
  or submission, and elapsed appointments cannot be confirmed. Final
  pre-registration submission remains separate and consent-gated. No
  model-executed write tools were added; candidate slot booking requires an
  explicit action through a validated API.
- Added pre-registration drafts that candidates can edit privately and submit
  only with explicit consent. Drafts are hidden from academic reviewers until
  submission.
- Extended interview preparation to proceed one question at a time, with a
  neutral follow-up selected from the candidate's experience response. Staff
  cannot see unfinished responses; after candidate submission, the staff view
  reports responses by prompt/category without inferring competence, risk, or
  reliability. Completion percentage is not an assessment score.
- Added human-reviewed equivalence dossiers with candidate-private drafts,
  explicit consent on submission, institution-scoped academic review, and
  per-subject manual comparisons. Final approval/rejection requires a human
  comparison for every submitted subject. The workflow does not calculate
  equivalency scores or apply automated criteria; binary evidence uploads are
  not implemented.
- Extended orientation profiles with diploma/qualification, completeness
  guidance, and catalogue-grounded recommendations. A minimum qualification
  or current study level plus one domain is required for suggestions; goals are
  optional. Recommendations explain catalogue overlap and are not eligibility
  or admission scores.
- Candidate tool-calling and recommendation behavior is covered by automated
  tests; provider tool-call responses are mocked, so live function-calling is
  unverified. Focused browser acceptance against an isolated production build
  verified recap review, private-draft saving, and coordinator-proposed
  appointment confirmation and decline. The chat used the deterministic
  no-provider fallback; this was not a model-quality evaluation.
- Recap parsing accepts the first schema-valid JSON object in a model response
  and logs when extra text surrounds it, avoiding failures on trailing model
  output while retaining the 2000-character field validation.
- Native Ollama chat requests explicitly disable streaming because this backend
  decodes one JSON response rather than newline-delimited streaming output.
- A follow-up live retest with local Qwen 2.5 3B and bge-m3 verified a grounded
  chat reply and recap generation in an isolated SQLite database. This confirms
  the flow works, not the model's overall quality.

### NAU public website

- Added the bilingual French-default NAU public homepage at `/`, preserving the
  existing candidate and staff application at `/workspace`.
- Added sampled NAU blue `#114388` and yellow `#f2c300` theme tokens, light and
  dark themes, responsive navigation, institution and programme sections,
  reduced-motion support, and locally stored WebP branding imagery. The hero
  uses a locally stored official campus video with a local still-image fallback.
- Added public programme, news, partner, admissions, contact, and newsletter
  API routes. Public submissions require consent and are visible only through
  administrator-protected review/deletion endpoints at
  `/workspace/admin-inquiries`. News currently has no configured content feed.
- The institution must set a retention period and approve privacy/anti-spam
  controls before enabling these public forms in production.

## Database and migrations

The current Alembic chain is:

| Revision | Purpose |
|---|---|
| `0001` | Initial application schema |
| `0002_document_chunks` | Passage chunks and embedding storage |
| `0003_doc_versions_pub` | Publication, validity, document versions, and sync jobs |
| `0004_structured_catalogue` | Normalized subjects/specialties and structured catalogue rules |
| `0005_preregistration_drafts` | Nullable consent timestamp for private drafts |
| `0006_orient_profile` | Candidate diploma field |
| `0007_agent_policy` | Persistent agent tool and institution allowlist |
| `0008_agent_safeguards` | Authenticated chat rate limits and agent policy audit history |
| `0009_equivalence_dossiers` | Candidate equivalence dossiers and human subject comparisons |
| `0010_document_files_audit` | Versioned uploaded files and document audit history |
| `0011_appointment_slots` | Published candidate-bookable interview slots |
| `0012_public_submissions` | Consented admissions, contact, and newsletter requests |

The 0003 revision identifier was shortened to fit PostgreSQL's 32-character
Alembic version column. PostgreSQL/pgvector compatibility was exercised with
fresh and upgraded schemas. The configured PostgreSQL database has been
migrated through `0009_equivalence_dossiers`; apply `0010_document_files_audit`,
`0011_appointment_slots`, and `0012_public_submissions` to deploy the document,
booking, and public form features.
SQLite remains supported for isolated workflow tests and local development.

Use Alembic before starting a production deployment. Do not treat
`Base.metadata.create_all()` as a replacement for reviewed migrations. Keep
database URLs and credentials in ignored environment files; never add them to
documentation or source control.

## Validation evidence

- Latest backend workflow suite: **51 passing tests** with the default isolated
  SQLite test setup, including equivalence review and SA-76 recap authorization,
  no-write preview, revalidation, trailing-response parsing, and Ollama
  non-streaming request coverage. Public-site coverage includes consent,
  admin-only submission review/deletion, and development-origin CORS preflights.
  Document coverage includes upload/extraction,
  binary download, audit history, replacement-version indexing, unauthorized
  access rejection, and unreadable PDF rejection. Appointment coverage includes
  candidate slot listing/booking, idempotent and competing bookings, schedule
  conflicts, and slot withdrawal. Interview coverage includes adaptive
  follow-ups, response validation, and withholding unsubmitted answers.
- Latest frontend typecheck: `npm run typecheck` passed after candidate-dossier
  search/status filters and interview visibility were added; `npm run build`
  also passed.
- Full Alembic upgrade to `0012_public_submissions` passed against a disposable
  SQLite database; the configured SQLite and PostgreSQL databases were not
  changed. The previous `0006_orient_profile` duplicate-column issue was fixed
  by making its add-column migration conditional.
- Browser verification at a 390px viewport confirmed no horizontal overflow,
  an expanding mobile menu, a playing hero video, a working admission dialog,
  and language/theme switching. Form APIs were covered by backend tests rather
  than submitting personal data in the browser.
- `npm run build` passed in an isolated frontend source copy linked to the
  existing dependencies; the active project's `.next` directory was untouched.
- Focused browser acceptance passed against that production build and an
  isolated SQLite backend: the candidate reviewed and saved a private draft,
  then confirmed one proposed appointment and declined another. Test records
  were kept outside the project database.
- PostgreSQL migration verification: `alembic upgrade head` applied
  `0009_equivalence_dossiers`; `alembic current` reports
  `0009_equivalence_dossiers (head)`.
- `git diff --check` is clean. Pylance reported no diagnostics in the new
  document ingestion and job-worker modules. `main.py` still has existing
  FastAPI `on_event` deprecation and unrelated type/unused-parameter warnings.
- Earlier PostgreSQL workflow validation: **12 tests passed** against both a
  fresh schema and a simulated upgraded schema. Migrations through 0008 were
  applied afterward; the latest 28-test suite was not rerun against PostgreSQL.
- Migration/backfill and provider error handling have focused regression
  coverage. `README.md` documents local setup, PostgreSQL test isolation, and
  validation commands.
- Live Ollama/bge-m3 evaluation against an isolated SQLite copy passed all six
  retrieval checks: expected-source recall@4 **1.0**, MRR **0.859**, and
  unanswerable rejection **3/3**. The previously retrieved Australia fishing
  permit false positive was removed by raising the vector-only confidence
  threshold from 0.35 to 0.45.
- A three-turn guest API conversation against local Ollama returned HTTP 201
  for all turns and cited IIT sources. A contextual IIT deadline follow-up no
  longer included ISB citations. However, the live French turn still received
  a partly English answer; French/Arabizi response quality remains unverified
  and must not be treated as complete based on retrieval metrics alone.

## Backlog audit — 2026-12-09

The Visiora board contains 66 tasks across three sprints. All task records have
a parent user story and a non-empty task brief. Sprint 1 remains at 11
`READY_FOR_REVIEW` and 14 `IN_PROGRESS`; all 25 have point estimates and
submitted proofs. After this audit, Sprint 2 has 21 `READY_FOR_REVIEW` and 7
`IN_PROGRESS`; the 24 missing estimates are now filled. Sprint 3 has 12
`READY_FOR_REVIEW` and 1 `IN_PROGRESS`; all 13 tasks have point estimates and
owners.

The Sprint 2 tasks kept in progress are SA-63, SA-66, SA-70, SA-71, SA-78,
SA-79 and SA-80. They still need a broader privacy/security review, adviser and
candidate validation, evidence-upload and equivalence-scoring requirements,
or institution-approved interview questions and assessment criteria. The
only Sprint 3 task kept in progress is SA-101 (full pilot end-to-end acceptance
remains incomplete). SA-97 moved to review after the staff candidate table
gained search by name/email/programme, request-status filters, per-request
statuses, and the next scheduled interview. Its board notes record commit
`3cb48dc` and the successful frontend typecheck/build; institution-approved
pilot-data validation remains pending.

Sprint 3 ownership is balanced across Rabie Baccouch (SA-86/89/90/96), Ahmed
Raissi (SA-83/84/87/101), and Jihene Kachouri (SA-93/94/97/100/102). The
current account is a student account, so it can submit work for review but
cannot give teacher approval or mark tasks `DONE`. No task should be closed
without reviewer approval. Proof submission is limited to the task assignee:
the current account cannot attach proof to SA-97 while it remains assigned to
Jihene, so she should add the pushed commit as proof.

Repository evidence supports the chat, guest-account linking, catalogue,
orientation, document lifecycle, agent-policy, pre-registration, and
appointment workflows. Keep rubric-based interview assessment, equivalence
matching/scoring, production privacy/security approval, and migration of the
configured PostgreSQL target open until their institutional inputs and
deployment approvals are available. See “Remaining work and cautions” below.

## Remaining work and cautions

- **Documents:** implement OCR for scanned sources, operational alerting and
  monitoring for failed indexing jobs, and a retention policy for stored
  source files and audit records.
- **Agent safeguards:** persisted 20-message/60-second guest and account chat
  limits and admin-readable agent-policy audit history are implemented in
  `0008_agent_safeguards`. Complete the broader SA-63 privacy/security review.
  Keep tools read-only until write actions have explicit candidate confirmation
  and backend revalidation.
- **Appointments:** proposed/confirmed appointment intervals and published
  slots are globally reserved; candidates can book published slots, and
  conflict checks are serialized. Declining a proposal releases the interval.
  Separate interviewer/room schedules and external calendar integration remain
  unimplemented.
- **Orientation:** improve guided information collection and validate
  recommendation relevance with candidates and advisers.
- **Business workflows:** confirm institution-approved evidence and review
  practices for equivalence cases; expand SA-76 with full conversational
  follow-up/questioning if required; and obtain the approved question bank,
  reference answers, difficulty levels, and assessment criteria before adding
  rubric-based competency reporting (SA-78/79/80).
- **Production readiness:** verify official data and fees, complete privacy and
  security reviews, configure production secrets/HTTPS/backups/retention, and
  perform end-to-end acceptance with institution-approved criteria.
- **NAU website:** populate a reviewed news feed and partner URLs, verify all
  programme copy against institutional sources, complete accessibility and
  institutional browser acceptance, and set a public-submission retention
  period. Restart the backend after changing `FRONTEND_ORIGINS` so the updated
  value is loaded.
- **Privacy/security acceptance not yet performed:** obtain institutional
  approval for candidate-data purpose, consent, access, and retention; define
  deletion and audit-log retention; deploy with production secrets, HTTPS,
  restricted database credentials, backups and restore tests; and verify
  authorization, upload scanning, logging, and incident-response procedures in
  the target environment. Existing automated tests are not a security
  certification.
- Visiora status for SA-76 was moved to In review after focused browser
  acceptance. Proof submission is available only to the assigned task owner;
  other assignees need to attach their own commit evidence.

## Related documentation

- [README.md](../README.md) — setup, configuration, local model, and test commands.
- [architecture-and-api.md](architecture-and-api.md) — architecture, endpoints,
  authorization, catalogue contracts, and workflow behavior.
- [sprint-status-2026-11-30.md](sprint-status-2026-11-30.md) — historical board
  snapshot with an updated implementation status section.
- [patch-notes-2026-11-23.md](patch-notes-2026-11-23.md) and
  [patch-notes-2026-11-28.md](patch-notes-2026-11-28.md) — earlier RAG/Ollama
  handovers.
- [patch-notes-2026-12-06.md](patch-notes-2026-12-06.md) — current release
  verification and remaining work.
